// services/api.ts
import { supabase } from '../lib/supabase';
import {
    Customer, Sale, Remark, Task, CustomerFormData, Goal, Milestone, CustomerTerritory,
    UserSettings, HistoricalSnapshot, Invoice, InvoiceItem, InvoiceLineItem, Payment, Product, ProductFormData,
    CustomerHealthSummary, MessageTemplate, Quote, QuoteItem, QuoteStatus, PaymentCommitment,
    ClientProductIntelligenceRow, CompanyTopSkuRow, SalesTimeseriesPoint,
    SpecialMoleculeDemand, SpecialMoleculeLaunchStatus, MargLedgerReconciliation, ReconciliationSource,
    DataAuthoritySource, LedgerEntryAuditLog,
} from '../types';
import {
    getDemoSpecialDemands,
    loadLocalSpecialDemands,
    saveLocalSpecialDemands,
} from '../lib/portfolioWeaponsEngine';
import type { EnterpriseSettings } from '../lib/workspace';
import { analyzeRemarkSentiment } from './geminiService';
import { computeDaysSinceOrderDate, parseNullableDays } from '../lib/orderRecency';

// --- HELPERS ---

// Map DB snake_case to frontend camelCase
const mapCustomer = (data: any): Customer => ({
    id: data.id,
    name: data.firm_name || data.name, // Use firm_name, fallback to name for backward compatibility
    firmName: data.firm_name || data.name,
    personName: data.person_name || '',
    email: data.email,
    contact: data.contact,
    alternateContact: data.alternate_contact,
    avatar: data.avatar && !/pravatar\.cc/i.test(data.avatar) ? data.avatar : '',
    tier: data.tier,
    monopolyStatus: data.monopoly_status === 'Monopoly' ? 'Monopoly' : 'Non-Monopoly',
    state: data.state,
    district: data.district,
    town: data.town || data.city || undefined,
    city: data.city || data.town || undefined,
    pincode: data.pincode || undefined,
    gstin: data.gstin || undefined,
    dlExpiryDate: data.dl_expiry_date || undefined,
    dl20bExpiry: data.dl_20b_expiry || undefined,
    dl21bExpiry: data.dl_21b_expiry || undefined,
    agreementSigned: data.agreement_signed ?? undefined,
    agreementStatus: data.agreement_status || undefined,
    coveredDivisions: Array.isArray(data.covered_divisions) ? data.covered_divisions : undefined,
    openDivisions: Array.isArray(data.open_divisions) ? data.open_divisions : undefined,
    lockedPincodes: Array.isArray(data.locked_pincodes) ? data.locked_pincodes : undefined,
    monopolyExpiry: data.monopoly_expiry || undefined,
    monthlyPotential: data.monthly_potential !== null && data.monthly_potential !== undefined ? Number(data.monthly_potential) : undefined,
    mrCount: data.mr_count !== null && data.mr_count !== undefined ? Number(data.mr_count) : undefined,
    promoSpendYtd: data.promo_spend_ytd !== null && data.promo_spend_ytd !== undefined ? Number(data.promo_spend_ytd) : undefined,
    preferredPaymentMode: data.preferred_payment_mode || undefined,
    chequeReturnCount: data.cheque_return_count !== null && data.cheque_return_count !== undefined ? Number(data.cheque_return_count) : undefined,
    preferredTransport: data.preferred_transport || undefined,
    transportRemark: data.transport_remark || undefined,
    deliveryDiffFromDl: data.delivery_diff_from_dl === true ? true : data.delivery_diff_from_dl === false ? false : undefined,
    deliveryAddress: data.delivery_address || undefined,
    deliveryPincode: data.delivery_pincode || undefined,
    pinnedRemarkIds: Array.isArray(data.pinned_remark_ids) ? data.pinned_remark_ids : undefined,
    latitude: data.latitude !== null && data.latitude !== undefined ? Number(data.latitude) : undefined,
    longitude: data.longitude !== null && data.longitude !== undefined ? Number(data.longitude) : undefined,
    salesThisMonth: Number(data.sales_this_month) || 0,
    avg6MoSales: Number(data.avg_6_mo_sales) || 0,
    outstandingBalance: Number(data.outstanding_balance) || 0,
    openingBalanceBf: data.opening_balance_bf !== null && data.opening_balance_bf !== undefined ? Number(data.opening_balance_bf) : 0,
    openingBalanceDate: data.opening_balance_date || undefined,
    daysSinceLastOrder: data.last_order_date
        ? (computeDaysSinceOrderDate(data.last_order_date) ?? parseNullableDays(data.days_since_last_order))
        : (Number(data.sales_this_month) > 0 || Number(data.avg_6_mo_sales) > 0
            ? parseNullableDays(data.days_since_last_order)
            : (data.days_since_last_order !== null && data.days_since_last_order !== undefined && Number(data.days_since_last_order) > 0
                ? parseNullableDays(data.days_since_last_order)
                : null)),
    lastUpdated: data.last_updated,
    nextFollowUpAt: data.next_follow_up_at || null,
    nextFollowUpOwnerId: data.next_follow_up_owner_id || null,
    nextFollowUpNote: data.next_follow_up_note || null,
    flag: data.flag,
    tags: data.tags || [],
});

/**
 * Phase 9C: Persist exact callback timestamp + owner + note on public.customers.
 * Gracefully no-ops if migration_phase9c_exact_time_call_schedule.sql has not been applied yet.
 */
export const updateCustomerNextFollowUp = async (
    customerId: string,
    payload: {
        nextFollowUpAt: string | null;
        ownerId?: string | null;
        note?: string | null;
    },
): Promise<boolean> => {
    try {
        const { error } = await supabase
            .from('customers')
            .update({
                next_follow_up_at: payload.nextFollowUpAt,
                next_follow_up_owner_id: payload.ownerId ?? null,
                next_follow_up_note: payload.note ?? null,
            })
            .eq('id', customerId);
        if (error) {
            if (/column .* does not exist|schema cache|PGRST204|42703/i.test(error.message || '')) {
                return false;
            }
            return false;
        }
        return true;
    } catch {
        return false;
    }
};

const mapSale = (data: any): Sale => ({
    id: data.id,
    customerId: data.customer_id,
    amount: Number(data.amount),
    date: data.date,
    linkedInvoiceId: data.linked_invoice_id ?? null,
    sourceProformaId: data.source_proforma_id ?? null,
    isProvisionalCrmSale: Boolean(data.is_provisional_crm_sale),
    dataSource: (data.data_source as DataAuthoritySource) || undefined,
    isProvisional: Boolean(data.is_provisional ?? data.is_provisional_crm_sale),
    isSuperseded: Boolean(data.is_superseded),
    syncBatchId: data.sync_batch_id ?? null,
    supersededByBatchId: data.superseded_by_batch_id ?? null,
    supersededAt: data.superseded_at ?? null,
    editedAt: data.edited_at ?? null,
    editedBy: data.edited_by ?? null,
    editReason: data.edit_reason ?? null,
    editCount: data.edit_count !== undefined && data.edit_count !== null ? Number(data.edit_count) : 0,
    voidReason: data.void_reason ?? null,
    notes: data.notes ?? null,
});

const mapRemark = (data: any): Remark => ({
    id: data.id,
    customerId: data.customer_id,
    remark: data.remark,
    timestamp: data.timestamp,
    user: data.user || 'Sales Team',
    sentiment: data.sentiment,
    isPinned: data.is_pinned === true,
    pinnedAt: data.pinned_at || null,
    pinnedBy: data.pinned_by || null,
});

const mapTask = (data: any): Task => ({
    id: data.id,
    customerId: data.customer_id,
    customerName: data.customer_name,
    task: data.task,
    dueDate: data.due_date,
    completed: data.completed,
});

const mapGoal = (data: any): Goal => ({
    id: data.id,
    customerId: data.customer_id,
    title: data.title,
    targetAmount: Number(data.target_amount),
    currentAmount: Number(data.current_amount),
    deadline: data.deadline,
    status: data.status,
});

const mapMilestone = (data: any): Milestone => ({
    id: data.id,
    goalId: data.goal_id,
    description: data.description,
    targetDate: data.target_date,
    completed: data.completed,
});

const mapUserSettings = (data: any): UserSettings => ({
    id: data.id,
    userId: data.user_id,
    monthlyRevenueTarget: Number(data.monthly_revenue_target),
    enterpriseSettings:
        data.enterprise_settings && typeof data.enterprise_settings === 'object'
            ? (data.enterprise_settings as EnterpriseSettings)
            : undefined,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
});

const mapHistoricalSnapshot = (data: any): HistoricalSnapshot => ({
    id: data.id,
    date: data.date,
    totalCustomers: Number(data.total_customers),
    activeCustomers: Number(data.active_customers),
    pendingOrders: Number(data.pending_orders),
    totalOutstanding: Number(data.total_outstanding),
    totalSales: Number(data.total_sales),
});

// Ensure an authenticated JWT is present before running RLS-protected queries.
// Without this, supabase-js silently falls back to the anon key when a session
// expires/misses refresh and Postgres RLS returns `[]` (0 rows) with no error.
let pendingSessionCheck: Promise<void> | null = null;

export const ensureAuthenticatedSession = async (): Promise<void> => {
    if (pendingSessionCheck) return pendingSessionCheck;

    pendingSessionCheck = (async () => {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
            throw new Error(`Session check failed: ${error.message}`);
        }

        const isExpiringSoon = !session?.access_token ||
            (typeof session.expires_at === 'number' && session.expires_at * 1000 <= Date.now() + 30_000);

        if (isExpiringSoon) {
            const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
            if (refreshError || !refreshed.session?.access_token) {
                throw new Error('Authentication session expired. Please click "Refresh Session" or sign in again.');
            }
        }
    })().finally(() => {
        pendingSessionCheck = null;
    });

    return pendingSessionCheck;
};

// --- CUSTOMER API ---

const isMissingSupersededColumnError = (err: any): boolean => {
    const msg = `${err?.code || ''} ${err?.message || ''}`;
    return /is_superseded|schema cache|42703|PGRST204/i.test(msg);
};

// Reusable paginated fetcher to bypass PostgREST's 1,000-row response cap
const fetchAllPaginated = async (
    table: string,
    selectClause: string,
    orderCol: string,
    ascending: boolean,
    options?: { excludeSuperseded?: boolean },
): Promise<any[]> => {
    const runPass = async (applySupersededFilter: boolean): Promise<any[]> => {
        const all: any[] = [];
        const chunkSize = 1000;
        for (let i = 0; i < 50; i += 1) {
            const from = i * chunkSize;
            const to = from + chunkSize - 1;
            let q = supabase
                .from(table)
                .select(selectClause)
                .order(orderCol, { ascending })
                .order('id', { ascending: true })
                .range(from, to);
            if (applySupersededFilter) {
                q = q.eq('is_superseded', false);
            }
            const { data, error } = await q;
            if (error) throw error;
            const batch = data || [];
            all.push(...batch);
            if (batch.length < chunkSize) break;
        }
        return all;
    };

    try {
        return await runPass(Boolean(options?.excludeSuperseded));
    } catch (err) {
        if (options?.excludeSuperseded && isMissingSupersededColumnError(err)) {
            return await runPass(false);
        }
        throw err;
    }
};

export const fetchCustomers = async (): Promise<Customer[]> => {
    await ensureAuthenticatedSession();
    const data = await fetchAllPaginated('customers', '*', 'last_updated', false);
    return data.map(mapCustomer);
};

export const fetchCustomerById = async (id: string): Promise<Customer | undefined> => {
    const { data, error } = await supabase
        .from('customers')
        .select('*')
        .eq('id', id)
        .single();

    if (error) return undefined;
    return mapCustomer(data);
};

export const addCustomer = async (formData: CustomerFormData): Promise<Customer> => {
    const baseRow = {
        name: formData.firmName, // Keep for backward compatibility
        firm_name: formData.firmName,
        person_name: formData.personName,
        email: formData.email,
        contact: formData.contact,
        alternate_contact: formData.alternateContact,
        tier: formData.tier,
        monopoly_status: formData.monopolyStatus,
        state: formData.state,
        district: formData.district,
        tags: formData.tags || [],
        avatar: '',
        last_updated: new Date().toISOString()
    };

    const extendedRow: any = { ...baseRow };
    if (formData.city !== undefined) extendedRow.city = formData.city || null;
    if (formData.pincode !== undefined) extendedRow.pincode = formData.pincode || null;
    if (formData.gstin !== undefined) extendedRow.gstin = formData.gstin || null;
    if (formData.dlExpiryDate !== undefined) extendedRow.dl_expiry_date = formData.dlExpiryDate || null;
    if (formData.dl20bExpiry !== undefined) extendedRow.dl_20b_expiry = formData.dl20bExpiry || null;
    if (formData.dl21bExpiry !== undefined) extendedRow.dl_21b_expiry = formData.dl21bExpiry || null;
    if (formData.agreementSigned !== undefined) extendedRow.agreement_signed = formData.agreementSigned;
    if (formData.agreementStatus !== undefined) extendedRow.agreement_status = formData.agreementStatus;
    if (formData.coveredDivisions !== undefined) extendedRow.covered_divisions = formData.coveredDivisions;
    if (formData.preferredPaymentMode !== undefined) extendedRow.preferred_payment_mode = formData.preferredPaymentMode;
    if (formData.preferredTransport !== undefined) extendedRow.preferred_transport = formData.preferredTransport || null;
    if (formData.transportRemark !== undefined) extendedRow.transport_remark = formData.transportRemark || null;
    if (formData.deliveryDiffFromDl !== undefined) extendedRow.delivery_diff_from_dl = Boolean(formData.deliveryDiffFromDl);
    if (formData.deliveryAddress !== undefined) extendedRow.delivery_address = formData.deliveryAddress || null;
    if (formData.deliveryPincode !== undefined) extendedRow.delivery_pincode = formData.deliveryPincode || null;
    if (formData.pinnedRemarkIds !== undefined) extendedRow.pinned_remark_ids = formData.pinnedRemarkIds;

    const { data, error } = await supabase
        .from('customers')
        .insert([extendedRow])
        .select()
        .single();

    if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
        const retry = await supabase
            .from('customers')
            .insert([baseRow])
            .select()
            .single();
        if (retry.error) throw retry.error;
        return mapCustomer(retry.data);
    }

    if (error) throw error;
    return mapCustomer(data);
};

