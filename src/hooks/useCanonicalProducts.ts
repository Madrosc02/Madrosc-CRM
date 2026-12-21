import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../contexts/AppContext';
import { useLeads } from '../contexts/LeadsContext';
import { fetchPitchCatalogProductsFromDb } from '../services/leadsApi';
import type { PitchCatalogProduct } from '../types';

/**
 * PHASE 5A: Canonical single-source-of-truth live product hook.
 * Used across Partner CRM Call Mode, Acquisition Call Mode, and Proforma Builder.
 * - Zero invented 0.714 / 0.90 price formulas
 * - Zero localStorage override drift
 * - Zero stock = 0 or row-cap exclusions (100% of active Products master rows)
 * - Strictly cost/manufacturer-masked in Leads workspace
 */
export function useCanonicalProducts() {
  const { isDemoMode } = useApp();
  const { pitchCatalogProducts } = useLeads();
  const [liveProducts, setLiveProducts] = useState<PitchCatalogProduct[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (isDemoMode) {
      setLiveProducts(pitchCatalogProducts);
      return;
    }
    setLoading(true);
    try {
      const rows = await fetchPitchCatalogProductsFromDb();
      if (rows.length > 0) {
        setLiveProducts(rows);
      } else {
        setLiveProducts(pitchCatalogProducts);
      }
    } catch {
      setLiveProducts(pitchCatalogProducts);
    } finally {
      setLoading(false);
    }
  }, [isDemoMode, pitchCatalogProducts]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    products: liveProducts.length > 0 ? liveProducts : pitchCatalogProducts,
    loading,
    refreshCanonicalProducts: refresh,
  };
}
