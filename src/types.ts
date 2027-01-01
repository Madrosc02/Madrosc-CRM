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
  preferredTransport?: string;
  transportRemark?: string;
  deliveryDiffFromDl?: boolean;
  deliveryAddress?: string;
  deliveryPincode?: string;
  pinnedRemarkIds?: string[];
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
  openingBalanceBf?: number;
  openingBalanceDate?: string;
  daysSinceLastOrder: number | null;
  lastUpdated: string; // ISO string
  nextFollowUpAt?: string | null;
  nextFollowUpOwnerId?: string | null;
  nextFollowUpNote?: string | null;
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
  /** Legacy Franchise Selling Rate column (kept synced with sellingRate) */
  purchaseRate: number;
  /** Explicit Franchise Selling Rate from Product Sheet */
  sellingRate?: number;
  /** Internal Purchase Cost entered in Product Sheet (strictly Super Admin only) */
  purchaseCost?: number;
  schemeText?: string;
  stockQty?: number;
  packing: string;
  segment?: string;
  hsnCode?: string;
  gstPercentage?: number;
  manufacturer?: string;
  manufacturerName?: string;
  indicationSummary?: string;
  searchKeywords?: string[];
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
  sellingRate?: number;
  purchaseCost?: number;
  schemeText?: string;
  stockQty?: number;
  packing: string;
  segment?: string;
  hsnCode?: string;
  gstPercentage?: number;
  manufacturer?: string;
  manufacturerName?: string;
  indicationSummary?: string;
  searchKeywords?: string[];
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

export type DataAuthoritySource = 'marg_erp' | 'proforma_conversion' | 'manual_crm';

export type MargBatchSyncType = 'sales' | 'payments' | 'item_sales' | 'combined';
export type MargBatchReplaceScope = 'date_window' | 'all_history';

export interface MargSyncBatch {
  id: string;
  uploadedBy?: string | null;
  uploadedByName?: string | null;
  fileName?: string | null;
  syncType: MargBatchSyncType;
  replaceScope: MargBatchReplaceScope;
  dateFrom?: string | null;
  dateTo?: string | null;
  insertedCount: number;
  supersededSalesCount: number;
  supersededPaymentsCount: number;
  supersededProvisionalCount: number;
  status: 'completed' | 'rolled_back';
  createdAt: string;
  rolledBackAt?: string | null;
}

export interface Sale {
  id: string;
  customerId: string;
  amount: number;
  date: string; // ISO string
  linkedInvoiceId?: string | null;
  sourceProformaId?: string | null;
  isProvisionalCrmSale?: boolean;
  dataSource?: DataAuthoritySource;
  isProvisional?: boolean;
  isSuperseded?: boolean;
  syncBatchId?: string | null;
  supersededByBatchId?: string | null;
  supersededAt?: string | null;
  editedAt?: string | null;
  editedBy?: string | null;
  editReason?: string | null;
  editCount?: number;
  voidReason?: string | null;
  notes?: string | null;
}

