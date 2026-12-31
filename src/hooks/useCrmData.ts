// hooks/useCrmData.ts
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { isRecentlyActiveByOrder } from '../lib/orderRecency';
import * as api from '../services/api';
import { createDemoDataset } from '../data/mockData';
import { DEFAULT_MESSAGE_TEMPLATES, extractRemarkIntentLocally } from '../lib/templateEngine';
import { formatActivityRemark } from '../lib/activityTelemetry';
import { findMonopolyDistrictConflict } from '../lib/territoryIntelligence';
import { isDuplicateInvoiceNo, saveInvoiceMeta } from '../lib/billingMetaStore';
import {
  getDemoSpecialDemands,
  loadLocalSpecialDemands,
  saveLocalSpecialDemands,
} from '../lib/portfolioWeaponsEngine';
import {
  type EnterpriseSettings,
  saveEnterpriseSettingsLocal,
} from '../lib/workspace';
import { appendAuditLog } from '../lib/adminGovernance';
import type { MargDiffSummary } from '../lib/margReconciliation';
import {
  Customer, Task, CustomerFormData, CustomerTerritory, CustomerTier, Sale, Remark, UserSettings, HistoricalSnapshot,
  Product, ProductFormData, Goal, Milestone, CustomerHealthSummary, MessageTemplate, Quote,
  QuoteItem, QuoteStatus, PaymentCommitment, SpecialMoleculeDemand, SpecialMoleculeLaunchStatus,
  Invoice, InvoiceLineItem, Payment, MargLedgerReconciliation
} from '../types';

export interface Filters {
  tier: CustomerTier | '';
  state: string;
  sortBy: keyof Customer | 'lastUpdated';
  sortOrder: 'asc' | 'desc';
}

// Retry helper: retries a function up to `retries` times with exponential backoff
async function withRetry<T>(fn: () => Promise<T>, retries = 3, delayMs = 500): Promise<T> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      if (attempt === retries) throw error;
      console.warn(`Retry ${attempt + 1}/${retries} after error:`, error.message || error);
      await new Promise(resolve => setTimeout(resolve, delayMs * Math.pow(2, attempt)));
    }
  }
  throw new Error('withRetry exhausted'); // unreachable
}

