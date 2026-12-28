import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ChevronRight, Package, Stethoscope, TrendingDown, X } from 'lucide-react';
import { ProductIndicationModal } from '../products/ProductIndicationModal';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { formatDisplayDate, formatINR, formatLakhAxis } from '../crm-dashboard/format';
import type {
  ClientProductBillHistoryRow,
  ClientProductBillingSummaryRow,
  Customer,
  Invoice,
  Product,
} from '../../types';

interface ProductBillingHistoryTabProps {
  customer: Customer;
  customerInvoices: Invoice[];
}

function buildLocalSummary(
  customerInvoices: Invoice[],
  products: Product[],
): ClientProductBillingSummaryRow[] {
  const now = new Date();
  const d90 = new Date(now.getTime() - 90 * 86400000);
  const d180 = new Date(now.getTime() - 180 * 86400000);

  const productByName = new Map<string, Product>();
  const productById = new Map<string, Product>();
  products.forEach((p) => {
    productById.set(p.id, p);
    const brandKey = (p.brandName || '').trim().toLowerCase();
    if (brandKey) productByName.set(brandKey, p);
  });

  type Acc = {
    productId: string | null;
    brandName: string;
    composition: string;
    segment: string;
    invoiceIds: Set<string>;
    totalQty: number;
    totalValue: number;
    weightedRateNum: number;
    margins: number[];
    lastDate: string;
    last90Val: number;
    prior90Val: number;
  };

  const map = new Map<string, Acc>();

  customerInvoices
    .filter((i) => !i.isSuperseded && i.reconciliationSource !== 'SUPERSEDED_BY_MARG')
    .forEach((inv) => {
      const invDate = new Date(inv.date);
      const invIso = inv.date.slice(0, 10);
      const lines = inv.lineItems?.length
        ? inv.lineItems
        : (inv.items || []).map((it) => ({
            productId: null,
            brandName: it.productName,
            batchNo: undefined,
            expiryDate: undefined,
            qty: it.quantity,
            freeQty: 0,
            rate: it.rate,
            lineTotal: it.amount,
            unitLandingCostSnapshot: null,
          }));

      lines.forEach((li) => {
        const key = (li.brandName || '').trim().toLowerCase();
        if (!key) return;
        const prod =
          (li.productId ? productById.get(li.productId) : undefined) || productByName.get(key);
        const acc = map.get(key) || {
          productId: prod?.id || li.productId || null,
          brandName: prod?.brandName || li.brandName,
          composition: prod?.composition || '',
          segment: prod?.segment || 'General',
          invoiceIds: new Set<string>(),
          totalQty: 0,
          totalValue: 0,
          weightedRateNum: 0,
          margins: [],
          lastDate: invIso,
          last90Val: 0,
          prior90Val: 0,
        };
        acc.invoiceIds.add(inv.id);
        acc.totalQty += Number(li.qty) || 0;
        const val = Number(li.lineTotal) || 0;
        acc.totalValue += val;
        acc.weightedRateNum += (Number(li.qty) || 0) * (Number(li.rate) || 0);
        const unitCost =
          li.unitLandingCostSnapshot ?? (prod ? (Number(prod.purchaseRate) || 0) * 0.58 : null);
        if (li.rate > 0 && unitCost && unitCost > 0) {
          acc.margins.push(((li.rate - unitCost) / li.rate) * 100);
        }
        if (invIso > acc.lastDate) acc.lastDate = invIso;
        if (invDate >= d90) acc.last90Val += val;
        else if (invDate >= d180 && invDate < d90) acc.prior90Val += val;
        map.set(key, acc);
      });
    });

  return Array.from(map.values())
    .map((acc): ClientProductBillingSummaryRow => {
      const last3mAvgValue = Math.round((acc.last90Val / 3) * 100) / 100;
      const prior3mAvgValue = Math.round((acc.prior90Val / 3) * 100) / 100;
      return {
        productId: acc.productId,
        brandName: acc.brandName,
        composition: acc.composition,
        segment: acc.segment,
        totalBills: acc.invoiceIds.size,
        totalQty: Math.round(acc.totalQty),
        totalBilledValue: Math.round(acc.totalValue),
        avgSellingRate:
          acc.totalQty > 0 ? Math.round((acc.weightedRateNum / acc.totalQty) * 100) / 100 : 0,
        avgMarginPct:
          acc.margins.length > 0
            ? Math.round((acc.margins.reduce((a, b) => a + b, 0) / acc.margins.length) * 10) / 10
            : null,
        lastBilledDate: acc.lastDate,
        last3mAvgValue,
        prior3mAvgValue,
        isDeclining3m: prior3mAvgValue > 0 && last3mAvgValue < prior3mAvgValue,
      };
    })
    .sort((a, b) => b.totalBilledValue - a.totalBilledValue);
}