export const updateCustomer = async (customerId: string, updateData: Partial<CustomerFormData>): Promise<Customer> => {
    const baseUpdateData: any = {};
    if (updateData.firmName !== undefined) {
        baseUpdateData.name = updateData.firmName;
        baseUpdateData.firm_name = updateData.firmName;
    }
    if (updateData.personName !== undefined) baseUpdateData.person_name = updateData.personName;
    if (updateData.email !== undefined) baseUpdateData.email = updateData.email;
    if (updateData.contact !== undefined) baseUpdateData.contact = updateData.contact;
    if (updateData.alternateContact !== undefined) baseUpdateData.alternate_contact = updateData.alternateContact;
    if (updateData.tier !== undefined) baseUpdateData.tier = updateData.tier;
    if (updateData.monopolyStatus !== undefined) baseUpdateData.monopoly_status = updateData.monopolyStatus;
    if (updateData.state !== undefined) baseUpdateData.state = updateData.state;
    if (updateData.district !== undefined) baseUpdateData.district = updateData.district;
    if (updateData.tags !== undefined) baseUpdateData.tags = updateData.tags;
    baseUpdateData.last_updated = new Date().toISOString();

    const extendedUpdateData: any = { ...baseUpdateData };
    if (updateData.city !== undefined) extendedUpdateData.city = updateData.city || null;
    if (updateData.pincode !== undefined) extendedUpdateData.pincode = updateData.pincode || null;
    if (updateData.gstin !== undefined) extendedUpdateData.gstin = updateData.gstin || null;
    if (updateData.dlExpiryDate !== undefined) extendedUpdateData.dl_expiry_date = updateData.dlExpiryDate || null;
    if (updateData.dl20bExpiry !== undefined) extendedUpdateData.dl_20b_expiry = updateData.dl20bExpiry || null;
    if (updateData.dl21bExpiry !== undefined) extendedUpdateData.dl_21b_expiry = updateData.dl21bExpiry || null;
    if (updateData.agreementSigned !== undefined) extendedUpdateData.agreement_signed = updateData.agreementSigned;
    if (updateData.agreementStatus !== undefined) extendedUpdateData.agreement_status = updateData.agreementStatus;
    if (updateData.coveredDivisions !== undefined) extendedUpdateData.covered_divisions = updateData.coveredDivisions;
    if (updateData.openDivisions !== undefined) extendedUpdateData.open_divisions = updateData.openDivisions;
    if (updateData.lockedPincodes !== undefined) extendedUpdateData.locked_pincodes = updateData.lockedPincodes;
    if (updateData.monopolyExpiry !== undefined) extendedUpdateData.monopoly_expiry = updateData.monopolyExpiry || null;
    if (updateData.monthlyPotential !== undefined) extendedUpdateData.monthly_potential = updateData.monthlyPotential;
    if (updateData.mrCount !== undefined) extendedUpdateData.mr_count = updateData.mrCount;
    if (updateData.promoSpendYtd !== undefined) extendedUpdateData.promo_spend_ytd = updateData.promoSpendYtd;
    if (updateData.preferredPaymentMode !== undefined) extendedUpdateData.preferred_payment_mode = updateData.preferredPaymentMode;
    if (updateData.chequeReturnCount !== undefined) extendedUpdateData.cheque_return_count = updateData.chequeReturnCount;
    if (updateData.preferredTransport !== undefined) extendedUpdateData.preferred_transport = updateData.preferredTransport || null;
    if (updateData.transportRemark !== undefined) extendedUpdateData.transport_remark = updateData.transportRemark || null;
    if (updateData.deliveryDiffFromDl !== undefined) extendedUpdateData.delivery_diff_from_dl = Boolean(updateData.deliveryDiffFromDl);
    if (updateData.deliveryAddress !== undefined) extendedUpdateData.delivery_address = updateData.deliveryAddress || null;
    if (updateData.deliveryPincode !== undefined) extendedUpdateData.delivery_pincode = updateData.deliveryPincode || null;
    if (updateData.pinnedRemarkIds !== undefined) extendedUpdateData.pinned_remark_ids = updateData.pinnedRemarkIds;

    const { data, error } = await supabase
        .from('customers')
        .update(extendedUpdateData)
        .eq('id', customerId)
        .select()
        .single();

    // Graceful retry on pre-migration schemas that lack city/pincode/gstin/dl_expiry_date columns
    if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
        const retry = await supabase
            .from('customers')
            .update(baseUpdateData)
            .eq('id', customerId)
            .select()
            .single();
        if (retry.error) throw retry.error;
        return mapCustomer(retry.data);
    }

    if (error) throw error;
    return mapCustomer(data);
};

export const deleteCustomer = async (customerId: string): Promise<boolean> => {
    const { error } = await supabase
        .from('customers')
        .delete()
        .eq('id', customerId);

    if (error) throw error;
    return true;
};



export const deleteAllCustomers = async (): Promise<boolean> => {
    const { error } = await supabase
        .from('customers')
        .delete()
        .not('id', 'is', null);

    if (error) throw error;
    return true;
};

export const bulkAddCustomers = async (newCustomersData: Omit<Customer, 'id' | 'avatar' | 'lastUpdated'>[]): Promise<Customer[]> => {
    const baseDbData = newCustomersData.map(c => ({
        name: c.firmName, // Keep for backward compatibility
        firm_name: c.firmName,
        person_name: c.personName,
        email: c.email,
        contact: c.contact,
        alternate_contact: c.alternateContact,
        tier: c.tier,
        monopoly_status: c.monopolyStatus,
        state: c.state,
        district: c.district,
        sales_this_month: Number(c.salesThisMonth) || 0,
        avg_6_mo_sales: Number(c.avg6MoSales) || 0,
        outstanding_balance: Number(c.outstandingBalance) || 0,
        days_since_last_order: parseNullableDays(c.daysSinceLastOrder),
        tags: c.tags || [],
        last_updated: new Date().toISOString(),
        avatar: ''
    }));

    const extendedDbData = newCustomersData.map((c, idx) => ({
        ...baseDbData[idx],
        ...(c.gstin ? { gstin: c.gstin } : {}),
        ...(c.dlExpiryDate ? { dl_expiry_date: c.dlExpiryDate } : {}),
        ...(c.dl20bExpiry ? { dl_20b_expiry: c.dl20bExpiry } : {}),
        ...(c.dl21bExpiry ? { dl_21b_expiry: c.dl21bExpiry } : {}),
        ...(c.city ? { city: c.city } : {}),
        ...(c.pincode ? { pincode: c.pincode } : {}),
    }));

    const { data, error } = await supabase
        .from('customers')
        .insert(extendedDbData)
        .select();

    if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
        const retry = await supabase
            .from('customers')
            .insert(baseDbData)
            .select();
        if (retry.error) {
            console.error("Bulk add error:", retry.error);
            throw retry.error;
        }
        return (retry.data || []).map(mapCustomer);
    }

    if (error) {
        console.error("Bulk add error:", error);
        throw error;
    }
    return (data || []).map(mapCustomer);
};

export const bulkInsertHistoricalSales = async (
    entries: Array<{ customerId: string; amount: number; date: string }>,
): Promise<{ sales: Sale[]; warning?: string }> => {
    const cleanEntries = entries.filter(
        (e) => Boolean(e.customerId) && Number.isFinite(e.amount) && e.amount > 0 && Boolean(e.date),
    );
    if (cleanEntries.length === 0) return { sales: [] };

    const allInserted: Sale[] = [];
    for (let i = 0; i < cleanEntries.length; i += 200) {
        const chunk = cleanEntries.slice(i, i + 200).map((e) => ({
            customer_id: e.customerId,
            amount: Math.round(e.amount),
            date: e.date,
        }));
        const { data, error } = await supabase.from('sales').insert(chunk).select();
        if (error) {
            console.warn('Historical FY sales insert warning:', error.message);
            return {
                sales: allInserted,
                warning: `Clients imported, but monthly FY sales rows could not be saved (${error.message}).`,
            };
        }
        allInserted.push(...(data || []).map(mapSale));
    }

    return { sales: allInserted };
};


// --- TRANSACTIONAL API ---

export const fetchSalesForCustomer = async (customerId: string): Promise<Sale[]> => {
    let { data, error } = await supabase
        .from('sales')
        .select('*')
        .eq('customer_id', customerId)
        .eq('is_superseded', false)
        .order('date', { ascending: false });

    if (error && isMissingSupersededColumnError(error)) {
        const fallback = await supabase
            .from('sales')
            .select('*')
            .eq('customer_id', customerId)
            .order('date', { ascending: false });
        data = fallback.data;
        error = fallback.error;
    }

    if (error) throw error;
    return (data || []).map(mapSale);
};

export const fetchAllSales = async (): Promise<Sale[]> => {
    await ensureAuthenticatedSession();
    const data = await fetchAllPaginated('sales', '*', 'date', false, { excludeSuperseded: true });
    return data.map(mapSale);
};

export const addSale = async (customerId: string, amount: number, date: string): Promise<Sale> => {
    const { data: saleId, error } = await supabase.rpc('create_sale_txn', {
        p_customer_id: customerId,
        p_amount: amount,
        p_date: date
    });

    if (error) throw error;
    return mapSale({ id: saleId, customer_id: customerId, amount, date });
};

export const addPayment = async (customerId: string, amount: number, date: string): Promise<Customer> => {
    const parsedDate = new Date(date);
    const dateLabel = Number.isNaN(parsedDate.getTime()) ? String(date || 'today') : parsedDate.toLocaleDateString('en-IN');
    const remarkText = `Payment of ₹${amount.toLocaleString('en-IN')} recorded for ${dateLabel}.`;
    
    const { error } = await supabase.rpc('create_payment_txn', {
        p_customer_id: customerId,
        p_amount: amount,
        p_date: date,
        p_payment_mode: null,
        p_reference_no: null,
        p_remark: remarkText
    });

    if (error) throw error;

    const { data: updatedCustomer, error: fetchError } = await supabase
        .from('customers')
        .select('*')
        .eq('id', customerId)
        .single();

    if (fetchError) throw fetchError;
    return mapCustomer(updatedCustomer);
};

export const addBill = async (customerId: string, amount: number): Promise<Customer> => {
    const remarkText = `Bill of ₹${amount.toLocaleString('en-IN')} added.`;
    
    const { error } = await supabase.rpc('create_bill_txn', {
        p_customer_id: customerId,
        p_amount: amount,
        p_remark: remarkText
    });

    if (error) throw error;

    const { data: updatedCustomer, error: fetchError } = await supabase
        .from('customers')
        .select('*')
        .eq('id', customerId)
        .single();

    if (fetchError) throw fetchError;
    return mapCustomer(updatedCustomer);
};


// --- REMARKS API ---

export const fetchRemarksForCustomer = async (customerId: string): Promise<Remark[]> => {
    const { data, error } = await supabase
        .from('remarks')
        .select('*')
        .eq('customer_id', customerId)
        .order('timestamp', { ascending: false });

    if (error) throw error;
    return (data || []).map(mapRemark);
};

export const fetchRemarksByIds = async (ids: string[]): Promise<Remark[]> => {
    const clean = Array.from(new Set(ids.map((x) => x.trim()).filter(Boolean)));
    if (clean.length === 0) return [];
    const { data, error } = await supabase
        .from('remarks')
        .select('*')
        .in('id', clean);
    if (error) {
        if (/invalid input syntax|PGRST/i.test(error.message || '')) return [];
        throw error;
    }
    return (data || []).map(mapRemark);
};

/**
 * Best-effort sync of remarks.is_pinned / pinned_at / pinned_by (Phase 25).
 * Returns false gracefully if migration_phase25_pinned_remarks_and_transport.sql
 * has not been pasted yet (tag-backed pin list on customers still persists atomically).
 */
export const setRemarkPinnedStatus = async (
    remarkId: string,
    isPinned: boolean,
    pinnedBy?: string | null,
): Promise<boolean> => {
    try {
        const { error } = await supabase
            .from('remarks')
            .update({
                is_pinned: isPinned,
                pinned_at: isPinned ? new Date().toISOString() : null,
                pinned_by: isPinned ? (pinnedBy || 'Sales Team') : null,
            })
            .eq('id', remarkId);
        if (error) {
            if (/column .* does not exist|schema cache|permission denied|row-level security|PGRST204|42703|42501/i.test(error.message || '')) {
                return false;
            }
            console.warn('setRemarkPinnedStatus warning:', error.message);
            return false;
        }
        return true;
    } catch {
        return false;
    }
};

export const fetchRemarks = async (): Promise<Remark[]> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase
        .from('remarks')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(500); // Limit to recent 500 remarks for performance

    if (error) throw error;
    return (data || []).map(mapRemark);
};

