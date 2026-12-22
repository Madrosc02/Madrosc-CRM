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
  quotedRate: number | null;
  rateUnit: string | null;
  moq: number | null;
  gstPercent: number | null;
  stagedAt: string;
}

export type PurchaseTabId =
  | 'finder'
  | 'manufacturers'
  | 'uploader'
  | 'proforma-pos';
