import { supabase } from '../lib/supabase';
import {
  normProductKey,
  type ProductCostSignal,
  type RowGuardrailStatus,
  type ServerGuardrailResult,
} from '../lib/partnerProforma';
import { loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import type { Product } from '../types';

export interface FetchCostSignalsResult {
  signals: ProductCostSignal[];
  byProductId: Map<string, ProductCostSignal>;
  byBrandKey: Map<string, ProductCostSignal>;
  source: 'rpc' | 'product_sheet_admin' | 'unavailable';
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
 * Fetches Product Sheet Purchase Cost signals strictly from the CRM Product Sheet
 * (public.products.purchase_cost + Super Admin local Product Sheet overrides).
 * NEVER reads purchase_orders, purchase_order_items, or manufacturer_approvals.
 */
export async function fetchProformaCostSignals(params: {
  isSuperAdmin: boolean;
  isDemoMode: boolean;
  products?: Product[];
}): Promise<FetchCostSignalsResult> {
  const { isSuperAdmin, isDemoMode, products = [] } = params;
  if (isDemoMode) return buildMaps([], 'unavailable');

  // 1. Primary: Phase 15 SECURITY DEFINER RPC (reads ONLY public.products.purchase_cost;
  // returns NULL numeric costs to non-Super-Admin users)
  try {
    const { data, error } = await supabase.rpc('get_proforma_cost_signals');
    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped: ProductCostSignal[] = data
        .filter((r: any) => !r.cost_source || String(r.cost_source) === 'Product Sheet')
        .map((r: any) => ({
          productId: String(r.product_id || ''),
          brandName: String(r.brand_name || ''),
          hasCostData: Boolean(r.has_cost_data),
          costIncreased: false,
          costDecreased: false,
          costUpdatedAt: r.cost_updated_at ? String(r.cost_updated_at) : null,
          currentCost: isSuperAdmin && r.current_cost != null ? Number(r.current_cost) : null,
          previousCost: null,
          costChangePct: null,
          costSource: isSuperAdmin ? 'Product Sheet' : null,
        }));
      if (mapped.length > 0) {
        return buildMaps(mapped, 'rpc');
      }
    }
  } catch {
    // Fall through cleanly to local Product Sheet fallback for Super Admin
  }

  // 2. Super Admin pre-migration fallback: read strictly from Product Sheet (products.purchaseCost & overrides)
  if (!isSuperAdmin) {
    return buildMaps([], 'unavailable');
  }

  const overrides = loadPcdProductOverrides();
  const signals: ProductCostSignal[] = [];
  for (const p of products) {
    const ovCost = Number(overrides[p.id]?.landingCost) || 0;
    const dbCost = Number(p.purchaseCost) || 0;
    const cost = dbCost > 0 ? dbCost : ovCost;
    if (cost <= 0) continue;
    signals.push({
      productId: p.id,
      brandName: p.brandName,
      hasCostData: true,
      costIncreased: false,
      costDecreased: false,
      costUpdatedAt: p.updatedAt ? String(p.updatedAt).slice(0, 10) : null,
      currentCost: cost,
      previousCost: null,
      costChangePct: null,
      costSource: 'Product Sheet',
    });
  }

  return buildMaps(signals, signals.length > 0 ? 'product_sheet_admin' : 'unavailable');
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
        costIncreased: false,
        costUpdatedAt: r.cost_updated_at ? String(r.cost_updated_at) : null,
        currentCost: params.isSuperAdmin && r.current_cost != null ? Number(r.current_cost) : null,
        previousCost: null,
        costChangePct: null,
        marginPct: params.isSuperAdmin && r.margin_pct != null ? Number(r.margin_pct) : null,
      });
    }
  } catch {
    // Graceful fallback if Phase 15 SQL migration hasn't been applied yet
  }

  return result;
}
