import { supabase } from '../lib/supabase';
import {
  normProductKey,
  type ProductCostSignal,
  type RowGuardrailStatus,
  type ServerGuardrailResult,
} from '../lib/partnerProforma';

export interface FetchCostSignalsResult {
  signals: ProductCostSignal[];
  byProductId: Map<string, ProductCostSignal>;
  byBrandKey: Map<string, ProductCostSignal>;
  source: 'rpc' | 'po_direct_admin' | 'unavailable';
}

function buildMaps(
  signals: ProductCostSignal[],
  source: FetchCostSignalsResult['source'],
): FetchCostSignalsResult {
  const byProductId = new Map<string, ProductCostSignal>();
  const byBrandKey = new Map<string, ProductCostSignal>();
  for (const s of signals) {
    if (s.productId) byProductId.set(s.productId, s);
    const bk = normProductKey(s.brandName);
    if (bk) byBrandKey.set(bk, s);
  }
  return { signals, byProductId, byBrandKey, source };
}

/**
 * Fetches purchase-rate-increase signals safely:
 * - Primary: `get_proforma_cost_signals` RPC (returns numeric costs ONLY to Super Admin;
 *   returns NULL costs to all other users straight from PostgreSQL).
 * - Fallback (pre-migration): Super Admin with Purchase access reads latest two PO rates
 *   directly via existing Purchase Vault RLS. Non-Super-Admins safely receive empty signals.
 */
export async function fetchProformaCostSignals(params: {
  isSuperAdmin: boolean;
  hasPurchaseAccess: boolean;
  isDemoMode: boolean;
}): Promise<FetchCostSignalsResult> {
  const { isSuperAdmin, hasPurchaseAccess, isDemoMode } = params;
  if (isDemoMode) return buildMaps([], 'unavailable');

  // 1. Try Phase 14 SECURITY DEFINER RPC first
  try {
    const { data, error } = await supabase.rpc('get_proforma_cost_signals');
    if (!error && Array.isArray(data)) {
      const mapped: ProductCostSignal[] = data.map((r: any) => ({
        productId: String(r.product_id || ''),
        brandName: String(r.brand_name || ''),
        hasCostData: Boolean(r.has_cost_data),
        costIncreased: Boolean(r.cost_increased),
        costDecreased: Boolean(r.cost_decreased),
        costUpdatedAt: r.cost_updated_at ? String(r.cost_updated_at) : null,
        currentCost: isSuperAdmin && r.current_cost != null ? Number(r.current_cost) : null,
        previousCost: isSuperAdmin && r.previous_cost != null ? Number(r.previous_cost) : null,
        costChangePct: isSuperAdmin && r.cost_change_pct != null ? Number(r.cost_change_pct) : null,
        costSource: isSuperAdmin && r.cost_source ? String(r.cost_source) : null,
      }));
      return buildMaps(mapped, 'rpc');
    }
  } catch {
    // Fall through cleanly to pre-migration fallback
  }

  // 2. Graceful pre-migration fallback ONLY for Super Admin with Purchase Vault access
  if (!isSuperAdmin || !hasPurchaseAccess) {
    return buildMaps([], 'unavailable');
  }

  try {
    const { data, error } = await supabase
      .from('purchase_order_items')
      .select('product_id, brand_name, unit_rate, created_at, purchase_orders(po_date)')
      .gt('unit_rate', 0)
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error || !Array.isArray(data)) {
      return buildMaps([], 'unavailable');
    }

    const grouped = new Map<
      string,
      { productId: string; brandName: string; entries: { rate: number; date: string }[] }
    >();

    for (const row of data as any[]) {
      const rate = Number(row.unit_rate) || 0;
      if (rate <= 0) continue;
      const pid = row.product_id ? String(row.product_id) : '';
      const brand = String(row.brand_name || '');
      const key = pid ? `id:${pid}` : `name:${normProductKey(brand)}`;
      if (!key || key === 'name:') continue;
      const poDate = row.purchase_orders?.po_date || String(row.created_at || '').slice(0, 10);
      const bucket = grouped.get(key) || { productId: pid, brandName: brand, entries: [] };
      bucket.entries.push({ rate, date: poDate });
      grouped.set(key, bucket);
    }

    const signals: ProductCostSignal[] = [];
    for (const g of grouped.values()) {
      g.entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const latest = g.entries[0];
      const prev = g.entries.find((e, idx) => idx > 0 && Math.abs(e.rate - latest.rate) > 0.005);
      const costIncreased = Boolean(prev && latest.rate > prev.rate + 0.01);
      const costDecreased = Boolean(prev && latest.rate < prev.rate - 0.01);
      const costChangePct =
        prev && prev.rate > 0
          ? Math.round(((latest.rate - prev.rate) / prev.rate) * 10000) / 100
          : null;
      signals.push({
        productId: g.productId,
        brandName: g.brandName,
        hasCostData: true,
        costIncreased,
        costDecreased,
        costUpdatedAt: latest.date || null,
        currentCost: latest.rate,
        previousCost: prev ? prev.rate : null,
        costChangePct,
        costSource: 'PO History',
      });
    }

    return buildMaps(signals, 'po_direct_admin');
  } catch {
    return buildMaps([], 'unavailable');
  }
}

export async function evaluateProformaGuardrailsOnServer(params: {
  lines: { rowId: string; productId: string; brandName: string; appliedRate: number; discountPct: number }[];
  isSuperAdmin: boolean;
  isDemoMode: boolean;
}): Promise<Map<string, ServerGuardrailResult>> {
  const result = new Map<string, ServerGuardrailResult>();
  if (params.isDemoMode || params.lines.length === 0) return result;

  try {
    const payload = params.lines.map((l) => ({
      row_id: l.rowId,
      product_id: l.productId,
      brand_name: l.brandName,
      applied_rate: l.appliedRate,
      discount_pct: l.discountPct,
    }));
    const { data, error } = await supabase.rpc('evaluate_proforma_rate_guardrails', {
      p_lines: payload,
    });
    if (error || !Array.isArray(data)) return result;

    for (const r of data as any[]) {
      const status = (
        ['loss', 'low_margin', 'ok', 'no_cost_data'].includes(r.status) ? r.status : 'no_cost_data'
      ) as RowGuardrailStatus;
      result.set(String(r.row_id || ''), {
        rowId: String(r.row_id || ''),
        productId: String(r.product_id || ''),
        status,
        hasCostData: Boolean(r.has_cost_data),
        costIncreased: Boolean(r.cost_increased),
        costUpdatedAt: r.cost_updated_at ? String(r.cost_updated_at) : null,
        currentCost: params.isSuperAdmin && r.current_cost != null ? Number(r.current_cost) : null,
        previousCost: params.isSuperAdmin && r.previous_cost != null ? Number(r.previous_cost) : null,
        costChangePct: params.isSuperAdmin && r.cost_change_pct != null ? Number(r.cost_change_pct) : null,
        marginPct: params.isSuperAdmin && r.margin_pct != null ? Number(r.margin_pct) : null,
      });
    }
  } catch {
    // Graceful fallback if Phase 14 SQL migration hasn't been applied yet
  }

  return result;
}
