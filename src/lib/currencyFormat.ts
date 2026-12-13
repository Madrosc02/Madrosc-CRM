const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const LAKH = 100_000;

/**
 * Formats an amount in Indian Rupees with comma grouping and no decimals (e.g., ₹6,45,000).
 * Use inside tables, lists, tooltips, and run-rate details.
 */
export function formatINR(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return inrFormatter.format(safe);
}

/**
 * Formats an amount in Lakhs with 2 decimals (e.g., ₹28.53L).
 * Use on top KPI summary cards and hero banners.
 */
export function formatLakhs(value: number, digits = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const absFormatted = (Math.abs(safe) / LAKH).toFixed(digits);
  return safe < 0 ? `-₹${absFormatted}L` : `₹${absFormatted}L`;
}

/**
 * Compact Lakhs formatter for chart axes (e.g., ₹0, ₹2.5L, ₹40L).
 */
export function formatLakhsAxis(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (Math.abs(safe) < 1) return '₹0';
  const lakhs = safe / LAKH;
  const rounded = Math.abs(lakhs) >= 10 || Math.abs(lakhs % 1) < 0.05
    ? Math.round(lakhs).toString()
    : lakhs.toFixed(1);
  return safe < 0 ? `-₹${rounded.replace('-', '')}L` : `₹${rounded}L`;
}
