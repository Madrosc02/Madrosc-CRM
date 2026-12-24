import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useToast } from '../contexts/ToastContext';
import type {
  Manufacturer,
  ManufacturerApprovalWithVendor,
  PurchaseOrder,
  StagedPoItem,
} from '../types/purchase';
import { isPoClosed } from '../utils/purchaseNormalization';

export const PO_STAGING_STORAGE_KEY = 'madrosc_purchase_po_staging_v1';
const CHUNK_SIZE = 1000;
const MAX_CHUNKS = 50; // Safety ceiling: 50,000 rows

function loadStagedItems(): StagedPoItem[] {
  try {
    const raw = sessionStorage.getItem(PO_STAGING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface ApprovalIndexRow {
  id: string;
  manufacturer_id: string;
  normalized_composition: string | null;
  segment: string | null;
}

async function fetchAllActiveApprovalsPaginated(): Promise<ManufacturerApprovalWithVendor[]> {
  const allRows: ManufacturerApprovalWithVendor[] = [];
  for (let chunk = 0; chunk < MAX_CHUNKS; chunk += 1) {
    const from = chunk * CHUNK_SIZE;
    const to = from + CHUNK_SIZE - 1;
    const { data, error } = await supabase
      .from('manufacturer_approvals')
      .select(`
        *,
        manufacturer:manufacturers (
          id, manufacturer_name, city, state, state_code,
          contact_person, phone, whatsapp, email,
          certifications, segments, payment_terms,
          lead_time_new_days, lead_time_repeat_days,
          schedule_m_status, otif_score, is_active
        )
      `)
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);

    if (error) throw error;
    const batch = (data || []) as ManufacturerApprovalWithVendor[];
    allRows.push(...batch);
    if (batch.length < CHUNK_SIZE) break;
  }
  return allRows;
}

async function fetchAllApprovalIndexRows(): Promise<ApprovalIndexRow[]> {
  const allRows: ApprovalIndexRow[] = [];
  for (let chunk = 0; chunk < MAX_CHUNKS; chunk += 1) {
    const from = chunk * CHUNK_SIZE;
    const to = from + CHUNK_SIZE - 1;
    const { data, error } = await supabase
      .from('manufacturer_approvals')
      .select('id, manufacturer_id, normalized_composition, segment')
      .eq('is_active', true)
      .order('id', { ascending: true })
      .range(from, to);

    if (error) throw error;
    const batch = (data || []) as ApprovalIndexRow[];
    allRows.push(...batch);
    if (batch.length < CHUNK_SIZE) break;
  }
  return allRows;
}

export function usePurchaseVaultData() {
  const { addToast } = useToast();

  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [approvals, setApprovals] = useState<ManufacturerApprovalWithVendor[]>([]);
  const [exactApprovalsCount, setExactApprovalsCount] = useState<number>(0);
  const [approvalIndex, setApprovalIndex] = useState<ApprovalIndexRow[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [poSchemaMissing, setPoSchemaMissing] = useState(false);
  const [stagedItems, setStagedItems] = useState<StagedPoItem[]>(() => loadStagedItems());

  useEffect(() => {
    try {
      sessionStorage.setItem(PO_STAGING_STORAGE_KEY, JSON.stringify(stagedItems));
    } catch {
      // Ignore storage errors
    }
  }, [stagedItems]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [mfgRes, countRes, poRes] = await Promise.all([
        supabase
          .from('manufacturers')
          .select('*')
          .order('manufacturer_name', { ascending: true }),
        supabase
          .from('manufacturer_approvals')
          .select('id', { count: 'exact', head: true })
          .eq('is_active', true),
        supabase
          .from('purchase_orders')
          .select('*, items:purchase_order_items(*)')
          .order('po_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
      ]);

      if (mfgRes.error) {
        const msg = String(mfgRes.error.message || mfgRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setSchemaMissing(true);
          setManufacturers([]);
          setApprovals([]);
          setApprovalIndex([]);
          setExactApprovalsCount(0);
          return;
        }
        throw mfgRes.error;
      }

      if (countRes.error) {
        const msg = String(countRes.error.message || countRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setSchemaMissing(true);
          return;
        }
        throw countRes.error;
      }

      if (poRes.error) {
        const msg = String(poRes.error.message || poRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setPoSchemaMissing(true);
          setPurchaseOrders([]);
        } else {
          setPoSchemaMissing(false);
          setPurchaseOrders([]);
          addToast(
            poRes.error.message || 'Unable to load Purchase Orders right now.',
            'error',
          );
        }
      } else {
        setPoSchemaMissing(false);
        setPurchaseOrders((poRes.data || []) as PurchaseOrder[]);
      }

      // Fetch paginated full rows + lightweight index in parallel so NO 1,000-row cap hides data
      const [allApprovals, indexRows] = await Promise.all([
        fetchAllActiveApprovalsPaginated(),
        fetchAllApprovalIndexRows(),
      ]);

      setSchemaMissing(false);
      const mfgList = (mfgRes.data || []) as Manufacturer[];
      const mfgById = new Map<string, Manufacturer>();
      mfgList.forEach((m) => mfgById.set(m.id, m));
      setManufacturers(mfgList);

      const trueTotal =
        typeof countRes.count === 'number'
          ? countRes.count
          : Math.max(allApprovals.length, indexRows.length);
      setExactApprovalsCount(trueTotal);
      setApprovalIndex(indexRows);

      // Merge department_contacts in memory from SELECT * manufacturers so we never break
      // before migration_phase8c_vendor_dept_contacts.sql is executed.
      setApprovals(
        allApprovals.map((a) => {
          const liveMfg = mfgById.get(a.manufacturer_id);
          if (!liveMfg || !a.manufacturer) return a;
          return {
            ...a,
            manufacturer: {
              ...a.manufacturer,
              department_contacts: liveMfg.department_contacts ?? [],
            },
          };
        }),
      );
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Unable to load Purchase & Manufacturing Vault data.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const approvalCountsByMfgId = useMemo(() => {
    const map = new Map<string, number>();
    const source = approvalIndex.length > 0 ? approvalIndex : approvals;
    for (const a of source) {
      map.set(a.manufacturer_id, (map.get(a.manufacturer_id) || 0) + 1);
    }
    return map;
  }, [approvalIndex, approvals]);

  const vendorCountByNormComp = useMemo(() => {
    const vendorSets = new Map<string, Set<string>>();
    const source = approvalIndex.length > 0 ? approvalIndex : approvals;
    for (const a of source) {
      const key = a.normalized_composition;
      if (!key) continue;
      if (!vendorSets.has(key)) vendorSets.set(key, new Set());
      vendorSets.get(key)!.add(a.manufacturer_id);
    }
    const counts = new Map<string, number>();
    vendorSets.forEach((set, key) => counts.set(key, set.size));
    return counts;
  }, [approvalIndex, approvals]);

  const activeApprovalSegments = useMemo(() => {
    const set = new Set<string>();
    const source = approvalIndex.length > 0 ? approvalIndex : approvals;
    for (const a of source) {
      if (a.segment) set.add(a.segment);
    }
    return set;
  }, [approvalIndex, approvals]);

  const stagedIds = useMemo(() => new Set(stagedItems.map((i) => i.approvalId)), [stagedItems]);

  const stageItem = useCallback(
    (item: ManufacturerApprovalWithVendor) => {
      if (stagedItems.some((i) => i.approvalId === item.id)) return;
      const next: StagedPoItem = {
        approvalId: item.id,
        manufacturerId: item.manufacturer_id,
        manufacturerName: item.manufacturer?.manufacturer_name || 'Unknown Plant',
        city: item.manufacturer?.city || null,
        state: item.manufacturer?.state || null,
        rawComposition: item.raw_composition,
        normalizedComposition: item.normalized_composition,
        dosageForm: item.dosage_form,
        segment: item.segment,
        packing: item.packing,
        hsnCode: item.hsn_code || '3004',
        quotedRate: item.quoted_rate,
        rateUnit: item.rate_unit,
        moq: item.moq,
        gstPercent: item.gst_percent,
        stagedAt: new Date().toISOString(),
      };
      setStagedItems((prev) => [...prev, next]);
      addToast(`Staged ${item.raw_composition} for PO.`, 'success');
    },
    [stagedItems, addToast],
  );

  const clearStagedForManufacturer = useCallback((mfgId: string) => {
    setStagedItems((prev) => prev.filter((i) => i.manufacturerId !== mfgId));
  }, []);

  const clearAllStaged = useCallback(() => {
    setStagedItems([]);
  }, []);

  const activeOrdersCount = useMemo(
    () =>
      purchaseOrders.filter((po) => !po.deleted_at && !isPoClosed(po.production_stage)).length,
    [purchaseOrders],
  );

  const activeVendorsCount = useMemo(
    () => manufacturers.filter((m) => m.is_active).length,
    [manufacturers],
  );

  return {
    manufacturers,
    approvals,
    exactApprovalsCount,
    approvalCountsByMfgId,
    vendorCountByNormComp,
    activeApprovalSegments,
    purchaseOrders,
    loading,
    schemaMissing,
    poSchemaMissing,
    stagedItems,
    stagedIds,
    activeOrdersCount,
    activeVendorsCount,
    fetchData,
    stageItem,
    clearStagedForManufacturer,
    clearAllStaged,
  };
}
