import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  Copy,
  CreditCard,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Layers,
  ListTodo,
  Lock,
  MessageSquare,
  MoreVertical,
  Phone,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp, type KpiFilterType } from '../contexts/AppContext';
import { useToast } from '../contexts/ToastContext';
import TableSkeleton from './skeletons/TableSkeleton';
import { Customer, CustomerTier } from '../types';
import { LineChart, Line, ResponsiveContainer } from 'recharts';
import BulkActionModal from './BulkActionModal';
import { buildWhatsAppUrl } from '../utils';
import {
  buildStateFilterOptions,
  indianStatesAndDistricts,
  resolveMasterStateName,
} from '../data/indianStatesAndDistricts';
import { formatINR, formatLakhs } from '../lib/currencyFormat';
import { compareRecency, formatOrderRecency } from '../lib/orderRecency';
import {
  formatCleanLocation,
  formatOwnerShortName,
  formatPartnerDisplayName,
  getMonogramClasses,
  getPartnerMonogram,
  isPravatarUrl,
} from '../lib/partnerDisplay';
import {
  extractPartnerMeta,
  getAvailableExecutives,
  getCustomerDlStatus,
  getSanctionedCreditLimit,
  MADROSC_DIVISIONS,
  upsertStructuredTag,
} from '../lib/partnerMetadata';
import { buildPartnerCallContext } from '../lib/analyticsHubEngine';
import { getOverdueFollowUpDays } from '../lib/workspace';

type DensityMode = 'comfortable' | 'compact';

const TIER_STYLES: Record<Customer['tier'], string> = {
  Platinum: 'bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/50',
  Gold: 'bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/45 dark:text-amber-300 dark:border-amber-800/50',
  Silver: 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  Bronze: 'bg-stone-100 text-stone-700 border border-stone-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
  Dead: 'bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50',
};

function formatNextFollowUp(iso?: string | null): { label: string; isLate: boolean } | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  const lateDays = getOverdueFollowUpDays(iso);
  const formatted = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  if (lateDays > 0) {
    return { label: `${lateDays}d late (${formatted})`, isLate: true };
  }
  const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const targetIso = dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  if (todayIso === targetIso) {
    const time = dt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
    return { label: `Today ${time}`, isLate: false };
  }
  return { label: `Call: ${formatted}`, isLate: false };
}

