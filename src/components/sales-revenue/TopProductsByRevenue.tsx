'use client';

import { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';
import { formatINR } from '../../lib/currencyFormat';
import type { Invoice } from '../../types';

export default function TopProductsByRevenue({ filteredInvoices }: { filteredInvoices?: Invoice[] }) {
  const { invoices: allInvoices } = useApp();
  const invoices = filteredInvoices ?? allInvoices;

  const { productsData, totalSkus } = useMemo(() => {
    const map: Record<string, { qty: number; revenue: number }> = {};
    invoices.forEach((inv) => {
      (inv.items || []).forEach((item: any) => {
        const name = (item.productName || '').trim();
        if (!name) return;
        if (!map[name]) map[name] = { qty: 0, revenue: 0 };
        map[name].qty += Number(item.quantity) || 0;
        map[name].revenue += Number(item.amount) || 0;
      });
    });

    const entries = Object.entries(map).sort((a, b) => b[1].revenue - a[1].revenue);
    const maxRev = entries.length > 0 && entries[0][1].revenue > 0 ? entries[0][1].revenue : 1;

    const top5 = entries.slice(0, 5).map(([name, info], idx) => ({
      rank: idx + 1,
      name,
      units: `${info.qty.toLocaleString('en-IN')} units sold`,
      revenue: formatINR(info.revenue),
      widthPct: Math.min(100, Math.round((info.revenue / maxRev) * 100)),
    }));

    return { productsData: top5, totalSkus: entries.length };
  }, [invoices]);

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-bold text-foreground">Top Products by Revenue</h3>
          <p className="text-sm text-muted-foreground">Invoiced SKU revenue — sorted by contribution</p>
        </div>
        <span className="text-sm text-primary font-medium">{totalSkus} SKUs</span>
      </div>

      <div className="space-y-4">
        {productsData.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            Upload invoices with line items to see top products.
          </p>
        ) : (
          productsData.map((product) => (
            <div key={product.name} className="flex items-center gap-3">
              <span className="text-xs font-semibold text-muted-foreground w-6 text-center tabular-nums">
                {product.rank}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground mb-1 truncate">{product.name}</p>
                <p className="text-xs text-muted-foreground mb-2">{product.units}</p>
                <div className="w-full bg-muted rounded-full h-2">
                  <div
                    className="bg-gradient-to-r from-primary to-purple-600 h-2 rounded-full"
                    style={{ width: `${product.widthPct}%` }}
                  />
                </div>
              </div>
              <div className="text-right min-w-max">
                <p className="text-sm font-semibold text-foreground font-mono tabular-nums">
                  {product.revenue}
                </p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