export const addRemark = async (customerId: string, remarkText: string): Promise<Remark> => {
    const sentimentResult = await analyzeRemarkSentiment(remarkText);

    const { data, error } = await supabase
        .from('remarks')
        .insert([{
            customer_id: customerId,
            remark: remarkText,
            sentiment: sentimentResult?.sentiment,
            user: 'Sales Team',
            timestamp: new Date().toISOString()
        }])
        .select()
        .single();

    if (error) throw error;
    return mapRemark(data);
};


// --- TASKS API ---

export const fetchTasks = async (): Promise<Task[]> => {
    await ensureAuthenticatedSession();
    const data = await fetchAllPaginated('tasks', '*', 'due_date', true);
    return data.map(mapTask);
};

export const fetchTasksForCustomer = async (customerId: string): Promise<Task[]> => {
    const { data, error } = await supabase
        .from('tasks')
        .select('*')
        .eq('customer_id', customerId)
        .order('due_date', { ascending: true });

    if (error) throw error;
    return (data || []).map(mapTask);
};

export const addTask = async (taskData: Omit<Task, 'id' | 'completed'>): Promise<Task> => {
    const { data, error } = await supabase
        .from('tasks')
        .insert([{
            customer_id: taskData.customerId,
            customer_name: taskData.customerName,
            task: taskData.task,
            due_date: taskData.dueDate,
            completed: false
        }])
        .select()
        .single();

    if (error) throw error;
    return mapTask(data);
};

export const toggleTaskComplete = async (taskId: string): Promise<Task | undefined> => {
    // 1. Get current status
    const { data: task, error: fetchError } = await supabase
        .from('tasks')
        .select('completed')
        .eq('id', taskId)
        .single();

    if (fetchError) throw fetchError;

    // 2. Toggle
    const { data: updatedTask, error: updateError } = await supabase
        .from('tasks')
        .update({ completed: !task.completed })
        .eq('id', taskId)
        .select()
        .single();

    if (updateError) throw updateError;
    return mapTask(updatedTask);
};


// --- GOALS & MILESTONES API ---

export const fetchGoalsForCustomer = async (customerId: string): Promise<{ goals: Goal[], milestones: Milestone[] }> => {
    // Fetch goals
    const { data: goalsData, error: goalsError } = await supabase
        .from('goals')
        .select('*')
        .eq('customer_id', customerId)
        .order('deadline', { ascending: false });

    if (goalsError) throw goalsError;

    const goals = (goalsData || []).map(mapGoal);
    const goalIds = goals.map(g => g.id);

    // Fetch milestones for these goals
    let milestones: Milestone[] = [];
    if (goalIds.length > 0) {
        const { data: milestonesData, error: milestonesError } = await supabase
            .from('milestones')
            .select('*')
            .in('goal_id', goalIds);

        if (milestonesError) throw milestonesError;
        milestones = (milestonesData || []).map(mapMilestone);
    }

    // Recalculate goal progress (simplified for now, ideally use DB aggregation or triggers)
    // For now, we trust the 'current_amount' in DB or recalculate if needed. 
    // Let's stick to DB value to keep it simple, assuming we update it on sales.
    // NOTE: In a real app, you'd want a trigger to update goal.current_amount on sales insert.

    return { goals, milestones };
};

export const addGoal = async (goalData: Omit<Goal, 'id' | 'currentAmount' | 'status'>): Promise<Goal> => {
    const { data, error } = await supabase
        .from('goals')
        .insert([{
            customer_id: goalData.customerId,
            title: goalData.title,
            target_amount: goalData.targetAmount,
            deadline: goalData.deadline,
            current_amount: 0,
            status: 'InProgress'
        }])
        .select()
        .single();

    if (error) throw error;
    return mapGoal(data);
};

export const updateCustomerTags = async (id: string, tags: string[]): Promise<void> => {
    const { error } = await supabase
        .from('customers')
        .update({ tags, last_updated: new Date().toISOString() })
        .eq('id', id);

    if (error) throw error;
};

export const deleteGoal = async (goalId: string): Promise<void> => {
    const { error } = await supabase
        .from('goals')
        .delete()
        .eq('id', goalId);

    if (error) throw error;
};

export const addMilestone = async (milestoneData: Omit<Milestone, 'id' | 'completed'>): Promise<Milestone> => {
    const { data, error } = await supabase
        .from('milestones')
        .insert([{
            goal_id: milestoneData.goalId,
            description: milestoneData.description,
            target_date: milestoneData.targetDate,
            completed: false
        }])
        .select()
        .single();

    if (error) throw error;
    return mapMilestone(data);
};

export const toggleMilestoneComplete = async (milestoneId: string): Promise<Milestone | undefined> => {
    const { data: milestone, error: fetchError } = await supabase
        .from('milestones')
        .select('completed')
        .eq('id', milestoneId)
        .single();

    if (fetchError) throw fetchError;

    const { data: updatedMilestone, error: updateError } = await supabase
        .from('milestones')
        .update({ completed: !milestone.completed })
        .eq('id', milestoneId)
        .select()
        .single();

    if (updateError) throw updateError;
    return mapMilestone(updatedMilestone);
};


// --- TERRITORIES API ---

const mapTerritory = (data: any): CustomerTerritory => ({
    id: data.id,
    customerId: data.customer_id,
    state: data.state,
    district: data.district,
    monopolyStatus: data.monopoly_status,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
});

export const fetchAllTerritories = async (): Promise<CustomerTerritory[]> => {
    try {
        await ensureAuthenticatedSession();
        const { data, error } = await supabase
            .from('customer_territories')
            .select('*')
            .order('created_at', { ascending: true });

        if (error) return [];
        return (data || []).map(mapTerritory);
    } catch {
        return [];
    }
};

export const fetchTerritoriesForCustomer = async (customerId: string): Promise<CustomerTerritory[]> => {
    const { data, error } = await supabase
        .from('customer_territories')
        .select('*')
        .eq('customer_id', customerId)
        .order('created_at', { ascending: true });

    if (error) throw error;
    return (data || []).map(mapTerritory);
};

async function assertNoMonopolyConflictInDb(
    customerId: string,
    state: string,
    district: string,
    monopolyStatus: string,
    excludeTerritoryId?: string,
): Promise<void> {
    if (monopolyStatus !== 'Monopoly') return;
    const normState = state.trim().toLowerCase();
    const normDist = district.trim().toLowerCase();
    if (!normState || !normDist) return;

    const [
        { data: existingTerr, error: terrErr },
        { data: existingCust, error: custErr },
    ] = await Promise.all([
        supabase
            .from('customer_territories')
            .select('id, customer_id, state, district, monopoly_status'),
        supabase
            .from('customers')
            .select('id, firm_name, name, state, district, monopoly_status, tier'),
    ]);
    if (terrErr) throw terrErr;
    if (custErr) throw custErr;

    const deadIds = new Set(
        (existingCust || []).filter((c: any) => c.tier === 'Dead').map((c: any) => c.id),
    );
    const nameById = new Map<string, string>(
        (existingCust || []).map((c: any) => [c.id, c.firm_name || c.name || 'Existing partner']),
    );

    const terrConflict = (existingTerr || []).find(
        (t: any) =>
            t.id !== excludeTerritoryId &&
            t.customer_id !== customerId &&
            !deadIds.has(t.customer_id) &&
            t.monopoly_status === 'Monopoly' &&
            (t.state || '').trim().toLowerCase() === normState &&
            (t.district || '').trim().toLowerCase() === normDist,
    );
    if (terrConflict) {
        const ownerName = nameById.get(terrConflict.customer_id) || 'Another partner';
        throw new Error(
            `Monopoly conflict: ${ownerName} already holds Monopoly rights in ${district}, ${state}. Use Non-Monopoly instead.`,
        );
    }

    const custConflict = (existingCust || []).find(
        (c: any) =>
            c.id !== customerId &&
            c.tier !== 'Dead' &&
            c.monopoly_status === 'Monopoly' &&
            (c.state || '').trim().toLowerCase() === normState &&
            (c.district || '').trim().toLowerCase() === normDist,
    );
    if (custConflict) {
        throw new Error(
            `Monopoly conflict: ${custConflict.firm_name || custConflict.name} already holds Monopoly rights in ${district}, ${state}. Use Non-Monopoly instead.`,
        );
    }
}

export const addTerritory = async (customerId: string, territory: Omit<CustomerTerritory, 'id' | 'customerId' | 'createdAt' | 'updatedAt'>): Promise<CustomerTerritory> => {
    await assertNoMonopolyConflictInDb(
        customerId,
        territory.state,
        territory.district,
        territory.monopolyStatus,
    );

    const { data, error } = await supabase
        .from('customer_territories')
        .insert([{
            customer_id: customerId,
            state: territory.state,
            district: territory.district,
            monopoly_status: territory.monopolyStatus,
        }])
        .select()
        .single();

    if (error) throw error;
    return mapTerritory(data);
};

export const updateTerritory = async (territoryId: string, updates: Partial<Omit<CustomerTerritory, 'id' | 'customerId' | 'createdAt' | 'updatedAt'>>): Promise<CustomerTerritory> => {
    const dbUpdates: any = {};
    if (updates.state !== undefined) dbUpdates.state = updates.state;
    if (updates.district !== undefined) dbUpdates.district = updates.district;
    if (updates.monopolyStatus !== undefined) dbUpdates.monopoly_status = updates.monopolyStatus;

    if (updates.monopolyStatus === 'Monopoly' || updates.state || updates.district) {
        const { data: currentRow } = await supabase
            .from('customer_territories')
            .select('customer_id, state, district, monopoly_status')
            .eq('id', territoryId)
            .single();
        if (currentRow) {
            await assertNoMonopolyConflictInDb(
                currentRow.customer_id,
                updates.state ?? currentRow.state,
                updates.district ?? currentRow.district,
                updates.monopolyStatus ?? currentRow.monopoly_status,
                territoryId,
            );
        }
    }

    const { data, error } = await supabase
        .from('customer_territories')
        .update(dbUpdates)
        .eq('id', territoryId)
        .select()
        .single();

    if (error) throw error;
    return mapTerritory(data);
};

export const deleteTerritory = async (territoryId: string): Promise<boolean> => {
    const { error } = await supabase
        .from('customer_territories')
        .delete()
        .eq('id', territoryId);

    if (error) throw error;
    return true;
};

export const updateCustomerFlag = async (customerId: string, flag: 'Green' | 'Red' | null): Promise<Customer> => {
    const { data, error } = await supabase
        .from('customers')
        .update({ flag, last_updated: new Date().toISOString() })
        .eq('id', customerId)
        .select()
        .single();

    if (error) throw error;
    return mapCustomer(data);
};

// --- SETTINGS API ---

export const fetchUserSettings = async (): Promise<UserSettings> => {
    // We get the single row for the authenticated user, or insert default if it doesn't exist
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("User not authenticated");

    const { data, error } = await supabase
        .from('user_settings')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

    if (error) throw error;
    
    if (!data) {
        // Create default settings
        const { data: newData, error: insertError } = await supabase
            .from('user_settings')
            .insert([{ user_id: user.id, monthly_revenue_target: 2000 }])
            .select()
            .single();
        if (insertError) throw insertError;
        return mapUserSettings(newData);
    }
    
    return mapUserSettings(data);
};

export const updateUserSettings = async (
    target: number,
    enterpriseSettings?: EnterpriseSettings,
): Promise<UserSettings> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("User not authenticated");

    const basePayload = {
        user_id: user.id,
        monthly_revenue_target: target,
        updated_at: new Date().toISOString(),
    };

    if (enterpriseSettings) {
        const { data, error } = await supabase
            .from('user_settings')
            .upsert(
                { ...basePayload, enterprise_settings: enterpriseSettings },
                { onConflict: 'user_id' },
            )
            .select()
            .single();

        if (!error && data) {
            return mapUserSettings(data);
        }

        // Graceful fallback if enterprise_settings column hasn't been migrated yet
        if (error && !/enterprise_settings|column/i.test(error.message || '')) {
            throw error;
        }
    }

    const { data, error } = await supabase
        .from('user_settings')
        .upsert(basePayload, { onConflict: 'user_id' })
        .select()
        .single();

    if (error) throw error;
    const mapped = mapUserSettings(data);
    if (enterpriseSettings && !mapped.enterpriseSettings) {
        mapped.enterpriseSettings = enterpriseSettings;
    }
    return mapped;
};

// --- HISTORICAL SNAPSHOTS API ---

export const fetchHistoricalSnapshots = async (): Promise<HistoricalSnapshot[]> => {
    const { data, error } = await supabase
        .from('historical_snapshots')
        .select('*')
        .order('date', { ascending: true }); // Chronological order

    if (error) throw error;
    return (data || []).map(mapHistoricalSnapshot);
};

export const addHistoricalSnapshot = async (snapshotData: Omit<HistoricalSnapshot, 'id' | 'date'>): Promise<HistoricalSnapshot> => {
    const { data, error } = await supabase
        .from('historical_snapshots')
        .insert([{
            total_customers: snapshotData.totalCustomers,
            active_customers: snapshotData.activeCustomers,
            pending_orders: snapshotData.pendingOrders,
            total_outstanding: snapshotData.totalOutstanding,
            total_sales: snapshotData.totalSales,
            date: new Date().toISOString()
        }])
        .select()
        .single();

    if (error) throw error;
    return mapHistoricalSnapshot(data);
};

// --- INVOICE & PAYMENT API ---

