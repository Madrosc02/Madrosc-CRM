import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Check,
  Copy,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../contexts/ToastContext';
import type { Manufacturer, VendorDepartmentContact } from '../../types/purchase';
import { cleanIndianLeadPhone } from '../../utils/phoneSanitizer';
import {
  formatTelUrl,
  formatWhatsAppUrl,
  VENDOR_DEPARTMENTS,
} from '../../utils/purchaseNormalization';

interface VendorDepartmentContactsModalProps {
  isOpen: boolean;
  manufacturer: Manufacturer | null;
  onClose: () => void;
  onSaved: (updated: Manufacturer) => void;
}

const DEPT_PRIORITY: Record<string, number> = {
  'Rates & Quotation': 0,
  'Order Follow-Up': 1,
  'Artwork & Packaging': 2,
  'Accounts & Billing': 3,
  'Dispatch & Logistics': 4,
  'QA / Regulatory': 5,
  'Management / Owner': 6,
};

function getDeptBadgeStyle(dept: string): string {
  if (dept === 'Rates & Quotation') {
    return 'border-blue-300 bg-blue-100 text-blue-900 dark:border-blue-700/60 dark:bg-blue-950/50 dark:text-blue-200';
  }
  if (dept === 'Order Follow-Up') {
    return 'border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700/60 dark:bg-emerald-950/50 dark:text-emerald-200';
  }
  return 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';
}