function buildLocalBillHistory(
  customerInvoices: Invoice[],
  target: ClientProductBillingSummaryRow,
  products: Product[],
): ClientProductBillHistoryRow[] {
  const prod = target.productId ? products.find((p) => p.id === target.productId) : undefined;
  const rows: ClientProductBillHistoryRow[] = [];
  const normBrand = target.brandName.trim().toLowerCase();

  customerInvoices
    .filter((i) => !i.isSuperseded && i.reconciliationSource !== 'SUPERSEDED_BY_MARG')
    .forEach((inv) => {
      const lines = inv.lineItems?.length
        ? inv.lineItems
        : (inv.items || []).map((it) => ({
            productId: null,
            brandName: it.productName,
            batchNo: '—',
            expiryDate: '—',
            qty: it.quantity,
            freeQty: 0,
            rate: it.rate,
            lineTotal: it.amount,
            unitLandingCostSnapshot: null,
          }));

      lines.forEach((li) => {
        const match =
          (target.productId && li.productId === target.productId) ||
          (li.brandName || '').trim().toLowerCase() === normBrand;
        if (!match) return;
        const unitCost =
          li.unitLandingCostSnapshot ?? (prod ? (Number(prod.purchaseRate) || 0) * 0.58 : null);
        const marginPct =
          li.rate > 0 && unitCost && unitCost > 0
            ? Math.round(((li.rate - unitCost) / li.rate) * 1000) / 10
            : null;
        rows.push({
          invoiceNumber: inv.invoiceNo || '—',
          invoiceDate: inv.date.slice(0, 10),
          batchNo: li.batchNo || '—',
          expiryDate: li.expiryDate || '—',
          qty: Number(li.qty) || 0,
          freeQty: Number(li.freeQty) || 0,
          rate: Number(li.rate) || 0,
          lineTotal: Number(li.lineTotal) || 0,
          marginPct,
        });
      });
    });

  return rows.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
}