export const uploadInvoicePdf = async (file: File): Promise<string> => {
    const fileExt = file.name.split('.').pop() || 'pdf';
    const fileName = `${Date.now()}_${Math.random().toString(36).slice(2)}.${fileExt}`;
    const filePath = `invoices/${fileName}`;

    const { error: uploadError } = await supabase.storage
        .from('invoice_pdfs')
        .upload(filePath, file);

    if (uploadError) throw uploadError;

    // Return storage path; the bucket is private so signed URLs are generated on demand when viewing.
    return filePath;
};

export const getInvoicePdfUrl = async (pdfUrlOrPath: string): Promise<string> => {
    if (!pdfUrlOrPath) throw new Error('No PDF path available');

    let storagePath = pdfUrlOrPath;
    const marker = '/invoice_pdfs/';
    const markerIdx = pdfUrlOrPath.indexOf(marker);
    if (markerIdx !== -1) {
        storagePath = pdfUrlOrPath.slice(markerIdx + marker.length).split('?')[0];
    } else if (pdfUrlOrPath.startsWith('http://') || pdfUrlOrPath.startsWith('https://')) {
        return pdfUrlOrPath;
    }

    const { data, error } = await supabase.storage
        .from('invoice_pdfs')
        .createSignedUrl(storagePath, 3600);

    if (error || !data?.signedUrl) {
        throw error || new Error('Failed to generate signed URL');
    }
    return data.signedUrl;
};

const mapInvoiceItem = (dbData: any): InvoiceItem => ({
    id: dbData.id,
    invoiceId: dbData.invoice_id,
    productName: dbData.product_name,
    pack: dbData.pack,
    quantity: Number(dbData.quantity) || 0,
    rate: Number(dbData.rate) || 0,
    amount: Number(dbData.amount) || 0
});

const mapInvoiceLineItem = (dbData: any): InvoiceLineItem => ({
    id: dbData.id,
    invoiceId: dbData.invoice_id,
    customerId: dbData.customer_id,
    productId: dbData.product_id ?? null,
    brandName: dbData.brand_name,
    batchNo: dbData.batch_no || undefined,
    expiryDate: dbData.expiry_date || undefined,
    qty: Number(dbData.qty) || 0,
    freeQty: Number(dbData.free_qty) || 0,
    rate: Number(dbData.rate) || 0,
    discountPct: Number(dbData.discount_pct) || 0,
    gstPct: Number(dbData.gst_pct ?? 12),
    lineTotal: Number(dbData.line_total) || 0,
    unitLandingCostSnapshot: dbData.unit_landing_cost_snapshot !== null && dbData.unit_landing_cost_snapshot !== undefined
        ? Number(dbData.unit_landing_cost_snapshot)
        : null,
    dataSource: (dbData.data_source as DataAuthoritySource) || undefined,
    isProvisional: Boolean(dbData.is_provisional),
    isSuperseded: Boolean(dbData.is_superseded),
    skuSource: dbData.sku_source === 'proforma_reference' ? 'proforma_reference' : 'marg_erp',
    syncBatchId: dbData.sync_batch_id ?? null,
    supersededByBatchId: dbData.superseded_by_batch_id ?? null,
    supersededAt: dbData.superseded_at ?? null,
    fulfillmentStatus: dbData.fulfillment_status || 'Marg Billed',
    deliveredAt: dbData.delivered_at ?? null,
    fulfillmentUpdatedBy: dbData.fulfillment_updated_by ?? null,
    isDemo: Boolean(dbData.is_demo),
    createdAt: dbData.created_at,
});

const mapInvoice = (dbData: any): Invoice => ({
    id: dbData.id,
    customerId: dbData.customer_id,
    invoiceNo: dbData.invoice_no,
    date: dbData.date,
    totalAmount: Number(dbData.total_amount) || 0,
    taxableAmount: dbData.taxable_amount !== undefined && dbData.taxable_amount !== null ? Number(dbData.taxable_amount) : undefined,
    gstAmount: dbData.gst_amount !== undefined && dbData.gst_amount !== null ? Number(dbData.gst_amount) : undefined,
    creditDays: dbData.credit_days !== undefined && dbData.credit_days !== null ? Number(dbData.credit_days) : undefined,
    dueDate: dbData.due_date || undefined,
    division: dbData.division || undefined,
    transportLr: dbData.transport_lr || dbData.bilty_lr_number || undefined,
    sourceTag: dbData.source_tag || undefined,
    pdfUrl: dbData.pdf_url || dbData.gst_invoice_file_url,
    gstInvoiceFileUrl: dbData.gst_invoice_file_url || dbData.pdf_url || undefined,
    biltyFileUrl: dbData.bilty_file_url || undefined,
    biltyLrNumber: dbData.bilty_lr_number || dbData.transport_lr || undefined,
    transporterName: dbData.transporter_name || undefined,
    dispatchDate: dbData.dispatch_date || undefined,
    casesCount: dbData.cases_count !== undefined && dbData.cases_count !== null ? Number(dbData.cases_count) : undefined,
    reconciliationSource: (dbData.reconciliation_source as ReconciliationSource) || 'CRM',
    margVoucherRef: dbData.marg_voucher_ref || undefined,
    sourceProformaId: dbData.source_proforma_id ?? null,
    isProvisionalCrmSale: Boolean(dbData.is_provisional_crm_sale),
    dataSource: (dbData.data_source as DataAuthoritySource) || undefined,
    isProvisional: Boolean(dbData.is_provisional ?? dbData.is_provisional_crm_sale),
    isSuperseded: Boolean(dbData.is_superseded),
    syncBatchId: dbData.sync_batch_id ?? null,
    supersededByBatchId: dbData.superseded_by_batch_id ?? null,
    supersededAt: dbData.superseded_at ?? null,
    fulfillmentStatus: dbData.fulfillment_status || 'Marg Billed',
    deliveredAt: dbData.delivered_at ?? null,
    fulfillmentUpdatedBy: dbData.fulfillment_updated_by ?? null,
    editedAt: dbData.edited_at ?? null,
    editedBy: dbData.edited_by ?? null,
    editReason: dbData.edit_reason ?? null,
    editCount: dbData.edit_count !== undefined && dbData.edit_count !== null ? Number(dbData.edit_count) : 0,
    voidReason: dbData.void_reason ?? null,
    notes: dbData.notes ?? null,
    isDemo: Boolean(dbData.is_demo),
    items: [],
    lineItems: [],
    createdAt: dbData.created_at
});

export const addInvoiceRecord = async (invoice: Omit<Invoice, 'id' | 'createdAt'>): Promise<Invoice> => {
    const metaSuffix = [
        invoice.division ? `Div: ${invoice.division}` : null,
        invoice.transportLr ? `LR: ${invoice.transportLr}` : null,
        invoice.dueDate ? `Due: ${invoice.dueDate}` : null,
        invoice.sourceTag ? `[${invoice.sourceTag}]` : null,
    ].filter(Boolean).join(' · ');
    const remarkText = `Invoice ${invoice.invoiceNo} generated for ₹${invoice.totalAmount.toLocaleString('en-IN')}${metaSuffix ? ` (${metaSuffix})` : ''}`;
    const itemsJson = invoice.items?.map(item => ({
        product_name: item.productName,
        pack: item.pack,
        quantity: item.quantity,
        rate: item.rate,
        amount: item.amount
    })) || null;

    const { data: invoiceId, error: invError } = await supabase.rpc('create_invoice_txn', {
        p_customer_id: invoice.customerId,
        p_invoice_no: invoice.invoiceNo,
        p_date: invoice.date,
        p_total_amount: invoice.totalAmount,
        p_pdf_url: invoice.pdfUrl ?? null,
        p_items: itemsJson,
        p_remark: remarkText
    });

    if (invError) throw invError;

    // Persist optional extended billing columns gracefully when migration is applied
    if (
        invoice.taxableAmount !== undefined ||
        invoice.gstAmount !== undefined ||
        invoice.creditDays !== undefined ||
        invoice.dueDate ||
        invoice.division ||
        invoice.transportLr ||
        invoice.sourceTag
    ) {
        const extPatch: Record<string, any> = {};
        if (invoice.taxableAmount !== undefined) extPatch.taxable_amount = invoice.taxableAmount;
        if (invoice.gstAmount !== undefined) extPatch.gst_amount = invoice.gstAmount;
        if (invoice.creditDays !== undefined) extPatch.credit_days = invoice.creditDays;
        if (invoice.dueDate) extPatch.due_date = invoice.dueDate;
        if (invoice.division) extPatch.division = invoice.division;
        if (invoice.transportLr) extPatch.transport_lr = invoice.transportLr;
        if (invoice.sourceTag) extPatch.source_tag = invoice.sourceTag;

        const { error: patchErr } = await supabase
            .from('invoices')
            .update(extPatch)
            .eq('id', invoiceId);
        if (patchErr && !/column|schema cache|PGRST204|42703/i.test(patchErr.message || '')) {
            console.warn('Extended invoice metadata update warning:', patchErr.message);
        }
    }

    const { data: invData, error: fetchError } = await supabase
        .from('invoices')
        .select('*, invoice_items(*)')
        .eq('id', invoiceId)
        .single();

    if (fetchError) throw fetchError;

    const mapped = mapInvoice(invData);
    mapped.items = (invData.invoice_items || []).map(mapInvoiceItem);
    mapped.taxableAmount = mapped.taxableAmount ?? invoice.taxableAmount;
    mapped.gstAmount = mapped.gstAmount ?? invoice.gstAmount;
    mapped.creditDays = mapped.creditDays ?? invoice.creditDays;
    mapped.dueDate = mapped.dueDate ?? invoice.dueDate;
    mapped.division = mapped.division ?? invoice.division;
    mapped.transportLr = mapped.transportLr ?? invoice.transportLr;
    mapped.sourceTag = mapped.sourceTag ?? invoice.sourceTag;
    return mapped;
};

export const fetchInvoices = async (customerId: string): Promise<Invoice[]> => {
    let { data: invoicesData, error: invError } = await supabase
        .from('invoices')
        .select('*, invoice_items(*)')
        .eq('customer_id', customerId)
        .eq('is_superseded', false)
        .order('date', { ascending: false });

    if (invError && isMissingSupersededColumnError(invError)) {
        const fb = await supabase
            .from('invoices')
            .select('*, invoice_items(*)')
            .eq('customer_id', customerId)
            .order('date', { ascending: false });
        invoicesData = fb.data;
        invError = fb.error;
    }

    if (invError) throw invError;

    const lineItemsByInvoice = new Map<string, InvoiceLineItem[]>();
    try {
        let { data: liData, error: liErr } = await supabase
            .from('invoice_line_items')
            .select('*')
            .eq('customer_id', customerId)
            .eq('is_superseded', false);
        if (liErr && isMissingSupersededColumnError(liErr)) {
            const fbLi = await supabase
                .from('invoice_line_items')
                .select('*')
                .eq('customer_id', customerId);
            liData = fbLi.data;
            liErr = fbLi.error;
        }
        if (!liErr && Array.isArray(liData)) {
            liData.forEach((row) => {
                const mappedLi = mapInvoiceLineItem(row);
                if (!mappedLi.invoiceId) return;
                const bucket = lineItemsByInvoice.get(mappedLi.invoiceId) || [];
                bucket.push(mappedLi);
                lineItemsByInvoice.set(mappedLi.invoiceId, bucket);
            });
        }
    } catch {
        // Non-blocking before phase3a_documents_and_ledger.sql is applied
    }

    return (invoicesData || []).map(inv => {
        const mapped = mapInvoice(inv);
        mapped.items = (inv.invoice_items || []).map(mapInvoiceItem);
        mapped.lineItems = lineItemsByInvoice.get(mapped.id) || [];
        return mapped;
    });
};

const mapPaymentRecord = (dbData: any): Payment => ({
    id: dbData.id,
    customerId: dbData.customer_id,
    amount: Number(dbData.amount) || 0,
    date: dbData.date,
    paymentMode: dbData.payment_mode,
    referenceNo: dbData.reference_no || dbData.utr_reference,
    proofFileUrl: dbData.proof_file_url || undefined,
    sourceMessageText: dbData.source_message_text || undefined,
    utrReference: dbData.utr_reference || dbData.reference_no || undefined,
    bankName: dbData.bank_name || undefined,
    reconciliationSource: (dbData.reconciliation_source as ReconciliationSource) || 'CRM',
    margVoucherRef: dbData.marg_voucher_ref || undefined,
    sourceProformaId: dbData.source_proforma_id ?? null,
    isProvisionalCrmSale: Boolean(dbData.is_provisional_crm_sale),
    dataSource: (dbData.data_source as DataAuthoritySource) || undefined,
    isProvisional: Boolean(dbData.is_provisional ?? dbData.is_provisional_crm_sale),
    isSuperseded: Boolean(dbData.is_superseded),
    syncBatchId: dbData.sync_batch_id ?? null,
    supersededByBatchId: dbData.superseded_by_batch_id ?? null,
    supersededAt: dbData.superseded_at ?? null,
    fulfillmentStatus: dbData.fulfillment_status || 'Marg Billed',
    deliveredAt: dbData.delivered_at ?? null,
    fulfillmentUpdatedBy: dbData.fulfillment_updated_by ?? null,
    editedAt: dbData.edited_at ?? null,
    editedBy: dbData.edited_by ?? null,
    editReason: dbData.edit_reason ?? null,
    editCount: dbData.edit_count !== undefined && dbData.edit_count !== null ? Number(dbData.edit_count) : 0,
    voidReason: dbData.void_reason ?? null,
    notes: dbData.notes ?? null,
    isDemo: Boolean(dbData.is_demo),
    createdAt: dbData.created_at
});

