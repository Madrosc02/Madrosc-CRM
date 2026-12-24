export type RegulatoryCategory =
  | 'Drug / Pharma'
  | 'Nutraceutical / FSSAI'
  | 'Ayurvedic'
  | 'Cosmetic';

export type ApprovalType =
  | 'State FDA'
  | 'DCGI'
  | 'FSSAI'
  | 'Ayush'
  | 'Cosmetic';

export type ScheduleMStatus =
  | 'Verified Compliant'
  | 'Audit Pending'
  | 'Upgrade In Progress'
  | 'High Risk - PO Blocked';

export type PurchaseOrderType = 'New Order' | 'Repeat Order';

export type PurchaseRegulatoryScope =
  | 'Drug / Pharma'
  | 'Nutraceutical / FSSAI'
  | 'Ayurvedic'
  | 'Mixed';

export type PurchaseProductionStage =
  | 'PO Issued'
  | 'Confirmed on Mail'
  | 'Artwork & Cylinder Pending'
  | 'Artwork Approved'
  | 'Under Production'
  | 'QC / COA Ready'
  | 'Dispatched / Bilty'
  | 'GRN Received in Marg'
  | 'Cancelled';

export type PurchaseGstMode = 'CGST_SGST' | 'IGST';

export interface VendorDepartmentContact {
  id: string;
  department: string;
  name: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  notes?: string;
}