export const ProductBillingHistoryTab: React.FC<ProductBillingHistoryTabProps> = ({
  customer,
  customerInvoices,
}) => {
  const { products, isDemoMode } = useApp();
  const { userRole } = useAuth();
  const canViewMargin = userRole === 'admin';

  const [summaryRows, setSummaryRows] = useState<ClientProductBillingSummaryRow[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<ClientProductBillingSummaryRow | null>(null);
  const [indicationRow, setIndicationRow] = useState<ClientProductBillingSummaryRow | null>(null);
  const [historyRows, setHistoryRows] = useState<ClientProductBillHistoryRow[]>([]);
  const [chartWindow, setChartWindow] = useState<'6M' | '12M'>('6M');

  useEffect(() => {
    setSelectedProduct(null);
    setHistoryRows([]);
    if (isDemoMode) {
      setSummaryRows(buildLocalSummary(customerInvoices, products));
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.rpc('fetch_client_product_billing_summary', {
          p_customer_id: customer.id,
          p_is_demo: false,
        });
        if (!cancelled && !error && Array.isArray(data) && data.length > 0) {
          setSummaryRows(
            data.map((r: any) => ({
              productId: r.product_id || null,
              brandName: r.brand_name,
              composition: r.composition || '',
              segment: r.segment || 'General',
              totalBills: Number(r.total_bills) || 0,
              totalQty: Number(r.total_qty) || 0,
              totalBilledValue: Number(r.total_billed_value) || 0,
              avgSellingRate: Number(r.avg_selling_rate) || 0,
              avgMarginPct: r.avg_margin_pct !== null ? Number(r.avg_margin_pct) : null,
              lastBilledDate: r.last_billed_date,
              last3mAvgValue: Number(r.last_3m_avg_value) || 0,
              prior3mAvgValue: Number(r.prior_3m_avg_value) || 0,
              isDeclining3m: Boolean(r.is_declining_3m),
            })),
          );
          return;
        }
      } catch {
        // graceful fallback below
      }
      if (!cancelled) {
        setSummaryRows(buildLocalSummary(customerInvoices, products));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [customer.id, customerInvoices, products, isDemoMode]);

  const handleOpenProduct = async (row: ClientProductBillingSummaryRow) => {
    setSelectedProduct(row);
    if (isDemoMode) {
      setHistoryRows(buildLocalBillHistory(customerInvoices, row, products));
      return;
    }
    try {
      const { data, error } = await supabase.rpc('fetch_client_product_bill_history', {
        p_customer_id: customer.id,
        p_product_id: row.productId,
        p_brand_name: row.brandName,
        p_is_demo: false,
      });
      if (!error && Array.isArray(data) && data.length > 0) {
        setHistoryRows(
          data.map((r: any) => ({
            invoiceNumber: r.invoice_number,
            invoiceDate: r.invoice_date,
            batchNo: r.batch_no,
            expiryDate: r.expiry_date,
            qty: Number(r.qty) || 0,
            freeQty: Number(r.free_qty) || 0,
            rate: Number(r.rate) || 0,
            lineTotal: Number(r.line_total) || 0,
            marginPct: r.margin_pct !== null ? Number(r.margin_pct) : null,
          })),
        );
        return;
      }
    } catch {
      // fallback
    }
    setHistoryRows(buildLocalBillHistory(customerInvoices, row, products));
  };

  const chartData = useMemo(() => {
    if (!selectedProduct) return [];
    const months = chartWindow === '12M' ? 12 : 6;
    const now = new Date();
    const bucket = new Map<string, { label: string; value: number; qty: number }>();
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      bucket.set(key, { label: d.toLocaleString('en-IN', { month: 'short' }), value: 0, qty: 0 });
    }
    historyRows.forEach((hr) => {
      const key = hr.invoiceDate.slice(0, 7);
      const cur = bucket.get(key);
      if (cur) {
        cur.value += hr.lineTotal;
        cur.qty += hr.qty;
      }
    });
    const list = Array.from(bucket.entries()).map(([key, v], idx, arr) => ({
      key,
      label: v.label,
      value: Math.round(v.value),
      qty: v.qty,
      isLast3: idx >= arr.length - 3,
    }));
    return list;
  }, [selectedProduct, historyRows, chartWindow]);

  const declinePct = useMemo(() => {
    if (!selectedProduct || !selectedProduct.isDeclining3m || selectedProduct.prior3mAvgValue <= 0) {
      return 0;
    }
    return Math.round(
      ((selectedProduct.prior3mAvgValue - selectedProduct.last3mAvgValue) /
        selectedProduct.prior3mAvgValue) *
        100,
    );
  }, [selectedProduct]);

  const decliningCount = summaryRows.filter((r) => r.isDeclining3m).length;

  return (
    <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-4 text-foreground">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400">
            <Package className="h-4.5 w-4.5" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Product Billing History — {customer.firmName || customer.name}
            </h3>
            <p className="text-xs text-muted-foreground">
              {summaryRows.length} distinct SKUs billed till date · Click any product row for 6M/12M trend &amp; batch ledger
            </p>
          </div>
        </div>
        {decliningCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1 text-xs font-bold text-red-700 dark:text-red-300">
            <TrendingDown className="h-3.5 w-3.5" />
            {decliningCount} SKU{decliningCount > 1 ? 's' : ''} Declining (3M)
          </span>
        )}
      </div>

      <div className={`grid grid-cols-1 gap-4 ${selectedProduct ? 'lg:grid-cols-12' : ''}`}>
        {/* Master Table */}
        <div className={`${selectedProduct ? 'lg:col-span-7' : ''} overflow-hidden rounded-xl border border-border bg-card shadow-sm`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Brand &amp; Salt</th>
                  <th className="px-2.5 py-2.5 text-right">Bills</th>
                  <th className="px-2.5 py-2.5 text-right">Total Qty</th>
                  <th className="px-2.5 py-2.5 text-right">Total Value</th>
                  <th className="px-2.5 py-2.5 text-right">Avg Rate</th>
                  {canViewMargin && <th className="px-2.5 py-2.5 text-right">Margin %</th>}
                  <th className="px-2.5 py-2.5">Last Billed</th>
                  <th className="px-3 py-2.5 text-right">Trend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {summaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={canViewMargin ? 8 : 7} className="px-4 py-10 text-center text-muted-foreground">
                      No product line items billed yet for {customer.firmName}. Upload a GST Invoice in Activity &amp; call log.
                    </td>
                  </tr>
                ) : (
                  summaryRows.map((row) => {
                    const isSelected = selectedProduct?.brandName === row.brandName;
                    return (
                      <tr
                        key={row.brandName}
                        onClick={() => void handleOpenProduct(row)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-primary/10' : 'hover:bg-muted/30'
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-foreground">{row.brandName}</span>
                            {row.isDeclining3m && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-red-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                                Declining 3M
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIndicationRow(row);
                              }}
                              className="inline-flex items-center gap-0.5 rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 text-[9px] font-bold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20 cursor-pointer"
                            >
                              <Stethoscope className="h-2.5 w-2.5" />
                              Indication
                            </button>
                          </div>
                          <p className="truncate max-w-[200px] text-[11px] text-muted-foreground">
                            {row.composition || row.segment}
                          </p>
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-foreground">
                          {row.totalBills}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-foreground">
                          {row.totalQty.toLocaleString('en-IN')}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground">
                          {formatINR(row.totalBilledValue)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                          ₹{row.avgSellingRate.toFixed(2)}
                        </td>
                        {canViewMargin && (
                          <td className="px-2.5 py-2.5 text-right font-mono font-bold tabular-nums">
                            {row.avgMarginPct !== null ? (
                              <span
                                className={
                                  row.avgMarginPct >= 18
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }
                              >
                                {row.avgMarginPct.toFixed(1)}%
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        )}
                        <td className="px-2.5 py-2.5 font-mono text-muted-foreground whitespace-nowrap">
                          {formatDisplayDate(row.lastBilledDate)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Drilldown Panel */}
        {selectedProduct && (
          <div className="lg:col-span-5 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
              <div>
                <h4 className="text-sm font-bold text-foreground">{selectedProduct.brandName}</h4>
                <p className="text-[11px] text-muted-foreground">{selectedProduct.composition || selectedProduct.segment}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-[10px]">
                  {(['6M', '12M'] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setChartWindow(w)}
                      className={`rounded px-2 py-0.5 font-bold cursor-pointer ${
                        chartWindow === w ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProduct(null)}
                  className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {selectedProduct.isDeclining3m && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Declining 3M Avg:</span>{' '}
                  {formatINR(selectedProduct.last3mAvgValue)} vs Prior{' '}
                  {formatINR(selectedProduct.prior3mAvgValue)} (-{declinePct}%)
                </div>
              </div>
            )}

            <div className="h-[170px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 6, right: 6, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={formatLakhAxis} tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: any) => [formatINR(Number(val) || 0), 'Billed Value']}
                    contentStyle={{
                      backgroundColor: 'var(--card)',
                      borderColor: 'var(--border)',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                  />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={28}>
                    {chartData.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={
                          selectedProduct.isDeclining3m && entry.isLast3
                            ? '#EF4444'
                            : '#2563EB'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[420px] text-left text-[11px]">
                <thead className="border-b border-border bg-muted/40 text-[9px] font-bold uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2">Bill No</th>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">Batch</th>
                    <th className="px-2 py-2 text-right">Qty</th>
                    <th className="px-2 py-2 text-right">Rate</th>
                    <th className="px-2 py-2 text-right">Value</th>
                    {canViewMargin && <th className="px-2.5 py-2 text-right">Margin</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {historyRows.map((hr, idx) => (
                    <tr key={`${hr.invoiceNumber}-${idx}`} className="hover:bg-muted/20">
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-foreground">{hr.invoiceNumber}</td>
                      <td className="px-2 py-1.5 font-mono text-muted-foreground">{hr.invoiceDate}</td>
                      <td className="px-2 py-1.5 font-mono text-muted-foreground">{hr.batchNo}</td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-foreground">
                        {hr.qty}
                        {hr.freeQty > 0 ? <span className="text-emerald-600 dark:text-emerald-400"> (+{hr.freeQty})</span> : null}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-muted-foreground">₹{hr.rate}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-foreground">
                        {formatINR(hr.lineTotal)}
                      </td>
                      {canViewMargin && (
                        <td className="px-2.5 py-1.5 text-right font-mono font-bold tabular-nums">
                          {hr.marginPct !== null ? (
                            <span
                              className={
                                hr.marginPct >= 18
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }
                            >
                              {hr.marginPct.toFixed(1)}%
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      <ProductIndicationModal
        product={
          indicationRow
            ? {
                brandName: indicationRow.brandName,
                composition: indicationRow.composition,
                segment: indicationRow.segment,
              }
            : null
        }
        onClose={() => setIndicationRow(null)}
      />
    </div>
  );
};
