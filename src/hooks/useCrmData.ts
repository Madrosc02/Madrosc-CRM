// hooks/useCrmData.ts
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import * as api from '../services/api';
import { createDemoDataset } from '../data/mockData';
import { Customer, Task, CustomerFormData, CustomerTier, Sale, Remark, UserSettings, HistoricalSnapshot, Product, ProductFormData, Goal, Milestone } from '../types';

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
        console.log('📊 Loading CRM data for user:', user?.email);

        // Load critical UI data first, with retry logic
        const [customersData, tasksData, productsData] = await Promise.all([
          withRetry(() => api.fetchCustomers(), 3, 500),
          withRetry(() => api.fetchTasks(), 3, 500),
          withRetry(() => api.fetchProducts(), 3, 500),
        ]);

        if (requestIdRef.current !== requestId) return;

        console.log(`✅ Loaded: ${customersData.length} customers, ${tasksData.length} tasks, ${productsData.length} products`);

        let settingsData = null;
        try {
          settingsData = await withRetry(() => api.fetchUserSettings(), 2, 500);
        } catch (err) {
          console.warn("⚠️ Failed to fetch settings, using defaults.", err);
        }

        if (requestIdRef.current !== requestId) return;

        loadedForUserRef.current = userId;
        setCustomers(customersData);
        setProducts(productsData);
        setTasks(tasksData.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()));
        setUserSettings(settingsData);
        setLastSyncedAt(new Date().toISOString());

        // Unblock the main UI immediately
        setLoading(false);

        // Fetch heavy analytics data in the background
        try {
          const [remarksData, salesData, invoicesData, paymentsData] = await Promise.all([
            withRetry(() => api.fetchRemarks(), 2, 500),
            withRetry(() => api.fetchAllSales(), 2, 500),
            withRetry(() => api.fetchAllInvoices(), 2, 500),
            withRetry(() => api.fetchAllPayments(), 2, 500),
          ]);

          if (requestIdRef.current !== requestId) return;

          console.log(`✅ Analytics loaded: ${remarksData.length} remarks, ${salesData.length} sales`);

          let snapshotsData: HistoricalSnapshot[] = [];
          try {
            snapshotsData = await api.fetchHistoricalSnapshots();
          } catch (err) {
            console.warn("⚠️ Failed to fetch historical snapshots.", err);
          }

          if (requestIdRef.current !== requestId) return;

          setRemarks(remarksData);
          setSales(salesData);
          setInvoices(invoicesData);
          setAllPayments(paymentsData);
          setHistoricalSnapshots(snapshotsData);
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
    if (isDemoMode) {
      const newCustomer: Customer = {
        id: `demo-c-${Date.now()}`,
        name: formData.firmName,
        firmName: formData.firmName,
        personName: formData.personName,
        email: formData.email,
        contact: formData.contact,
        alternateContact: formData.alternateContact,
        avatar: `https://i.pravatar.cc/150?u=${Date.now()}`,
        tier: formData.tier,
        monopolyStatus: formData.monopolyStatus,
        state: formData.state,
        district: formData.district,
        territories: formData.territories,
        salesThisMonth: 0,
        avg6MoSales: 0,
        outstandingBalance: 0,
        daysSinceLastOrder: 0,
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
  }, [isDemoMode]);

  const updateCustomer = useCallback(async (customerId: string, updateData: Partial<CustomerFormData>) => {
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
      setCustomers(prev => prev.map(c => c.id === customerId ? updatedCustomer : c));
      return updatedCustomer;
    } catch (error) {
      console.error("Error updating customer:", error);
      throw error;
    }
  }, [isDemoMode]);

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

  const bulkAddCustomers = useCallback(async (newCustomersData: Omit<Customer, 'id' | 'avatar' | 'lastUpdated'>[]) => {
    if (isDemoMode) {
      const added: Customer[] = newCustomersData.map((c, idx) => ({
        ...c,
        id: `demo-bulk-c-${Date.now()}-${idx}`,
        avatar: `https://i.pravatar.cc/150?u=${Date.now()}-${idx}`,
        lastUpdated: new Date().toISOString(),
      }));
      setCustomers(prev => [...added, ...prev]);
      return added;
    }
    try {
      const addedCustomers = await api.bulkAddCustomers(newCustomersData);
      setCustomers(prev => [...addedCustomers, ...prev]);
      return addedCustomers;
    } catch (error) {
      console.error("Error bulk adding customers:", error);
      throw error;
    }
  }, [isDemoMode]);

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
    if (isDemoMode) {
      const newInvoice = { ...invoice, id: `demo-inv-${Date.now()}`, createdAt: new Date().toISOString() };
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
      setInvoices(prev => [newInvoice, ...prev]);

      // Refetch customer to reflect new balance
      const updatedCustomer = await api.fetchCustomerById(invoice.customerId);
      if (updatedCustomer) {
        setCustomers(prev => prev.map(c => c.id === invoice.customerId ? updatedCustomer : c));
      }
      await refreshCustomerRemarks(invoice.customerId);

      return newInvoice;
    } catch (error) {
      console.error("Error adding invoice:", error);
      throw error;
    }
  }, [isDemoMode, refreshCustomerRemarks]);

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

  const updateSettings = useCallback(async (target: number) => {
    if (isDemoMode) {
      const updated: UserSettings = { id: 'demo-settings', userId: 'demo-user', monthlyRevenueTarget: target, updatedAt: new Date().toISOString() };
      setUserSettings(updated);
      return updated;
    }
    try {
      const updated = await api.updateUserSettings(target);
      setUserSettings(updated);
      return updated;
    } catch (error) {
      console.error("Error updating settings:", error);
      throw error;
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
      const activeCustomers = customers.filter(c => c.salesThisMonth > 0 || c.daysSinceLastOrder <= 30).length;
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
      const activeCustomers = customers.filter(c => c.salesThisMonth > 0 || c.daysSinceLastOrder <= 30).length;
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
    return api.fetchInvoices(customerId);
  }, [isDemoMode, invoices]);

  const getPaymentsForCustomer = useCallback(async (customerId: string) => {
    if (isDemoMode) return allPayments.filter(p => p.customerId === customerId);
    return api.fetchPayments(customerId);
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
    addCustomer,
    updateCustomer,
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
    createSnapshot,
    updateCustomerTags,
    addPaymentRecord,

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
  }), [
    loading, isAnalyticsLoading, lastSyncedAt, crmError, isDemoMode, enterDemoMode, exitDemoMode,
    toggleDemoMode, resetDemoData, customers, products, tasks, remarks, sales,
    invoices, allPayments, userSettings, historicalSnapshots, filteredCustomers, searchTerm,
    filters, setFilter, retryLoadData, addProduct, updateProduct, deleteProduct,
    bulkAddProducts, addCustomer, updateCustomer, deleteCustomer, deleteAllCustomers,
    bulkAddCustomers, addSale, addRemark, addPayment, addBill, addTask, addInvoice,
    toggleTaskComplete, updateSettings, createSnapshot, updateCustomerTags,
    addPaymentRecord, getSalesForCustomer, getRemarksForCustomer, getTasksForCustomer,
    getInvoicesForCustomer, getPaymentsForCustomer, getAllSales, getGoalsForCustomer,
    addGoal, deleteGoal, addMilestone, toggleMilestoneComplete, updateCustomerFlag
  ]);
};