const CustomerRow: React.FC<{
  customer: Customer;
  isSelected: boolean;
  density: DensityMode;
  onToggleSelect: (id: string) => void;
}> = ({ customer, isSelected, density, onToggleSelect }) => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { openDetailModal, openPartnerQuickModal, invoices, allPayments, products } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onScrollOrResize = () => setMenuOpen(false);
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [menuOpen]);

  const handleToggleMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = menuBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const menuW = 176;
      const menuH = 196;
      const openUp = rect.bottom + menuH > window.innerHeight - 12 && rect.top > menuH;
      setMenuPos({
        top: openUp ? Math.max(8, rect.top - menuH - 4) : rect.bottom + 4,
        left: Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW)),
      });
    }
    setMenuOpen(true);
  };

  const meta = useMemo(() => extractPartnerMeta(customer), [customer]);
  const dlStatus = useMemo(() => getCustomerDlStatus(customer), [customer]);
  const creditLimit = useMemo(() => getSanctionedCreditLimit(customer), [customer]);
  const balance = Math.max(0, Number(customer.outstandingBalance) || 0);
  const utilPct = creditLimit > 0 ? Math.min(100, Math.round((balance / creditLimit) * 100)) : 0;
  const hasCreditHold =
    customer.flag === 'Red' ||
    (customer.tags || []).some((t) => t.toLowerCase().includes('credit hold'));

  const displayName = formatPartnerDisplayName(customer.firmName || customer.name);
  const monogram = getPartnerMonogram(displayName);
  const locationText = formatCleanLocation(customer.city, customer.district, customer.state);
  const ownerShort = meta.owner ? formatOwnerShortName(meta.owner) : null;
  const nextCall = formatNextFollowUp(customer.nextFollowUpAt);

  const curSales = Number(customer.salesThisMonth) || 0;
  const avgSales = Number(customer.avg6MoSales) || 0;
  const deltaPct =
    avgSales > 0 ? Math.round(((curSales - avgSales) / avgSales) * 100) : null;

  const utilBarColor =
    utilPct >= 90 ? 'bg-rose-500' : utilPct >= 65 ? 'bg-amber-500' : 'bg-emerald-500';

  const dlBadgeStyle =
    dlStatus.status === 'valid'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
      : dlStatus.status === 'expiring'
        ? 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
        : dlStatus.status === 'missing'
          ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-400 dark:border-slate-700'
          : 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50';

  const cellPadY = density === 'compact' ? 'py-2' : 'py-2.5';

  const handleCopyPhone = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!customer.contact) return;
    void navigator.clipboard
      .writeText(customer.contact)
      .then(() => {
        setCopiedPhone(true);
        addToast(`Copied ${customer.contact}`, 'success');
        window.setTimeout(() => setCopiedPhone(false), 1500);
      })
      .catch(() => addToast('Could not copy phone number', 'error'));
  };

  const handleWhatsApp = (e: React.MouseEvent) => {
    e.stopPropagation();
    const greeting = `Hi ${customer.personName || displayName}, this is regarding your Madrosc Pharma account.`;
    const paymentReminder = balance > 0 ? ` Outstanding balance is ${formatINR(balance)}.` : '';
    const url = buildWhatsAppUrl(customer.contact, greeting + paymentReminder);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else addToast('No valid mobile number for WhatsApp', 'error');
  };

  const handleCallMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    const ctx = buildPartnerCallContext({
      customer,
      invoices,
      payments: allPayments,
      products,
      source: 'Clients',
    });
    navigate(ctx.callModeUrl);
  };

  const sparklineData = useMemo(
    () => [
      { value: avgSales * 0.9 },
      { value: avgSales },
      { value: avgSales * 1.08 },
      { value: (avgSales + curSales) / 2 },
      { value: curSales },
    ],
    [avgSales, curSales],
  );
  const sparklineColor = curSales >= avgSales ? '#059669' : '#e11d48';
  const showRealAvatar = Boolean(customer.avatar && !isPravatarUrl(customer.avatar));

  return (
    <tr
      className={`group border-b border-slate-200/80 dark:border-slate-800 transition-colors cursor-pointer ${
        isSelected
          ? 'bg-blue-50/70 dark:bg-blue-950/30'
          : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/40'
      }`}
      onClick={() => openDetailModal(customer, 'profile')}
    >
      {/* Checkbox */}
      <td className={`pl-3 pr-1.5 ${cellPadY} w-9 align-middle`} onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          aria-label={`Select ${displayName}`}
          checked={isSelected}
          onChange={() => onToggleSelect(customer.id)}
          className="size-3.5 text-primary bg-white border-slate-300 rounded focus:ring-primary dark:bg-slate-800 dark:border-slate-600 cursor-pointer"
        />
      </td>

      {/* Partner Identity (Monogram + Clean Name + Contact + Deduplicated Location) */}
      <td className={`px-2.5 ${cellPadY} max-w-[270px] align-middle`}>
        <div className="flex items-center gap-2.5 min-w-0">
          {showRealAvatar ? (
            <img
              className="size-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              src={customer.avatar}
              alt={displayName}
            />
          ) : (
            <span
              aria-hidden="true"
              className={`flex size-8 shrink-0 items-center justify-center rounded-lg border text-[11px] font-bold tracking-tight ${getMonogramClasses(
                customer.tier,
              )}`}
            >
              {monogram}
            </span>
          )}

          <div className="min-w-0 flex-1">
            <p
              className="text-[12.5px] font-semibold text-slate-900 dark:text-white leading-tight truncate"
              title={`${displayName}${meta.gstin ? ` · GSTIN: ${meta.gstin}` : ''}`}
            >
              {displayName}
            </p>
            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
              <span className="truncate">{customer.personName || 'Proprietor'}</span>
              {customer.contact && (
                <>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="font-mono tabular-nums shrink-0">{customer.contact}</span>
                  <button
                    type="button"
                    onClick={handleCopyPhone}
                    title="Copy mobile number"
                    className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                  >
                    {copiedPhone ? (
                      <Check className="size-2.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-2.5" />
                    )}
                  </button>
                </>
              )}
            </div>
            <p className="text-[10.5px] text-slate-400 dark:text-slate-500 truncate leading-tight">
              {locationText}
              {meta.gstin ? ` · ${meta.gstin}` : ''}
            </p>
          </div>
        </div>
      </td>

      {/* Owner */}
      <td className={`px-2 ${cellPadY} max-w-[96px] align-middle`}>
        {ownerShort ? (
          <span
            title={meta.owner || undefined}
            className="inline-block max-w-full truncate rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
          >
            {ownerShort}
          </span>
        ) : (
          <span className="inline-block rounded-md bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 text-[10.5px] font-semibold text-rose-700 dark:text-rose-300">
            Unassigned
          </span>
        )}
      </td>

      {/* Tier, Territory Rights & Honest DL Compliance */}
      <td className={`px-2 ${cellPadY} align-middle whitespace-nowrap`}>
        <div className="flex flex-col items-start gap-1">
          <div className="flex items-center gap-1">
            <span className={`rounded px-1.5 py-[1px] text-[10px] font-bold leading-4 ${TIER_STYLES[customer.tier]}`}>
              {customer.tier}
            </span>
            {meta.monopolyStatus === 'Monopoly' ? (
              <span
                title={`Monopoly rights: ${locationText}`}
                className="inline-flex items-center gap-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/50 px-1.5 py-[1px] text-[10px] font-semibold leading-4 text-indigo-700 dark:text-indigo-300"
              >
                <Lock className="size-2.5" />
                Mono
              </span>
            ) : (
              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-[1px] text-[10px] font-medium leading-4 text-slate-500 dark:text-slate-400">
                Open
              </span>
            )}
          </div>
          <span
            title={
              dlStatus.daysRemaining !== null
                ? `Nearest DL expiry in ${dlStatus.daysRemaining} day(s)`
                : dlStatus.status === 'missing'
                  ? 'No Form 20B/21B expiry date recorded'
                  : undefined
            }
            className={`inline-flex items-center rounded border px-1.5 py-[1px] text-[9.5px] font-semibold leading-4 ${dlBadgeStyle}`}
          >
            {dlStatus.label}
          </span>
        </div>
      </td>

      {/* MTD vs 6M Avg (Merged Comparative Cell) */}
      <td className={`px-2 ${cellPadY} text-right align-middle whitespace-nowrap`}>
        <div className="flex flex-col items-end gap-0.5 leading-tight">
          <div className="flex items-center gap-1.5 tabular-nums">
            <span className="text-[12.5px] font-bold text-slate-900 dark:text-white">
              {formatINR(curSales)}
            </span>
            {deltaPct !== null && (
              <span
                className={`rounded px-1 text-[9.5px] font-bold leading-4 ${
                  deltaPct >= 0
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                }`}
              >
                {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
              Avg {formatLakhs(avgSales)}
            </span>
            <div className="h-3.5 w-11 opacity-85">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sparklineData}>
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={sparklineColor}
                    strokeWidth={1.75}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </td>

      {/* Receivables / Credit Limit */}
      <td className={`px-2 ${cellPadY} text-right align-middle whitespace-nowrap`}>
        <div className="flex flex-col items-end gap-1 leading-tight tabular-nums">
          <div className="flex items-center gap-1.5 text-[12px]">
            <span
              className={
                balance > 0
                  ? 'font-bold text-rose-700 dark:text-rose-400'
                  : 'font-semibold text-emerald-700 dark:text-emerald-400'
              }
            >
              {formatINR(balance)}
            </span>
            {hasCreditHold && (
              <span className="rounded bg-rose-600 px-1 text-[9px] font-bold uppercase text-white leading-4">
                Hold
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 w-[112px]">
            <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className={`h-full rounded-full ${utilBarColor}`}
                style={{ width: `${utilPct}%` }}
              />
            </div>
            <span className="text-[9.5px] font-medium text-slate-500 dark:text-slate-400">
              {utilPct}% / {formatLakhs(creditLimit)}
            </span>
          </div>
        </div>
      </td>

      {/* Last Order Recency + Next Scheduled Follow-Up */}
      <td className={`px-2 ${cellPadY} align-middle whitespace-nowrap`}>
        <div className="flex flex-col gap-0.5 leading-tight text-[11px] tabular-nums">
          <span
            className={
              customer.daysSinceLastOrder === null
                ? 'italic text-slate-400 dark:text-slate-500'
                : customer.daysSinceLastOrder > 45
                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                  : 'font-medium text-slate-700 dark:text-slate-300'
            }
          >
            {formatOrderRecency(customer.daysSinceLastOrder)}
          </span>
          {nextCall ? (
            <span
              className={`inline-flex items-center gap-0.5 text-[10px] font-semibold ${
                nextCall.isLate
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-indigo-600 dark:text-indigo-400'
              }`}
            >
              {nextCall.isLate && <AlertTriangle className="size-2.5 shrink-0" />}
              {nextCall.label}
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 dark:text-slate-500">No call set</span>
          )}
        </div>
      </td>

      {/* Clean Single-Row Actions: [Call] [WA] [⋮] — Zero Horizontal Overflow! */}
      <td
        className={`relative pl-2 pr-3 ${cellPadY} text-right align-middle whitespace-nowrap`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative inline-flex items-center justify-end gap-1" ref={menuRef}>
          <button
            type="button"
            onClick={handleCallMode}
            title="Open in Call Mode"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] px-2.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
          >
            <Phone className="size-3" />
            Call
          </button>
          <button
            type="button"
            onClick={handleWhatsApp}
            title="Open WhatsApp chat"
            aria-label={`WhatsApp ${displayName}`}
            className="inline-flex size-7 items-center justify-center rounded-md border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors cursor-pointer"
          >
            <MessageSquare className="size-3.5" />
          </button>
          <button
            ref={menuBtnRef}
            type="button"
            onClick={handleToggleMenu}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`More actions for ${displayName}`}
            title="More actions (Dossier, Ledger, Bill, Pay, Task)"
            className="inline-flex size-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <MoreVertical className="size-3.5" />
          </button>

          {menuOpen && menuPos && (
            <div
              role="menu"
              style={{ top: menuPos.top, left: menuPos.left }}
              className="fixed z-50 w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-left text-xs shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  openDetailModal(customer, 'profile');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="size-3.5 text-slate-500" />
                360° Dossier
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(`/proforma?customerId=${customer.id}`);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
              >
                <FileSpreadsheet className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                Generate Proforma
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(`/ledger/${customer.id}`);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <BookOpen className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                Party Ledger
              </button>
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  openPartnerQuickModal(customer, 'bill');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
              >
                <FilePlus2 className="size-3.5 text-blue-600 dark:text-blue-400" />
                + Add Bill
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  openPartnerQuickModal(customer, 'payment');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
              >
                <CreditCard className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                + Record Payment
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  openPartnerQuickModal(customer, 'task');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
              >
                <ListTodo className="size-3.5 text-amber-600 dark:text-amber-400" />
                + Schedule Task
              </button>
            </div>
          )}
        </div>
      </td>
    </tr>
  );
};

type SortKey = 'firmName' | 'tier' | 'salesThisMonth' | 'avg6MoSales' | 'outstandingBalance' | 'daysSinceLastOrder';

const CustomerTable: React.FC = () => {
  const {
    filteredCustomers: customers,
    customers: allCustomers,
    loading,
    kpiFilter,
    setKpiFilter,
    openBulkActionModal,
    closeBulkActionModal,
    updateCustomer,
    updateCustomerTags,
  } = useApp();
  const { addToast } = useToast();

  const [sortConfig, setSortConfig] = useState<{ key: SortKey; direction: 'asc' | 'desc' } | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [tableSearch, setTableSearch] = useState('');
  const [execFilter, setExecFilter] = useState<string>('all');
  const [tierFilter, setTierFilter] = useState<string>('all');
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [districtFilter, setDistrictFilter] = useState<string>('all');
  const [density, setDensity] = useState<DensityMode>('compact');

  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(new Set());
  const [activeBulkPopover, setActiveBulkPopover] = useState<'exec' | 'tier' | 'division' | null>(null);
  const [isBulkApplying, setIsBulkApplying] = useState(false);

  const itemsPerPage = 25;

  const availableStates = useMemo(() => buildStateFilterOptions(customers), [customers]);
  const availableDistricts = useMemo(() => {
    if (stateFilter === 'all') return [];
    return indianStatesAndDistricts[stateFilter] || [];
  }, [stateFilter]);

  const executiveOptions = useMemo(() => getAvailableExecutives(allCustomers), [allCustomers]);

  const handleStateFilterChange = (next: string) => {
    setStateFilter(next);
    setDistrictFilter('all');
  };

  const handleSort = (key: SortKey) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const baseFilteredCustomers = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return customers.filter((c) => {
      const meta = extractPartnerMeta(c);
      if (q) {
        const haystack = [
          c.firmName,
          c.name,
          c.personName,
          c.contact,
          c.alternateContact,
          c.city,
          c.district,
          c.state,
          meta.gstin,
          meta.dl20bNo,
          meta.dl21bNo,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (execFilter !== 'all') {
        if (execFilter === 'Unassigned') {
          if (meta.owner) return false;
        } else if ((meta.owner || '').toLowerCase() !== execFilter.toLowerCase()) {
          return false;
        }
      }

      if (tierFilter !== 'all' && c.tier !== tierFilter) return false;
      if (stateFilter !== 'all' && resolveMasterStateName(c.state) !== stateFilter) return false;
      if (
        districtFilter !== 'all' &&
        (c.district || '').trim().toLowerCase() !== districtFilter.trim().toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [customers, tableSearch, execFilter, tierFilter, stateFilter, districtFilter]);

  const chipCounts = useMemo(() => {
    let pending = 0;
    let highRisk = 0;
    let neverOrdered = 0;
    let unassigned = 0;
    let dlMissing = 0;
    let dlExpiring = 0;
    let creditHold = 0;
    for (const c of baseFilteredCustomers) {
      const meta = extractPartnerMeta(c);
      const dl = getCustomerDlStatus(c);
      if ((c.salesThisMonth || 0) === 0) pending += 1;
      if ((c.outstandingBalance || 0) > 0 && (c.salesThisMonth || 0) === 0) highRisk += 1;
      if (c.daysSinceLastOrder === null) neverOrdered += 1;
      if (!meta.owner) unassigned += 1;
      if (dl.status === 'missing') dlMissing += 1;
      if (dl.status === 'expiring' || dl.status === 'hold') dlExpiring += 1;
      if (c.flag === 'Red' || (c.tags || []).some((t) => t.toLowerCase().includes('credit hold'))) {
        creditHold += 1;
      }
    }
    return { pending, highRisk, neverOrdered, unassigned, dlMissing, dlExpiring, creditHold };
  }, [baseFilteredCustomers]);

  const kpiFilteredCustomers = useMemo(() => {
    const base = baseFilteredCustomers;
    if (!kpiFilter || kpiFilter === 'all' || kpiFilter === 'total') return base;

    if (kpiFilter === 'ai-search') {
      const aiResults = sessionStorage.getItem('aiSearchResults');
      if (aiResults) {
        try {
          const matchingIds = JSON.parse(aiResults) as string[];
          if (Array.isArray(matchingIds)) {
            return base.filter((c) => matchingIds.includes(c.id));
          }
        } catch {
          return base;
        }
      }
      return base;
    }

    switch (kpiFilter) {
      case 'pending':
        return base.filter((c) => c.salesThisMonth === 0);
      case 'sales':
        return base.filter((c) => c.salesThisMonth > 0);
      case 'outstanding':
        return base.filter((c) => c.outstandingBalance > 0);
      case 'high-risk':
        return base.filter((c) => c.outstandingBalance > 0 && c.salesThisMonth === 0);
      case 'upsell':
        return base.filter((c) => c.outstandingBalance === 0 && c.salesThisMonth === 0);
      case 'platinum':
        return base.filter((c) => c.tier === 'Platinum');
      case 'dl-expiring':
        return base.filter((c) => {
          const dl = getCustomerDlStatus(c);
          return dl.status === 'expiring' || dl.status === 'hold';
        });
      case 'dl-missing':
        return base.filter((c) => getCustomerDlStatus(c).status === 'missing');
      case 'never-ordered':
        return base.filter((c) => c.daysSinceLastOrder === null);
      case 'unassigned':
        return base.filter((c) => !extractPartnerMeta(c).owner);
      case 'credit-hold':
        return base.filter(
          (c) =>
            c.flag === 'Red' ||
            (c.tags || []).some((t) => t.toLowerCase().includes('credit hold')),
        );
      case 'zero-dues':
        return base.filter((c) => (c.outstandingBalance || 0) <= 0);
      default:
        return base;
    }
  }, [baseFilteredCustomers, kpiFilter]);

  const sortedCustomers = useMemo(() => {
    if (!sortConfig) return kpiFilteredCustomers;
    const TIER_RANK: Record<string, number> = { Platinum: 5, Gold: 4, Silver: 3, Bronze: 2, Dead: 1 };
    return [...kpiFilteredCustomers].sort((a, b) => {
      const { key, direction } = sortConfig;
      let cmp = 0;
      if (key === 'daysSinceLastOrder') {
        return compareRecency(a.daysSinceLastOrder, b.daysSinceLastOrder, direction);
      }
      if (key === 'tier') {
        cmp = (TIER_RANK[a.tier] || 0) - (TIER_RANK[b.tier] || 0);
      } else if (key === 'firmName') {
        cmp = (a.firmName || '').localeCompare(b.firmName || '');
      } else {
        cmp = (Number(a[key]) || 0) - (Number(b[key]) || 0);
      }
      return direction === 'asc' ? cmp : -cmp;
    });
  }, [kpiFilteredCustomers, sortConfig]);

  const SortIcon = ({ columnKey }: { columnKey: SortKey }) => {
    if (sortConfig?.key !== columnKey) {
      return <span className="ml-0.5 text-[#1E3A5F]/40 dark:text-slate-500">↕</span>;
    }
    return <span className="ml-0.5 text-[#1D4ED8] dark:text-blue-400">{sortConfig.direction === 'asc' ? '↑' : '↓'}</span>;
  };

  useEffect(() => {
    setCurrentPage(1);
    setSelectedCustomerIds(new Set());
    setActiveBulkPopover(null);
  }, [kpiFilter, sortConfig, tableSearch, execFilter, tierFilter, stateFilter, districtFilter]);

  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return sortedCustomers.slice(start, start + itemsPerPage);
  }, [sortedCustomers, currentPage]);

  const totalPages = Math.ceil(sortedCustomers.length / itemsPerPage);

  const handleExportCSV = () => {
    const headers = [
      'Firm Name',
      'Proprietor',
      'Mobile',
      'GSTIN',
      'DL 20B #',
      'DL 21B #',
      'Assigned Executive',
      'State',
      'District',
      'Monopoly Status',
      'Tier',
      'Month Sales',
      '6Mo Avg Sales',
      'Outstanding Balance',
      'Sanctioned Credit Limit',
      'Days Since Last Order',
    ];
    const dataToExport =
      selectedCustomerIds.size > 0
        ? sortedCustomers.filter((c) => selectedCustomerIds.has(c.id))
        : sortedCustomers;

    const csvContent = [
      headers.join(','),
      ...dataToExport.map((c) => {
        const meta = extractPartnerMeta(c);
        const creditLimit = getSanctionedCreditLimit(c);
        return [
          `"${formatPartnerDisplayName(c.firmName).replace(/"/g, '""')}"`,
          `"${(c.personName || '').replace(/"/g, '""')}"`,
          `"${(c.contact || '').replace(/"/g, '""')}"`,
          `"${meta.gstin}"`,
          `"${meta.dl20bNo}"`,
          `"${meta.dl21bNo}"`,
          `"${meta.owner || 'Unassigned'}"`,
          `"${(c.state || '').replace(/"/g, '""')}"`,
          `"${(c.district || '').replace(/"/g, '""')}"`,
          `"${meta.monopolyStatus}"`,
          `"${c.tier}"`,
          c.salesThisMonth,
          c.avg6MoSales,
          c.outstandingBalance,
          creditLimit,
          c.daysSinceLastOrder ?? '',
        ].join(',');
      }),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `franchise_partners_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) setSelectedCustomerIds(new Set(sortedCustomers.map((c) => c.id)));
    else setSelectedCustomerIds(new Set());
  };

  const handleToggleSelect = (id: string) => {
    setSelectedCustomerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedCustomersObj = useMemo(
    () => sortedCustomers.filter((c) => selectedCustomerIds.has(c.id)),
    [sortedCustomers, selectedCustomerIds],
  );

  const handleBulkReassignExecutive = async (execName: string) => {
    if (selectedCustomersObj.length === 0 || isBulkApplying) return;
    setIsBulkApplying(true);
    try {
      const nextVal = execName === 'Unassigned' ? null : execName;
      await Promise.all(
        selectedCustomersObj.map((c) =>
          updateCustomerTags(c.id, upsertStructuredTag(c.tags, 'Owner:', nextVal)),
        ),
      );
      addToast(
        execName === 'Unassigned'
          ? `Cleared executive assignment for ${selectedCustomersObj.length} partner(s).`
          : `Reassigned ${selectedCustomersObj.length} partner(s) to ${execName}.`,
        'success',
      );
      setActiveBulkPopover(null);
    } catch {
      addToast('Failed to reassign executive.', 'error');
    } finally {
      setIsBulkApplying(false);
    }
  };

  const handleBulkChangeTier = async (nextTier: CustomerTier) => {
    if (selectedCustomersObj.length === 0 || isBulkApplying) return;
    setIsBulkApplying(true);
    try {
      await Promise.all(
        selectedCustomersObj.map((c) => updateCustomer(c.id, { tier: nextTier })),
      );
      addToast(`Updated ${selectedCustomersObj.length} partner(s) to ${nextTier} tier.`, 'success');
      setActiveBulkPopover(null);
    } catch {
      addToast('Failed to update partner tier.', 'error');
    } finally {
      setIsBulkApplying(false);
    }
  };

  const handleBulkTagDivision = async (division: string) => {
    if (selectedCustomersObj.length === 0 || isBulkApplying) return;
    setIsBulkApplying(true);
    try {
      await Promise.all(
        selectedCustomersObj.map((c) => {
          const meta = extractPartnerMeta(c);
          const nextDivs = Array.from(new Set([...meta.coveredDivisions, division]));
          const nextTags = upsertStructuredTag(c.tags, 'Divs:', nextDivs.join(', '));
          return updateCustomer(c.id, { coveredDivisions: nextDivs, tags: nextTags });
        }),
      );
      addToast(`Tagged ${division} on ${selectedCustomersObj.length} partner(s).`, 'success');
      setActiveBulkPopover(null);
    } catch {
      addToast('Failed to tag division.', 'error');
    } finally {
      setIsBulkApplying(false);
    }
  };

  const hasActiveFilters =
    Boolean(kpiFilter && kpiFilter !== 'all' && kpiFilter !== 'total') ||
    Boolean(tableSearch.trim()) ||
    execFilter !== 'all' ||
    tierFilter !== 'all' ||
    stateFilter !== 'all' ||
    districtFilter !== 'all';

  const clearAllFilters = () => {
    setKpiFilter(null);
    setTableSearch('');
    setExecFilter('all');
    setTierFilter('all');
    setStateFilter('all');
    setDistrictFilter('all');
  };

  const isAllPillActive = !kpiFilter || kpiFilter === 'all' || kpiFilter === 'total';

  const filterChips: Array<{ id: Exclude<KpiFilterType, null>; label: string; count?: number; activeCls: string }> = [
    {
      id: 'all',
      label: 'All',
      count: baseFilteredCustomers.length,
      activeCls: 'bg-[#0F1E3D] border-[#0F1E3D] text-white dark:bg-blue-600 dark:border-blue-600',
    },
    {
      id: 'pending',
      label: '₹0 MTD',
      count: chipCounts.pending,
      activeCls: 'bg-slate-800 border-slate-800 text-white dark:bg-slate-200 dark:text-slate-900',
    },
    {
      id: 'high-risk',
      label: 'High Risk',
      count: chipCounts.highRisk,
      activeCls: 'bg-rose-600 border-rose-600 text-white',
    },
    {
      id: 'never-ordered',
      label: 'Never Ordered',
      count: chipCounts.neverOrdered,
      activeCls: 'bg-slate-700 border-slate-700 text-white',
    },
    {
      id: 'dl-missing',
      label: 'DL Missing',
      count: chipCounts.dlMissing,
      activeCls: 'bg-amber-600 border-amber-600 text-white',
    },
    {
      id: 'dl-expiring',
      label: 'DL Due / Hold',
      count: chipCounts.dlExpiring,
      activeCls: 'bg-rose-600 border-rose-600 text-white',
    },
    ...(chipCounts.creditHold > 0
      ? [
          {
            id: 'credit-hold',
            label: 'Credit Hold',
            count: chipCounts.creditHold,
            activeCls: 'bg-rose-700 border-rose-700 text-white',
          },
        ]
      : []),
    ...(chipCounts.unassigned > 0
      ? [
          {
            id: 'unassigned',
            label: 'Unassigned',
            count: chipCounts.unassigned,
            activeCls: 'bg-amber-600 border-amber-600 text-white',
          },
        ]
      : []),
    {
      id: 'upsell',
      label: 'Upsell',
      activeCls: 'bg-[#1D4ED8] border-[#1D4ED8] text-white',
    },
    {
      id: 'zero-dues',
      label: 'Zero Dues',
      activeCls: 'bg-emerald-600 border-emerald-600 text-white',
    },
  ];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs w-full max-w-full min-w-0 overflow-hidden">
      {/* Compact Toolbar Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search franchise partners"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Search firm, phone, GSTIN, city..."
              className="h-8 w-full pl-8 pr-7 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
            />
            {tableSearch && (
              <button
                type="button"
                onClick={() => setTableSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by Executive"
            value={execFilter}
            onChange={(e) => setExecFilter(e.target.value)}
            className="h-8 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 rounded-lg font-medium cursor-pointer"
          >
            <option value="all">All Owners</option>
            {executiveOptions.map((exec) => (
              <option key={exec} value={exec}>
                {formatOwnerShortName(exec)}
              </option>
            ))}
            <option value="Unassigned">Unassigned</option>
          </select>

          <select
            aria-label="Filter by Tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="h-8 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 rounded-lg font-medium cursor-pointer"
          >
            <option value="all">All Tiers</option>
            <option value="Platinum">Platinum</option>
            <option value="Gold">Gold</option>
            <option value="Silver">Silver</option>
            <option value="Bronze">Bronze</option>
            <option value="Dead">Dead</option>
          </select>

          <select
            aria-label="Filter by State"
            value={stateFilter}
            onChange={(e) => handleStateFilterChange(e.target.value)}
            className="h-8 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 rounded-lg font-medium cursor-pointer max-w-[155px]"
          >
            <option value="all">All States (36)</option>
            {availableStates.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {stateFilter !== 'all' && (
            <select
              aria-label="Filter by District"
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="h-8 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 rounded-lg font-medium cursor-pointer max-w-[150px]"
            >
              <option value="all">All Districts ({availableDistricts.length})</option>
              {availableDistricts.map((dist) => (
                <option key={dist} value={dist}>
                  {dist}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex h-8 items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline px-2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Reset
            </button>
          )}
          <div
            role="group"
            aria-label="Row density"
            className="hidden sm:inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-medium"
          >
            <button
              type="button"
              onClick={() => setDensity('compact')}
              className={`rounded-md px-2 py-1 cursor-pointer transition-colors ${
                density === 'compact'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Compact
            </button>
            <button
              type="button"
              onClick={() => setDensity('comfortable')}
              className={`rounded-md px-2 py-1 cursor-pointer transition-colors ${
                density === 'comfortable'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Comfy
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Quick Filter Chips Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200/70 dark:border-slate-800">
        <div className="flex flex-wrap gap-1.5">
          {filterChips.map((chip) => {
            const isActive =
              chip.id === 'all' ? isAllPillActive : kpiFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() =>
                  setKpiFilter(
                    chip.id === 'all' ? null : kpiFilter === chip.id ? null : chip.id,
                  )
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                  isActive
                    ? chip.activeCls
                    : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{chip.label}</span>
                {chip.count !== undefined && (
                  <span
                    className={`text-[10px] rounded px-1 ${
                      isActive ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
          {sortedCustomers.length} / {customers.length}
        </span>
      </div>

      {/* Signature #EBF2FC Sticky Table — Fits 1280px With Zero Horizontal Clipping */}
      <div className="relative w-full max-w-full overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
            <tr>
              <th scope="col" className="pl-3 pr-1.5 py-2.5 w-9">
                <input
                  type="checkbox"
                  aria-label="Select all visible partners"
                  onChange={handleSelectAll}
                  checked={sortedCustomers.length > 0 && selectedCustomerIds.size === sortedCustomers.length}
                  className="size-3.5 text-primary bg-white border-slate-400 rounded focus:ring-primary dark:bg-slate-800 dark:border-slate-600 cursor-pointer"
                />
              </th>
              <th
                scope="col"
                className="px-2.5 py-2.5 cursor-pointer hover:text-[#1D4ED8] transition-colors"
                onClick={() => handleSort('firmName')}
              >
                Partner <SortIcon columnKey="firmName" />
              </th>
              <th scope="col" className="px-2 py-2.5">Owner</th>
              <th
                scope="col"
                className="px-2 py-2.5 cursor-pointer hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
                onClick={() => handleSort('tier')}
              >
                Tier &amp; DL <SortIcon columnKey="tier" />
              </th>
              <th
                scope="col"
                className="px-2 py-2.5 text-right cursor-pointer hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
                onClick={() => handleSort('salesThisMonth')}
              >
                MTD vs 6M <SortIcon columnKey="salesThisMonth" />
              </th>
              <th
                scope="col"
                className="px-2 py-2.5 text-right cursor-pointer hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
                onClick={() => handleSort('outstandingBalance')}
              >
                Receivables <SortIcon columnKey="outstandingBalance" />
              </th>
              <th
                scope="col"
                className="px-2 py-2.5 cursor-pointer hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
                onClick={() => handleSort('daysSinceLastOrder')}
              >
                Recency &amp; Call <SortIcon columnKey="daysSinceLastOrder" />
              </th>
              <th scope="col" className="pl-2 pr-3 py-2.5 text-right whitespace-nowrap">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableSkeleton rows={6} cols={8} />
            ) : (
              paginatedCustomers.map((customer) => (
                <CustomerRow
                  key={customer.id}
                  customer={customer}
                  isSelected={selectedCustomerIds.has(customer.id)}
                  density={density}
                  onToggleSelect={handleToggleSelect}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer (Extra right padding avoids floating AI button overlap) */}
      {!loading && sortedCustomers.length > 0 && totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 pr-20 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30">
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Showing <span className="font-semibold text-slate-700 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</span>–
            <span className="font-semibold text-slate-700 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, sortedCustomers.length)}</span> of{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">{sortedCustomers.length}</span> partners
          </p>
          <nav className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden text-xs" aria-label="Pagination">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="px-2.5 py-1.5 font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer border-r border-slate-200 dark:border-slate-700"
            >
              Prev
            </button>
            {[...Array(totalPages)].map((_, i) => (
              <button
                key={i + 1}
                type="button"
                onClick={() => setCurrentPage(i + 1)}
                className={`px-3 py-1.5 font-semibold tabular-nums cursor-pointer border-r last:border-r-0 border-slate-200 dark:border-slate-700 ${
                  currentPage === i + 1
                    ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {i + 1}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="px-2.5 py-1.5 font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </nav>
        </div>
      )}

      {!loading && sortedCustomers.length === 0 && (
        <div className="text-center py-14 text-slate-500 dark:text-slate-400">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No franchise partners match your filters.</p>
          <p className="text-xs mt-1">Try resetting search or clearing active filter pills.</p>
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      {selectedCustomerIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,860px)] bg-[#0F1E3D] dark:bg-[#0E1525] text-white border border-slate-700/90 rounded-2xl shadow-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-full bg-blue-600 text-xs font-bold tabular-nums">
              {selectedCustomerIds.size} Selected
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedCustomerIds(new Set());
                setActiveBulkPopover(null);
              }}
              className="text-xs text-slate-300 hover:text-white underline cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 relative">
            <div className="relative">
              <button
                type="button"
                disabled={isBulkApplying}
                onClick={() => setActiveBulkPopover((prev) => (prev === 'exec' ? null : 'exec'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5 text-sky-400" />
                Assign Owner
              </button>
              {activeBulkPopover === 'exec' && (
                <div className="absolute bottom-full mb-2 left-0 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                  {executiveOptions.map((exec) => (
                    <button
                      key={exec}
                      type="button"
                      onClick={() => handleBulkReassignExecutive(exec)}
                      className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {formatOwnerShortName(exec)}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleBulkReassignExecutive('Unassigned')}
                    className="w-full text-left px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer border-t border-slate-100 dark:border-slate-800 mt-1 pt-1.5"
                  >
                    Unassigned
                  </button>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                disabled={isBulkApplying}
                onClick={() => setActiveBulkPopover((prev) => (prev === 'tier' ? null : 'tier'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Award className="w-3.5 h-3.5 text-amber-400" />
                Change Tier
              </button>
              {activeBulkPopover === 'tier' && (
                <div className="absolute bottom-full mb-2 left-0 w-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                  {(['Platinum', 'Gold', 'Silver', 'Bronze', 'Dead'] as CustomerTier[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleBulkChangeTier(t)}
                      className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                disabled={isBulkApplying}
                onClick={() => setActiveBulkPopover((prev) => (prev === 'division' ? null : 'division'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                Tag Division
              </button>
              {activeBulkPopover === 'division' && (
                <div className="absolute bottom-full mb-2 left-0 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 text-slate-800 dark:text-slate-100 z-50">
                  {MADROSC_DIVISIONS.map((div) => (
                    <button
                      key={div}
                      type="button"
                      onClick={() => handleBulkTagDivision(div)}
                      className="w-full text-left px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {div}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>

            <button
              type="button"
              onClick={openBulkActionModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              WhatsApp
            </button>
          </div>
        </div>
      )}

      <BulkActionModal
        selectedCustomers={selectedCustomersObj}
        onClose={closeBulkActionModal}
      />
    </div>
  );
};

export default CustomerTable;
