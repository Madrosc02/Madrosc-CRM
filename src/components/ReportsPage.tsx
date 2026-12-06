import React, { useMemo } from 'react';
import { Download, FileSpreadsheet, Users, TrendingUp, Package, AlertCircle } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

const downloadCsv = (filename: string, headers: string[], rows: (string | number)[][]) => {
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${filename}_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
};

const ReportsPage: React.FC = () => {
    const { customers, sales, invoices, products, allPayments } = useApp();

    const summary = useMemo(() => {
        const totalRevenue = sales.reduce((s, x) => s + (Number(x.amount) || 0), 0);
        const totalOutstanding = customers.reduce((s, c) => s + (c.outstandingBalance || 0), 0);
        const totalCollected = allPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        return { totalRevenue, totalOutstanding, totalCollected };
    }, [customers, sales, allPayments]);

    const exportClients = () => {
        const headers = ['Firm Name', 'Person Name', 'Contact', 'Email', 'State', 'District', 'Tier', 'Monopoly Status', 'Sales This Month', '6-Mo Avg Sales', 'Outstanding Balance', 'Days Since Last Order'];
        const rows = customers.map(c => [
            escapeCsv(c.firmName || c.name),
            escapeCsv(c.personName),
            escapeCsv(c.contact),
            escapeCsv(c.email),
            escapeCsv(c.state),
            escapeCsv(c.district),
            escapeCsv(c.tier),
            escapeCsv(c.monopolyStatus),
            c.salesThisMonth || 0,
            c.avg6MoSales || 0,
            c.outstandingBalance || 0,
            c.daysSinceLastOrder ?? 0
        ]);
        downloadCsv('clients_report', headers, rows);
    };

    const exportSales = () => {
        const customerMap = new Map(customers.map(c => [c.id, c.firmName || c.name]));
        const headers = ['Sale ID', 'Client', 'Date', 'Amount'];
        const rows = sales.map(s => [
            escapeCsv(s.id),
            escapeCsv(customerMap.get(s.customerId) || 'Unknown'),
            escapeCsv(s.date),
            s.amount || 0
        ]);
        downloadCsv('sales_ledger', headers, rows);
    };

    const exportOutstanding = () => {
        const debtors = customers
            .filter(c => (c.outstandingBalance || 0) > 0)
            .sort((a, b) => (b.outstandingBalance || 0) - (a.outstandingBalance || 0));
        const headers = ['Firm Name', 'Person Name', 'Contact', 'State', 'District', 'Outstanding Balance', 'Days Since Last Order'];
        const rows = debtors.map(c => [
            escapeCsv(c.firmName || c.name),
            escapeCsv(c.personName),
            escapeCsv(c.contact),
            escapeCsv(c.state),
            escapeCsv(c.district),
            c.outstandingBalance || 0,
            c.daysSinceLastOrder ?? 0
        ]);
        downloadCsv('outstanding_receivables', headers, rows);
    };

    const exportProducts = () => {
        const headers = ['Brand Name', 'Composition', 'Segment', 'Packing', 'MRP', 'Purchase Rate', 'HSN Code', 'GST %', 'Manufacturer', 'Status'];
        const rows = products.map(p => [
            escapeCsv(p.brandName),
            escapeCsv(p.composition),
            escapeCsv(p.segment),
            escapeCsv(p.packing),
            p.mrp ?? 0,
            p.purchaseRate ?? 0,
            escapeCsv(p.hsnCode),
            p.gstPercentage ?? '',
            escapeCsv(p.manufacturer),
            escapeCsv(p.status)
        ]);
        downloadCsv('products_catalog', headers, rows);
    };

    const reportCards = [
        {
            title: 'Client Directory Report',
            description: 'Complete list of franchise clients with territories, tiers, sales, and balances.',
            count: `${customers.length} clients`,
            icon: Users,
            color: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
            onDownload: exportClients
        },
        {
            title: 'Sales Ledger Report',
            description: 'All recorded sales transactions mapped to client accounts and dates.',
            count: `${sales.length} transactions`,
            icon: TrendingUp,
            color: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
            onDownload: exportSales
        },
        {
            title: 'Outstanding Receivables',
            description: 'Accounts with pending balances sorted highest-first for collection follow-up.',
            count: `${customers.filter(c => (c.outstandingBalance || 0) > 0).length} accounts`,
            icon: AlertCircle,
            color: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
            onDownload: exportOutstanding
        },
        {
            title: 'Product Catalog Export',
            description: 'Full product inventory with composition, MRP, PTR, HSN codes, and GST rates.',
            count: `${products.length} products`,
            icon: Package,
            color: 'bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
            onDownload: exportProducts
        }
    ];

    return (
        <div className="p-6 max-w-6xl mx-auto space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-slate-800 dark:text-white">Reports & Exports</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    Download live CSV reports for clients, sales, collections, and products.
                </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Recorded Sales</p>
                    <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">₹{summary.totalRevenue.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Outstanding</p>
                    <p className="text-2xl font-bold text-red-600 dark:text-red-400 mt-1">₹{summary.totalOutstanding.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Recorded Payments / Invoices</p>
                    <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                        ₹{summary.totalCollected.toLocaleString('en-IN')} <span className="text-xs font-medium text-slate-400">({invoices.length} invoices)</span>
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {reportCards.map((card) => (
                    <div key={card.title} className="bg-white dark:bg-slate-800 rounded-xl p-6 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-4 shadow-sm">
                        <div className="flex items-start gap-4">
                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${card.color}`}>
                                <card.icon className="w-6 h-6" />
                            </div>
                            <div className="flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <h2 className="text-base font-bold text-slate-900 dark:text-white">{card.title}</h2>
                                    <span className="text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded-full">
                                        {card.count}
                                    </span>
                                </div>
                                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{card.description}</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={card.onDownload}
                            className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
                        >
                            <Download className="w-4 h-4" />
                            <FileSpreadsheet className="w-4 h-4" />
                            Download CSV
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default ReportsPage;