export const useCrmData = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [remarks, setRemarks] = useState<Remark[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]); // To hold uploaded invoices
  const [allPayments, setAllPayments] = useState<any[]>([]);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [historicalSnapshots, setHistoricalSnapshots] = useState<HistoricalSnapshot[]>([]);
  const [demoGoals, setDemoGoals] = useState<Goal[]>([]);
  const [demoMilestones, setDemoMilestones] = useState<Milestone[]>([]);
  const [healthSummaries, setHealthSummaries] = useState<Record<string, CustomerHealthSummary>>({});
  const [messageTemplates, setMessageTemplates] = useState<MessageTemplate[]>(DEFAULT_MESSAGE_TEMPLATES);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [paymentCommitments, setPaymentCommitments] = useState<PaymentCommitment[]>([]);
  const [specialDemands, setSpecialDemands] = useState<SpecialMoleculeDemand[]>([]);
  const [margReconciliations, setMargReconciliations] = useState<MargLedgerReconciliation[]>([]);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && sessionStorage.getItem('madrosc_demo_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(true);
  const [isAnalyticsLoading, setIsAnalyticsLoading] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [crmError, setCrmError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [dataLoadAttempt, setDataLoadAttempt] = useState(0);
  const [filters, setFilters] = useState<Filters>({
    tier: '',
    state: '',
    sortBy: 'lastUpdated',
    sortOrder: 'desc',
  });

  const { user, session, loading: authLoading, refreshAuthSession } = useAuth();
  const requestIdRef = useRef(0);
  const loadedForUserRef = useRef<string | null>(null);
  const lastLoadAttemptRef = useRef(0);
  const customerCountRef = useRef(0);
  const lastErrorRef = useRef<string | null>(null);

  customerCountRef.current = customers.length;
  lastErrorRef.current = crmError;

  // Use stable primitive values so we wait for an authenticated JWT before fetching
  const userId = user?.id ?? null;
  const accessToken = session?.access_token ?? null;

  const applyDemoDataset = useCallback(() => {
    const demo = createDemoDataset();
    setCustomers(demo.customers);
    setProducts(demo.products);
    setTasks(demo.tasks.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
    setRemarks(demo.remarks);
    setSales(demo.sales);
    setInvoices(demo.invoices);
    setAllPayments(demo.payments);
    setUserSettings(demo.userSettings);
    setHistoricalSnapshots(demo.snapshots);
    setDemoGoals(demo.goals);
    setDemoMilestones(demo.milestones);
    setHealthSummaries({});
    setMessageTemplates(DEFAULT_MESSAGE_TEMPLATES);
    setQuotes([]);
    setPaymentCommitments([]);
    setMargReconciliations([
      {
        id: 'demo-mrec-1',
        customerId: 'demo-c1',
        fileName: 'MedPlus_Marg_Ledger_Q3_2026.csv',
        periodFrom: '2026-07-01',
        periodTo: '2026-11-30',
        margOpeningBalance: 0,
        margClosingBalance: 145000,
        crmPreviousBalance: 145000,
        matchedCount: 5,
        correctedCount: 0,
        importedFromMargCount: 0,
        supersededCrmCount: 0,
        reconciledBy: 'Demo Accounts Team',
        isDemo: true,
        createdAt: new Date(Date.now() - 4 * 86400000).toISOString(),
      },
    ]);
    const localDemands = loadLocalSpecialDemands();
    setSpecialDemands(localDemands.length > 0 ? localDemands : getDemoSpecialDemands(demo.customers));
    setCrmError(null);
    setLastSyncedAt(new Date().toISOString());
    setLoading(false);
    setIsAnalyticsLoading(false);
  }, []);

  const enterDemoMode = useCallback(() => {
    try { sessionStorage.setItem('madrosc_demo_mode', 'true'); } catch {}
    setIsDemoMode(true);
  }, []);

  const exitDemoMode = useCallback(() => {
    try { sessionStorage.removeItem('madrosc_demo_mode'); } catch {}
    loadedForUserRef.current = null;
    setIsDemoMode(false);
    setDataLoadAttempt(prev => prev + 1);
  }, []);

  const toggleDemoMode = useCallback(() => {
    if (isDemoMode) exitDemoMode();
    else enterDemoMode();
  }, [isDemoMode, enterDemoMode, exitDemoMode]);

  const resetDemoData = useCallback(() => {
    if (isDemoMode) {
      applyDemoDataset();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('madrosc:demo-reset'));
      }
    }
  }, [isDemoMode, applyDemoDataset]);

  useEffect(() => {
    if (isDemoMode) {
      ++requestIdRef.current; // Cancel any pending live requests
      loadedForUserRef.current = '__demo__';
      applyDemoDataset();
      return;
    }

    if (authLoading) return;

    const requestId = ++requestIdRef.current;

    if (!userId || !accessToken) {
      loadedForUserRef.current = null;
      setCustomers([]);
      setProducts([]);
      setTasks([]);
      setRemarks([]);
      setSales([]);
      setInvoices([]);
      setAllPayments([]);
      setUserSettings(null);
      setHistoricalSnapshots([]);
      setDemoGoals([]);
      setDemoMilestones([]);
      setCrmError(userId && !accessToken ? 'Authentication session missing. Please refresh your session or sign in again.' : null);
      setLoading(false);
      setIsAnalyticsLoading(false);
      return;
    }

    const isManualRetry = dataLoadAttempt !== lastLoadAttemptRef.current;
    lastLoadAttemptRef.current = dataLoadAttempt;

    // Skip redundant reloads on routine background JWT refresh once data is already loaded
    if (
      !isManualRetry &&
      loadedForUserRef.current === userId &&
      customerCountRef.current > 0 &&
      !lastErrorRef.current
    ) {
      return;
    }

    const loadData = async () => {
      setLoading(true);
      setIsAnalyticsLoading(true);
      setCrmError(null);

      try {
        // Load critical UI data first, with retry logic
        const [customersData, tasksData, productsData, territoriesData] = await Promise.all([
          withRetry(() => api.fetchCustomers(), 3, 500),
          withRetry(() => api.fetchTasks(), 3, 500),
          withRetry(() => api.fetchProducts(), 3, 500),
          api.fetchAllTerritories().catch(() => [] as CustomerTerritory[]),
        ]);

        const territoriesByCustomer = new Map<string, CustomerTerritory[]>();
        territoriesData.forEach((t) => {
          if (!t.customerId) return;
          const arr = territoriesByCustomer.get(t.customerId) || [];
          arr.push(t);
          territoriesByCustomer.set(t.customerId, arr);
        });

        const customersWithTerritories = customersData.map((c) => {
          const extra = territoriesByCustomer.get(c.id);
          return extra && extra.length > 0 ? { ...c, territories: extra } : c;
        });

        if (requestIdRef.current !== requestId) return;

        let settingsData = null;
        try {
          settingsData = await withRetry(() => api.fetchUserSettings(), 2, 500);
        } catch (err) {
          console.warn("⚠️ Failed to fetch settings, using defaults.", err);
        }

        if (requestIdRef.current !== requestId) return;

        loadedForUserRef.current = userId;
        setCustomers(customersWithTerritories);
        setProducts(productsData);
        setTasks(tasksData.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
        if (settingsData?.enterpriseSettings && Object.keys(settingsData.enterpriseSettings).length > 0) {
          saveEnterpriseSettingsLocal(settingsData.enterpriseSettings);
        }
        setUserSettings(settingsData);
        setLastSyncedAt(new Date().toISOString());

        // Unblock the main UI immediately
        setLoading(false);

        // Fetch heavy analytics data in the background
        try {
          const [remarksData, salesData, invoicesData, paymentsData, margRecData] = await Promise.all([
            withRetry(() => api.fetchRemarks(), 2, 500),
            withRetry(() => api.fetchAllSales(), 2, 500),
            withRetry(() => api.fetchAllInvoices(), 2, 500),
            withRetry(() => api.fetchAllPayments(), 2, 500),
            api.fetchMargReconciliations().catch(() => [] as MargLedgerReconciliation[]),
          ]);
          setMargReconciliations(margRecData.filter((r) => !r.isDemo));

          if (requestIdRef.current !== requestId) return;

          let snapshotsData: HistoricalSnapshot[] = [];
          try {
            snapshotsData = await api.fetchHistoricalSnapshots();
          } catch (err) {
            console.warn("⚠️ Failed to fetch historical snapshots.", err);
          }

          if (requestIdRef.current !== requestId) return;

          setRemarks(remarksData);
          setSales(salesData);
          setInvoices(invoicesData.filter((i) => !i.isDemo));
          setAllPayments(paymentsData.filter((p) => !p.isDemo));
          setHistoricalSnapshots(snapshotsData);

          // Fetch optional inside-sales cockpit backend resources (non-blocking if migration pending)
          const [healthRes, tplRes, quotesRes, commitRes, demandsRes] = await Promise.allSettled([
            api.fetchCustomerHealthSummaries(),
            api.fetchMessageTemplates(),
            api.fetchQuotes(),
            api.fetchPaymentCommitments(),
            api.fetchSpecialMoleculeDemands(customersWithTerritories),
          ]);

          if (requestIdRef.current !== requestId) return;
          if (healthRes.status === 'fulfilled') setHealthSummaries(healthRes.value);
          if (tplRes.status === 'fulfilled' && tplRes.value.length > 0) {
            const bySlug = new Map(tplRes.value.map((t) => [t.slug, t]));
            const merged = DEFAULT_MESSAGE_TEMPLATES.map((def) => bySlug.get(def.slug) || def);
            for (const row of tplRes.value) {
              if (!merged.some((m) => m.slug === row.slug)) merged.push(row);
            }
            setMessageTemplates(merged);
          }
          if (quotesRes.status === 'fulfilled') setQuotes(quotesRes.value);
          if (commitRes.status === 'fulfilled') setPaymentCommitments(commitRes.value);
          if (demandsRes.status === 'fulfilled') setSpecialDemands(demandsRes.value);
        } catch (analyticsError: any) {
          console.error("⚠️ Analytics data load failed (non-critical):", analyticsError.message);
        }

        if (requestIdRef.current === requestId) {
          setIsAnalyticsLoading(false);
          setCrmError(null);
        }
      } catch (error: any) {
        if (requestIdRef.current !== requestId) return;
        console.error("❌ Failed to load CRM data:", error);
        const errorMessage = error.message || JSON.stringify(error);
        setCrmError(errorMessage);
        setLoading(false);
        setIsAnalyticsLoading(false);

        if (errorMessage.includes('JWT') || errorMessage.includes('401') || errorMessage.includes('session')) {
          setCrmError(`Session error: ${errorMessage}. Please click "Refresh Session" or sign out and back in.`);
        }
      }
    };

    loadData();
  }, [isDemoMode, authLoading, userId, accessToken, dataLoadAttempt, applyDemoDataset]);

  // Manual retry function exposed to the UI: refresh auth session first, then reload data
  const retryLoadData = useCallback(async () => {
    if (isDemoMode) {
      applyDemoDataset();
      return;
    }
    await refreshAuthSession();
    setDataLoadAttempt(prev => prev + 1);
  }, [isDemoMode, applyDemoDataset, refreshAuthSession]);

  const setFilter = useCallback((key: keyof Filters, value: Filters[keyof Filters]) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  }, []);

  const filteredCustomers = useMemo(() => {
    return customers
      .filter(customer => {
        const searchLower = searchTerm ? searchTerm.toLowerCase() : '';
        const nameMatch = (customer.name || '').toLowerCase().includes(searchLower);
        const firmNameMatch = (customer.firmName || '').toLowerCase().includes(searchLower);
        const personNameMatch = (customer.personName || '').toLowerCase().includes(searchLower);
        const emailMatch = (customer.email || '').toLowerCase().includes(searchLower);
        const contactMatch = (customer.contact || '').toLowerCase().includes(searchLower);
        const stateMatch = (customer.state || '').toLowerCase().includes(searchLower);
        const districtMatch = (customer.district || '').toLowerCase().includes(searchLower);
        const tierMatch = filters.tier ? customer.tier === filters.tier : true;
        const filterStateMatch = filters.state ? customer.state === filters.state : true;

        return (nameMatch || firmNameMatch || personNameMatch || emailMatch || contactMatch || stateMatch || districtMatch) && tierMatch && filterStateMatch;
      })
      .sort((a, b) => {
        const field = filters.sortBy;
        const valA = a[field];
        const valB = b[field];

        let comparison = 0;
        if (typeof valA === 'string' && typeof valB === 'string') {
          if (field === 'lastUpdated') {
            comparison = new Date(valA).getTime() - new Date(valB).getTime();
          } else {
            comparison = valA.localeCompare(valB);
          }
        } else if (typeof valA === 'number' && typeof valB === 'number') {
          comparison = valA - valB;
        }

        return filters.sortOrder === 'asc' ? comparison : -comparison;
      });
  }, [customers, searchTerm, filters]);

  // --- MUTATION FUNCTIONS ---

  const addCustomer = useCallback(async (formData: CustomerFormData) => {
    const conflict = findMonopolyDistrictConflict({
      customers,
      targetState: formData.state,
      targetDistrict: formData.district,
      targetType: formData.monopolyStatus,
    });
    if (conflict) {
      throw new Error(
        `Monopoly conflict: ${conflict.conflictCustomer.firmName || conflict.conflictCustomer.name} already holds Monopoly rights in ${conflict.district}, ${conflict.state}. Choose Non-Monopoly instead.`,
      );
    }

    if (isDemoMode) {
      const newCustomer: Customer = {
        id: `demo-c-${Date.now()}`,
        name: formData.firmName,
        firmName: formData.firmName,
        personName: formData.personName,
        email: formData.email,
        contact: formData.contact,
        alternateContact: formData.alternateContact,
        avatar: '',
        tier: formData.tier,
        monopolyStatus: formData.monopolyStatus,
        state: formData.state,
        district: formData.district,
        city: formData.city,
        town: formData.city,
        pincode: formData.pincode,
        gstin: formData.gstin,
        dlExpiryDate: formData.dlExpiryDate,
        dl20bExpiry: formData.dl20bExpiry,
        dl21bExpiry: formData.dl21bExpiry,
        agreementSigned: formData.agreementSigned,
        agreementStatus: formData.agreementStatus,
        coveredDivisions: formData.coveredDivisions,
        openDivisions: formData.openDivisions,
        lockedPincodes: formData.lockedPincodes,
        monopolyExpiry: formData.monopolyExpiry,
        monthlyPotential: formData.monthlyPotential,
        mrCount: formData.mrCount,
        promoSpendYtd: formData.promoSpendYtd,
        preferredPaymentMode: formData.preferredPaymentMode,
        chequeReturnCount: formData.chequeReturnCount,
        territories: formData.territories,
        salesThisMonth: 0,
        avg6MoSales: 0,
        outstandingBalance: 0,
        daysSinceLastOrder: null,
        lastUpdated: new Date().toISOString(),
        tags: formData.tags || [],
      };
      setCustomers(prev => [newCustomer, ...prev]);
      return newCustomer;
    }
    try {
      const newCustomer = await api.addCustomer(formData);
      setCustomers(prev => [newCustomer, ...prev]);
      return newCustomer;
    } catch (error) {
      console.error("Error adding customer:", error);
      throw error;
    }
  }, [isDemoMode, customers]);

  const updateCustomer = useCallback(async (customerId: string, updateData: Partial<CustomerFormData>) => {
    const existing = customers.find(c => c.id === customerId);
    const nextState = updateData.state ?? existing?.state ?? '';
    const nextDistrict = updateData.district ?? existing?.district ?? '';
    const nextType = updateData.monopolyStatus ?? existing?.monopolyStatus ?? 'Non-Monopoly';

    const conflict = findMonopolyDistrictConflict({
      customers,
      targetState: nextState,
      targetDistrict: nextDistrict,
      targetType: nextType,
      excludeCustomerId: customerId,
    });
    if (conflict) {
      throw new Error(
        `Monopoly conflict: ${conflict.conflictCustomer.firmName || conflict.conflictCustomer.name} already holds Monopoly rights in ${conflict.district}, ${conflict.state}. Choose Non-Monopoly instead.`,
      );
    }

    if (isDemoMode) {
      let updated: Customer | undefined;
      setCustomers(prev => prev.map(c => {
        if (c.id !== customerId) return c;
        updated = {
          ...c,
          ...updateData,
          name: updateData.firmName ?? c.name,
          lastUpdated: new Date().toISOString(),
        };
        return updated;
      }));
      if (!updated) throw new Error('Customer not found');
      return updated;
    }
    try {
      const updatedCustomer = await api.updateCustomer(customerId, updateData);
      setCustomers(prev => prev.map(c => c.id === customerId ? { ...updatedCustomer, territories: c.territories } : c));
      return updatedCustomer;
    } catch (error) {
      console.error("Error updating customer:", error);
      throw error;
    }
  }, [isDemoMode, customers]);

  const assignTerritoryToCustomer = useCallback(async (
    customerId: string,
    territory: Omit<CustomerTerritory, 'id' | 'customerId' | 'createdAt' | 'updatedAt'>,
  ) => {
    const conflict = findMonopolyDistrictConflict({
      customers,
      targetState: territory.state,
      targetDistrict: territory.district,
      targetType: territory.monopolyStatus,
      excludeCustomerId: customerId,
    });
    if (conflict) {
      throw new Error(
        `Monopoly conflict: ${conflict.conflictCustomer.firmName || conflict.conflictCustomer.name} already holds Monopoly rights in ${conflict.district}, ${conflict.state}. Assign Non-Monopoly instead.`,
      );
    }

    if (isDemoMode || customerId.startsWith('demo-')) {
      const created: CustomerTerritory = {
        id: `demo-terr-${Date.now()}`,
        customerId,
        ...territory,
        createdAt: new Date().toISOString(),
      };
      setCustomers(prev => prev.map(c => {
        if (c.id !== customerId) return c;
        const existingTerrs = c.territories || [{
          id: `demo-primary-${c.id}`,
          customerId: c.id,
          state: c.state,
          district: c.district,
          monopolyStatus: c.monopolyStatus,
        }];
        const isFirstVacantAssign = !c.district || /^unknown$/i.test(c.district);
        return {
          ...c,
          state: isFirstVacantAssign ? territory.state : c.state,
          district: isFirstVacantAssign ? territory.district : c.district,
          monopolyStatus: isFirstVacantAssign ? territory.monopolyStatus : c.monopolyStatus,
          territories: [...existingTerrs, created],
          lastUpdated: new Date().toISOString(),
        };
      }));
      return created;
    }

    const created = await api.addTerritory(customerId, territory);
    setCustomers(prev => prev.map(c => {
      if (c.id !== customerId) return c;
      const nextTerrs = [...(c.territories || []), created];
      return { ...c, territories: nextTerrs };
    }));
    return created;
  }, [isDemoMode, customers]);

  const deleteCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) {
      setCustomers(prev => prev.filter(c => c.id !== customerId));
      setTasks(prev => prev.filter(t => t.customerId !== customerId));
      setRemarks(prev => prev.filter(r => r.customerId !== customerId));
      setSales(prev => prev.filter(s => s.customerId !== customerId));
      setInvoices(prev => prev.filter(i => i.customerId !== customerId));
      setAllPayments(prev => prev.filter(p => p.customerId !== customerId));
      return;
    }
    try {
      await api.deleteCustomer(customerId);
      setCustomers(prev => prev.filter(c => c.id !== customerId));
      setTasks(prev => prev.filter(t => t.customerId !== customerId));
      setRemarks(prev => prev.filter(r => r.customerId !== customerId));
      setSales(prev => prev.filter(s => s.customerId !== customerId));
      setInvoices(prev => prev.filter(i => i.customerId !== customerId));
      setAllPayments(prev => prev.filter(p => p.customerId !== customerId));
    } catch (error) {
      console.error("Error deleting customer:", error);
      throw error;
    }
  }, [isDemoMode]);

  const deleteAllCustomers = useCallback(async () => {
    if (isDemoMode) {
      setCustomers([]);
      setTasks([]);
      setRemarks([]);
      setSales([]);
      setInvoices([]);
      setAllPayments([]);
      return;
    }
    try {
      await api.deleteAllCustomers();
      setCustomers([]);
      setTasks([]);
      setRemarks([]);
      setSales([]);
      setInvoices([]);
      setAllPayments([]);
    } catch (error) {
      console.error("Error deleting all customers:", error);
      throw error;
    }
  }, [isDemoMode]);

  const bulkAddCustomers = useCallback(
    async (
      newCustomersData: Omit<Customer, 'id' | 'avatar' | 'lastUpdated'>[],
      fySalesByRow?: Array<Array<{ amount: number; date: string }>>,
      onSalesWarning?: (msg: string) => void,
    ) => {
      if (isDemoMode) {
        const baseTs = Date.now();
        const added: Customer[] = newCustomersData.map((c, idx) => ({
          ...c,
          id: `demo-bulk-c-${baseTs}-${idx}`,
          avatar: '',
          lastUpdated: new Date().toISOString(),
        }));
        setCustomers(prev => [...added, ...prev]);

        if (fySalesByRow && fySalesByRow.length > 0) {
          const demoSales: Sale[] = [];
          added.forEach((cust, idx) => {
            const rowSales = fySalesByRow[idx] || [];
            rowSales.forEach((entry, sIdx) => {
              if (entry.amount > 0) {
                demoSales.push({
                  id: `demo-bulk-s-${baseTs}-${idx}-${sIdx}`,
                  customerId: cust.id,
                  amount: entry.amount,
                  date: entry.date,
                });
              }
            });
          });
          if (demoSales.length > 0) {
            setSales(prev =>
              [...demoSales, ...prev].sort(
                (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
              ),
            );
          }
        }
        return added;
      }
      try {
        const addedCustomers = await api.bulkAddCustomers(newCustomersData);
        setCustomers(prev => [...addedCustomers, ...prev]);

        if (fySalesByRow && fySalesByRow.length > 0 && addedCustomers.length > 0) {
          const salesEntries: Array<{ customerId: string; amount: number; date: string }> = [];
          addedCustomers.forEach((cust, idx) => {
            const rowSales = fySalesByRow[idx] || [];
            rowSales.forEach((entry) => {
              if (entry.amount > 0) {
                salesEntries.push({
                  customerId: cust.id,
                  amount: entry.amount,
                  date: entry.date,
                });
              }
            });
          });

          if (salesEntries.length > 0) {
            const { sales: insertedSales, warning } = await api.bulkInsertHistoricalSales(
              salesEntries,
            );
            if (insertedSales.length > 0) {
              setSales(prev =>
                [...insertedSales, ...prev].sort(
                  (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
                ),
              );
            }
            if (warning && onSalesWarning) {
              onSalesWarning(warning);
            }
          }
        }

        return addedCustomers;
      } catch (error) {
        console.error("Error bulk adding customers:", error);
        throw error;
      }
    },
    [isDemoMode],
  );

  const addProduct = useCallback(async (formData: ProductFormData) => {
    if (isDemoMode) {
      const newProduct: Product = {
        ...formData,
        id: `demo-p-${Date.now()}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setProducts(prev => [newProduct, ...prev]);
      return newProduct;
    }
    try {
      const newProduct = await api.addProduct(formData);
      setProducts(prev => [newProduct, ...prev]);
      return newProduct;
    } catch (error) {
      console.error("Error adding product:", error);
      throw error;
    }
  }, [isDemoMode]);

  const updateProduct = useCallback(async (productId: string, updateData: Partial<ProductFormData>) => {
    if (isDemoMode) {
      let updated: Product | undefined;
      setProducts(prev => prev.map(p => {
        if (p.id !== productId) return p;
        updated = { ...p, ...updateData, updatedAt: new Date().toISOString() };
        return updated;
      }));
      if (!updated) throw new Error('Product not found');
      return updated;
    }
    try {
      const updatedProduct = await api.updateProduct(productId, updateData);
      setProducts(prev => prev.map(p => p.id === productId ? updatedProduct : p));
      return updatedProduct;
    } catch (error) {
      console.error("Error updating product:", error);
      throw error;
    }
  }, [isDemoMode]);

  const deleteProduct = useCallback(async (productId: string) => {
    if (isDemoMode) {
      setProducts(prev => prev.filter(p => p.id !== productId));
      return;
    }
    try {
      await api.deleteProduct(productId);
      setProducts(prev => prev.filter(p => p.id !== productId));
    } catch (error) {
      console.error("Error deleting product:", error);
      throw error;
    }
  }, [isDemoMode]);

  const bulkAddProducts = useCallback(async (productsData: ProductFormData[]) => {
    if (isDemoMode) {
      const added: Product[] = productsData.map((p, idx) => ({
        ...p,
        id: `demo-bulk-p-${Date.now()}-${idx}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      setProducts(prev => [...added, ...prev]);
      return added;
    }
    try {
      const addedProducts = await api.bulkAddProducts(productsData);
      setProducts(prev => [...addedProducts, ...prev]);
      return addedProducts;
    } catch (error) {
      console.error("Error bulk adding products:", error);
      throw error;
    }
  }, [isDemoMode]);

  const bulkUpsertProductSheet = useCallback(async (
    rows: api.ProductSheetImportRow[],
    options?: { mode?: 'upsert' | 'insert_only'; includeCost?: boolean },
  ) => {
    if (isDemoMode) {
      const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const updatedList: Product[] = [];
      const insertedList: Product[] = [];
      setProducts((prev) => {
        const next = [...prev];
        for (const r of rows) {
          const idx = options?.mode !== 'insert_only'
            ? next.findIndex((p) => norm(p.brandName) === norm(r.brandName))
            : -1;
          if (idx >= 0) {
            const cur = next[idx];
            const upd: Product = {
              ...cur,
              mrp: r.mrp && r.mrp > 0 ? r.mrp : cur.mrp,
              sellingRate: r.sellingRate && r.sellingRate > 0 ? r.sellingRate : cur.sellingRate,
              purchaseRate: r.sellingRate && r.sellingRate > 0 ? r.sellingRate : cur.purchaseRate,
              purchaseCost:
                options?.includeCost && r.purchaseCost && r.purchaseCost > 0
                  ? r.purchaseCost
                  : cur.purchaseCost,
              composition: r.composition?.trim() || cur.composition,
              packing: r.packing?.trim() || cur.packing,
              schemeText: r.schemeText?.trim() || cur.schemeText,
              hsnCode: r.hsnCode?.trim() || cur.hsnCode,
              gstPercentage: r.gstPercentage ?? cur.gstPercentage,
              updatedAt: new Date().toISOString(),
            };
            next[idx] = upd;
            updatedList.push(upd);
          } else {
            const np: Product = {
              id: `demo-sheet-${Date.now()}-${insertedList.length}`,
              brandName: r.brandName,
              composition: r.composition?.trim() || r.brandName,
              mrp: r.mrp || 0,
              purchaseRate: r.sellingRate || 0,
              sellingRate: r.sellingRate || 0,
              purchaseCost: options?.includeCost ? r.purchaseCost : undefined,
              schemeText: r.schemeText,
              stockQty: r.stockQty,
              packing: r.packing?.trim() || '10x10',
              segment: r.segment?.trim() || 'General',
              hsnCode: r.hsnCode?.trim() || '30049099',
              gstPercentage: r.gstPercentage ?? 5,
              status: 'Active',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            next.unshift(np);
            insertedList.push(np);
          }
        }
        return next;
      });
      return { updated: updatedList, inserted: insertedList };
    }

    const res = await api.bulkUpsertProductSheet(rows, products, options);
    const updatedMap = new Map(res.updated.map((u) => [u.id, u]));
    setProducts((prev) => [
      ...res.inserted,
      ...prev.map((p) => updatedMap.get(p.id) || p),
    ]);
    return res;
  }, [isDemoMode, products]);

  const addSale = useCallback(async (customerId: string, amount: number, date: string): Promise<Sale> => {
    if (isDemoMode) {
      const newSale: Sale = { id: `demo-s-${Date.now()}`, customerId, amount, date };
      setSales(prev => [newSale, ...prev].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      setCustomers(prev => prev.map(c => c.id === customerId ? {
        ...c,
        salesThisMonth: (c.salesThisMonth || 0) + amount,
        daysSinceLastOrder: 0,
        lastUpdated: new Date().toISOString(),
      } : c));
      return newSale;
    }
    try {
      const newSale = await api.addSale(customerId, amount, date);
      // Refetch customer to get updated sales figures
      const updatedCustomer = await api.fetchCustomerById(customerId);
      if (updatedCustomer) {
        setCustomers(prev => prev.map(c => c.id === customerId ? updatedCustomer : c));
      }
      // Also update sales list
      setSales(prev => [newSale, ...prev].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      return newSale;
    } catch (error) {
      console.error("Error adding sale:", error);
      throw error;
    }
  }, [isDemoMode])

  const addRemark = useCallback(async (customerId: string, remarkText: string): Promise<Remark> => {
    if (isDemoMode) {
      const newRemark: Remark = {
        id: `demo-r-${Date.now()}`,
        customerId,
        remark: remarkText,
        timestamp: new Date().toISOString(),
        user: 'Demo Mode',
        sentiment: 'Neutral',
      };
      setRemarks(prev => [newRemark, ...prev]);
      return newRemark;
    }
    try {
      const newRemark = await api.addRemark(customerId, remarkText);
      setRemarks(prev => [newRemark, ...prev].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
      return newRemark;
    } catch (error) {
      console.error("Error adding remark:", error);
      throw error;
    }
  }, [isDemoMode])

  const refreshCustomerRemarks = useCallback(async (customerId: string) => {
    try {
      const custRemarks = await api.fetchRemarksForCustomer(customerId);
      setRemarks(prev => {
        const others = prev.filter(r => r.customerId !== customerId);
        return [...custRemarks, ...others].sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
      });
    } catch (err) {
      console.warn("Failed to refresh remarks:", err);
    }
  }, []);

  const sendTemplateMessage = useCallback(async (params: {
    customerId: string;
    template?: MessageTemplate | null;
    channel: 'WhatsApp' | 'Email';
    recipient?: string | null;
    renderedSubject?: string | null;
    renderedBody: string;
    outcomeTag?: string;
    executedBy?: string | null;
  }) => {
    const outcome = (params.outcomeTag || 'Sent') as 'Connected' | 'NoAnswer' | 'QuoteSent' | 'Sent';
    if (isDemoMode) {
      await addRemark(
        params.customerId,
        formatActivityRemark({
          channel: params.channel,
          outcome,
          execName: params.executedBy,
          body: params.renderedBody,
        }),
      );
      return { source: 'demo' as const };
    }
    try {
      await api.dispatchTemplateMessage({
        customerId: params.customerId,
        templateId: params.template?.id ?? null,
        templateSlug: params.template?.slug ?? null,
        channel: params.channel,
        recipient: params.recipient,
        renderedSubject: params.renderedSubject,
        renderedBody: params.renderedBody,
        outcomeTag: outcome,
        executedBy: params.executedBy,
      });
      await refreshCustomerRemarks(params.customerId);
      return { source: 'supabase-trigger' as const };
    } catch (err) {
      // Fallback if message_dispatch_logs table isn't migrated yet
      console.warn('dispatchTemplateMessage fallback to remarks:', err);
      await addRemark(
        params.customerId,
        formatActivityRemark({
          channel: params.channel,
          outcome,
          execName: params.executedBy,
          body: params.renderedBody,
        }),
      );
      return { source: 'remark-fallback' as const };
    }
  }, [isDemoMode, addRemark, refreshCustomerRemarks]);

  const saveQuote = useCallback(async (input: {
    customerId: string;
    createdByExec?: string | null;
    status?: QuoteStatus;
    notes?: string | null;
    items: QuoteItem[];
  }): Promise<Quote> => {
    const subtotalAmount = input.items.reduce((s, i) => s + i.quantity * i.ptrRate, 0);
    const gstAmount = input.items.reduce((s, i) => s + i.gstAmount, 0);
    const totalAmount = Math.round((subtotalAmount + gstAmount) * 100) / 100;

    if (isDemoMode) {
      const localQuote: Quote = {
        id: `demo-qt-${Date.now()}`,
        quoteNo: `QT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
        customerId: input.customerId,
        createdByExec: input.createdByExec ?? null,
        status: input.status || 'Draft',
        subtotalAmount: Math.round(subtotalAmount * 100) / 100,
        gstAmount: Math.round(gstAmount * 100) / 100,
        totalAmount,
        notes: input.notes ?? null,
        createdAt: new Date().toISOString(),
        items: input.items,
      };
      setQuotes(prev => [localQuote, ...prev]);
      return localQuote;
    }

    const created = await api.createQuote(input);
    setQuotes(prev => [created, ...prev]);
    return created;
  }, [isDemoMode]);

  const updateQuoteStatus = useCallback(async (quoteId: string, status: QuoteStatus, approvedBy?: string | null) => {
    if (isDemoMode) {
      setQuotes(prev =>
        prev.map(q =>
          q.id === quoteId
            ? {
                ...q,
                status,
                approvedBy: status === 'Approved' ? (approvedBy ?? 'Admin') : q.approvedBy,
                approvedAt: status === 'Approved' ? new Date().toISOString() : q.approvedAt,
              }
            : q,
        ),
      );
      return;
    }
    const updated = await api.updateQuoteStatus(quoteId, status, approvedBy);
    setQuotes(prev => prev.map(q => (q.id === quoteId ? updated : q)));
  }, [isDemoMode]);

  const parseRemarkAndExtract = useCallback(async (params: {
    customerId: string;
    customerName: string;
    remarkId?: string | null;
    remarkText: string;
    execName?: string | null;
    skipTaskIfAlreadyScheduled?: boolean;
    assignedToUserId?: string | null;
    assignedToName?: string | null;
  }): Promise<{ createdTask: Task | null; createdCommitment: PaymentCommitment | null; source: 'edge' | 'fallback' }> => {
    if (!isDemoMode) {
      try {
        const res = await api.invokeAiRemarkParser({
          customerId: params.customerId,
          customerName: params.customerName,
          remarkId: params.remarkId,
          remarkText: params.remarkText,
          execName: params.execName,
          skipTaskIfAlreadyScheduled: params.skipTaskIfAlreadyScheduled,
          assignedToUserId: params.assignedToUserId,
          assignedToName: params.assignedToName,
        });
        let createdTask: Task | null = null;
        let createdCommitment: PaymentCommitment | null = null;
        if (res?.createdTask) {
          createdTask = {
            id: res.createdTask.id,
            customerId: res.createdTask.customer_id,
            customerName: res.createdTask.customer_name,
            task: res.createdTask.task,
            dueDate: res.createdTask.due_date,
            completed: Boolean(res.createdTask.completed),
          };
          setTasks(prev => [...prev, createdTask!].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
        }
        if (res?.createdCommitment) {
          createdCommitment = {
            id: res.createdCommitment.id,
            customerId: res.createdCommitment.customer_id,
            remarkId: res.createdCommitment.remark_id ?? null,
            promisedAmount: res.createdCommitment.promised_amount !== null ? Number(res.createdCommitment.promised_amount) : null,
            promisedDate: res.createdCommitment.promised_date,
            paymentMode: res.createdCommitment.payment_mode ?? null,
            status: res.createdCommitment.status || 'Promised',
            extractedBy: res.createdCommitment.extracted_by || 'ai',
            confidenceNote: res.createdCommitment.confidence_note ?? null,
            createdByExec: res.createdCommitment.created_by_exec ?? null,
            createdAt: res.createdCommitment.created_at,
          };
          setPaymentCommitments(prev => [createdCommitment!, ...prev]);
        }
        return { createdTask, createdCommitment, source: 'edge' };
      } catch (edgeErr) {
        console.warn('Edge Function ai-remark-parser unavailable, using fallback extraction:', edgeErr);
      }
    }

    const extracted = extractRemarkIntentLocally(params.remarkText, params.customerName);
    let createdTask: Task | null = null;
    let createdCommitment: PaymentCommitment | null = null;

    if (!params.skipTaskIfAlreadyScheduled && extracted.followUpTask.shouldCreate) {
      if (isDemoMode) {
        createdTask = {
          id: `demo-t-${Date.now()}`,
          customerId: params.customerId,
          customerName: params.customerName,
          task: extracted.followUpTask.title,
          dueDate: extracted.followUpTask.dueDateIso,
          completed: false,
        };
        setTasks(prev => [...prev, createdTask!].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
      } else {
        try {
          createdTask = await api.addTask({
            customerId: params.customerId,
            customerName: params.customerName,
            task: extracted.followUpTask.title,
            dueDate: extracted.followUpTask.dueDateIso,
          });
          setTasks(prev => [...prev, createdTask!].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
        } catch {
          // Ignore task insert error in fallback
        }
      }
    }

    if (extracted.paymentCommitment.hasCommitment) {
      if (isDemoMode) {
        createdCommitment = {
          id: `demo-pc-${Date.now()}`,
          customerId: params.customerId,
          remarkId: params.remarkId ?? null,
          promisedAmount: extracted.paymentCommitment.promisedAmount,
          promisedDate: extracted.paymentCommitment.promisedDate,
          paymentMode: extracted.paymentCommitment.paymentMode,
          status: 'Promised',
          extractedBy: 'ai',
          confidenceNote: extracted.paymentCommitment.confidenceNote,
          createdByExec: params.execName ?? 'Demo Exec',
          createdAt: new Date().toISOString(),
        };
        setPaymentCommitments(prev => [createdCommitment!, ...prev]);
      } else {
        try {
          createdCommitment = await api.createPaymentCommitment({
            customerId: params.customerId,
            remarkId: params.remarkId,
            promisedAmount: extracted.paymentCommitment.promisedAmount,
            promisedDate: extracted.paymentCommitment.promisedDate,
            paymentMode: extracted.paymentCommitment.paymentMode,
            extractedBy: 'ai',
            confidenceNote: extracted.paymentCommitment.confidenceNote,
            createdByExec: params.execName,
          });
          setPaymentCommitments(prev => [createdCommitment!, ...prev]);
        } catch {
          // Ignore if payment_commitments table not migrated yet
        }
      }
    }

    return { createdTask, createdCommitment, source: 'fallback' };
  }, [isDemoMode]);

  const addPayment = useCallback(async (customerId: string, amount: number, date: string): Promise<Customer> => {
    if (isDemoMode) {
      let updated: Customer | undefined;
      setCustomers(prev => prev.map(c => {
        if (c.id !== customerId) return c;
        updated = {
          ...c,
          outstandingBalance: Math.max(0, (c.outstandingBalance || 0) - amount),
          lastUpdated: new Date().toISOString(),
        };
        return updated;
      }));
      setAllPayments(prev => [
        { id: `demo-pay-${Date.now()}`, customerId, amount, date, paymentMode: 'NEFT', createdAt: new Date().toISOString() },
        ...prev,
      ]);
      setRemarks(prev => [
        { id: `demo-r-${Date.now()}`, customerId, remark: `Payment of ₹${amount.toLocaleString('en-IN')} recorded.`, timestamp: new Date().toISOString(), user: 'Demo Mode', sentiment: 'Positive' },
        ...prev,
      ]);
      if (!updated) throw new Error('Customer not found');
      return updated;
    }
    try {
      const updatedCustomer = await api.addPayment(customerId, amount, date);
      setCustomers(prev => prev.map(c => c.id === customerId ? updatedCustomer : c));
      setAllPayments(prev =>
        [
          {
            id: `temp-${Date.now()}`,
            customerId,
            amount,
            date,
            paymentMode: 'Cash',
            createdAt: new Date().toISOString()
          },
          ...prev
        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      );
      await refreshCustomerRemarks(customerId);
      return updatedCustomer;
    } catch (error) {
      console.error("Error adding payment:", error);
      throw error;
    }
  }, [isDemoMode, refreshCustomerRemarks]);

  const addBill = useCallback(async (customerId: string, amount: number): Promise<Customer> => {
    if (isDemoMode) {
      let updated: Customer | undefined;
      setCustomers(prev => prev.map(c => {
        if (c.id !== customerId) return c;
        updated = {
          ...c,
          salesThisMonth: (c.salesThisMonth || 0) + amount,
          outstandingBalance: (c.outstandingBalance || 0) + amount,
          daysSinceLastOrder: 0,
          lastUpdated: new Date().toISOString(),
        };
        return updated;
      }));
      setRemarks(prev => [
        { id: `demo-r-${Date.now()}`, customerId, remark: `Bill of ₹${amount.toLocaleString('en-IN')} added.`, timestamp: new Date().toISOString(), user: 'Demo Mode', sentiment: 'Neutral' },
        ...prev,
      ]);
      if (!updated) throw new Error('Customer not found');
      return updated;
    }
    try {
      const updatedCustomer = await api.addBill(customerId, amount);
      setCustomers(prev => prev.map(c => c.id === customerId ? updatedCustomer : c));
      await refreshCustomerRemarks(customerId);
      return updatedCustomer;
    } catch (error) {
      console.error("Error adding bill:", error);
      throw error;
    }
  }, [isDemoMode, refreshCustomerRemarks]);

  const addTask = useCallback(async (taskData: Omit<Task, 'id' | 'completed'>) => {
    if (isDemoMode) {
      const newTask: Task = { ...taskData, id: `demo-t-${Date.now()}`, completed: false };
      setTasks(prev => [newTask, ...prev].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
      return newTask;
    }
    try {
      const newTask = await api.addTask(taskData);
      setTasks(prev => [newTask, ...prev].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
      return newTask;
    } catch (error) {
      console.error("Error adding task:", error);
      throw error;
    }
  }, [isDemoMode]);

  const toggleTaskComplete = useCallback(async (taskId: string) => {
    if (isDemoMode) {
      let updated: Task | undefined;
      setTasks(prev => prev.map(t => {
        if (t.id !== taskId) return t;
        updated = { ...t, completed: !t.completed };
        return updated;
      }));
      return updated;
    }
    try {
      const updatedTask = await api.toggleTaskComplete(taskId);
      if (updatedTask) {
        setTasks(prev => prev.map(t => t.id === taskId ? updatedTask : t));
      }
      return updatedTask;
    } catch (error) {
      console.error("Error toggling task complete:", error);
      throw error;
    }
  }, [isDemoMode]);

  const addInvoice = useCallback(async (invoice: any) => {
    if (invoice?.invoiceNo && invoice?.customerId) {
      const dup = isDuplicateInvoiceNo(invoices, invoice.customerId, invoice.invoiceNo);
      if (dup) {
        throw new Error(`Duplicate Invoice # "${invoice.invoiceNo}" already exists for this partner (${dup.invoiceNo}).`);
      }
    }

    const persistMeta = (inv: any) => {
      if (!inv?.invoiceNo || !inv?.customerId) return;
      saveInvoiceMeta({
        customerId: inv.customerId,
        invoiceNo: inv.invoiceNo,
        taxableAmount: inv.taxableAmount,
        gstAmount: inv.gstAmount,
        creditDays: inv.creditDays,
        dueDate: inv.dueDate,
        division: inv.division,
        transportLr: inv.transportLr,
        sourceTag: inv.sourceTag || 'Manual CRM Entry',
      });
    };

    if (isDemoMode) {
      const newInvoice = { ...invoice, id: `demo-inv-${Date.now()}`, createdAt: new Date().toISOString() };
      persistMeta(newInvoice);
      setInvoices(prev => [newInvoice, ...prev]);
      const amt = Number(invoice.totalAmount) || 0;
      setCustomers(prev => prev.map(c => c.id === invoice.customerId ? {
        ...c,
        salesThisMonth: (c.salesThisMonth || 0) + amt,
        outstandingBalance: (c.outstandingBalance || 0) + amt,
        daysSinceLastOrder: 0,
        lastUpdated: new Date().toISOString(),
      } : c));
      return newInvoice;
    }
    try {
      const newInvoice = await api.addInvoiceRecord(invoice);
      persistMeta(newInvoice);
      setInvoices(prev => [newInvoice, ...prev]);

      // Refetch customer to reflect new balance
      const updatedCustomer = await api.fetchCustomerById(invoice.customerId);
      if (updatedCustomer) {
        setCustomers(prev => prev.map(c => c.id === invoice.customerId ? { ...updatedCustomer, territories: c.territories } : c));
      }
      await refreshCustomerRemarks(invoice.customerId);

      return newInvoice;
    } catch (error) {
      console.error("Error adding invoice:", error);
      throw error;
    }
  }, [isDemoMode, invoices, refreshCustomerRemarks]);

  const addPaymentRecord = useCallback(async (payment: any) => {
    if (isDemoMode) {
      const newPayment = { ...payment, id: `demo-pay-${Date.now()}`, createdAt: new Date().toISOString() };
      setAllPayments(prev => [newPayment, ...prev].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      const amt = Number(payment.amount) || 0;
      setCustomers(prev => prev.map(c => c.id === payment.customerId ? {
        ...c,
        outstandingBalance: Math.max(0, (c.outstandingBalance || 0) - amt),
        lastUpdated: new Date().toISOString(),
      } : c));
      return newPayment;
    }
    try {
      const newPayment = await api.addPaymentRecord(payment);
      setAllPayments(prev =>
        [newPayment, ...prev].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      );

      // Refetch customer to reflect new balance
      const updatedCustomer = await api.fetchCustomerById(payment.customerId);
      if (updatedCustomer) {
        setCustomers(prev => prev.map(c => c.id === payment.customerId ? updatedCustomer : c));
      }
      await refreshCustomerRemarks(payment.customerId);

      return newPayment;
    } catch (error) {
      console.error("Error adding payment:", error);
      throw error;
    }
  }, [isDemoMode, refreshCustomerRemarks]);

  // --- PHASE 3A: FINANCIAL DOCUMENTS, BILTY & MARG RECONCILIATION ---

  const addFinancialInvoice = useCallback(async (payload: {
    customerId: string;
    invoiceNo: string;
    date: string;
    totalAmount: number;
    taxableAmount?: number;
    gstAmount?: number;
    division?: string;
    creditDays?: number;
    dueDate?: string;
    gstInvoiceFileUrl?: string;
    sourceTag?: Invoice['sourceTag'];
    lineItems: Omit<InvoiceLineItem, 'id' | 'invoiceId' | 'customerId' | 'createdAt'>[];
  }) => {
    const legacyItems = payload.lineItems.map((li) => ({
      productName: li.brandName,
      pack: '',
      quantity: li.qty,
      rate: li.rate,
      amount: li.lineTotal,
    }));

    const created = await addInvoice({
      customerId: payload.customerId,
      invoiceNo: payload.invoiceNo,
      date: payload.date,
      totalAmount: payload.totalAmount,
      taxableAmount: payload.taxableAmount,
      gstAmount: payload.gstAmount,
      division: payload.division,
      creditDays: payload.creditDays,
      dueDate: payload.dueDate,
      pdfUrl: payload.gstInvoiceFileUrl,
      gstInvoiceFileUrl: payload.gstInvoiceFileUrl,
      sourceTag: payload.sourceTag || 'PDF Scan',
      reconciliationSource: 'CRM',
      isDemo: isDemoMode,
      items: legacyItems,
      lineItems: payload.lineItems.map((li) => ({ ...li, customerId: payload.customerId, isDemo: isDemoMode })),
    });

    const formattedSaleRemark = formatActivityRemark({
      channel: 'Call',
      outcome: 'OrderTaken',
      execName: user?.email?.split('@')[0] || 'Accounts',
      body: `SALE · GST Invoice ${payload.invoiceNo} uploaded for ₹${Math.round(payload.totalAmount).toLocaleString('en-IN')}${payload.lineItems.length ? ` (${payload.lineItems.length} line items)` : ''}`,
    });

    if (isDemoMode) {
      setRemarks((prev) => [
        {
          id: `demo-rem-sale-${Date.now()}`,
          customerId: payload.customerId,
          remark: formattedSaleRemark,
          timestamp: new Date().toISOString(),
          user: user?.email?.split('@')[0] || 'Accounts',
          sentiment: 'Positive',
        },
        ...prev,
      ]);
      return created;
    }

    try {
      if (payload.gstInvoiceFileUrl) {
        await api.patchInvoicePhase3aFields(created.id, {
          gstInvoiceFileUrl: payload.gstInvoiceFileUrl,
          reconciliationSource: 'CRM',
        });
      }
      if (payload.lineItems.length > 0) {
        await api.insertInvoiceLineItems(
          created.id,
          payload.customerId,
          payload.lineItems.map((li) => ({ ...li, isDemo: false })),
        );
      }
      await api.addRemark(payload.customerId, formattedSaleRemark);
      await refreshCustomerRemarks(payload.customerId);
    } catch (err) {
      console.warn('Phase 3A invoice extension warning:', err);
    }
    return created;
  }, [addInvoice, isDemoMode, user, refreshCustomerRemarks]);

  const addFinancialPayment = useCallback(async (payload: {
    customerId: string;
    amount: number;
    date: string;
    paymentMode: string;
    utrReference?: string;
    bankName?: string;
    proofFileUrl?: string;
    sourceMessageText?: string;
  }) => {
    const created = await addPaymentRecord({
      customerId: payload.customerId,
      amount: payload.amount,
      date: payload.date,
      paymentMode: payload.paymentMode,
      referenceNo: payload.utrReference || undefined,
      utrReference: payload.utrReference || undefined,
      bankName: payload.bankName || undefined,
      proofFileUrl: payload.proofFileUrl || undefined,
      sourceMessageText: payload.sourceMessageText || undefined,
      reconciliationSource: 'CRM',
      isDemo: isDemoMode,
    });

    const formattedPayRemark = formatActivityRemark({
      channel: payload.sourceMessageText ? 'WhatsApp' : 'Call',
      outcome: 'Connected',
      execName: user?.email?.split('@')[0] || 'Accounts',
      body: `PAYMENT · Received ₹${Math.round(payload.amount).toLocaleString('en-IN')} via ${payload.paymentMode}${payload.utrReference ? ` · UTR ${payload.utrReference}` : ''}`,
    });

    if (isDemoMode) {
      setRemarks((prev) => [
        {
          id: `demo-rem-pay-${Date.now()}`,
          customerId: payload.customerId,
          remark: formattedPayRemark,
          timestamp: new Date().toISOString(),
          user: user?.email?.split('@')[0] || 'Accounts',
          sentiment: 'Positive',
        },
        ...prev,
      ]);
      return created;
    }

    try {
      await api.patchPaymentPhase3aFields(created.id, {
        proofFileUrl: payload.proofFileUrl || null,
        sourceMessageText: payload.sourceMessageText || null,
        utrReference: payload.utrReference || null,
        bankName: payload.bankName || null,
        reconciliationSource: 'CRM',
      });
      await api.addRemark(payload.customerId, formattedPayRemark);
      await refreshCustomerRemarks(payload.customerId);
    } catch (err) {
      console.warn('Phase 3A payment extension warning:', err);
    }
    return created;
  }, [addPaymentRecord, isDemoMode, user, refreshCustomerRemarks]);

  const attachBiltyToInvoice = useCallback(async (payload: {
    invoiceId: string;
    customerId: string;
    invoiceNo: string;
    biltyFileUrl?: string;
    lrNumber: string;
    transporterName: string;
    dispatchDate: string;
    casesCount: number;
  }) => {
    setInvoices((prev) =>
      prev.map((inv) =>
        inv.id === payload.invoiceId
          ? {
              ...inv,
              biltyFileUrl: payload.biltyFileUrl || inv.biltyFileUrl,
              biltyLrNumber: payload.lrNumber,
              transportLr: payload.lrNumber,
              transporterName: payload.transporterName,
              dispatchDate: payload.dispatchDate,
              casesCount: payload.casesCount,
            }
          : inv,
      ),
    );

    const biltyRemark = formatActivityRemark({
      channel: 'Call',
      outcome: 'OrderTaken',
      execName: user?.email?.split('@')[0] || 'Dispatch',
      body: `BILTY DISPATCHED · Invoice ${payload.invoiceNo} · LR ${payload.lrNumber} via ${payload.transporterName || 'Transporter'} (${payload.casesCount || 0} cases)${payload.dispatchDate ? ` on ${payload.dispatchDate}` : ''}`,
    });

    if (isDemoMode) {
      setRemarks((prev) => [
        {
          id: `demo-rem-bilty-${Date.now()}`,
          customerId: payload.customerId,
          remark: biltyRemark,
          timestamp: new Date().toISOString(),
          user: user?.email?.split('@')[0] || 'Dispatch',
          sentiment: 'Positive',
        },
        ...prev,
      ]);
      return;
    }

    await api.patchInvoicePhase3aFields(payload.invoiceId, {
      biltyFileUrl: payload.biltyFileUrl || null,
      biltyLrNumber: payload.lrNumber,
      transportLr: payload.lrNumber,
      transporterName: payload.transporterName,
      dispatchDate: payload.dispatchDate,
      casesCount: payload.casesCount,
    });
    await api.addRemark(payload.customerId, biltyRemark);
    await refreshCustomerRemarks(payload.customerId);
  }, [isDemoMode, user, refreshCustomerRemarks]);

  const commitMargReconciliation = useCallback(async (params: {
    customer: Customer;
    fileName: string;
    diff: MargDiffSummary;
  }): Promise<MargLedgerReconciliation> => {
    const { customer, fileName, diff } = params;
    const actorEmail = user?.email || 'accounts@madrosc.in';
    const actorName = actorEmail.split('@')[0];

    let correctedCount = 0;
    let importedCount = 0;
    let supersededCount = 0;
    const matchedCount = diff.matchedCount;

    const updatedInvoices = [...invoices];
    const updatedPayments = [...allPayments];

    for (const row of diff.diffRows) {
      if (row.status === 'matched') {
        if (row.crmInvoice) {
          const wasProvisional = Boolean(row.crmInvoice.isProvisionalCrmSale);
          const idx = updatedInvoices.findIndex((i) => i.id === row.crmInvoice!.id);
          if (idx >= 0) {
            updatedInvoices[idx] = {
              ...updatedInvoices[idx],
              ...(wasProvisional
                ? {
                    invoiceNo: row.voucherNo || updatedInvoices[idx].invoiceNo,
                    isProvisionalCrmSale: false,
                    sourceTag: 'Marg ERP Import' as const,
                  }
                : {}),
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            };
          }
          if (!isDemoMode) {
            await api.patchInvoicePhase3aFields(row.crmInvoice.id, {
              ...(wasProvisional
                ? {
                    invoiceNo: row.voucherNo || row.crmInvoice.invoiceNo,
                    isProvisionalCrmSale: false,
                    sourceTag: 'Marg ERP Import',
                  }
                : {}),
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            });
          }
        } else if (row.crmPayment) {
          const idx = updatedPayments.findIndex((p) => p.id === row.crmPayment!.id);
          if (idx >= 0) {
            updatedPayments[idx] = { ...updatedPayments[idx], reconciliationSource: 'MARG_RECONCILED', margVoucherRef: row.voucherNo };
          }
          if (!isDemoMode) {
            await api.patchPaymentPhase3aFields(row.crmPayment.id, {
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            });
          }
        }
      } else if (row.status === 'mismatch' && row.margRow) {
        correctedCount++;
        if (row.crmInvoice) {
          const wasProvisional = Boolean(row.crmInvoice.isProvisionalCrmSale);
          const oldDateIso = (row.crmInvoice.date || '').slice(0, 10);
          const oldAmt = Number(row.crmInvoice.totalAmount) || 0;
          const idx = updatedInvoices.findIndex((i) => i.id === row.crmInvoice!.id);
          if (idx >= 0) {
            updatedInvoices[idx] = {
              ...updatedInvoices[idx],
              ...(wasProvisional
                ? {
                    invoiceNo: row.voucherNo || updatedInvoices[idx].invoiceNo,
                    isProvisionalCrmSale: false,
                    sourceTag: 'Marg ERP Import' as const,
                  }
                : {}),
              date: row.margRow.date,
              totalAmount: row.margRow.debit,
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            };
          }
          // Sync mirrored sale row in memory so Dashboard / Call Mode never drift
          setSales((prevSales) =>
            prevSales.map((s) =>
              !s.isSuperseded &&
              (s.linkedInvoiceId === row.crmInvoice!.id ||
                (!s.linkedInvoiceId &&
                  s.customerId === customer.id &&
                  (s.date || '').slice(0, 10) === oldDateIso &&
                  Math.abs((Number(s.amount) || 0) - oldAmt) < 1))
                ? { ...s, date: row.margRow!.date, amount: row.margRow!.debit, linkedInvoiceId: row.crmInvoice!.id }
                : s,
            ),
          );
          if (!isDemoMode) {
            await api.patchInvoicePhase3aFields(row.crmInvoice.id, {
              ...(wasProvisional
                ? {
                    invoiceNo: row.voucherNo || row.crmInvoice.invoiceNo,
                    isProvisionalCrmSale: false,
                    sourceTag: 'Marg ERP Import',
                  }
                : {}),
              date: row.margRow.date,
              totalAmount: row.margRow.debit,
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            });
          }
        } else if (row.crmPayment) {
          const idx = updatedPayments.findIndex((p) => p.id === row.crmPayment!.id);
          if (idx >= 0) {
            updatedPayments[idx] = {
              ...updatedPayments[idx],
              date: row.margRow.date,
              amount: row.margRow.credit,
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            };
          }
          if (!isDemoMode) {
            await api.patchPaymentPhase3aFields(row.crmPayment.id, {
              date: row.margRow.date,
              amount: row.margRow.credit,
              reconciliationSource: 'MARG_RECONCILED',
              margVoucherRef: row.voucherNo,
            });
          }
        }
      } else if (row.status === 'missing_in_crm' && row.margRow) {
        importedCount++;
        if (row.margRow.debit > 0) {
          const newInv: Invoice = {
            id: isDemoMode ? `demo-mrg-inv-${Date.now()}-${importedCount}` : `pending-${importedCount}`,
            customerId: customer.id,
            invoiceNo: row.voucherNo,
            date: row.margRow.date,
            totalAmount: row.margRow.debit,
            sourceTag: 'Marg ERP Import',
            reconciliationSource: 'MARG_IMPORTED',
            margVoucherRef: row.voucherNo,
            isDemo: isDemoMode,
            items: [],
            lineItems: [],
            createdAt: new Date().toISOString(),
          };
          if (!isDemoMode) {
            const created = await api.addInvoiceRecord({
              customerId: customer.id,
              invoiceNo: row.voucherNo,
              date: row.margRow.date,
              totalAmount: row.margRow.debit,
              sourceTag: 'Marg ERP Import',
              items: [],
            });
            await api.patchInvoicePhase3aFields(created.id, {
              reconciliationSource: 'MARG_IMPORTED',
              margVoucherRef: row.voucherNo,
            });
            updatedInvoices.unshift({ ...created, reconciliationSource: 'MARG_IMPORTED', margVoucherRef: row.voucherNo });
          } else {
            updatedInvoices.unshift(newInv);
          }
        } else if (row.margRow.credit > 0) {
          const payMode = row.margRow.type === 'Credit Note' ? 'Credit Note' : 'NEFT';
          if (!isDemoMode) {
            const created = await api.addPaymentRecord({
              customerId: customer.id,
              amount: row.margRow.credit,
              date: row.margRow.date,
              paymentMode: payMode,
              referenceNo: row.voucherNo,
            });
            await api.patchPaymentPhase3aFields(created.id, {
              utrReference: row.voucherNo,
              reconciliationSource: 'MARG_IMPORTED',
              margVoucherRef: row.voucherNo,
            });
            updatedPayments.unshift({ ...created, utrReference: row.voucherNo, reconciliationSource: 'MARG_IMPORTED', margVoucherRef: row.voucherNo });
          } else {
            updatedPayments.unshift({
              id: `demo-mrg-pay-${Date.now()}-${importedCount}`,
              customerId: customer.id,
              amount: row.margRow.credit,
              date: row.margRow.date,
              paymentMode: payMode,
              referenceNo: row.voucherNo,
              utrReference: row.voucherNo,
              reconciliationSource: 'MARG_IMPORTED',
              margVoucherRef: row.voucherNo,
              isDemo: true,
              createdAt: new Date().toISOString(),
            });
          }
        }
      } else if (row.status === 'extra_in_crm') {
        supersededCount++;
        if (row.crmInvoice) {
          const idx = updatedInvoices.findIndex((i) => i.id === row.crmInvoice!.id);
          if (idx >= 0) {
            updatedInvoices[idx] = {
              ...updatedInvoices[idx],
              isSuperseded: true,
              reconciliationSource: 'SUPERSEDED_BY_MARG',
            };
          }
          if (!isDemoMode) {
            await api.patchInvoicePhase3aFields(row.crmInvoice.id, { reconciliationSource: 'SUPERSEDED_BY_MARG' });
          }
        } else if (row.crmPayment) {
          const idx = updatedPayments.findIndex((p) => p.id === row.crmPayment!.id);
          if (idx >= 0) {
            updatedPayments[idx] = {
              ...updatedPayments[idx],
              isSuperseded: true,
              reconciliationSource: 'SUPERSEDED_BY_MARG',
            };
          }
          if (!isDemoMode) {
            await api.patchPaymentPhase3aFields(row.crmPayment.id, { reconciliationSource: 'SUPERSEDED_BY_MARG' });
          }
        }
      }
    }

    // Lock CRM closing balance to Marg ERP authoritative closing balance
    const finalBalance = Math.round(diff.closingBalance * 100) / 100;
    if (!isDemoMode) {
      await api.updateCustomerOutstandingBalance(customer.id, finalBalance);
    }
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === customer.id
          ? { ...c, outstandingBalance: Math.max(0, finalBalance), lastUpdated: new Date().toISOString() }
          : c,
      ),
    );
    setInvoices(updatedInvoices);
    setAllPayments(updatedPayments);

    const logPayload: Omit<MargLedgerReconciliation, 'id' | 'createdAt'> = {
      customerId: customer.id,
      fileName,
      periodFrom: diff.periodFrom,
      periodTo: diff.periodTo,
      margOpeningBalance: diff.openingBalance,
      margClosingBalance: diff.closingBalance,
      crmPreviousBalance: diff.crmCurrentBalance,
      matchedCount,
      correctedCount,
      importedFromMargCount: importedCount,
      supersededCrmCount: supersededCount,
      reconciledBy: actorName,
      isDemo: isDemoMode,
    };

    const recRecord = isDemoMode
      ? { ...logPayload, id: `demo-mrec-${Date.now()}`, createdAt: new Date().toISOString() }
      : await api.insertMargReconciliationLog(logPayload);

    setMargReconciliations((prev) => [recRecord, ...prev]);

    void appendAuditLog({
      actorEmail,
      actorName,
      category: 'Invoices',
      actionTitle: 'Marg ERP Ledger Reconciled (Set as Final)',
      targetRecord: customer.firmName || customer.name,
      details: `${fileName} · Matched ${matchedCount}, Corrected ${correctedCount}, Imported ${importedCount}, Superseded ${supersededCount}. Closing Balance locked at ₹${finalBalance.toLocaleString('en-IN')}.`,
      severity: 'info',
    });

    return recRecord;
  }, [invoices, allPayments, isDemoMode, user]);

  const updateSettings = useCallback(async (target: number, enterpriseSettings?: EnterpriseSettings) => {
    if (enterpriseSettings) {
      saveEnterpriseSettingsLocal(enterpriseSettings);
    }
    if (isDemoMode) {
      const updated: UserSettings = {
        id: 'demo-settings',
        userId: 'demo-user',
        monthlyRevenueTarget: target,
        enterpriseSettings,
        updatedAt: new Date().toISOString(),
      };
      setUserSettings(updated);
      return updated;
    }
    try {
      const updated = await api.updateUserSettings(target, enterpriseSettings);
      setUserSettings(updated);
      return updated;
    } catch (error) {
      console.error("Error updating settings:", error);
      throw error;
    }
  }, [isDemoMode]);

  const saveMessageTemplates = useCallback(async (templates: MessageTemplate[]) => {
    setMessageTemplates(templates);
    if (isDemoMode) {
      return templates;
    }
    try {
      const saved = await api.upsertMessageTemplates(templates);
      if (saved.length > 0) {
        const bySlug = new Map(saved.map((t) => [t.slug, t]));
        setMessageTemplates((prev) => prev.map((p) => bySlug.get(p.slug) || p));
      }
      return saved;
    } catch (err) {
      console.warn('upsertMessageTemplates fallback to local state:', err);
      return templates;
    }
  }, [isDemoMode]);

  const updateCustomerTags = useCallback(async (customerId: string, tags: string[]) => {
    if (isDemoMode) {
      setCustomers(prev => prev.map(c => c.id === customerId ? { ...c, tags } : c));
      return;
    }
    try {
      await api.updateCustomerTags(customerId, tags);
      setCustomers(prev => prev.map(c => c.id === customerId ? { ...c, tags } : c));
    } catch (error) {
      console.error("Error updating tags:", error);
      throw error;
    }
  }, [isDemoMode]);

  const createSnapshot = useCallback(async () => {
    if (isDemoMode) {
      const activeCustomers = customers.filter(c => c.salesThisMonth > 0 || isRecentlyActiveByOrder(c.daysSinceLastOrder, 30)).length;
      const pendingOrders = tasks.filter(t => !t.completed).length;
      const totalOutstanding = customers.reduce((sum, c) => sum + (c.outstandingBalance || 0), 0);
      const totalSalesThisMonth = customers.reduce((sum, c) => sum + (c.salesThisMonth || 0), 0);
      const snap: HistoricalSnapshot = {
        id: `demo-snap-${Date.now()}`,
        date: new Date().toISOString(),
        totalCustomers: customers.length,
        activeCustomers,
        pendingOrders,
        totalOutstanding,
        totalSales: totalSalesThisMonth,
      };
      setHistoricalSnapshots(prev => [...prev, snap]);
      return snap;
    }
    try {
      const activeCustomers = customers.filter(c => c.salesThisMonth > 0 || isRecentlyActiveByOrder(c.daysSinceLastOrder, 30)).length;
      const pendingOrders = tasks.filter(t => !t.completed).length; // Approximating pending orders from tasks for now
      const totalOutstanding = customers.reduce((sum, c) => sum + (c.outstandingBalance || 0), 0);
      const totalSalesThisMonth = customers.reduce((sum, c) => sum + (c.salesThisMonth || 0), 0);

      const newSnapshot = await api.addHistoricalSnapshot({
        totalCustomers: customers.length,
        activeCustomers,
        pendingOrders,
        totalOutstanding,
        totalSales: totalSalesThisMonth
      });
      setHistoricalSnapshots(prev => [...prev, newSnapshot].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));
      return newSnapshot;
    } catch (error) {
      console.error("Error creating snapshot:", error);
      throw error;
    }
  }, [isDemoMode, customers, tasks]);

  const updateCustomerFlag = useCallback(async (customerId: string, flag: 'Green' | 'Red' | null) => {
    if (isDemoMode) {
      let updated: Customer | undefined;
      setCustomers(prev => prev.map(c => {
        if (c.id !== customerId) return c;
        updated = { ...c, flag: flag ?? undefined };
        return updated;
      }));
      if (!updated) throw new Error('Customer not found');
      return updated;
    }
    try {
      const updatedCustomer = await api.updateCustomerFlag(customerId, flag);
      setCustomers(prev => prev.map(c => c.id === customerId ? updatedCustomer : c));
      return updatedCustomer;
    } catch (error) {
      console.error("Error updating customer flag:", error);
      throw error;
    }
  }, [isDemoMode]);

  const getSalesForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) return sales.filter(s => s.customerId === customerId);
    return api.fetchSalesForCustomer(customerId);
  }, [isDemoMode, sales]);

  const getRemarksForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) return remarks.filter(r => r.customerId === customerId);
    return api.fetchRemarksForCustomer(customerId);
  }, [isDemoMode, remarks]);

  const getTasksForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) return tasks.filter(t => t.customerId === customerId);
    return api.fetchTasksForCustomer(customerId);
  }, [isDemoMode, tasks]);

  const getInvoicesForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) return invoices.filter(i => i.customerId === customerId);
    const liveInvoices = await api.fetchInvoices(customerId);
    return liveInvoices.filter(i => !i.isDemo);
  }, [isDemoMode, invoices]);

  const getPaymentsForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) return allPayments.filter(p => p.customerId === customerId);
    const livePayments = await api.fetchPayments(customerId);
    return livePayments.filter(p => !p.isDemo);
  }, [isDemoMode, allPayments]);

  const getAllSales = useCallback(async () => {
    if (isDemoMode) return sales;
    return api.fetchAllSales();
  }, [isDemoMode, sales]);

  const getGoalsForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) {
      const custGoals = demoGoals.filter(g => g.customerId === customerId);
      const goalIds = new Set(custGoals.map(g => g.id));
      return {
        goals: custGoals,
        milestones: demoMilestones.filter(m => goalIds.has(m.goalId)),
      };
    }
    return api.fetchGoalsForCustomer(customerId);
  }, [isDemoMode, demoGoals, demoMilestones]);

  const addGoal = useCallback(async (goalData: Omit<Goal, 'id' | 'currentAmount' | 'status'>) => {
    if (isDemoMode) {
      const newGoal: Goal = { ...goalData, id: `demo-g-${Date.now()}`, currentAmount: 0, status: 'InProgress' };
      setDemoGoals(prev => [newGoal, ...prev]);
      return newGoal;
    }
    return api.addGoal(goalData);
  }, [isDemoMode]);

  const deleteGoal = useCallback(async (goalId: string) => {
    if (isDemoMode) {
      setDemoGoals(prev => prev.filter(g => g.id !== goalId));
      setDemoMilestones(prev => prev.filter(m => m.goalId !== goalId));
      return true;
    }
    return api.deleteGoal(goalId);
  }, [isDemoMode]);

  const addMilestone = useCallback(async (milestoneData: Omit<Milestone, 'id' | 'completed'>) => {
    if (isDemoMode) {
      const newMs: Milestone = { ...milestoneData, id: `demo-m-${Date.now()}`, completed: false };
      setDemoMilestones(prev => [...prev, newMs]);
      return newMs;
    }
    return api.addMilestone(milestoneData);
  }, [isDemoMode]);

  const toggleMilestoneComplete = useCallback(async (milestoneId: string) => {
    if (isDemoMode) {
      let updated: Milestone | undefined;
      setDemoMilestones(prev => prev.map(m => {
        if (m.id !== milestoneId) return m;
        updated = { ...m, completed: !m.completed };
        return updated;
      }));
      return updated;
    }
    return api.toggleMilestoneComplete(milestoneId);
  }, [isDemoMode]);

  const addSpecialDemand = useCallback(
    async (payload: Omit<SpecialMoleculeDemand, 'id' | 'createdAt'>) => {
      if (isDemoMode) {
        const created: SpecialMoleculeDemand = {
          ...payload,
          id: `smd-demo-${Date.now()}`,
          createdAt: new Date().toISOString(),
        };
        setSpecialDemands(prev => {
          const next = [created, ...prev];
          saveLocalSpecialDemands(next);
          return next;
        });
        return created;
      }
      const created = await api.addSpecialMoleculeDemand(payload);
      setSpecialDemands(prev => [created, ...prev]);
      return created;
    },
    [isDemoMode],
  );

  const updateSpecialDemandStatus = useCallback(
    async (id: string, launchStatus: SpecialMoleculeLaunchStatus) => {
      setSpecialDemands(prev => {
        const next = prev.map(d => (d.id === id ? { ...d, launchStatus } : d));
        if (isDemoMode) saveLocalSpecialDemands(next);
        return next;
      });
      if (!isDemoMode) {
        await api.updateSpecialMoleculeDemandStatus(id, launchStatus);
      }
    },
    [isDemoMode],
  );

  // --- PHASE 24: LEDGER TRANSACTION EDITING, VOID/RESTORE, OPENING BALANCE & SYNC ---
  const editLedgerEntry = useCallback(
    async (params: {
      entityType: 'invoice' | 'payment' | 'sale';
      entityId: string;
      oldCustomerId: string;
      newCustomerId?: string | null;
      patch: Record<string, any>;
      reason: string;
      isAdmin: boolean;
      isMargEntry: boolean;
    }) => {
      if (params.isMargEntry && !params.isAdmin) {
        throw new Error('Only Admin can edit Marg-uploaded ledger entries.');
      }
      const actorEmail = user?.email || 'team@madrosc.in';
      const actorName = actorEmail.split('@')[0];
      const targetCustId = params.newCustomerId || params.oldCustomerId;
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        if (params.entityType === 'invoice') {
          const oldInv = invoices.find((i) => i.id === params.entityId);
          if (!oldInv) throw new Error('Invoice not found');
          const newAmt = Number(params.patch.totalAmount ?? oldInv.totalAmount) || oldInv.totalAmount;
          const oldAmt = Number(oldInv.totalAmount) || 0;
          setInvoices((prev) =>
            prev.map((i) =>
              i.id === params.entityId
                ? {
                    ...i,
                    customerId: targetCustId,
                    invoiceNo: params.patch.invoiceNo ?? i.invoiceNo,
                    date: params.patch.date ?? i.date,
                    totalAmount: newAmt,
                    taxableAmount: params.patch.taxableAmount !== undefined ? Number(params.patch.taxableAmount) || undefined : i.taxableAmount,
                    gstAmount: params.patch.gstAmount !== undefined ? Number(params.patch.gstAmount) || undefined : i.gstAmount,
                    division: params.patch.division ?? i.division,
                    creditDays: params.patch.creditDays !== undefined ? Number(params.patch.creditDays) || 30 : i.creditDays,
                    dueDate: params.patch.dueDate ?? i.dueDate,
                    transportLr: params.patch.transportLr ?? i.transportLr,
                    biltyLrNumber: params.patch.transportLr ?? i.biltyLrNumber,
                    notes: params.patch.notes ?? i.notes,
                    editedAt: nowIso,
                    editedBy: actorName,
                    editReason: params.reason,
                    editCount: (i.editCount || 0) + 1,
                  }
                : i,
            ),
          );
          setSales((prev) =>
            prev.map((s) =>
              !s.isSuperseded &&
              (s.linkedInvoiceId === params.entityId ||
                (!s.linkedInvoiceId &&
                  s.customerId === params.oldCustomerId &&
                  (s.date || '').slice(0, 10) === (oldInv.date || '').slice(0, 10) &&
                  Math.abs((Number(s.amount) || 0) - oldAmt) < 1))
                ? {
                    ...s,
                    customerId: targetCustId,
                    date: params.patch.date ?? s.date,
                    amount: newAmt,
                    linkedInvoiceId: params.entityId,
                    editedAt: nowIso,
                    editedBy: actorName,
                    editReason: params.reason,
                    editCount: (s.editCount || 0) + 1,
                  }
                : s,
            ),
          );
          setCustomers((prev) =>
            prev.map((c) => {
              if (targetCustId === params.oldCustomerId && c.id === targetCustId) {
                return { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) + (newAmt - oldAmt)), lastUpdated: nowIso };
              }
              if (c.id === params.oldCustomerId) {
                return { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) - oldAmt), lastUpdated: nowIso };
              }
              if (c.id === targetCustId) {
                return { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) + newAmt), lastUpdated: nowIso };
              }
              return c;
            }),
          );
        } else if (params.entityType === 'payment') {
          const oldPay = allPayments.find((p) => p.id === params.entityId);
          if (!oldPay) throw new Error('Payment not found');
          const oldAmt = Number(oldPay.amount) || 0;
          const newAmt = Number(params.patch.amount ?? oldAmt) || oldAmt;
          setAllPayments((prev) =>
            prev.map((p) =>
              p.id === params.entityId
                ? {
                    ...p,
                    customerId: targetCustId,
                    date: params.patch.date ?? p.date,
                    amount: newAmt,
                    paymentMode: params.patch.paymentMode ?? p.paymentMode,
                    utrReference: params.patch.utrReference ?? p.utrReference,
                    referenceNo: params.patch.utrReference ?? p.referenceNo,
                    bankName: params.patch.bankName ?? p.bankName,
                    notes: params.patch.notes ?? p.notes,
                    editedAt: nowIso,
                    editedBy: actorName,
                    editReason: params.reason,
                    editCount: (p.editCount || 0) + 1,
                  }
                : p,
            ),
          );
          setCustomers((prev) =>
            prev.map((c) => {
              if (targetCustId === params.oldCustomerId && c.id === targetCustId) {
                return { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) + (oldAmt - newAmt)), lastUpdated: nowIso };
              }
              if (c.id === params.oldCustomerId) {
                return { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) + oldAmt), lastUpdated: nowIso };
              }
              if (c.id === targetCustId) {
                return { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) - newAmt), lastUpdated: nowIso };
              }
              return c;
            }),
          );
        } else {
          const oldSale = sales.find((s) => s.id === params.entityId);
          if (!oldSale) throw new Error('Sale entry not found');
          const newAmt = Number(params.patch.amount ?? oldSale.amount) || oldSale.amount;
          setSales((prev) =>
            prev.map((s) =>
              s.id === params.entityId
                ? {
                    ...s,
                    customerId: targetCustId,
                    date: params.patch.date ?? s.date,
                    amount: newAmt,
                    notes: params.patch.notes ?? s.notes,
                    editedAt: nowIso,
                    editedBy: actorName,
                    editReason: params.reason,
                    editCount: (s.editCount || 0) + 1,
                  }
                : s,
            ),
          );
        }
        return;
      }

      await api.editLedgerEntryInDb({
        entityType: params.entityType,
        entityId: params.entityId,
        patch: params.patch,
        reason: params.reason,
        newCustomerId: params.newCustomerId,
      });

      void appendAuditLog({
        actorEmail,
        actorName,
        category: 'Invoices',
        actionTitle: params.isMargEntry
          ? `Admin Edited Marg ${params.entityType.toUpperCase()}`
          : `Edited Manual ${params.entityType.toUpperCase()}`,
        targetRecord: targetCustId,
        details: `${params.reason} · ${JSON.stringify(params.patch)}`,
        severity: params.isMargEntry ? 'warning' : 'info',
      });

      await retryLoadData();
    },
    [isDemoMode, invoices, allPayments, sales, user, retryLoadData],
  );

  const voidLedgerEntry = useCallback(
    async (params: {
      entityType: 'invoice' | 'payment' | 'sale';
      entityId: string;
      customerId: string;
      reason: string;
      isAdmin: boolean;
      isMargEntry: boolean;
    }) => {
      if (params.isMargEntry && !params.isAdmin) {
        throw new Error('Only Admin can void Marg-uploaded ledger entries.');
      }
      const actorEmail = user?.email || 'team@madrosc.in';
      const actorName = actorEmail.split('@')[0];
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        if (params.entityType === 'invoice') {
          const inv = invoices.find((i) => i.id === params.entityId);
          setInvoices((prev) =>
            prev.map((i) =>
              i.id === params.entityId
                ? { ...i, isSuperseded: true, voidReason: params.reason, editedAt: nowIso, editedBy: actorName }
                : i,
            ),
          );
          if (inv) {
            setCustomers((prev) =>
              prev.map((c) =>
                c.id === params.customerId
                  ? { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) - (Number(inv.totalAmount) || 0)), lastUpdated: nowIso }
                  : c,
              ),
            );
          }
        } else if (params.entityType === 'payment') {
          const pay = allPayments.find((p) => p.id === params.entityId);
          setAllPayments((prev) =>
            prev.map((p) =>
              p.id === params.entityId
                ? { ...p, isSuperseded: true, voidReason: params.reason, editedAt: nowIso, editedBy: actorName }
                : p,
            ),
          );
          if (pay) {
            setCustomers((prev) =>
              prev.map((c) =>
                c.id === params.customerId
                  ? { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) + (Number(pay.amount) || 0)), lastUpdated: nowIso }
                  : c,
              ),
            );
          }
        } else {
          setSales((prev) =>
            prev.map((s) =>
              s.id === params.entityId
                ? { ...s, isSuperseded: true, voidReason: params.reason, editedAt: nowIso, editedBy: actorName }
                : s,
            ),
          );
        }
        return;
      }

      await api.voidLedgerEntryInDb({
        entityType: params.entityType,
        entityId: params.entityId,
        reason: params.reason,
      });

      void appendAuditLog({
        actorEmail,
        actorName,
        category: 'Invoices',
        actionTitle: params.isMargEntry
          ? `Admin Voided Marg ${params.entityType.toUpperCase()}`
          : `Voided Manual ${params.entityType.toUpperCase()}`,
        targetRecord: params.customerId,
        details: params.reason,
        severity: 'warning',
      });

      await retryLoadData();
    },
    [isDemoMode, invoices, allPayments, user, retryLoadData],
  );

  const restoreLedgerEntry = useCallback(
    async (params: {
      entityType: 'invoice' | 'payment' | 'sale';
      entityId: string;
      customerId: string;
      reason: string;
      isAdmin: boolean;
    }) => {
      if (!params.isAdmin) throw new Error('Only Admin can restore voided entries.');
      const actorName = (user?.email || 'admin').split('@')[0];
      if (isDemoMode) {
        if (params.entityType === 'invoice') {
          const inv = invoices.find((i) => i.id === params.entityId);
          setInvoices((prev) =>
            prev.map((i) =>
              i.id === params.entityId
                ? { ...i, isSuperseded: false, voidReason: null, editedBy: actorName }
                : i,
            ),
          );
          if (inv) {
            setCustomers((prev) =>
              prev.map((c) =>
                c.id === params.customerId
                  ? { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) + (Number(inv.totalAmount) || 0)) }
                  : c,
              ),
            );
          }
        } else if (params.entityType === 'payment') {
          const pay = allPayments.find((p) => p.id === params.entityId);
          setAllPayments((prev) =>
            prev.map((p) =>
              p.id === params.entityId
                ? { ...p, isSuperseded: false, voidReason: null, editedBy: actorName }
                : p,
            ),
          );
          if (pay) {
            setCustomers((prev) =>
              prev.map((c) =>
                c.id === params.customerId
                  ? { ...c, outstandingBalance: Math.max(0, (c.outstandingBalance || 0) - (Number(pay.amount) || 0)) }
                  : c,
              ),
            );
          }
        } else {
          setSales((prev) =>
            prev.map((s) =>
              s.id === params.entityId
                ? { ...s, isSuperseded: false, voidReason: null, editedBy: actorName }
                : s,
            ),
          );
        }
        return;
      }
      await api.restoreLedgerEntryInDb({
        entityType: params.entityType,
        entityId: params.entityId,
        reason: params.reason,
      });
      await retryLoadData();
    },
    [isDemoMode, invoices, allPayments, user, retryLoadData],
  );

  const setCustomerOpeningBalance = useCallback(
    async (params: { customerId: string; amount: number; date: string; reason: string }) => {
      if (isDemoMode) {
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === params.customerId
              ? { ...c, openingBalanceBf: params.amount, openingBalanceDate: params.date }
              : c,
          ),
        );
        return;
      }
      await api.setCustomerOpeningBalanceInDb(params);
      await retryLoadData();
    },
    [isDemoMode, retryLoadData],
  );

  const syncCustomerBalanceToLedger = useCallback(
    async (params: { customerId: string; targetBalance: number; reason: string }) => {
      if (isDemoMode) {
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === params.customerId
              ? { ...c, outstandingBalance: Math.max(0, Math.round(params.targetBalance)) }
              : c,
          ),
        );
        return;
      }
      await api.syncCustomerBalanceToLedgerInDb(params);
      await retryLoadData();
    },
    [isDemoMode, retryLoadData],
  );

  return useMemo(() => ({
    loading,
    isAnalyticsLoading,
    lastSyncedAt,
    crmError,
    isDemoMode,
    enterDemoMode,
    exitDemoMode,
    toggleDemoMode,
    resetDemoData,
    customers,
    products,
    tasks,
    remarks,
    sales,
    invoices,
    allPayments,
    healthSummaries,
    messageTemplates,
    quotes,
    paymentCommitments,
    specialDemands,
    userSettings,
    historicalSnapshots,
    filteredCustomers,
    searchTerm,
    setSearchTerm,
    filters,
    setFilter,
    retryLoadData,

    // Actions
    addProduct,
    updateProduct,
    deleteProduct,
    bulkAddProducts,
    bulkUpsertProductSheet,
    addCustomer,
    updateCustomer,
    assignTerritoryToCustomer,
    deleteCustomer,
    deleteAllCustomers,
    bulkAddCustomers,
    addSale,
    addRemark,
    addPayment,
    addBill,
    addTask,
    addInvoice,
    toggleTaskComplete,
    updateSettings,
    saveMessageTemplates,
    createSnapshot,
    updateCustomerTags,
    addPaymentRecord,
    addFinancialInvoice,
    addFinancialPayment,
    attachBiltyToInvoice,
    commitMargReconciliation,
    editLedgerEntry,
    voidLedgerEntry,
    restoreLedgerEntry,
    setCustomerOpeningBalance,
    syncCustomerBalanceToLedger,
    margReconciliations,
    sendTemplateMessage,
    saveQuote,
    updateQuoteStatus,
    parseRemarkAndExtract,

    // Data Fetchers for Detail View
    getSalesForCustomer,
    getRemarksForCustomer,
    getTasksForCustomer,
    getInvoicesForCustomer,
    getPaymentsForCustomer,
    getAllSales,
    getGoalsForCustomer,
    addGoal,
    deleteGoal,
    addMilestone,
    toggleMilestoneComplete,
    updateCustomerFlag,
    addSpecialDemand,
    updateSpecialDemandStatus,
  }), [
    loading, isAnalyticsLoading, lastSyncedAt, crmError, isDemoMode, enterDemoMode, exitDemoMode,
    toggleDemoMode, resetDemoData, customers, products, tasks, remarks, sales,
    invoices, allPayments, healthSummaries, messageTemplates, quotes, paymentCommitments, specialDemands, margReconciliations,
    userSettings, historicalSnapshots, filteredCustomers, searchTerm,
    filters, setFilter, retryLoadData, addProduct, updateProduct, deleteProduct,
    bulkAddProducts, bulkUpsertProductSheet, addCustomer, updateCustomer, assignTerritoryToCustomer, deleteCustomer, deleteAllCustomers,
    bulkAddCustomers, addSale, addRemark, addPayment, addBill, addTask, addInvoice,
    toggleTaskComplete, updateSettings, saveMessageTemplates, createSnapshot, updateCustomerTags,
    addPaymentRecord, addFinancialInvoice, addFinancialPayment, attachBiltyToInvoice, commitMargReconciliation, editLedgerEntry, voidLedgerEntry, restoreLedgerEntry, setCustomerOpeningBalance, syncCustomerBalanceToLedger, sendTemplateMessage, saveQuote, updateQuoteStatus, parseRemarkAndExtract,
    getSalesForCustomer, getRemarksForCustomer, getTasksForCustomer,
    getInvoicesForCustomer, getPaymentsForCustomer, getAllSales, getGoalsForCustomer,
    addGoal, deleteGoal, addMilestone, toggleMilestoneComplete, updateCustomerFlag, addSpecialDemand, updateSpecialDemandStatus
  ]);
};