export const addPaymentRecord = async (payment: Omit<Payment, 'id' | 'createdAt'>): Promise<Payment> => {
    const remarkText = `Payment of ₹${payment.amount.toLocaleString('en-IN')} received via ${payment.paymentMode}`;
    
    const { data: paymentId, error: payError } = await supabase.rpc('create_payment_txn', {
        p_customer_id: payment.customerId,
        p_amount: payment.amount,
        p_date: payment.date,
        p_payment_mode: payment.paymentMode ?? null,
        p_reference_no: payment.referenceNo ?? null,
        p_remark: remarkText
    });

    if (payError) throw payError;

    return {
        id: paymentId,
        customerId: payment.customerId,
        amount: payment.amount,
        date: payment.date,
        paymentMode: payment.paymentMode,
        referenceNo: payment.referenceNo,
        createdAt: new Date().toISOString()
    };
};

export const fetchPayments = async (customerId: string): Promise<Payment[]> => {
    let { data, error } = await supabase
        .from('payments')
        .select('*')
        .eq('customer_id', customerId)
        .eq('is_superseded', false)
        .order('date', { ascending: false });

    if (error && isMissingSupersededColumnError(error)) {
        const fb = await supabase
            .from('payments')
            .select('*')
            .eq('customer_id', customerId)
            .order('date', { ascending: false });
        data = fb.data;
        error = fb.error;
    }

    if (error) throw error;
    return (data || []).map(mapPaymentRecord);
};

// --- PHASE 3A: FINANCIAL DOCUMENTS, LINE ITEMS, BILTY & MARG RECONCILIATION ---

const mapMargReconciliation = (dbData: any): MargLedgerReconciliation => ({
    id: dbData.id,
    customerId: dbData.customer_id,
    fileName: dbData.file_name,
    periodFrom: dbData.period_from,
    periodTo: dbData.period_to,
    margOpeningBalance: Number(dbData.marg_opening_balance) || 0,
    margClosingBalance: Number(dbData.marg_closing_balance) || 0,
    crmPreviousBalance: Number(dbData.crm_previous_balance) || 0,
    matchedCount: Number(dbData.matched_count) || 0,
    correctedCount: Number(dbData.corrected_count) || 0,
    importedFromMargCount: Number(dbData.imported_from_marg_count) || 0,
    supersededCrmCount: Number(dbData.superseded_crm_count) || 0,
    reconciledBy: dbData.reconciled_by || 'System',
    isDemo: Boolean(dbData.is_demo),
    createdAt: dbData.created_at,
});

export const insertInvoiceLineItems = async (
    invoiceId: string,
    customerId: string,
    lineItems: Omit<InvoiceLineItem, 'id' | 'invoiceId' | 'customerId' | 'createdAt'>[],
): Promise<InvoiceLineItem[]> => {
    if (!lineItems || lineItems.length === 0) return [];
    const payload = lineItems.map((li) => ({
        invoice_id: invoiceId,
        customer_id: customerId,
        product_id: li.productId || null,
        brand_name: li.brandName,
        batch_no: li.batchNo || null,
        expiry_date: li.expiryDate || null,
        qty: li.qty,
        free_qty: li.freeQty || 0,
        rate: li.rate,
        discount_pct: li.discountPct || 0,
        gst_pct: li.gstPct ?? 12,
        line_total: li.lineTotal,
        unit_landing_cost_snapshot: li.unitLandingCostSnapshot ?? null,
        is_demo: Boolean(li.isDemo),
    }));

    const { data, error } = await supabase
        .from('invoice_line_items')
        .insert(payload)
        .select();

    if (error) {
        if (/relation|does not exist|PGRST205/i.test(error.message || '')) return [];
        console.warn('invoice_line_items insert warning:', error.message);
        return [];
    }
    return (data || []).map(mapInvoiceLineItem);
};

export const patchInvoicePhase3aFields = async (
    invoiceId: string,
    patch: {
        gstInvoiceFileUrl?: string | null;
        biltyFileUrl?: string | null;
        biltyLrNumber?: string | null;
        transporterName?: string | null;
        dispatchDate?: string | null;
        casesCount?: number | null;
        reconciliationSource?: ReconciliationSource;
        margVoucherRef?: string | null;
        invoiceNo?: string;
        isProvisionalCrmSale?: boolean;
        sourceTag?: string;
        date?: string;
        totalAmount?: number;
        transportLr?: string | null;
    },
): Promise<void> => {
    const dbPatch: Record<string, any> = {};
    if (patch.gstInvoiceFileUrl !== undefined) dbPatch.gst_invoice_file_url = patch.gstInvoiceFileUrl;
    if (patch.biltyFileUrl !== undefined) dbPatch.bilty_file_url = patch.biltyFileUrl;
    if (patch.biltyLrNumber !== undefined) dbPatch.bilty_lr_number = patch.biltyLrNumber;
    if (patch.transportLr !== undefined) dbPatch.transport_lr = patch.transportLr;
    if (patch.transporterName !== undefined) dbPatch.transporter_name = patch.transporterName;
    if (patch.dispatchDate !== undefined) dbPatch.dispatch_date = patch.dispatchDate;
    if (patch.casesCount !== undefined) dbPatch.cases_count = patch.casesCount;
    if (patch.reconciliationSource !== undefined) dbPatch.reconciliation_source = patch.reconciliationSource;
    if (patch.margVoucherRef !== undefined) dbPatch.marg_voucher_ref = patch.margVoucherRef;
    if (patch.invoiceNo !== undefined) dbPatch.invoice_no = patch.invoiceNo;
    if (patch.isProvisionalCrmSale !== undefined) dbPatch.is_provisional_crm_sale = patch.isProvisionalCrmSale;
    if (patch.sourceTag !== undefined) dbPatch.source_tag = patch.sourceTag;
    if (patch.date !== undefined) dbPatch.date = patch.date;
    if (patch.totalAmount !== undefined) dbPatch.total_amount = patch.totalAmount;

    if (Object.keys(dbPatch).length === 0) return;

    const { error } = await supabase.from('invoices').update(dbPatch).eq('id', invoiceId);
    if (error && !/column|schema cache|PGRST204|42703/i.test(error.message || '')) {
        throw error;
    }
};

export const patchPaymentPhase3aFields = async (
    paymentId: string,
    patch: {
        proofFileUrl?: string | null;
        sourceMessageText?: string | null;
        utrReference?: string | null;
        bankName?: string | null;
        reconciliationSource?: ReconciliationSource;
        margVoucherRef?: string | null;
        date?: string;
        amount?: number;
    },
): Promise<void> => {
    const dbPatch: Record<string, any> = {};
    if (patch.proofFileUrl !== undefined) dbPatch.proof_file_url = patch.proofFileUrl;
    if (patch.sourceMessageText !== undefined) dbPatch.source_message_text = patch.sourceMessageText;
    if (patch.utrReference !== undefined) dbPatch.utr_reference = patch.utrReference;
    if (patch.bankName !== undefined) dbPatch.bank_name = patch.bankName;
    if (patch.reconciliationSource !== undefined) dbPatch.reconciliation_source = patch.reconciliationSource;
    if (patch.margVoucherRef !== undefined) dbPatch.marg_voucher_ref = patch.margVoucherRef;
    if (patch.date !== undefined) dbPatch.date = patch.date;
    if (patch.amount !== undefined) dbPatch.amount = patch.amount;

    if (Object.keys(dbPatch).length === 0) return;

    const { error } = await supabase.from('payments').update(dbPatch).eq('id', paymentId);
    if (error && !/column|schema cache|PGRST204|42703/i.test(error.message || '')) {
        throw error;
    }
};

export const fetchMargReconciliations = async (customerId?: string): Promise<MargLedgerReconciliation[]> => {
    try {
        await ensureAuthenticatedSession();
        const all: any[] = [];
        const chunk = 1000;
        for (let i = 0; i < 20; i += 1) {
            const from = i * chunk;
            const to = from + chunk - 1;
            let query = supabase
                .from('marg_ledger_reconciliations')
                .select('*')
                .order('created_at', { ascending: false })
                .range(from, to);
            if (customerId) query = query.eq('customer_id', customerId);
            const { data, error } = await query;
            if (error) {
                if (/relation|does not exist|PGRST205/i.test(error.message || '')) return [];
                throw error;
            }
            const batch = data || [];
            all.push(...batch);
            if (batch.length < chunk) break;
        }
        return all.map(mapMargReconciliation);
    } catch {
        return [];
    }
};

export const insertMargReconciliationLog = async (
    payload: Omit<MargLedgerReconciliation, 'id' | 'createdAt'>,
): Promise<MargLedgerReconciliation> => {
    const fallback: MargLedgerReconciliation = {
        ...payload,
        id: `mrec-${Date.now()}`,
        createdAt: new Date().toISOString(),
    };
    try {
        const { data, error } = await supabase
            .from('marg_ledger_reconciliations')
            .insert([{
                customer_id: payload.customerId,
                file_name: payload.fileName,
                period_from: payload.periodFrom || null,
                period_to: payload.periodTo || null,
                marg_opening_balance: payload.margOpeningBalance,
                marg_closing_balance: payload.margClosingBalance,
                crm_previous_balance: payload.crmPreviousBalance,
                matched_count: payload.matchedCount,
                corrected_count: payload.correctedCount,
                imported_from_marg_count: payload.importedFromMargCount,
                superseded_crm_count: payload.supersededCrmCount,
                reconciled_by: payload.reconciledBy,
                is_demo: Boolean(payload.isDemo),
            }])
            .select()
            .single();
        if (!error && data) return mapMargReconciliation(data);
    } catch {
        // graceful fallback if migration not yet run
    }
    return fallback;
};

export const updateCustomerOutstandingBalance = async (
    customerId: string,
    newBalance: number,
): Promise<void> => {
    const { error } = await supabase
        .from('customers')
        .update({
            outstanding_balance: newBalance,
            last_updated: new Date().toISOString(),
        })
        .eq('id', customerId);
    if (error) throw error;
};

export const fetchAllInvoices = async (): Promise<Invoice[]> => {
    await ensureAuthenticatedSession();
    const invoicesData = await fetchAllPaginated('invoices', '*, invoice_items(*)', 'date', false, {
        excludeSuperseded: true,
    });

    // Gracefully hydrate Phase 3A batch-wise invoice_line_items when migration is applied
    const lineItemsByInvoice = new Map<string, InvoiceLineItem[]>();
    try {
        const liData = await fetchAllPaginated('invoice_line_items', '*', 'id', true, {
            excludeSuperseded: true,
        });
        liData.forEach((row) => {
            const mappedLi = mapInvoiceLineItem(row);
            if (!mappedLi.invoiceId) return;
            const bucket = lineItemsByInvoice.get(mappedLi.invoiceId) || [];
            bucket.push(mappedLi);
            lineItemsByInvoice.set(mappedLi.invoiceId, bucket);
        });
    } catch {
        // Non-blocking before phase3a_documents_and_ledger.sql is applied
    }

    return invoicesData.map(inv => {
        const mapped = mapInvoice(inv);
        mapped.items = (inv.invoice_items || []).map(mapInvoiceItem);
        mapped.lineItems = lineItemsByInvoice.get(mapped.id) || [];
        return mapped;
    });
};

export const fetchAllPayments = async (): Promise<Payment[]> => {
    await ensureAuthenticatedSession();
    const data = await fetchAllPaginated('payments', '*', 'date', false, {
        excludeSuperseded: true,
    });
    return data.map(mapPaymentRecord);
};

// --- PRODUCTS API ---
const mapProduct = (data: any): Product => {
    const sellingRate =
        data.selling_rate !== null && data.selling_rate !== undefined && Number(data.selling_rate) > 0
            ? Number(data.selling_rate)
            : data.ptr !== null && data.ptr !== undefined && Number(data.ptr) > 0
              ? Number(data.ptr)
              : data.pts !== null && data.pts !== undefined && Number(data.pts) > 0
                ? Number(data.pts)
                : data.purchase_rate !== null && data.purchase_rate !== undefined
                  ? Number(data.purchase_rate)
                  : 0;
    const purchaseCost =
        data.purchase_cost !== null && data.purchase_cost !== undefined && Number(data.purchase_cost) > 0
            ? Number(data.purchase_cost)
            : undefined;
    return {
        id: data.id,
        brandName: data.brand_name,
        composition: data.composition,
        mrp: Number(data.mrp) || 0,
        purchaseRate: sellingRate,
        sellingRate,
        purchaseCost,
        schemeText: data.scheme_text ?? undefined,
        stockQty:
            data.stock_qty !== null && data.stock_qty !== undefined
                ? Number(data.stock_qty)
                : undefined,
        packing: data.packing,
        segment: data.segment,
        hsnCode: data.hsn_code,
        gstPercentage:
            data.gst_percentage !== null && data.gst_percentage !== undefined
                ? Number(data.gst_percentage)
                : undefined,
        manufacturer: data.manufacturer || data.manufacturer_name,
        manufacturerName: data.manufacturer_name || data.manufacturer || undefined,
        indicationSummary: data.indication_summary ?? undefined,
        searchKeywords: Array.isArray(data.search_keywords) ? data.search_keywords : undefined,
        vendorName: data.vendor_name ?? undefined,
        batchMoq:
            data.batch_moq !== null && data.batch_moq !== undefined ? Number(data.batch_moq) : undefined,
        leadTimeDays:
            data.lead_time_days !== null && data.lead_time_days !== undefined
                ? Number(data.lead_time_days)
                : undefined,
        safetyStockDays:
            data.safety_stock_days !== null && data.safety_stock_days !== undefined
                ? Number(data.safety_stock_days)
                : undefined,
        artworkStatus: data.artwork_status ?? undefined,
        clinicalUses: Array.isArray(data.clinical_uses) ? data.clinical_uses : undefined,
        lifecycleTag: data.lifecycle_tag ?? undefined,
        peakSeasonMonths: Array.isArray(data.peak_season_months) ? data.peak_season_months : undefined,
        status: data.status,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
    };
};

