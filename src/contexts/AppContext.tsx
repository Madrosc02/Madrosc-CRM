// contexts/AppContext.tsx
import React, { createContext, useContext, ReactNode, useState, useEffect, useMemo, useCallback } from 'react';
import { useCrmData } from '../hooks/useCrmData';
import { Customer, MonopolyStatus, Product } from '../types';

// The return type of useCrmData
type CrmDataHook = ReturnType<typeof useCrmData>;

export type KpiFilterType =
  | 'all'
  | 'total'
  | 'pending'
  | 'sales'
  | 'outstanding'
  | 'ai-search'
  | 'high-risk'
  | 'upsell'
  | 'platinum'
  | 'dl-expiring'
  | 'dl-missing'
  | 'never-ordered'
  | 'unassigned'
  | 'credit-hold'
  | 'zero-dues'
  | null;

interface AnalyticsFilters {
  dateRange: {
    start: string;
    end: string;
  };
  selectedCustomer: string; // 'all' or customer ID
}

export interface AddCustomerInitialData {
  state?: string;
  district?: string;
  monopolyStatus?: MonopolyStatus;
}

export type PartnerQuickModalKind = 'bill' | 'payment' | 'task' | 'whatsapp-ledger' | 'special-demand';

export interface PartnerQuickModalState {
  customer: Customer;
  kind: PartnerQuickModalKind;
  prefillSalt?: string;
}

interface AddTaskInitialData {
  customerId: string;
  task: string;
  dueDate: string; // Should be in 'YYYY-MM-DDTHH:mm' format for datetime-local input
}

interface AppContextType extends CrmDataHook {
  isAnalyticsLoading: boolean;
  crmError: string | null;
  // Search
  searchQuery: string;
  setSearchQuery: (query: string) => void;

  updateCustomerFlag: (customerId: string, flag: 'Green' | 'Red' | null) => Promise<Customer>;

  // KPI Filter
  kpiFilter: KpiFilterType;
  setKpiFilter: (filter: KpiFilterType) => void;

  // Modal states and handlers
  isDetailModalOpen: boolean;
  detailModalCustomer: Customer | null;
  detailModalInitialTab: string;
  openDetailModal: (customer: Customer, initialTab?: string) => void;
  closeDetailModal: () => void;

  isAddCustomerModalOpen: boolean;
  addCustomerInitialData: AddCustomerInitialData | null;
  openAddCustomerModal: (initialData?: AddCustomerInitialData | React.SyntheticEvent) => void;
  closeAddCustomerModal: () => void;

  partnerQuickModal: PartnerQuickModalState | null;
  openPartnerQuickModal: (customer: Customer, kind: PartnerQuickModalKind, prefillSalt?: string) => void;
  closePartnerQuickModal: () => void;

  isAddProductModalOpen: boolean;
  editingProduct: Product | null;
  openAddProductModal: () => void;
  openEditProductModal: (product: Product) => void;
  closeAddProductModal: () => void;

  isBulkImportProductsModalOpen: boolean;
  openBulkImportProductsModal: () => void;
  closeBulkImportProductsModal: () => void;

  isBulkImportModalOpen: boolean;
  openBulkImportModal: () => void;
  closeBulkImportModal: () => void;

  isBulkActionModalOpen: boolean;
  openBulkActionModal: () => void;
  closeBulkActionModal: () => void;

  isAddTaskModalOpen: boolean;
  openAddTaskModal: (initialData?: AddTaskInitialData) => void;
  closeAddTaskModal: () => void;
  addTaskInitialData: AddTaskInitialData | null;

  isCommandPaletteOpen: boolean;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;

