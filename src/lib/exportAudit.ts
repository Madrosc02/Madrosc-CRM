import { supabase } from './supabase';

export type ExportAuditType = 'PROFORMA_PDF' | 'ADMIN_LEADS_EXPORT' | 'BLOCKED_ATTEMPT';

export async function logExportAudit(params: {
  userEmail: string;
  userRole: string;
  exportType: ExportAuditType;
  entityRef?: string | null;
  recordCount?: number;
}): Promise<void> {
  try {
    await supabase.from('export_audit_logs').insert([
      {
        user_email: params.userEmail || 'unknown@madroscpharma.in',
        user_role: params.userRole || 'user',
        export_type: params.exportType,
        entity_ref: params.entityRef || null,
        record_count: params.recordCount ?? 0,
      },
    ]);
  } catch {
    // Non-blocking audit logging (never breaks PDF download if table not yet migrated)
  }
}