function makeContactId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const VendorDepartmentContactsModal: React.FC<VendorDepartmentContactsModalProps> = ({
  isOpen,
  manufacturer,
  onClose,
  onSaved,
}) => {
  const { addToast } = useToast();

  const [contacts, setContacts] = useState<VendorDepartmentContact[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [department, setDepartment] = useState<string>('Rates & Quotation');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !manufacturer) return;
    const raw = Array.isArray(manufacturer.department_contacts)
      ? manufacturer.department_contacts
      : [];
    setContacts(raw);
    setFormOpen(false);
    setEditingId(null);
  }, [isOpen, manufacturer]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const sortedContacts = useMemo(() => {
    return [...contacts].sort((a, b) => {
      const pa = DEPT_PRIORITY[a.department] ?? 99;
      const pb = DEPT_PRIORITY[b.department] ?? 99;
      if (pa !== pb) return pa - pb;
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [contacts]);

  const hasRatesContact = useMemo(
    () => contacts.some((c) => c.department === 'Rates & Quotation'),
    [contacts],
  );
  const hasFollowUpContact = useMemo(
    () => contacts.some((c) => c.department === 'Order Follow-Up'),
    [contacts],
  );

  if (!isOpen || !manufacturer) return null;

  const openAddForm = (presetDept: string) => {
    setEditingId(null);
    setDepartment(presetDept);
    setName('');
    setPhone('');
    setWhatsapp('');
    setEmail('');
    setNotes('');
    setFormOpen(true);
  };

  const openEditForm = (contact: VendorDepartmentContact) => {
    setEditingId(contact.id);
    setDepartment(contact.department || 'Rates & Quotation');
    setName(contact.name || '');
    setPhone(contact.phone || '');
    setWhatsapp(contact.whatsapp || '');
    setEmail(contact.email || '');
    setNotes(contact.notes || '');
    setFormOpen(true);
  };

  const persistContacts = async (nextList: VendorDepartmentContact[], successMsg: string) => {
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('manufacturers')
        .update({
          department_contacts: nextList,
          updated_at: new Date().toISOString(),
        })
        .eq('id', manufacturer.id)
        .select('*')
        .single();

      if (error) {
        if (/department_contacts|column .* does not exist|PGRST204/i.test(error.message || '')) {
          throw new Error(
            'Run supabase/migrations/migration_phase8c_vendor_dept_contacts.sql in Supabase SQL Editor to enable department contacts.',
          );
        }
        throw error;
      }

      setContacts(nextList);
      onSaved(data as Manufacturer);
      addToast(successMsg, 'success');
      return true;
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to save department contacts.', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      addToast('Contact person name is required.', 'error');
      return;
    }
    const rawPhoneInput = phone.trim();
    const cleanedPhone = rawPhoneInput ? cleanIndianLeadPhone(rawPhoneInput) : null;
    const finalPhone = cleanedPhone?.primaryPhone || rawPhoneInput;

    const rawWaInput = whatsapp.trim();
    const cleanedWa = rawWaInput ? cleanIndianLeadPhone(rawWaInput) : null;
    const finalWa = cleanedWa?.primaryPhone || rawWaInput || finalPhone;

    if (!finalPhone) {
      addToast('Phone number is required.', 'error');
      return;
    }

    const record: VendorDepartmentContact = {
      id: editingId || makeContactId(),
      department,
      name: name.trim(),
      phone: finalPhone,
      whatsapp: finalWa || undefined,
      email: email.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    const nextList = editingId
      ? contacts.map((c) => (c.id === editingId ? record : c))
      : [...contacts, record];

    const ok = await persistContacts(
      nextList,
      editingId ? `Updated ${department} contact` : `Added ${department} contact`,
    );
    if (ok) {
      setFormOpen(false);
      setEditingId(null);
    }
  };

  const handleDeleteContact = async (id: string) => {
    const target = contacts.find((c) => c.id === id);
    const nextList = contacts.filter((c) => c.id !== id);
    await persistContacts(
      nextList,
      `Removed ${target?.name || 'contact'} from ${manufacturer.manufacturer_name}`,
    );
  };

  const handleCopyPhone = async (num: string, key: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedKey(key);
      addToast(`Copied ${num}`, 'success');
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      addToast('Could not copy phone number', 'error');
    }
  };

  const primaryPhone = manufacturer.phone || manufacturer.whatsapp || '';
  const primaryTel = formatTelUrl(primaryPhone);
  const primaryWa = formatWhatsAppUrl(
    manufacturer.whatsapp || manufacturer.phone,
    `Hi ${manufacturer.contact_person || 'Team'}, reaching out from Madrosc Pharma procurement.`,
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-[#EBF2FC] to-[#F8FAFC] px-5 py-4 dark:border-slate-700 dark:from-slate-800 dark:to-slate-900">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#1E3A5F] text-white dark:bg-blue-600">
                <Users className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                  {manufacturer.manufacturer_name}
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {[manufacturer.city, manufacturer.state].filter(Boolean).join(', ') || 'Location N/A'} · Department Contacts ({contacts.length})
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Quick-Add Department Shortcuts */}
          <div className="flex flex-wrap items-center gap-2">
            {!hasRatesContact && (
              <button
                type="button"
                onClick={() => openAddForm('Rates & Quotation')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200"
              >
                <Plus className="size-3.5" /> Add Rates Contact
              </button>
            )}
            {!hasFollowUpContact && (
              <button
                type="button"
                onClick={() => openAddForm('Order Follow-Up')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                <Plus className="size-3.5" /> Add Follow-Up Contact
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                openAddForm(
                  hasRatesContact && hasFollowUpContact ? 'Dispatch & Logistics' : 'Rates & Quotation',
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="size-3.5" /> Add Other Department
            </button>
          </div>

          {/* Inline Add / Edit Form */}
          {formOpen && (
            <form
              onSubmit={handleSaveContact}
              className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-3 text-xs dark:border-blue-800/70 dark:bg-slate-800/80"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900 dark:text-white">
                  {editingId ? 'Edit Department Contact' : 'New Department Contact'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">Department *</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                  >
                    {VENDOR_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">Contact Person Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Rajesh Verma"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => {
                      const c = cleanIndianLeadPhone(phone);
                      if (c.isValid && c.primaryPhone) setPhone(c.primaryPhone);
                    }}
                    placeholder="98XXXXXXXX (auto-cleans +91)"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">WhatsApp (optional)</label>
                  <input
                    type="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    onBlur={() => {
                      const c = cleanIndianLeadPhone(whatsapp);
                      if (c.isValid && c.primaryPhone) setWhatsapp(c.primaryPhone);
                    }}
                    placeholder="Defaults to Phone"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">Email (optional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="rates@plant.com"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">Notes (optional)</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Handles Beta-Lactam quotes"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingId(null);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-1.5 font-bold text-white hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  <Save className="size-3.5" />
                  {saving ? 'Saving...' : editingId ? 'Update Contact' : 'Save Contact'}
                </button>
              </div>
            </form>
          )}

          {/* Department Contact Cards */}
          {sortedContacts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
              No department contacts saved yet. Add <strong>Rates &amp; Quotation</strong> or{' '}
              <strong>Order Follow-Up</strong> contacts above so your team reaches the right person in 1 click.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedContacts.map((c) => {
                const telUrl = formatTelUrl(c.phone);
                const waUrl = formatWhatsAppUrl(
                  c.whatsapp || c.phone,
                  `Namaste ${c.name || ''}, reaching out from Madrosc Pharma (${c.department}).`,
                );
                return (
                  <div
                    key={c.id}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      c.department === 'Rates & Quotation'
                        ? 'border-blue-200 bg-blue-50/40 dark:border-blue-800/60 dark:bg-blue-950/20'
                        : c.department === 'Order Follow-Up'
                          ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-800/60 dark:bg-emerald-950/20'
                          : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${getDeptBadgeStyle(
                              c.department,
                            )}`}
                          >
                            {c.department}
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {c.name}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                            {c.phone}
                          </span>
                          {telUrl && (
                            <a
                              href={telUrl}
                              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:bg-slate-900 dark:text-blue-300"
                            >
                              <Phone className="size-3" /> Call
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <MessageCircle className="size-3" /> WhatsApp
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopyPhone(c.phone, c.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            {copiedKey === c.id ? (
                              <Check className="size-3 text-emerald-600" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                            Copy
                          </button>
                        </div>
                        {c.email && (
                          <a
                            href={`mailto:${c.email}`}
                            className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline dark:text-blue-300"
                          >
                            <Mail className="size-3" /> {c.email}
                          </a>
                        )}
                        {c.notes && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {c.notes}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditForm(c)}
                          title="Edit contact"
                          className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleDeleteContact(c.id)}
                          title="Delete contact"
                          className="rounded-md border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Legacy Primary Plant Contact Fallback */}
          {(manufacturer.contact_person || primaryPhone || manufacturer.email) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Building2 className="size-3" /> Primary Plant Contact (Fallback)
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-800 dark:text-white">
                    {manufacturer.contact_person || 'Main Desk'}
                  </span>
                  {primaryPhone && (
                    <span className="ml-2 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {primaryPhone}
                    </span>
                  )}
                  {manufacturer.email && (
                    <span className="ml-2 text-slate-500">{manufacturer.email}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {primaryTel && (
                    <a
                      href={primaryTel}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Phone className="size-2.5" /> Call
                    </a>
                  )}
                  {primaryWa && (
                    <a
                      href={primaryWa}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-300"
                    >
                      <MessageCircle className="size-2.5" /> WA
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