const PRIMARY_OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';
const SAFE_PRODUCT_COLUMNS =
    'id, brand_name, composition, mrp, packing, segment, hsn_code, gst_percentage, indication_summary, search_keywords, clinical_uses, lifecycle_tag, peak_season_months, status, created_at, updated_at';

export const fetchProducts = async (): Promise<Product[]> => {
    await ensureAuthenticatedSession();

    const { data: userRes } = await supabase.auth.getUser();
    const callerEmail = (userRes?.user?.email || '').trim().toLowerCase();

    // Super Admin Owner receives full catalog (UI cost toggle still defaults to Hidden on load)
    if (callerEmail === PRIMARY_OWNER_EMAIL) {
        const rows = await fetchAllPaginated('products', '*', 'brand_name', true);
        return rows.map(mapProduct);
    }

    // Non-owner users: strictly route through server-side trade-secret firewall RPCs (paginated)
    // and overlay non-secret selling Rate / MRP / Scheme from fetch_pitch_catalog_products()
    const mergePitchSellingFields = async (mapped: Product[]): Promise<Product[]> => {
        try {
            const { data: pitchData } = await supabase.rpc('fetch_pitch_catalog_products');
            if (!Array.isArray(pitchData) || pitchData.length === 0) return mapped;
            const byId = new Map<string, any>();
            for (const row of pitchData) {
                if (row?.id) byId.set(String(row.id), row);
            }
            return mapped.map((p) => {
                const pitch = byId.get(p.id);
                if (!pitch) return p;
                const rate =
                    Number(pitch.pts) > 0
                        ? Number(pitch.pts)
                        : Number(pitch.ptr) > 0
                          ? Number(pitch.ptr)
                          : p.purchaseRate;
                return {
                    ...p,
                    mrp: Number(pitch.mrp) > 0 ? Number(pitch.mrp) : p.mrp,
                    purchaseRate: rate,
                    sellingRate: rate,
                    schemeText: pitch.scheme_text || p.schemeText,
                    stockQty:
                        pitch.stock_qty !== null && pitch.stock_qty !== undefined
                            ? Number(pitch.stock_qty)
                            : p.stockQty,
                };
            });
        } catch {
            return mapped;
        }
    };

    try {
        const all: any[] = [];
        const chunkSize = 1000;
        for (let i = 0; i < 50; i += 1) {
            const from = i * chunkSize;
            const to = from + chunkSize - 1;
            const { data, error } = await supabase
                .rpc('fetch_crm_products_safe')
                .range(from, to);
            if (error) throw error;
            const batch = data || [];
            all.push(...batch);
            if (batch.length < chunkSize) break;
        }
        return await mergePitchSellingFields(all.map(mapProduct));
    } catch (rpcErr: any) {
        const msg = String(rpcErr?.message || '');
        const isMissingRpc =
            rpcErr?.code === 'PGRST202' || /function .*fetch_crm_products_safe|schema cache/i.test(msg);
        if (!isMissingRpc) throw rpcErr;

        // Pre-migration safe fallback: explicit non-sensitive column projection only (NEVER SELECT *)
        const rows = await fetchAllPaginated('products', SAFE_PRODUCT_COLUMNS, 'brand_name', true);
        return await mergePitchSellingFields(rows.map(mapProduct));
    }
};

export const addProduct = async (formData: ProductFormData): Promise<Product> => {
    const rateVal =
        formData.sellingRate !== undefined ? Number(formData.sellingRate) || 0 : Number(formData.purchaseRate) || 0;
    const basePayload: Record<string, any> = {
        brand_name: formData.brandName,
        composition: formData.composition,
        mrp: formData.mrp,
        purchase_rate: rateVal,
        packing: formData.packing,
        segment: formData.segment,
        hsn_code: formData.hsnCode,
        gst_percentage: formData.gstPercentage,
        manufacturer: formData.manufacturer,
        status: formData.status
    };
    const extendedPayload: Record<string, any> = {
        ...basePayload,
        selling_rate: rateVal,
    };
    if (formData.purchaseCost !== undefined) {
        extendedPayload.purchase_cost = formData.purchaseCost;
        extendedPayload.cost_updated_at = new Date().toISOString();
    }
    if (formData.schemeText !== undefined) extendedPayload.scheme_text = formData.schemeText;
    if (formData.stockQty !== undefined) extendedPayload.stock_qty = formData.stockQty;
    if (formData.clinicalUses !== undefined) extendedPayload.clinical_uses = formData.clinicalUses;
    if (formData.lifecycleTag !== undefined) extendedPayload.lifecycle_tag = formData.lifecycleTag;
    if (formData.peakSeasonMonths !== undefined) extendedPayload.peak_season_months = formData.peakSeasonMonths;

    let { data, error } = await supabase
        .from('products')
        .insert([extendedPayload])
        .select()
        .single();

    if (error && /column .* does not exist/i.test(error.message || '')) {
        const retry = await supabase
            .from('products')
            .insert([basePayload])
            .select()
            .single();
        data = retry.data;
        error = retry.error;
    }

    if (error) throw error;
    return mapProduct(data);
};

export const bulkAddProducts = async (productsData: ProductFormData[]): Promise<Product[]> => {
    const baseRows = productsData.map(formData => {
        const rateVal =
            formData.sellingRate !== undefined ? Number(formData.sellingRate) || 0 : Number(formData.purchaseRate) || 0;
        return {
            brand_name: formData.brandName,
            composition: formData.composition,
            mrp: formData.mrp,
            purchase_rate: rateVal,
            packing: formData.packing,
            segment: formData.segment,
            hsn_code: formData.hsnCode,
            gst_percentage: formData.gstPercentage,
            manufacturer: formData.manufacturer,
            status: formData.status
        };
    });
    const extendedRows = productsData.map((formData, idx) => {
        const r: Record<string, any> = {
            ...baseRows[idx],
            selling_rate: baseRows[idx].purchase_rate,
        };
        if (formData.purchaseCost !== undefined) {
            r.purchase_cost = formData.purchaseCost;
            r.cost_updated_at = new Date().toISOString();
        }
        if (formData.schemeText !== undefined) r.scheme_text = formData.schemeText;
        if (formData.stockQty !== undefined) r.stock_qty = formData.stockQty;
        return r;
    });

    let { data, error } = await supabase
        .from('products')
        .insert(extendedRows)
        .select();

    if (error && /column .* does not exist/i.test(error.message || '')) {
        const retry = await supabase
            .from('products')
            .insert(baseRows)
            .select();
        data = retry.data;
        error = retry.error;
    }

    if (error) throw error;
    return (data || []).map(mapProduct);
};

export const updateProduct = async (id: string, updates: Partial<ProductFormData>): Promise<Product> => {
    const baseUpdates: any = { updated_at: new Date().toISOString() };
    if (updates.brandName !== undefined) baseUpdates.brand_name = updates.brandName;
    if (updates.composition !== undefined) baseUpdates.composition = updates.composition;
    if (updates.mrp !== undefined) baseUpdates.mrp = updates.mrp;
    const effectiveRate =
        updates.sellingRate !== undefined ? updates.sellingRate : updates.purchaseRate;
    if (effectiveRate !== undefined) baseUpdates.purchase_rate = effectiveRate;
    if (updates.packing !== undefined) baseUpdates.packing = updates.packing;
    if (updates.segment !== undefined) baseUpdates.segment = updates.segment;
    if (updates.hsnCode !== undefined) baseUpdates.hsn_code = updates.hsnCode;
    if (updates.gstPercentage !== undefined) baseUpdates.gst_percentage = updates.gstPercentage;
    if (updates.manufacturer !== undefined) baseUpdates.manufacturer = updates.manufacturer;
    if (updates.status !== undefined) baseUpdates.status = updates.status;

    const extendedUpdates: any = { ...baseUpdates };
    if (effectiveRate !== undefined) extendedUpdates.selling_rate = effectiveRate;
    if (updates.purchaseCost !== undefined) {
        extendedUpdates.purchase_cost = updates.purchaseCost;
        extendedUpdates.cost_updated_at = new Date().toISOString();
    }
    if (updates.schemeText !== undefined) extendedUpdates.scheme_text = updates.schemeText;
    if (updates.stockQty !== undefined) extendedUpdates.stock_qty = updates.stockQty;
    if (updates.clinicalUses !== undefined) extendedUpdates.clinical_uses = updates.clinicalUses;
    if (updates.lifecycleTag !== undefined) extendedUpdates.lifecycle_tag = updates.lifecycleTag;
    if (updates.peakSeasonMonths !== undefined) extendedUpdates.peak_season_months = updates.peakSeasonMonths;

    let { data, error } = await supabase
        .from('products')
        .update(extendedUpdates)
        .eq('id', id)
        .select()
        .single();

    if (error && /column .* does not exist/i.test(error.message || '')) {
        const retry = await supabase
            .from('products')
            .update(baseUpdates)
            .eq('id', id)
            .select()
            .single();
        data = retry.data;
        error = retry.error;
    }

    if (error) throw error;
    return mapProduct(data);
};

export const deleteProduct = async (id: string): Promise<boolean> => {
    const { error } = await supabase
        .from('products')
        .delete()
        .eq('id', id);

    if (error) throw error;
    return true;
};

export interface ProductSheetImportRow {
    brandName: string;
    composition?: string;
    packing?: string;
    mrp?: number;
    sellingRate?: number;
    purchaseCost?: number;
    schemeText?: string;
    hsnCode?: string;
    gstPercentage?: number;
    segment?: string;
    stockQty?: number;
}

export const bulkUpsertProductSheet = async (
    rows: ProductSheetImportRow[],
    existingProducts: Product[],
    options?: { mode?: 'upsert' | 'insert_only'; includeCost?: boolean },
): Promise<{ updated: Product[]; inserted: Product[] }> => {
    const mode = options?.mode || 'upsert';
    const includeCost = Boolean(options?.includeCost);
    const normBrand = (s: string) =>
        String(s || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');

    const existingMap = new Map<string, Product>();
    for (const p of existingProducts) {
        const k = normBrand(p.brandName);
        if (k && !existingMap.has(k)) existingMap.set(k, p);
    }

    const updated: Product[] = [];
    const toInsert: ProductFormData[] = [];

    for (const row of rows) {
        const cleanBrand = String(row.brandName || '').trim();
        if (!cleanBrand) continue;
        const key = normBrand(cleanBrand);
        const match = mode === 'upsert' ? existingMap.get(key) : undefined;

        if (match) {
            const patch: Partial<ProductFormData> = {};
            if (row.composition !== undefined && row.composition.trim()) patch.composition = row.composition.trim();
            if (row.packing !== undefined && row.packing.trim()) patch.packing = row.packing.trim();
            if (row.mrp !== undefined && Number.isFinite(row.mrp) && row.mrp > 0) patch.mrp = row.mrp;
            if (row.sellingRate !== undefined && Number.isFinite(row.sellingRate) && row.sellingRate > 0) {
                patch.sellingRate = row.sellingRate;
                patch.purchaseRate = row.sellingRate;
            }
            if (includeCost && row.purchaseCost !== undefined && Number.isFinite(row.purchaseCost) && row.purchaseCost > 0) {
                patch.purchaseCost = row.purchaseCost;
            }
            if (row.schemeText !== undefined && row.schemeText.trim()) patch.schemeText = row.schemeText.trim();
            if (row.hsnCode !== undefined && row.hsnCode.trim()) patch.hsnCode = row.hsnCode.trim();
            if (row.gstPercentage !== undefined && Number.isFinite(row.gstPercentage)) {
                patch.gstPercentage = row.gstPercentage;
            }
            if (row.segment !== undefined && row.segment.trim()) patch.segment = row.segment.trim();
            if (row.stockQty !== undefined && Number.isFinite(row.stockQty) && row.stockQty >= 0) {
                patch.stockQty = row.stockQty;
            }

            if (Object.keys(patch).length > 0) {
                const upd = await updateProduct(match.id, patch);
                updated.push(upd);
            }
        } else {
            const rate = row.sellingRate && row.sellingRate > 0 ? row.sellingRate : 0;
            toInsert.push({
                brandName: cleanBrand,
                composition: row.composition?.trim() || cleanBrand,
                mrp: row.mrp && row.mrp > 0 ? row.mrp : 0,
                purchaseRate: rate,
                sellingRate: rate,
                purchaseCost:
                    includeCost && row.purchaseCost && row.purchaseCost > 0 ? row.purchaseCost : undefined,
                schemeText: row.schemeText?.trim() || undefined,
                stockQty: row.stockQty !== undefined && row.stockQty >= 0 ? row.stockQty : undefined,
                packing: row.packing?.trim() || '10x10',
                segment: row.segment?.trim() || 'General',
                hsnCode: row.hsnCode?.trim() || '30049099',
                gstPercentage:
                    row.gstPercentage !== undefined && Number.isFinite(row.gstPercentage)
                        ? row.gstPercentage
                        : 5,
                manufacturer: '',
                status: 'Active',
            });
        }
    }

    const inserted = toInsert.length > 0 ? await bulkAddProducts(toInsert) : [];
    return { updated, inserted };
};


// --- 1. UNIFIED CUSTOMER HEALTH & RISK VIEW ---

const mapHealthSummary = (r: any): CustomerHealthSummary => ({
    customerId: r.customer_id,
    firmName: r.firm_name || '',
    outstandingBalance: Number(r.outstanding_balance) || 0,
    bucket0_30: Number(r.bucket_0_30) || 0,
    bucket31_60: Number(r.bucket_31_60) || 0,
    bucket60Plus: Number(r.bucket_60_plus) || 0,
    overdueAmount: Number(r.overdue_amount) || 0,
    oldestOverdueInvoiceNo: r.oldest_overdue_invoice_no ?? null,
    oldestOverdueDays: r.oldest_overdue_days !== null && r.oldest_overdue_days !== undefined ? Number(r.oldest_overdue_days) : null,
    avgPaymentDelayDays: r.avg_payment_delay_days !== null && r.avg_payment_delay_days !== undefined ? Number(r.avg_payment_delay_days) : null,
    orderCount90d: Number(r.order_count_90d) || 0,
    daysSinceLastOrder: parseNullableDays(r.days_since_last_order),
    daysSinceLastRemark: Number(r.days_since_last_remark) || 999,
    hasCreditHold: Boolean(r.has_credit_hold),
    dlRenewalDue: Boolean(r.dl_renewal_due),
    paymentScore: Number(r.payment_score) || 0,
    orderScore: Number(r.order_score) || 0,
    engagementScore: Number(r.engagement_score) || 0,
    healthScore: Number(r.health_score) || 0,
    healthStatus: (r.health_status as CustomerHealthSummary['healthStatus']) || 'Watch',
    nextBestActionPriority: r.next_best_action_priority || 'MEDIUM PRIORITY',
    nextBestActionTitle: r.next_best_action_title || 'Routine Check-in',
    nextBestActionDesc: r.next_best_action_desc || '',
    nextBestActionScript: r.next_best_action_script || '',
});

export const fetchCustomerHealthSummaries = async (): Promise<Record<string, CustomerHealthSummary>> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase
        .from('customer_health_summary')
        .select('*');

    if (error) {
        // Gracefully return empty map if migration_inside_sales_cockpit.sql has not been applied yet
        console.warn('customer_health_summary unavailable:', error.message);
        return {};
    }

    const map: Record<string, CustomerHealthSummary> = {};
    (data || []).forEach((row: any) => {
        const mapped = mapHealthSummary(row);
        if (mapped.customerId) map[mapped.customerId] = mapped;
    });
    return map;
};