export interface Remark {
  id: string;
  customerId: string;
  remark: string;
  timestamp: string; // ISO string
  user: string;
  sentiment?: 'Positive' | 'Neutral' | 'Negative' | 'Mixed';
  isPinned?: boolean;
  pinnedAt?: string | null;
  pinnedBy?: string | null;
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
  preferredTransport?: string;
  transportRemark?: string;
  deliveryDiffFromDl?: boolean;
  deliveryAddress?: string;
  deliveryPincode?: string;
  pinnedRemarkIds?: string[];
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

export type InvoiceSourceTag = 'Manual CRM Entry' | 'Marg ERP Import' | 'PDF Scan' | 'CRM Proforma Sale';

export type ReconciliationSource =
  | 'CRM'
  | 'MARG_RECONCILED'
  | 'MARG_IMPORTED'
  | 'SUPERSEDED_BY_MARG';

export interface InvoiceLineItem {
  id?: string;
  invoiceId?: string;
  customerId: string;
  productId?: string | null;
  brandName: string;
  batchNo?: string;
  expiryDate?: string;
  qty: number;
  freeQty: number;
  rate: number;
  discountPct: number;
  gstPct: number;
  lineTotal: number;
  unitLandingCostSnapshot?: number | null;
  dataSource?: DataAuthoritySource;
  isProvisional?: boolean;
  isSuperseded?: boolean;
  skuSource?: 'marg_erp' | 'proforma_reference';
  syncBatchId?: string | null;
  supersededByBatchId?: string | null;
  supersededAt?: string | null;
  fulfillmentStatus?: 'Marg Billed' | 'Packed' | 'LR Dispatched' | 'Delivered' | 'Claim Raised';
  deliveredAt?: string | null;
  fulfillmentUpdatedBy?: string | null;
  isDemo?: boolean;
  createdAt?: string;
}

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
  gstInvoiceFileUrl?: string;
  biltyFileUrl?: string;
  biltyLrNumber?: string;
  transporterName?: string;
  dispatchDate?: string;
  casesCount?: number;
  reconciliationSource?: ReconciliationSource;
  margVoucherRef?: string;
  sourceProformaId?: string | null;
  isProvisionalCrmSale?: boolean;
  dataSource?: DataAuthoritySource;
  isProvisional?: boolean;
  isSuperseded?: boolean;
  syncBatchId?: string | null;
  supersededByBatchId?: string | null;
  supersededAt?: string | null;
  fulfillmentStatus?: 'Marg Billed' | 'Packed' | 'LR Dispatched' | 'Delivered' | 'Claim Raised';
  deliveredAt?: string | null;
  fulfillmentUpdatedBy?: string | null;
  editedAt?: string | null;
  editedBy?: string | null;
  editReason?: string | null;
  editCount?: number;
  voidReason?: string | null;
  notes?: string | null;
  isDemo?: boolean;
  items: InvoiceItem[];
  lineItems?: InvoiceLineItem[];
  createdAt?: string;
}

export interface Payment {
  id: string;
  customerId: string;
  amount: number;
  date: string; // ISO string
  paymentMode: string;
  referenceNo?: string;
  proofFileUrl?: string;
  sourceMessageText?: string;
  utrReference?: string;
  bankName?: string;
  reconciliationSource?: ReconciliationSource;
  margVoucherRef?: string;
  sourceProformaId?: string | null;
  isProvisionalCrmSale?: boolean;
  dataSource?: DataAuthoritySource;
  isProvisional?: boolean;
  isSuperseded?: boolean;
  syncBatchId?: string | null;
  supersededByBatchId?: string | null;
  supersededAt?: string | null;
  fulfillmentStatus?: 'Marg Billed' | 'Packed' | 'LR Dispatched' | 'Delivered' | 'Claim Raised';
  deliveredAt?: string | null;
  fulfillmentUpdatedBy?: string | null;
  editedAt?: string | null;
  editedBy?: string | null;
  editReason?: string | null;
  editCount?: number;
  voidReason?: string | null;
  notes?: string | null;
  isDemo?: boolean;
  createdAt?: string;
}

export interface LedgerEntryAuditLog {
  id: string;
  customerId: string;
  secondaryCustomerId?: string | null;
  entityType: 'invoice' | 'payment' | 'sale' | 'opening_balance' | 'balance_sync';
  entityId?: string | null;
  action: 'edit' | 'void' | 'restore' | 'transfer_party' | 'opening_balance' | 'balance_sync';
  isMargEntry: boolean;
  voucherNo?: string | null;
  reason: string;
  beforeJson?: Record<string, any> | null;
  afterJson?: Record<string, any> | null;
  changedBy?: string | null;
  changedByName: string;
  changedByRole: string;
  createdAt: string;
}

