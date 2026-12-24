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

export function usePurchaseVaultData() {
  const { addToast } = useToast();

  const [manufacturers, setManufacturers] = useState<Manufacturer[]>([]);
  const [approvals, setApprovals] = useState<ManufacturerApprovalWithVendor[]>([]);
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
      const [mfgRes, appRes, poRes] = await Promise.all([
        supabase
          .from('manufacturers')
          .select('*')
          .order('manufacturer_name', { ascending: true }),
        supabase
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
          .limit(3000),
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
          return;
        }
        throw mfgRes.error;
      }

      if (appRes.error) {
        const msg = String(appRes.error.message || appRes.error.code || '');
        if (/relation .* does not exist|PGRST205|42P01/i.test(msg)) {
          setSchemaMissing(true);
          return;
        }
        throw appRes.error;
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

      setSchemaMissing(false);
      const mfgList = (mfgRes.data || []) as Manufacturer[];
      const mfgById = new Map<string, Manufacturer>();
      mfgList.forEach((m) => mfgById.set(m.id, m));
      setManufacturers(mfgList);
      // Merge department_contacts in memory from SELECT * manufacturers so we never break
      // before migration_phase8c_vendor_dept_contacts.sql is executed.
      setApprovals(
        ((appRes.data || []) as ManufacturerApprovalWithVendor[]).map((a) => {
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