// --- 2. PRE-BUILT MESSAGE TEMPLATES & AUTOMATED ACTIVITY DISPATCH ---

const mapMessageTemplate = (r: any): MessageTemplate => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    channel: r.channel,
    category: r.category,
    subjectTemplate: r.subject_template ?? null,
    bodyTemplate: r.body_template,
    outcomeTag: r.outcome_tag || 'Sent',
    isActive: r.is_active !== false,
});

export const fetchMessageTemplates = async (): Promise<MessageTemplate[]> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase
        .from('message_templates')
        .select('*')
        .eq('is_active', true)
        .order('name', { ascending: true });

    if (error) {
        console.warn('message_templates unavailable:', error.message);
        return [];
    }
    return (data || []).map(mapMessageTemplate);
};

export const upsertMessageTemplates = async (templates: MessageTemplate[]): Promise<MessageTemplate[]> => {
    await ensureAuthenticatedSession();
    const payload = templates.map((t) => ({
        slug: t.slug,
        name: t.name,
        channel: t.channel,
        category: t.category,
        subject_template: t.subjectTemplate ?? null,
        body_template: t.bodyTemplate,
        outcome_tag: t.outcomeTag || 'Sent',
        is_active: t.isActive !== false,
        updated_at: new Date().toISOString(),
    }));

    const { data, error } = await supabase
        .from('message_templates')
        .upsert(payload, { onConflict: 'slug' })
        .select('*');

    if (error) throw error;
    return (data || []).map(mapMessageTemplate);
};

export const dispatchTemplateMessage = async (params: {
    customerId: string;
    templateId?: string | null;
    templateSlug?: string | null;
    channel: 'WhatsApp' | 'Email';
    recipient?: string | null;
    renderedSubject?: string | null;
    renderedBody: string;
    outcomeTag?: string;
    executedBy?: string | null;
}): Promise<{ id: string } | null> => {
    const { data, error } = await supabase
        .from('message_dispatch_logs')
        .insert([{
            customer_id: params.customerId,
            template_id: params.templateId ?? null,
            template_slug: params.templateSlug ?? null,
            channel: params.channel,
            recipient: params.recipient ?? null,
            rendered_subject: params.renderedSubject ?? null,
            rendered_body: params.renderedBody,
            outcome_tag: params.outcomeTag || 'Sent',
            executed_by: params.executedBy ?? 'Sales Team',
        }])
        .select('id')
        .single();

    if (error) throw error;
    return data;
};


// --- 3. RELATIONAL QUOTE-TO-ORDER SCHEMA ---

const mapQuoteItem = (r: any): QuoteItem => ({
    id: r.id,
    quoteId: r.quote_id,
    productId: r.product_id ?? null,
    brandName: r.brand_name,
    packing: r.packing ?? null,
    quantity: Number(r.quantity) || 0,
    freeSchemeUnits: Number(r.free_scheme_units) || 0,
    ptrRate: Number(r.ptr_rate) || 0,
    gstPercentage: Number(r.gst_percentage) || 12,
    gstAmount: Number(r.gst_amount) || 0,
    lineTotal: Number(r.line_total) || 0,
});

const mapQuote = (r: any): Quote => ({
    id: r.id,
    quoteNo: r.quote_no,
    customerId: r.customer_id,
    createdByExec: r.created_by_exec ?? null,
    status: (r.status as QuoteStatus) || 'Draft',
    subtotalAmount: Number(r.subtotal_amount) || 0,
    gstAmount: Number(r.gst_amount) || 0,
    totalAmount: Number(r.total_amount) || 0,
    notes: r.notes ?? null,
    margErpRef: r.marg_erp_ref ?? null,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ?? null,
    createdAt: r.created_at,
    items: (r.quote_items || []).map(mapQuoteItem),
});

const mapCallQuoteRow = (r: any): Quote => ({
    id: r.id,
    quoteNo: r.quote_no,
    customerId: r.customer_id,
    createdByExec: r.created_by_exec ?? null,
    status: (r.status as QuoteStatus) || 'Draft',
    subtotalAmount: Number(r.subtotal_amount) || 0,
    gstAmount: Number(r.gst_amount) || 0,
    totalAmount: Number(r.total_amount) || 0,
    notes: r.notes ?? null,
    margErpRef: null,
    approvedBy: r.approved_by ?? null,
    approvedAt: r.approved_at ?? null,
    createdAt: r.created_at,
    items: Array.isArray(r.items_json) ? r.items_json : [],
});

export const fetchQuotes = async (): Promise<Quote[]> => {
    await ensureAuthenticatedSession();

    // Prefer V2 `call_quotes` table if migrated, falling back cleanly to `quotes`
    const v2Res = await supabase
        .from('call_quotes')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

    if (!v2Res.error && Array.isArray(v2Res.data)) {
        return v2Res.data.map(mapCallQuoteRow);
    }

    const { data, error } = await supabase
        .from('quotes')
        .select('*, quote_items(*)')
        .order('created_at', { ascending: false })
        .limit(200);

    if (error) {
        console.warn('quotes table unavailable:', error.message);
        return [];
    }
    return (data || []).map(mapQuote);
};