export interface MargLedgerReconciliation {
  id: string;
  customerId: string;
  fileName: string;
  periodFrom: string;
  periodTo: string;
  margOpeningBalance: number;
  margClosingBalance: number;
  crmPreviousBalance: number;
  matchedCount: number;
  correctedCount: number;
  importedFromMargCount: number;
  supersededCrmCount: number;
  reconciledBy: string;
  isDemo?: boolean;
  createdAt: string;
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
  daysSinceLastOrder: number | null;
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
  daysSinceLastOrder: number | null;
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

// ============================================================================
// PHASE 2: LEADS & GROWTH ACQUISITION TYPES
// ============================================================================

export type LeadSource =
  | 'Meta Ads'
  | 'IndiaMART'
  | 'PharmaHopers'
  | 'TradeIndia'
  | 'Website'
  | 'Referral'
  | 'Walk-In / Direct'
  | 'Bulk CSV'
  | (string & {});

export type LeadBusinessProfile =
  | 'Prospect · Wholesale Medical'
  | 'Prospect · Retail Chemist'
  | 'Prospect · Field MR Startup'
  | 'Prospect · Institutional Buyer'
  | 'Existing Pharma Distributor'
  | 'Retail Chemist Upgrading'
  | 'Experienced MR Starting PCD'
  | 'Hospital Supplier'
  | 'Other';

export type LeadLicenseReadiness =
  | 'Verified 20B/21B + GST'
  | 'Applied / Under Process'
  | 'Third-Party Billing Tie-Up';

export type LeadStage =
  | 'New'
  | 'Qualified'
  | 'Price List / Sample Kit Sent'
  | 'Pitching & Negotiation'
  | 'Monopoly Reserved'
  | 'Converted'
  | 'Lost';

export type LeadLostReason =
  | 'Wrong Number / Invalid Lead'
  | 'Not Interested / Refused'
  | 'District Locked'
  | 'Price / Margin Mismatch'
  | 'No Drug License'
  | 'Already Existing Partner'
  | 'Competitor Chosen'
  | 'Unresponsive (3+ Attempts)'
  | 'Unresponsive (7+ Attempts)'
  | 'Unresponsive'
  | 'Non-Pharma / Spam'
  | 'Duplicate Inquiry'
  | 'Low Investment'
  | 'Credit Terms'
  | 'MOQ Issue'
  | 'Product Range Gap'
  | 'Deferred Plan'
  | 'Legacy / Uncategorized'
  | 'Other';

export type LeadActivityType =
  | 'Call'
  | 'WhatsApp Pitch'
  | 'Price List Shared'
  | 'Sample Kit Dispatched'
  | 'Monopoly Reserved'
  | 'Stage Change'
  | 'Note'
  | 'Re-Inquiry Merged'
  | 'Collateral Shared'
  | 'Proforma Generated'
  | 'Rate Approval';

export type LeadKitType =
  | 'Product Catalogue & Price List'
  | 'Visual Aid + Product Samples'
  | 'Complete PCD Starter Kit';

export type LeadDeliveryStatus = 'Packed' | 'In Transit' | 'Delivered' | 'RTO';

export type DistrictAvailabilityStatus =
  | 'Locked'
  | 'Monopoly Reserved'
  | 'Non-Monopoly Open'
  | 'Vacant - Monopoly Available';

export interface Lead {
  id: string;
  leadCode: string;
  firmName: string;
  contactPerson: string;
  phoneNormalized: string;
  alternatePhone?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  state: string | null;
  district: string | null;
  cityTown?: string | null;
  locationConfirmed?: boolean;
  rawLocationHint?: string | null;
  firmNameConfirmed?: boolean;
  source: LeadSource;
  campaignName?: string | null;
  businessProfile: LeadBusinessProfile;
  licenseReadiness: LeadLicenseReadiness;
  gstin?: string | null;
  dl20bNumber?: string | null;
  dl20bExpiry?: string | null;
  dl21bNumber?: string | null;
  dl21bExpiry?: string | null;
  expectedFirstOrderValue: number;
  interestedSegments: string[];
  demandedMolecules: string[];
  demandNotes?: string | null;
  readinessScore: number;
  callAttempts: number;
  callsConnected: number;
  lastCallDisposition?: string | null;
  sequenceId?: string | null;
  sequenceStep: number;
  nextBestAction?: string | null;
  stage: LeadStage;
  lostReason?: LeadLostReason | null;
  assignedTo: string;
  assignedAt: string;
  firstContactedAt?: string | null;
  nextFollowupAt?: string | null;
  nextFollowupOwnerId?: string | null;
  nextFollowupNote?: string | null;
  slaBreached: boolean;
  territoryLockType?: MonopolyStatus | null;
  monopolyReservedUntil?: string | null;
  convertedClientId?: string | null;
  convertedCustomerId?: string | null;
  convertedAt?: string | null;
  convertedBy?: string | null;
  allocatedCrmExecutive?: string | null;
  whatsappOptIn: boolean;
  deadReasonCategory?: DeadReasonCategory | null;
  deadReasonCode?: DeadReasonCode | null;
  deadNote?: string | null;
  markedDeadAt?: string | null;
  duplicateOfLeadId?: string | null;
  metaCampaignName?: string | null;
  metaAdName?: string | null;
  transferredAt?: string | null;
  transferredFrom?: string | null;
  transferredBy?: string | null;
  transferReason?: string | null;
  reactivatedAt?: string | null;
  reactivatedBy?: string | null;
  pendingReinquiryAlert?: boolean;
  pendingReinquiryNote?: string | null;
  consentSource: string;
  consentCapturedAt: string;
  doNotDisturb: boolean;
  optOutReason?: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeadFormData {
  firmName: string;
  contactPerson: string;
  phoneNormalized: string;
  alternatePhone?: string;
  whatsappNumber?: string;
  email?: string;
  state?: string | null;
  district?: string | null;
  cityTown?: string | null;
  locationConfirmed?: boolean;
  rawLocationHint?: string | null;
  firmNameConfirmed?: boolean;
  source: LeadSource;
  campaignName?: string;
  businessProfile: LeadBusinessProfile;
  licenseReadiness: LeadLicenseReadiness;
  gstin?: string;
  dl20bNumber?: string;
  dl20bExpiry?: string;
  dl21bNumber?: string;
  dl21bExpiry?: string;
  expectedFirstOrderValue: number;
  interestedSegments: string[];
  demandedMolecules?: string[];
  demandNotes?: string;
  assignedTo: string;
  nextFollowupAt?: string;
  whatsappOptIn?: boolean;
  consentSource?: string;
}

export interface LeadActivity {
  id: string;
  leadId: string;
  activityType: LeadActivityType;
  outcome?: string | null;
  notes?: string | null;
  performedBy: string;
  durationSeconds?: number;
  isConnected?: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface LeadSampleDispatch {
  id: string;
  leadId: string;
  kitType: LeadKitType;
  courierPartner: string;
  awbNumber?: string | null;
  dispatchDate: string;
  deliveryStatus: LeadDeliveryStatus;
  isDemo: boolean;
  createdAt: string;
}

export interface DistrictAvailabilityInfo {
  state: string;
  district: string;
  isUt?: boolean;
  availabilityStatus: DistrictAvailabilityStatus;
  lockedByName?: string | null;
  entityType?: 'Client' | 'Lead' | null;
  assignedTo?: string | null;
  reservedUntil?: string | null;
  hoursRemaining?: number | null;
  nonMonopolyCount: number;
  activeLeadCount?: number;
}

export interface LeadDuplicateMatch {
  matchType: 'CLIENT' | 'LEAD' | 'NONE';
  id?: string;
  name?: string;
  status?: string;
  district?: string;
  state?: string;
  leadCode?: string;
  firmName?: string;
  stage?: LeadStage;
  assignedTo?: string;
}

export interface ConvertLeadPayload {
  leadId: string;
  gstin: string;
  dl20bNumber: string;
  dl20bExpiry: string;
  dl21bNumber: string;
  dl21bExpiry: string;
  state: string;
  district: string;
  territoryLockType: MonopolyStatus;
  creditLimit: number;
  creditDays: number;
  paymentTerms: string;
  allocatedCrmExecutive: string;
  adminOverride: boolean;
}

export interface PitchCatalogProduct {
  id: string;
  brandName: string;
  composition: string;
  mrp: number;
  ptr: number;
  pts: number;
  packing: string;
  segment: string;
  hsnCode?: string;
  gstPercentage: number;
  schemeLabel: string;
  stockQty?: number | null;
  stockStatus?: 'In Stock' | 'Low Stock' | 'Out of Stock';
  indicationSummary?: string;
  searchKeywords?: string[];
  isNewLaunch?: boolean;
  isSlowMovingOffer?: boolean;
  clinicalUses: string[];
  lifecycleTag: ProductLifecycleTag;
  peakSeasonMonths: string[];
  status: 'Active' | 'Inactive';
  demandRank?: number;
  unitsSold90d?: number;
  demandTier?: string;
}

export type PitchAssetType = 'USP' | 'FRANCHISE_OFFER';

export interface CompanyPitchAsset {
  id: string;
  assetType: PitchAssetType;
  title: string;
  description: string;
  badgeTag: string;
  whatsappSnippet: string;
  sortOrder: number;
  isActive: boolean;
  isDemo: boolean;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AcquisitionSequenceStep {
  step: number;
  day: number;
  channel: 'Call' | 'WhatsApp' | 'Sample Kit' | 'Proforma';
  title: string;
  goal: string;
}

export interface AcquisitionSequence {
  id: string;
  name: string;
  targetProfile: string;
  steps: AcquisitionSequenceStep[];
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface AcquisitionChannelSpend {
  id: string;
  monthKey: string;
  source: LeadSource;
  spendAmount: number;
  isDemo: boolean;
}

export type BattlecardCategory =
  | 'Price / Rate Comparison'
  | 'Credit Terms Demand'
  | 'Competitor Brand Switch'
  | 'Drug License / GST Delay'
  | 'Monopoly Territory Query';

export interface AcquisitionBattlecard {
  id: string;
  category: BattlecardCategory;
  objectionTrigger: string;
  counterTalkingPoints: string[];
  commercialProof: string;
  whatsappProofSnippet: string;
  sortOrder: number;
  isActive: boolean;
  isDemo: boolean;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CollateralType =
  | 'Segment Visual Aid'
  | 'Product Price List'
  | 'WHO-GMP / ISO Certificate'
  | 'Sample Box Showcase'
  | 'Company Profile Deck';

export interface AcquisitionCollateral {
  id: string;
  title: string;
  collateralType: CollateralType;
  segment: string;
  fileUrl: string;
  summaryNote: string;
  whatsappCaption: string;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface CollateralShareEvent {
  id: string;
  collateralId: string;
  leadId: string;
  sharedBy: string;
  sharedVia: 'WhatsApp' | 'Email' | 'Link Copy';
  shareToken: string;
  openedAt?: string | null;
  openCount: number;
  isDemo: boolean;
  createdAt: string;
}

export type WhitespaceOpportunityTier =
  | 'High-Priority Expansion'
  | 'Active Demand'
  | 'Saturated / Locked'
  | 'Monitor';

export interface TerritoryWhitespaceInfo extends DistrictAvailabilityInfo {
  inquiryCount30d: number;
  pipelineValue30d: number;
  statePartnerCount: number;
  stateSalesMtd: number;
  whitespaceScore: number;
  opportunityTier: WhitespaceOpportunityTier;
}

export interface PublicCollateralViewPayload {
  eventId: string;
  shareToken: string;
  sharedBy: string;
  sharedVia: string;
  openedAt?: string | null;
  openCount: number;
  sharedAt: string;
  collateralId: string;
  title: string;
  collateralType: CollateralType;
  segment: string;
  fileUrl: string;
  summaryNote: string;
  whatsappCaption: string;
  prospectFirm: string;
  district: string;
  state: string;
}

export interface AcquisitionTarget {
  id: string;
  monthKey: string;
  executiveName: string;
  targetRevenue: number;
  targetConversions: number;
  isDemo: boolean;
  updatedAt?: string;
}

export type AcquisitionTaskPriority = 'High' | 'Medium' | 'Low';
export type AcquisitionTaskStatus =
  | 'Pending'
  | 'In Progress'
  | 'Replied / Approved'
  | 'Completed';

export interface AcquisitionTask {
  id: string;
  title: string;
  description: string;
  priority: AcquisitionTaskPriority;
  dueAt: string;
  status: AcquisitionTaskStatus;
  createdBy: string;
  assignedTo: string;
  entityType?: 'LEAD' | 'CLIENT' | null;
  entityId?: string | null;
  entityName?: string | null;
  entityPhone?: string | null;
  assigneeResponse?: string | null;
  respondedAt?: string | null;
  reminderCount: number;
  lastRemindedAt?: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedSearchPartyResult {
  entityType: 'LEAD' | 'CLIENT';
  id: string;
  code: string;
  firmName: string;
  contactPerson: string;
  phone: string;
  district: string;
  state: string;
  stageOrStatus: string;
}

export type GiftCategory =
  | 'Electronics'
  | 'Gold / Bullion'
  | 'Travel'
  | 'Vehicle'
  | 'Cash / Credit Note';

export interface YearlyIncentiveSlab {
  id: string;
  financialYear: string;
  slabName: string;
  minAnnualTurnover: number;
  maxAnnualTurnover?: number | null;
  incentivePercent: number;
  bonusReward: string;
  giftArticleName?: string | null;
  giftCategory?: GiftCategory | string | null;
  giftImageUrl?: string | null;
  appliesTo?: 'BOTH' | 'LEAD' | 'CLIENT';
  description: string;
  sortOrder: number;
  isActive: boolean;
  isDemo: boolean;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClientProductBillingSummaryRow {
  productId: string | null;
  brandName: string;
  composition: string;
  segment: string;
  totalBills: number;
  totalQty: number;
  totalBilledValue: number;
  avgSellingRate: number;
  avgMarginPct: number | null;
  lastBilledDate: string;
  last3mAvgValue: number;
  prior3mAvgValue: number;
  isDeclining3m: boolean;
}

export interface ClientProductBillHistoryRow {
  invoiceNumber: string;
  invoiceDate: string;
  batchNo: string;
  expiryDate: string;
  qty: number;
  freeQty: number;
  rate: number;
  lineTotal: number;
  marginPct: number | null;
}

export interface ProformaItem {
  productId: string;
  brandName: string;
  composition: string;
  hsnCode: string;
  packing: string;
  mrp?: number;
  qty: number;
  freeQty: number;
  schemeLabel: string;
  standardRate: number;
  appliedRate: number;
  discountPct: number;
  gstPct: number;
  taxableAmount: number;
  gstAmount: number;
  lineTotal: number;
  requiresApproval: boolean;
  rateSourceNote?: string;
}

export type ProformaWorkspace = 'partner_crm' | 'acquisition';

export type ProformaStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Sent'
  | 'Accepted'
  | 'Approved'
  | 'Shared'
  | 'Converted'
  | 'Expired'
  | 'Cancelled';

export interface LeadProforma {
  id: string;
  proformaNumber: string;
  workspace?: ProformaWorkspace;
  leadId?: string | null;
  customerId?: string | null;
  entityContext?: 'LEAD' | 'CLIENT';
  billToFirm: string;
  billToContact: string;
  billToPhone: string;
  billToAddress: string;
  billToDistrict: string;
  billToState: string;
  billToGstin?: string | null;
  billToDl20b?: string | null;
  billToDl21b?: string | null;
  rateBasis: 'PTS' | 'PTR';
  items: ProformaItem[];
  subtotalAmount: number;
  freeGoodsValue: number;
  taxableAmount: number;
  taxType: 'CGST_SGST' | 'IGST';
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  roundOff: number;
  grandTotal: number;
  freightAmount?: number;
  freightGstPct?: number;
  freightGstAmount?: number;
  freightNote?: string | null;
  validityDays: number;
  paymentTerms: string;
  notes: string;
  status: ProformaStatus;
  approvalId?: string | null;
  createdBy: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deleteReason?: string | null;
  revisionNo?: number;
  lastEditedAt?: string | null;
  lastEditedBy?: string | null;
  cancelReason?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  margBillNo?: string | null;
  convertedAt?: string | null;
  convertedSaleId?: string | null;
  convertedInvoiceId?: string | null;
  convertedCustomerId?: string | null;
  conversionMode?: 'partner_sale' | 'lead_onboarding' | null;
  finalizedByMarg?: boolean;
  finalizedMargBatchId?: string | null;
  finalizedMargAt?: string | null;
  creditLightStatus?: 'green' | 'amber' | 'red' | null;
  creditScore?: number | null;
  creditOverrideReason?: string | null;
  creditOverrideBy?: string | null;
  creditOverrideAt?: string | null;
}

export interface ConvertPartnerPiResult {
  success: boolean;
  saleId: string;
  invoiceId: string;
  customerId: string;
  proformaNo: string;
  invoiceNo: string;
  isProvisional: boolean;
  grandTotal: number;
  skuCount: number;
}

export interface OnboardLeadAndConvertPayload {
  leadId: string;
  proformaId?: string | null;
  firmName: string;
  contactName: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state: string;
  dl20bNumber?: string | null;
  dl21bNumber?: string | null;
  gstin?: string | null;
  isMonopoly: boolean;
  monopolyDistricts: Array<{ state: string; district: string }>;
  assignedExecutiveId?: string | null;
  assignedExecutiveName: string;
  saleDate?: string;
  margBillNo?: string | null;
  overrideConflict?: boolean;
}

export interface OnboardLeadAndConvertResult {
  success: boolean;
  customerId: string;
  saleId: string | null;
  invoiceId: string | null;
  leadId: string;
  proformaNo: string | null;
  invoiceNo: string | null;
  isProvisional: boolean;
  grandTotal: number;
  skuCount: number;
  assignedExecutiveName: string;
}

export type RateApprovalRequestType =
  | 'Special SKU Rate'
  | 'Extra Scheme Slab'
  | 'Additional Cash Discount'
  | 'Credit Exception'
  | 'Bonus Promo Kit';

export type RateApprovalStatus = 'Pending' | 'Approved' | 'Counter-Offered' | 'Rejected';

export interface AcquisitionRateApproval {
  id: string;
  requestCode: string;
  leadId: string;
  proformaId?: string | null;
  requestType: RateApprovalRequestType;
  productSummary: string;
  standardOffer: string;
  requestedOffer: string;
  expectedOrderValue: number;
  justification: string;
  requestedBy: string;
  routedTo: 'Team Lead' | 'Management';
  status: RateApprovalStatus;
  decisionNote?: string | null;
  decidedBy?: string | null;
  decidedAt?: string | null;
  validUntil?: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// PHASE 11F: SUPER ADMIN ACQUISITION INTELLIGENCE HUB TYPES
// ============================================================================

export type DeadReasonCategory =
  | 'contact_junk'
  | 'eligibility'
  | 'commercial_loss'
  | 'legacy_uncategorized';

export type DeadReasonCode =
  | 'invalid_wrong_number'
  | 'non_pharma_spam'
  | 'duplicate_inquiry'
  | 'unresponsive_7x'
  | 'no_drug_license'
  | 'district_already_booked'
  | 'low_investment'
  | 'price_rate_high'
  | 'credit_terms'
  | 'moq_issue'
  | 'product_range_gap'
  | 'joined_competitor'
  | 'deferred_plan'
  | 'legacy_uncategorized';

export interface AcquisitionIntelligenceSettings {
  unresponsive_streak_threshold: number;
  negotiation_stall_days: number;
  speed_to_lead_warn_mins: number;
  speed_to_lead_crit_mins: number;
  lpi_expiry_warn_hours: number;
}

export interface SuperAdminIntelligenceSummary {
  raw_leads: number;
  unique_leads: number;
  duplicate_junk_count: number;
  dl_qualified_count: number;
  dl_qualified_pct: number;
  booked_district_count: number;
  qualified_base_count: number;
  unassigned_count: number;
  negotiating_count: number;
  negotiating_value: number;
  negotiating_avg_days: number;
  negotiating_stalled_count: number;
  lpi_shared_count: number;
  lpi_quoted_value: number;
  lpi_expiring_count: number;
  lpi_to_order_pct: number;
  unresponsive_count: number;
  dead_count: number;
  dead_pct_of_closed: number;
  dead_lost_lpi_value: number;
  onboarded_count: number;
  total_first_bill_value: number;
  avg_first_bill: number;
  raw_conversion_pct: number;
  qualified_conversion_pct: number;
  median_speed_to_lead_mins: number | null;
  weighted_pipeline_forecast: number;
  total_ad_spend: number;
  overall_roas: number;
  cost_per_partner: number;
  top_dead_reason_code: DeadReasonCode | string | null;
  price_skew_flag: boolean;
}

export interface SuperAdminExecutiveRow {
  executive: string;
  assigned: number;
  connected_pct: number;
  median_speed_to_lead_mins: number | null;
  negotiating: number;
  lpi_shared_count: number;
  lpi_quoted_value: number;
  unresponsive_7x: number;
  dead_count: number;
  dead_pct: number;
  is_dead_outlier: boolean;
  onboarded_count: number;
  first_bill_value: number;
  raw_conv_pct: number;
  qual_conv_pct: number;
  repeat_90d_pct: number;
  stall_alerts: number;
}

export interface SuperAdminSourceRow {
  source: string;
  raw_leads: number;
  junk_invalid_count: number;
  junk_pct: number;
  booked_district_count: number;
  qualified_pool_count: number;
  dl_qualified_pct: number;
  negotiating: number;
  lpi_shared: number;
  lpi_quoted_value: number;
  unresponsive_7x: number;
  dead_count: number;
  dead_pct: number;
  onboarded_count: number;
  raw_conv_pct: number;
  qual_conv_pct: number;
  first_bill_value: number;
  avg_first_bill: number;
  rev_per_100_leads: number;
  median_speed_to_lead_mins: number | null;
  ad_spend: number;
  cost_per_lead: number;
  cost_per_qualified: number;
  cost_per_partner: number;
  first_bill_roas: number;
}

export interface SuperAdminFunnelStageRow {
  stage: LeadStage;
  count: number;
  median_days: number;
  pipeline_value: number;
}

export interface SuperAdminDeadReasonRow {
  category: DeadReasonCategory;
  reason_code: DeadReasonCode;
  count: number;
  pct: number;
  lost_lpi_value: number;
}

export interface SuperAdminVacantHotspotRow {
  state: string;
  district: string;
  inquiry_count: number;
  unique_firms: number;
  top_source: string;
  pipeline_value: number;
}

export interface SuperAdminCriticalAlertItem {
  id: string;
  lead_code: string;
  firm_name: string;
  state: string | null;
  district: string | null;
  executive: string;
  phone_normalized: string;
  consecutive_unanswered_streak?: number;
  days_in_stage?: number;
  lpi_total?: number;
  expected_first_order_value?: number;
  latest_lpi_number?: string | null;
  latest_lpi_at?: string | null;
  last_connected_at?: string | null;
}

export interface SuperAdminLeadIntelligencePayload {
  settings: AcquisitionIntelligenceSettings;
  summary: SuperAdminIntelligenceSummary;
  by_executive: SuperAdminExecutiveRow[];
  by_source: SuperAdminSourceRow[];
  funnel_stages: SuperAdminFunnelStageRow[];
  dead_autopsy: {
    total_dead: number;
    price_skew_flag: boolean;
    price_pct_of_commercial: number;
    reasons: SuperAdminDeadReasonRow[];
  };
  district_demand: {
    booked_inquiries: number;
    vacant_inquiries: number;
    vacant_hotspots: SuperAdminVacantHotspotRow[];
  };
  critical_alerts: {
    unresponsive_7x: SuperAdminCriticalAlertItem[];
    stalled_negotiations: SuperAdminCriticalAlertItem[];
    expiring_lpis: SuperAdminCriticalAlertItem[];
  };
  filter_options: {
    executives: string[];
    sources: string[];
    states: string[];
  };
}

export type ExplorerBucketKey =
  | 'all'
  | 'negotiating'
  | 'lpi_shared'
  | 'unresponsive_7x'
  | 'dead'
  | 'onboarded'
  | 'unassigned'
  | 'junk_duplicates';

export interface SuperAdminLeadExplorerRow {
  id: string;
  lead_code: string;
  firm_name: string;
  contact_person: string;
  phone_normalized: string;
  state: string | null;
  district: string | null;
  city_town: string | null;
  source: string;
  campaign_name?: string | null;
  meta_campaign_name?: string | null;
  meta_ad_name?: string | null;
  executive: string;
  license_readiness: string;
  is_booked_district: boolean;
  stage: LeadStage;
  days_old: number;
  days_in_stage: number;
  consecutive_unanswered_streak: number;
  last_connected_at?: string | null;
  last_call_disposition?: string | null;
  speed_to_lead_mins?: number | null;
  lpi_number?: string | null;
  lpi_total: number;
  first_bill_amount: number;
  first_bill_source?: string | null;
  dead_reason_category?: DeadReasonCategory | null;
  dead_reason_code?: DeadReasonCode | null;
  dead_note?: string | null;
  lost_reason?: string | null;
  demand_notes?: string | null;
  duplicate_of_lead_id?: string | null;
  expected_first_order_value: number;
  created_at: string;
}