  // Analytics filters
  analyticsFilters: AnalyticsFilters;
  setAnalyticsFilters: React.Dispatch<React.SetStateAction<AnalyticsFilters>>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

// Helper function to get the start of the current month
const getMonthStart = (date: Date) => {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

// Helper: format date as YYYY-MM-DD in local time (avoids UTC offset bug with toISOString)
const toLocalDateString = (date: Date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const crmData = useCrmData();

  // Search state
  const [searchQuery, setSearchQuery] = useState('');

  // KPI Filter state
  const [kpiFilter, setKpiFilter] = useState<KpiFilterType>(null);

  // Sync searchQuery with useCrmData's searchTerm
  useEffect(() => {
    crmData.setSearchTerm(searchQuery);
  }, [searchQuery, crmData.setSearchTerm]);

  // Modal states
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [detailModalCustomer, setDetailModalCustomer] = useState<Customer | null>(null);
  const [detailModalInitialTab, setDetailModalInitialTab] = useState<string>('overview');
  const [isAddCustomerModalOpen, setIsAddCustomerModalOpen] = useState(false);
  const [addCustomerInitialData, setAddCustomerInitialData] = useState<AddCustomerInitialData | null>(null);
  const [partnerQuickModal, setPartnerQuickModal] = useState<PartnerQuickModalState | null>(null);
  const [isBulkImportModalOpen, setIsBulkImportModalOpen] = useState(false);
  const [isAddProductModalOpen, setIsAddProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isBulkImportProductsModalOpen, setIsBulkImportProductsModalOpen] = useState(false);
  const [isBulkActionModalOpen, setIsBulkActionModalOpen] = useState(false);
  const [isAddTaskModalOpen, setIsAddTaskModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [addTaskInitialData, setAddTaskInitialData] = useState<AddTaskInitialData | null>(null);

  // Analytics Filters State
  const [analyticsFilters, setAnalyticsFilters] = useState<AnalyticsFilters>({
    dateRange: {
      start: toLocalDateString(getMonthStart(new Date())),
      end: toLocalDateString(new Date())
    },
    selectedCustomer: 'all',
  });

  // Modal handlers
  const openDetailModal = useCallback((customer: Customer, initialTab: string = 'overview') => {
    setDetailModalCustomer(customer);
    setDetailModalInitialTab(initialTab);
    setIsDetailModalOpen(true);
  }, []);
  const closeDetailModal = useCallback(() => {
    setIsDetailModalOpen(false);
    setDetailModalCustomer(null);
  }, []);

  const openAddCustomerModal = useCallback((initialData?: AddCustomerInitialData | React.SyntheticEvent) => {
    const isInitialObj =
      initialData &&
      typeof initialData === 'object' &&
      !('nativeEvent' in initialData) &&
      ('state' in initialData || 'district' in initialData || 'monopolyStatus' in initialData);
    setAddCustomerInitialData(isInitialObj ? (initialData as AddCustomerInitialData) : null);
    setIsAddCustomerModalOpen(true);
  }, []);
  const closeAddCustomerModal = useCallback(() => {
    setIsAddCustomerModalOpen(false);
    setAddCustomerInitialData(null);
  }, []);

  const openPartnerQuickModal = useCallback(
    (customer: Customer, kind: PartnerQuickModalKind, prefillSalt?: string) => {
      setPartnerQuickModal({ customer, kind, prefillSalt });
    },
    [],
  );
  const closePartnerQuickModal = useCallback(() => {
    setPartnerQuickModal(null);
  }, []);

  const openAddProductModal = useCallback(() => {
    setEditingProduct(null);
    setIsAddProductModalOpen(true);
  }, []);
  const openEditProductModal = useCallback((product: Product) => {
    setEditingProduct(product);
    setIsAddProductModalOpen(true);
  }, []);
  const closeAddProductModal = useCallback(() => {
    setIsAddProductModalOpen(false);
    setEditingProduct(null);
  }, []);

  const openBulkImportProductsModal = useCallback(() => setIsBulkImportProductsModalOpen(true), []);
  const closeBulkImportProductsModal = useCallback(() => setIsBulkImportProductsModalOpen(false), []);

  const openBulkImportModal = useCallback(() => setIsBulkImportModalOpen(true), []);
  const closeBulkImportModal = useCallback(() => setIsBulkImportModalOpen(false), []);

  const openBulkActionModal = useCallback(() => setIsBulkActionModalOpen(true), []);
  const closeBulkActionModal = useCallback(() => setIsBulkActionModalOpen(false), []);

  const openAddTaskModal = useCallback((initialData?: AddTaskInitialData) => {
    if (initialData) {
      setAddTaskInitialData(initialData);
    }
    setIsAddTaskModalOpen(true);
  }, []);
  const closeAddTaskModal = useCallback(() => {
    setIsAddTaskModalOpen(false);
    setAddTaskInitialData(null);
  }, []);

  const openCommandPalette = useCallback(() => setIsCommandPaletteOpen(true), []);
  const closeCommandPalette = useCallback(() => setIsCommandPaletteOpen(false), []);

  const value: AppContextType = useMemo(() => ({
    ...crmData,
    isAnalyticsLoading: crmData.isAnalyticsLoading,
    searchQuery,
    setSearchQuery,
    updateCustomerFlag: crmData.updateCustomerFlag,
    kpiFilter,
    setKpiFilter,
    isDetailModalOpen,
    detailModalCustomer,
    detailModalInitialTab,
    openDetailModal,
    closeDetailModal,
    isAddCustomerModalOpen,
    addCustomerInitialData,
    openAddCustomerModal,
    closeAddCustomerModal,
    partnerQuickModal,
    openPartnerQuickModal,
    closePartnerQuickModal,
    isAddProductModalOpen,
    editingProduct,
    openAddProductModal,
    openEditProductModal,
    closeAddProductModal,
    isBulkImportProductsModalOpen,
    openBulkImportProductsModal,
    closeBulkImportProductsModal,
    isBulkImportModalOpen,
    openBulkImportModal,
    closeBulkImportModal,
    isBulkActionModalOpen,
    openBulkActionModal,
    closeBulkActionModal,
    isAddTaskModalOpen,
    openAddTaskModal,
    closeAddTaskModal,
    addTaskInitialData,
    isCommandPaletteOpen,
    openCommandPalette,
    closeCommandPalette,
    analyticsFilters,
    setAnalyticsFilters,
    remarks: crmData.remarks,
  }), [
    crmData, searchQuery, kpiFilter, isDetailModalOpen, detailModalCustomer,
    detailModalInitialTab, openDetailModal, closeDetailModal,
    isAddCustomerModalOpen, addCustomerInitialData, openAddCustomerModal, closeAddCustomerModal,
    partnerQuickModal, openPartnerQuickModal, closePartnerQuickModal,
    isAddProductModalOpen, editingProduct, openAddProductModal, openEditProductModal, closeAddProductModal,
    isBulkImportProductsModalOpen, openBulkImportProductsModal, closeBulkImportProductsModal,
    isBulkImportModalOpen, openBulkImportModal, closeBulkImportModal,
    isBulkActionModalOpen, openBulkActionModal, closeBulkActionModal,
    isAddTaskModalOpen, openAddTaskModal, closeAddTaskModal, addTaskInitialData,
    isCommandPaletteOpen, openCommandPalette, closeCommandPalette, analyticsFilters
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