export const createQuote = async (input: {
    customerId: string;
    createdByExec?: string | null;
    status?: QuoteStatus;
    notes?: string | null;
    items: QuoteItem[];
}): Promise<Quote> => {
    const subtotalAmount = input.items.reduce((s, i) => s + i.quantity * i.ptrRate, 0);
    const gstAmount = input.items.reduce((s, i) => s + i.gstAmount, 0);
    const totalAmount = Math.round((subtotalAmount + gstAmount) * 100) / 100;
    const totalBoxes = input.items.reduce((s, i) => s + i.quantity, 0);
    const totalFreeStrips = input.items.reduce((s, i) => s + i.freeSchemeUnits, 0);
    const quoteNo = `QT-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    // Try V2 `call_quotes` table first
    const v2Insert = await supabase
        .from('call_quotes')
        .insert([{
            quote_no: quoteNo,
            customer_id: input.customerId,
            created_by_exec: input.createdByExec ?? null,
            status: input.status || 'Draft',
            items_json: input.items,
            total_boxes: totalBoxes,
            total_free_strips: totalFreeStrips,
            subtotal_amount: Math.round(subtotalAmount * 100) / 100,
            gst_amount: Math.round(gstAmount * 100) / 100,
            total_amount: totalAmount,
            notes: input.notes ?? null,
        }])
        .select()
        .single();

    if (!v2Insert.error && v2Insert.data) {
        return mapCallQuoteRow(v2Insert.data);
    }

    const { data: quoteRow, error: qErr } = await supabase
        .from('quotes')
        .insert([{
            quote_no: quoteNo,
            customer_id: input.customerId,
            created_by_exec: input.createdByExec ?? null,
            status: input.status || 'Draft',
            subtotal_amount: Math.round(subtotalAmount * 100) / 100,
            gst_amount: Math.round(gstAmount * 100) / 100,
            total_amount: totalAmount,
            notes: input.notes ?? null,
        }])
        .select()
        .single();

    if (qErr) throw qErr;

    if (input.items.length > 0) {
        const itemsPayload = input.items.map((i) => ({
            quote_id: quoteRow.id,
            product_id: i.productId ?? null,
            brand_name: i.brandName,
            packing: i.packing ?? null,
            quantity: i.quantity,
            free_scheme_units: i.freeSchemeUnits,
            ptr_rate: i.ptrRate,
            gst_percentage: i.gstPercentage,
            gst_amount: i.gstAmount,
            line_total: i.lineTotal,
        }));

        const { data: itemRows, error: iErr } = await supabase
            .from('quote_items')
            .insert(itemsPayload)
            .select();

        if (iErr) throw iErr;
        return mapQuote({ ...quoteRow, quote_items: itemRows || [] });
    }

    return mapQuote({ ...quoteRow, quote_items: [] });
};

export const updateQuoteStatus = async (
    quoteId: string,
    status: QuoteStatus,
    approvedBy?: string | null,
): Promise<Quote> => {
    const dbUpdates: any = {
        status,
        updated_at: new Date().toISOString(),
    };
    if (status === 'Approved') {
        dbUpdates.approved_by = approvedBy ?? 'Admin';
        dbUpdates.approved_at = new Date().toISOString();
    }

    const v2Upd = await supabase
        .from('call_quotes')
        .update(dbUpdates)
        .eq('id', quoteId)
        .select()
        .maybeSingle();

    if (!v2Upd.error && v2Upd.data) {
        return mapCallQuoteRow(v2Upd.data);
    }

    const { data, error } = await supabase
        .from('quotes')
        .update(dbUpdates)
        .eq('id', quoteId)
        .select('*, quote_items(*)')
        .single();

    if (error) throw error;
    return mapQuote(data);
};


// --- 4. PAYMENT COMMITMENTS & AI REMARK PARSER EDGE FUNCTION ---

const mapPaymentCommitment = (r: any): PaymentCommitment => ({
    id: r.id,
    customerId: r.customer_id,
    remarkId: r.remark_id ?? null,
    promisedAmount: r.promised_amount !== null && r.promised_amount !== undefined ? Number(r.promised_amount) : null,
    promisedDate: r.promised_date,
    paymentMode: r.payment_mode ?? null,
    status: r.status || 'Promised',
    extractedBy: r.extracted_by || 'ai',
    confidenceNote: r.confidence_note ?? null,
    createdByExec: r.created_by_exec ?? null,
    createdAt: r.created_at,
});

export const fetchPaymentCommitments = async (): Promise<PaymentCommitment[]> => {
    await ensureAuthenticatedSession();
    const all: any[] = [];
    const chunk = 1000;
    for (let i = 0; i < 20; i += 1) {
        const from = i * chunk;
        const to = from + chunk - 1;
        const { data, error } = await supabase
            .from('payment_commitments')
            .select('*')
            .order('promised_date', { ascending: true })
            .range(from, to);

        if (error) {
            console.warn('payment_commitments unavailable:', error.message);
            return all.map(mapPaymentCommitment);
        }
        const batch = data || [];
        all.push(...batch);
        if (batch.length < chunk) break;
    }
    return all.map(mapPaymentCommitment);
};

export const createPaymentCommitment = async (input: {
    customerId: string;
    remarkId?: string | null;
    promisedAmount?: number | null;
    promisedDate: string;
    paymentMode?: string | null;
    extractedBy?: 'ai' | 'manual';
    confidenceNote?: string | null;
    createdByExec?: string | null;
}): Promise<PaymentCommitment> => {
    const { data, error } = await supabase
        .from('payment_commitments')
        .insert([{
            customer_id: input.customerId,
            remark_id: input.remarkId ?? null,
            promised_amount: input.promisedAmount ?? null,
            promised_date: input.promisedDate,
            payment_mode: input.paymentMode ?? null,
            status: 'Promised',
            extracted_by: input.extractedBy || 'ai',
            confidence_note: input.confidenceNote ?? null,
            created_by_exec: input.createdByExec ?? null,
        }])
        .select()
        .single();

    if (error) throw error;
    return mapPaymentCommitment(data);
};

export const invokeAiRemarkParser = async (payload: {
    customerId: string;
    customerName: string;
    remarkId?: string | null;
    remarkText: string;
    execName?: string | null;
    skipTaskIfAlreadyScheduled?: boolean;
    assignedToUserId?: string | null;
    assignedToName?: string | null;
}): Promise<{
    extracted: any;
    createdTask: any | null;
    createdCommitment: any | null;
} | null> => {
    const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
        body: {
            ...payload,
            referenceDateIso: new Date().toISOString(),
        },
    });
    if (error) throw error;
    return data;
};

export const fetchClientProductIntelligence = async (
    customerId: string,
): Promise<ClientProductIntelligenceRow[]> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase
        .from('client_product_intelligence')
        .select('*')
        .eq('customer_id', customerId);

    if (error) {
        console.warn('client_product_intelligence view unavailable:', error.message);
        return [];
    }
    return (data || []).map((row: any): ClientProductIntelligenceRow => ({
        customerId: row.customer_id,
        productId: row.product_id ?? null,
        productKey: row.product_key,
        brandName: row.brand_name,
        packing: row.packing ?? null,
        segment: row.segment ?? null,
        ptrRate: Number(row.ptr_rate) || 0,
        schemeLabel: row.scheme_label || 'Std Rate',
        units90d: Number(row.units_90d) || 0,
        revenue90d: Number(row.revenue_90d) || 0,
        unitsPrior90d: Number(row.units_prior_90d) || 0,
        revenuePrior90d: Number(row.revenue_prior_90d) || 0,
        totalUnits: Number(row.total_units) || 0,
        totalRevenue: Number(row.total_revenue) || 0,
        lastOrderDate: row.last_order_date ?? null,
        daysSinceLastOrder: parseNullableDays(row.days_since_last_order),
        deltaPct: Number(row.delta_pct) || 0,
        isDeclining: Boolean(row.is_declining),
    }));
};

export const fetchCompanyTopSkus = async (): Promise<CompanyTopSkuRow[]> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase
        .from('company_top_skus')
        .select('*')
        .order('national_rank', { ascending: true })
        .limit(12);

    if (error) {
        console.warn('company_top_skus view unavailable:', error.message);
        return [];
    }
    return (data || []).map((row: any): CompanyTopSkuRow => ({
        productId: row.product_id ?? null,
        productKey: row.product_key,
        brandName: row.brand_name,
        packing: row.packing ?? null,
        segment: row.segment ?? null,
        ptrRate: Number(row.ptr_rate) || 0,
        schemeLabel: row.scheme_label || 'Std Rate',
        units90d: Number(row.units_90d) || 0,
        revenue90d: Number(row.revenue_90d) || 0,
        totalUnits: Number(row.total_units) || 0,
        totalRevenue: Number(row.total_revenue) || 0,
        buyerCount: Number(row.buyer_count) || 0,
        nationalRank: Number(row.national_rank) || 1,
    }));
};

export const fetchClientSalesTimeseries = async (params: {
    clientId: string;
    startDate: string;
    endDate: string;
    granularity: 'monthly' | 'yearly';
}): Promise<SalesTimeseriesPoint[]> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase.rpc('get_client_sales_timeseries', {
        p_client_id: params.clientId,
        p_start_date: params.startDate,
        p_end_date: params.endDate,
        p_granularity: params.granularity,
    });

    if (error) {
        console.warn('get_client_sales_timeseries RPC unavailable:', error.message);
        return [];
    }
    return (data || []).map((row: any): SalesTimeseriesPoint => ({
        periodKey: row.period_key,
        periodLabel: row.period_label,
        periodStart: row.period_start,
        currentAmount: Number(row.current_amount) || 0,
        prevYearAmount: Number(row.prev_year_amount) || 0,
        orderCount: Number(row.order_count) || 0,
    }));
};

// --- SPECIAL MOLECULE DEMANDS API (In-Call Demand Capture -> New Launch Radar) ---
const mapSpecialMoleculeDemand = (row: any): SpecialMoleculeDemand => ({
    id: row.id,
    partnerId: row.partner_id,
    executiveName: row.executive_name,
    saltComposition: row.salt_composition,
    strength: row.strength,
    dosageForm: row.dosage_form || 'Tablets',
    packingType: row.packing_type || '10x10 Alu-Alu',
    estMonthlyBoxes: Number(row.est_monthly_boxes) || 0,
    remark: row.remark || undefined,
    launchStatus: (row.launch_status || 'Logged') as SpecialMoleculeLaunchStatus,
    createdAt: row.created_at || new Date().toISOString(),
});

export const fetchSpecialMoleculeDemands = async (
    _customersForSeed: Customer[] = []
): Promise<SpecialMoleculeDemand[]> => {
    const cleanLocal = () =>
        loadLocalSpecialDemands().filter((row) => !String(row.id || '').startsWith('smd-demo-'));

    try {
        await ensureAuthenticatedSession();
        const { data, error } = await supabase
            .from('special_molecule_demands')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.warn('special_molecule_demands unavailable, returning non-demo local entries only:', error.message);
            return cleanLocal();
        }
        return (data || []).map(mapSpecialMoleculeDemand);
    } catch {
        return cleanLocal();
    }
};

export const addSpecialMoleculeDemand = async (
    payload: Omit<SpecialMoleculeDemand, 'id' | 'createdAt'>
): Promise<SpecialMoleculeDemand> => {
    try {
        await ensureAuthenticatedSession();
        const { data, error } = await supabase
            .from('special_molecule_demands')
            .insert([{
                partner_id: payload.partnerId,
                executive_name: payload.executiveName,
                salt_composition: payload.saltComposition,
                strength: payload.strength,
                dosage_form: payload.dosageForm,
                packing_type: payload.packingType,
                est_monthly_boxes: payload.estMonthlyBoxes,
                remark: payload.remark || null,
                launch_status: payload.launchStatus || 'Logged',
            }])
            .select()
            .single();

        if (!error && data) {
            return mapSpecialMoleculeDemand(data);
        }
    } catch {
        // fallback below
    }

    const fallback: SpecialMoleculeDemand = {
        ...payload,
        id: `smd-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
    };
    const next = [fallback, ...loadLocalSpecialDemands()];
    saveLocalSpecialDemands(next);
    return fallback;
};

export const updateSpecialMoleculeDemandStatus = async (
    id: string,
    launchStatus: SpecialMoleculeLaunchStatus
): Promise<void> => {
    const local = loadLocalSpecialDemands();
    if (local.some(d => d.id === id)) {
        saveLocalSpecialDemands(local.map(d => (d.id === id ? { ...d, launchStatus } : d)));
    }
    if (id.startsWith('smd-')) return;
    try {
        await ensureAuthenticatedSession();
        await supabase
            .from('special_molecule_demands')
            .update({ launch_status: launchStatus })
            .eq('id', id);
    } catch {
        // non-blocking fallback already persisted locally
    }
};

// --- PHASE 24: LEDGER TRANSACTION EDITING, VOID/RESTORE, OPENING BALANCE & AUDIT LOG ---

const isPhase24MissingRpcError = (err: any): boolean => {
    const msg = `${err?.code || ''} ${err?.message || ''}`;
    return /PGRST202|PGRST205|42883|42P01|ledger_entry_audit_logs|edit_ledger_entry|void_ledger_entry|restore_ledger_entry|set_customer_opening_balance|sync_customer_balance_to_ledger/i.test(msg);
};

export const editLedgerEntryInDb = async (params: {
    entityType: 'invoice' | 'payment' | 'sale';
    entityId: string;
    patch: Record<string, any>;
    reason: string;
    newCustomerId?: string | null;
}): Promise<{ isMargEntry: boolean; record: any }> => {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase.rpc('edit_ledger_entry', {
        p_entity_type: params.entityType,
        p_entity_id: params.entityId,
        p_patch: params.patch,
        p_reason: params.reason,
        p_new_customer_id: params.newCustomerId || null,
    });
    if (error) {
        if (isPhase24MissingRpcError(error)) {
            throw new Error(
                'Database migration required: run supabase/migrations/migration_phase24_ledger_edit_audit_and_recalc.sql in Supabase SQL Editor first.',
            );
        }
        throw error;
    }
    return {
        isMargEntry: Boolean(data?.is_marg_entry),
        record: data?.record ?? null,
    };
};

export const voidLedgerEntryInDb = async (params: {
    entityType: 'invoice' | 'payment' | 'sale';
    entityId: string;
    reason: string;
}): Promise<void> => {
    await ensureAuthenticatedSession();
    const { error } = await supabase.rpc('void_ledger_entry', {
        p_entity_type: params.entityType,
        p_entity_id: params.entityId,
        p_reason: params.reason,
    });
    if (error) {
        if (isPhase24MissingRpcError(error)) {
            throw new Error(
                'Database migration required: run supabase/migrations/migration_phase24_ledger_edit_audit_and_recalc.sql in Supabase SQL Editor first.',
            );
        }
        throw error;
    }
};

export const restoreLedgerEntryInDb = async (params: {
    entityType: 'invoice' | 'payment' | 'sale';
    entityId: string;
    reason: string;
}): Promise<void> => {
    await ensureAuthenticatedSession();
    const { error } = await supabase.rpc('restore_ledger_entry', {
        p_entity_type: params.entityType,
        p_entity_id: params.entityId,
        p_reason: params.reason,
    });
    if (error) {
        if (isPhase24MissingRpcError(error)) {
            throw new Error(
                'Database migration required: run supabase/migrations/migration_phase24_ledger_edit_audit_and_recalc.sql in Supabase SQL Editor first.',
            );
        }
        throw error;
    }
};

export const setCustomerOpeningBalanceInDb = async (params: {
    customerId: string;
    amount: number;
    date: string;
    reason: string;
}): Promise<void> => {
    await ensureAuthenticatedSession();
    const { error } = await supabase.rpc('set_customer_opening_balance', {
        p_customer_id: params.customerId,
        p_amount: params.amount,
        p_date: params.date || null,
        p_reason: params.reason,
    });
    if (error) {
        if (isPhase24MissingRpcError(error)) {
            throw new Error(
                'Database migration required: run supabase/migrations/migration_phase24_ledger_edit_audit_and_recalc.sql in Supabase SQL Editor first.',
            );
        }
        throw error;
    }
};

export const syncCustomerBalanceToLedgerInDb = async (params: {
    customerId: string;
    targetBalance: number;
    reason: string;
}): Promise<void> => {
    await ensureAuthenticatedSession();
    const { error } = await supabase.rpc('sync_customer_balance_to_ledger', {
        p_customer_id: params.customerId,
        p_target_balance: params.targetBalance,
        p_reason: params.reason,
    });
    if (error) {
        if (isPhase24MissingRpcError(error)) {
            throw new Error(
                'Database migration required: run supabase/migrations/migration_phase24_ledger_edit_audit_and_recalc.sql in Supabase SQL Editor first.',
            );
        }
        throw error;
    }
};

export const fetchLedgerAuditLogsForCustomer = async (
    customerId: string,
): Promise<LedgerEntryAuditLog[]> => {
    try {
        await ensureAuthenticatedSession();
        const { data, error } = await supabase
            .from('ledger_entry_audit_logs')
            .select('*')
            .or(`customer_id.eq.${customerId},secondary_customer_id.eq.${customerId}`)
            .order('created_at', { ascending: false })
            .limit(200);
        if (error) {
            if (isPhase24MissingRpcError(error)) return [];
            throw error;
        }
        return (data || []).map((r: any): LedgerEntryAuditLog => ({
            id: String(r.id),
            customerId: String(r.customer_id),
            secondaryCustomerId: r.secondary_customer_id ?? null,
            entityType: r.entity_type,
            entityId: r.entity_id ?? null,
            action: r.action,
            isMargEntry: Boolean(r.is_marg_entry),
            voucherNo: r.voucher_no ?? null,
            reason: String(r.reason || ''),
            beforeJson: r.before_json ?? null,
            afterJson: r.after_json ?? null,
            changedBy: r.changed_by ?? null,
            changedByName: String(r.changed_by_name || 'Team'),
            changedByRole: String(r.changed_by_role || 'staff'),
            createdAt: r.created_at,
        }));
    } catch {
        return [];
    }
};

export const fetchCustomerArchivedLedgerRows = async (
    customerId: string,
): Promise<{ invoices: Invoice[]; payments: Payment[]; sales: Sale[] }> => {
    try {
        await ensureAuthenticatedSession();
        const [invRes, payRes, salRes] = await Promise.all([
            supabase
                .from('invoices')
                .select('*, invoice_items(*)')
                .eq('customer_id', customerId)
                .eq('is_superseded', true)
                .order('date', { ascending: false })
                .limit(200),
            supabase
                .from('payments')
                .select('*')
                .eq('customer_id', customerId)
                .eq('is_superseded', true)
                .order('date', { ascending: false })
                .limit(200),
            supabase
                .from('sales')
                .select('*')
                .eq('customer_id', customerId)
                .eq('is_superseded', true)
                .order('date', { ascending: false })
                .limit(200),
        ]);
        return {
            invoices: (invRes.data || []).map((inv: any) => {
                const m = mapInvoice(inv);
                m.items = (inv.invoice_items || []).map(mapInvoiceItem);
                return m;
            }),
            payments: (payRes.data || []).map(mapPaymentRecord),
            sales: (salRes.data || []).map(mapSale),
        };
    } catch {
        return { invoices: [], payments: [], sales: [] };
    }
};
