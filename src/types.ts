// types.ts
export type CustomerTier = 'Platinum' | 'Gold' | 'Silver' | 'Bronze' | 'Dead';
export type MonopolyStatus = 'Monopoly' | 'Non-Monopoly';

export interface CustomerTerritory {
  id?: string;
  customerId?: string;
  state: string;
  district: string;
  monopolyStatus: MonopolyStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface Customer {
  id: string;
  name: string; // Kept for backward compatibility, will be same as firmName
  firmName: string; // Business/Firm name
  personName: string; // Contact person name
  email?: string; // Email address
  contact: string;
  alternateContact?: string;
  avatar: string;
  tier: CustomerTier;
  monopolyStatus: MonopolyStatus; // Monopoly or Non-Monopoly (primary territory)
  state: string; // Primary state
  district: string; // Primary district
  town?: string; // Added for Call Mode (mapped to city)
  city?: string; // Explicit city field synced with Supabase
  pincode?: string; // Postal pincode for geocoding
  gstin?: string;
  dlExpiryDate?: string;
  dl20bExpiry?: string;
  dl21bExpiry?: string;
  agreementSigned?: boolean;
  agreementStatus?: string;
  coveredDivisions?: string[];
  openDivisions?: string[];
  lockedPincodes?: string[];
  monopolyExpiry?: string;
  monthlyPotential?: number;
  mrCount?: number;
  promoSpendYtd?: number;
  preferredPaymentMode?: string;
  chequeReturnCount?: number;
  latitude?: number;
  longitude?: number;
  territories?: CustomerTerritory[]; // All territories (loaded separately)
  salesThisMonth: number;
  avg6MoSales: number;
  totalSales?: number; // Added for Call Mode
  lastOrderDate?: string; // Added for Call Mode
  phone?: string; // Added for Call Mode
  segment?: string; // Added for Call Mode
  outstandingBalance: number;
  daysSinceLastOrder: number;
  lastUpdated: string; // ISO string
  flag?: 'Green' | 'Red'; // Added for Call Mode
  tags?: string[]; // Custom labels
}

export type PackagingArtworkStatus = 'Market Ready' | 'Artwork Approval' | 'Under Printing';
export type ProductLifecycleTag = 'Standard' | 'New Launch' | 'Seasonal Peak';

export interface Product {
  id: string;
  brandName: string;
  composition: string;
  mrp: number;
  purchaseRate: number;
  packing: string;
  segment?: string;
  hsnCode?: string;
  gstPercentage?: number;
  manufacturer?: string;
  vendorName?: string;
  batchMoq?: number;
  leadTimeDays?: number;
  safetyStockDays?: number;
  artworkStatus?: PackagingArtworkStatus;
  clinicalUses?: string[];
  lifecycleTag?: ProductLifecycleTag;
  peakSeasonMonths?: string[];
  status: 'Active' | 'Inactive';
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductFormData {
  brandName: string;
  composition: string;
  mrp: number;
  purchaseRate: number;
  packing: string;
  segment?: string;
  hsnCode?: string;
  gstPercentage?: number;
  manufacturer?: string;
  vendorName?: string;
  batchMoq?: number;
  leadTimeDays?: number;
  safetyStockDays?: number;
  artworkStatus?: PackagingArtworkStatus;
  clinicalUses?: string[];
  lifecycleTag?: ProductLifecycleTag;
  peakSeasonMonths?: string[];
  status: 'Active' | 'Inactive';
}

export type SpecialMoleculeLaunchStatus =
  | 'Logged'
  | 'Vendor Sourcing'
  | 'Approved for Launch'
  | 'Launched';

export interface SpecialMoleculeDemand {
  id: string;
  partnerId: string;
  executiveName: string;
  saltComposition: string;
  strength: string;
  dosageForm: string;
  packingType: string;
  estMonthlyBoxes: number;
  remark?: string;
  launchStatus: SpecialMoleculeLaunchStatus;
  createdAt: string;
}

export interface Sale {
  id: string;
  customerId: string;
  amount: number;
  date: string; // ISO string
}

export interface Remark {
  id: string;
  customerId: string;
  remark: string;
  timestamp: string; // ISO string
  user: string;
  sentiment?: 'Positive' | 'Neutral' | 'Negative' | 'Mixed';
}

export type TaskType =
  | 'Payment Collection'
  | 'Repeat Order Call'
  | 'Sample/Visual Aid Dispatch'
  | 'DL 20B/21B Renewal'
  | 'Monopoly Target Review'
  | 'General Follow-Up';

export type TaskPriority = 'High' | 'Medium' | 'Low';

export interface Task {
  id: string;
  customerId: string;
  customerName?: string;
  task: string;
  dueDate: string; // ISO string
  completed: boolean;
  taskType?: TaskType;
  priority?: TaskPriority;
  assignedExecutive?: string;
}

export interface Goal {
  id: string;
  customerId: string;
  title: string;
  targetAmount: number;
  currentAmount: number; // This will be calculated from sales
  deadline: string; // ISO string
  status: 'InProgress' | 'Achieved' | 'Missed';
}

export interface Milestone {
  id: string;
  goalId: string;
  description: string;
  targetDate: string; // ISO string
  completed: boolean;
}


export interface CustomerFormData {
  firmName: string;
  personName: string;
  email?: string;
  contact: string;
  alternateContact?: string;
  state: string;
  district: string;
  city?: string;
  pincode?: string;
  gstin?: string;
  dlExpiryDate?: string;
  dl20bExpiry?: string;
  dl21bExpiry?: string;
  agreementSigned?: boolean;
  agreementStatus?: string;
  coveredDivisions?: string[];
  openDivisions?: string[];
  lockedPincodes?: string[];
  monopolyExpiry?: string;
  monthlyPotential?: number;
  mrCount?: number;
  promoSpendYtd?: number;
  preferredPaymentMode?: string;
  chequeReturnCount?: number;
  tier: CustomerTier;
  monopolyStatus: MonopolyStatus;
  territories?: CustomerTerritory[]; // For multi-district support
  tags?: string[];
}

export interface ToastMessage {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

export interface UserSettings {
  id?: string;
  userId?: string;
  monthlyRevenueTarget: number;
  enterpriseSettings?: import('./lib/workspace').EnterpriseSettings;
  createdAt?: string;
  updatedAt?: string;
}

export interface HistoricalSnapshot {
  id?: string;
  date: string; // ISO string
  totalCustomers: number;
  activeCustomers: number;
  pendingOrders: number;
  totalOutstanding: number;
  totalSales: number;
}

export interface InvoiceItem {
  id?: string;
  invoiceId?: string;
  productName: string;
  pack: string;
  quantity: number;
  rate: number;
  amount: number;
}

export type InvoiceSourceTag = 'Manual CRM Entry' | 'Marg ERP Import' | 'PDF Scan';

export interface Invoice {
  id: string;
  customerId: string;
  invoiceNo: string;
  date: string; // ISO string
  totalAmount: number;
  taxableAmount?: number;
  gstAmount?: number;
  creditDays?: number;
  dueDate?: string;
  division?: string;
  transportLr?: string;
  sourceTag?: InvoiceSourceTag;
  pdfUrl?: string;
  items: InvoiceItem[];
  createdAt?: string;
}

export interface Payment {
  id: string;
  customerId: string;
  amount: number;
  date: string; // ISO string
  paymentMode: string;
  referenceNo?: string;
  createdAt?: string;
}

export interface SalesExecutive {
  id: string;
  name: string;
  contactNumber?: string;
  createdAt?: string;
}

export interface FranchiseClient {
  id: string;
  businessName: string;
  contactPerson: string;
  phoneWhatsapp: string;
  email?: string;
  assignedExecutiveId?: string;
  createdAt?: string;
}

export interface InteractionLog {
  id: string;
  clientId: string;
  channel: 'WhatsApp' | 'Call' | 'Email';
  interactionNotes: string;
  timestamp: string; // ISO string
}

export interface LoyaltyLedger {
  id: string;
  franchiseClientId: string;
  transactionType: string;
  points: number;
  description?: string;
  transactionDate?: string; // ISO string
}

export interface CustomerHealthSummary {
  customerId: string;
  firmName: string;
  outstandingBalance: number;
  bucket0_30: number;
  bucket31_60: number;
  bucket60Plus: number;
  overdueAmount: number;
  oldestOverdueInvoiceNo?: string | null;
  oldestOverdueDays?: number | null;
  avgPaymentDelayDays?: number | null;
  orderCount90d: number;
  daysSinceLastOrder: number;
  daysSinceLastRemark: number;
  hasCreditHold: boolean;
  dlRenewalDue: boolean;
  paymentScore: number;
  orderScore: number;
  engagementScore: number;
  healthScore: number;
  healthStatus: 'Healthy' | 'Watch' | 'At Risk';
  nextBestActionPriority: string;
  nextBestActionTitle: string;
  nextBestActionDesc: string;
  nextBestActionScript: string;
}

export type TemplateChannel = 'WhatsApp' | 'Email' | 'Both';
export type TemplateCategory = 'Overdue Reminder' | 'Scheme Offer' | 'Rate Card' | 'DL Renewal' | 'General';

export interface MessageTemplate {
  id: string;
  slug: string;
  name: string;
  channel: TemplateChannel;
  category: TemplateCategory;
  subjectTemplate?: string | null;
  bodyTemplate: string;
  outcomeTag: string;
  isActive: boolean;
}

export type QuoteStatus = 'Draft' | 'Sent' | 'Pending Approval' | 'Approved' | 'Exported' | 'Cancelled';

export interface QuoteItem {
  id?: string;
  quoteId?: string;
  productId?: string | null;
  brandName: string;
  packing?: string | null;
  quantity: number;
  freeSchemeUnits: number;
  ptrRate: number;
  gstPercentage: number;
  gstAmount: number;
  lineTotal: number;
}

export interface Quote {
  id: string;
  quoteNo: string;
  customerId: string;
  createdByExec?: string | null;
  status: QuoteStatus;
  subtotalAmount: number;
  gstAmount: number;
  totalAmount: number;
  notes?: string | null;
  margErpRef?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdAt: string;
  items: QuoteItem[];
}

export interface PaymentCommitment {
  id: string;
  customerId: string;
  remarkId?: string | null;
  promisedAmount?: number | null;
  promisedDate: string;
  paymentMode?: string | null;
  status: 'Promised' | 'Received' | 'Missed' | 'Cancelled';
  extractedBy: 'ai' | 'manual';
  confidenceNote?: string | null;
  createdByExec?: string | null;
  createdAt: string;
}

export interface ClientProductIntelligenceRow {
  customerId: string;
  productId?: string | null;
  productKey: string;
  brandName: string;
  packing?: string | null;
  segment?: string | null;
  ptrRate: number;
  schemeLabel: string;
  units90d: number;
  revenue90d: number;
  unitsPrior90d: number;
  revenuePrior90d: number;
  totalUnits: number;
  totalRevenue: number;
  lastOrderDate?: string | null;
  daysSinceLastOrder: number;
  deltaPct: number;
  isDeclining: boolean;
}

export interface CompanyTopSkuRow {
  productId?: string | null;
  productKey: string;
  brandName: string;
  packing?: string | null;
  segment?: string | null;
  ptrRate: number;
  schemeLabel: string;
  units90d: number;
  revenue90d: number;
  totalUnits: number;
  totalRevenue: number;
  buyerCount: number;
  nationalRank: number;
}

export interface SalesTimeseriesPoint {
  periodKey: string;
  periodLabel: string;
  periodStart: string;
  currentAmount: number;
  prevYearAmount: number;
  orderCount: number;
}