export interface Manufacturer {
  id: string;
  manufacturer_name: string;
  plant_address: string | null;
  office_address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  contact_person: string | null;
  secondary_contact: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  gstin: string | null;
  mfg_license_no: string | null;
  mfg_license_expiry: string | null;
  certifications: string[];
  certification_expiry: string | null;
  segments: string[];
  payment_terms: string | null;
  lead_time_new_days: number | null;
  lead_time_repeat_days: number | null;
  schedule_m_status?: ScheduleMStatus | string | null;
  last_audit_date?: string | null;
  otif_score?: number | null;
  fssai_license_no?: string | null;
  department_contacts?: VendorDepartmentContact[] | null;
  is_active: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ManufacturerApproval {
  id: string;
  manufacturer_id: string;
  raw_composition: string;
  normalized_composition: string;
  dosage_form: string | null;
  segment: string | null;
  regulatory_category: RegulatoryCategory | string;
  approval_type: ApprovalType | string | null;
  packing: string | null;
  hsn_code?: string | null;
  quoted_rate: number | null;
  rate_unit: string | null;
  moq: number | null;
  gst_percent: number | null;
  rate_updated_at: string | null;
  source_file_name: string | null;
  dedupe_fingerprint: string;
  notes: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ManufacturerApprovalWithVendor extends ManufacturerApproval {
  manufacturer?: Pick<
    Manufacturer,
    | 'id'
    | 'manufacturer_name'
    | 'city'
    | 'state'
    | 'state_code'
    | 'contact_person'
    | 'phone'
    | 'whatsapp'
    | 'email'
    | 'certifications'
    | 'segments'
    | 'payment_terms'
    | 'lead_time_new_days'
    | 'lead_time_repeat_days'
    | 'schedule_m_status'
    | 'otif_score'
    | 'department_contacts'
    | 'is_active'
  > | null;
}

export type PurchaseMappingFieldKey =
  | 'raw_composition'
  | 'dosage_form'
  | 'segment'
  | 'packing'
  | 'approval_type'
  | 'regulatory_category'
  | 'hsn_code'
  | 'quoted_rate'
  | 'rate_unit'
  | 'moq'
  | 'gst_percent'
  | 'notes';

export type PurchaseColumnMap = Partial<Record<PurchaseMappingFieldKey, string>>;

export interface PurchaseUploadMapping {
  id: string;
  manufacturer_id: string | null;
  mapping_name: string;
  column_map: PurchaseColumnMap;
  updated_by: string | null;
  updated_at: string;
}

export interface StagedPoItem {
  approvalId: string;
  manufacturerId: string;
  manufacturerName: string;
  city: string | null;
  state: string | null;
  rawComposition: string;
  normalizedComposition: string;
  dosageForm: string | null;
  segment: string | null;
  packing: string | null;
  hsnCode?: string | null;
  quotedRate: number | null;
  rateUnit: string | null;
  moq: number | null;
  gstPercent: number | null;
  stagedAt: string;
}

export interface CompanySnapshot {
  legalCompanyName: string;
  officeAddress: string;
  officialPhone: string;
  officialEmail: string;
  gstin: string;
  dl20bNumber: string;
  dl21bNumber: string;
  fssaiNumber?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  upiId?: string;
  logoDataUrl?: string;
}

export interface ManufacturerSnapshot {
  id: string;
  manufacturer_name: string;
  plant_address?: string | null;
  office_address?: string | null;
  city?: string | null;
  state?: string | null;
  state_code?: string | null;
  gstin?: string | null;
  mfg_license_no?: string | null;
  fssai_license_no?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
  schedule_m_status?: string | null;
}

export interface PurchaseOrderItem {
  id?: string;
  purchase_order_id?: string;
  line_no: number;
  approval_id?: string | null;
  product_id?: string | null;
  brand_name: string;
  composition: string;
  dosage_form?: string | null;
  packing: string;
  hsn_code: string;
  batch_qty: number;
  qty_unit: string;
  unit_rate: number;
  gst_percent: number;
  taxable_amount: number;
  tax_amount: number;
  line_total: number;
  mrp_printed?: number | null;
  packaging_notes?: string | null;
  received_qty?: number | null;
}

export type PurchasePaymentStatus =
  | 'Unpaid'
  | 'Advance Paid'
  | 'Partially Paid'
  | 'Fully Paid';

export interface ProductsSyncSummary {
  created_count?: number;
  updated_count?: number;
  skipped_count?: number;
  synced_by_email?: string;
  synced_at?: string;
  stock_updated?: boolean;
  pdf_attached?: boolean;
  created_brands?: string[];
  updated_brands?: string[];
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  po_date: string;
  manufacturer_id: string;
  order_type: PurchaseOrderType | string;
  regulatory_scope: PurchaseRegulatoryScope | string;
  production_stage: PurchaseProductionStage | string;
  mail_confirmed: boolean;
  mail_confirmed_at: string | null;
  artwork_approved_at: string | null;
  expected_delivery_date: string | null;
  delivered_at: string | null;
  coa_received: boolean;
  bilty_number: string | null;
  transporter_name: string | null;
  gst_mode: PurchaseGstMode | string;
  subtotal: number;
  freight_charges: number;
  freight_gst_percent: number;
  cgst_total: number;
  sgst_total: number;
  igst_total: number;
  round_off: number;
  grand_total: number;
  payment_terms: string | null;
  delivery_terms: string | null;
  artwork_cylinder_notes: string | null;
  special_instructions: string | null;
  company_snapshot: CompanySnapshot;
  manufacturer_snapshot: ManufacturerSnapshot;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  delete_reason?: string | null;
  revision_no?: number;
  last_edited_at?: string | null;
  last_edited_by?: string | null;
  // Phase 7D: Cash-flow, Batch Traceability, Purchase PDF & Products Sync
  advance_paid?: number;
  payment_status?: PurchasePaymentStatus | string;
  payment_reference?: string | null;
  last_payment_date?: string | null;
  batch_number?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  dispatch_date?: string | null;
  vendor_invoice_no?: string | null;
  vendor_invoice_date?: string | null;
  purchase_invoice_pdf_url?: string | null;
  products_synced_at?: string | null;
  products_sync_summary?: ProductsSyncSummary | null;
  // Phase 7E: Entry Source & Cylinder / Inventory note
  entry_source?: 'CRM Builder' | 'Manual Entry' | 'Excel Import' | string;
  cylinder_inventory_note?: string | null;
  // Phase 7F: Follow-Up Tracker, E-Way Bill & Vendor Credit Adjustment
  next_follow_up_date?: string | null;
  last_follow_up_at?: string | null;
  eway_bill_no?: string | null;
  credit_adjustment_note?: string | null;
  credit_adjustment_amount?: number;
  items?: PurchaseOrderItem[];
}

export interface PurchaseOrderStageLog {
  id: string;
  purchase_order_id: string;
  from_stage: string | null;
  to_stage: string;
  note: string | null;
  changed_by: string | null;
  changed_by_email: string | null;
  changed_at: string;
}

export type PurchaseTabId =
  | 'finder'
  | 'manufacturers'
  | 'uploader'
  | 'proforma-pos';

export type VendorTabId = 'finder' | 'manufacturers' | 'uploader';
