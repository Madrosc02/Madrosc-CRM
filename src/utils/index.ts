export { cn } from '../lib/utils';

export function buildWhatsAppUrl(phoneNumber?: string | null, text?: string): string | null {
    let clean = (phoneNumber || '').replace(/\D/g, '');
    if (!clean) return null;
    if (clean.length === 10) {
        clean = '91' + clean;
    }
    const base = `https://wa.me/${clean}`;
    return text !== undefined && text !== '' ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export function parseCsvRows(csvText: string): string[][] {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < csvText.length; i++) {
        const ch = csvText[i];
        const next = csvText[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                currentField += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                currentField += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            currentRow.push(currentField.trim());
            currentField = '';
        } else if (ch === '\r' && next === '\n') {
            currentRow.push(currentField.trim());
            rows.push(currentRow);
            currentRow = [];
            currentField = '';
            i++;
        } else if (ch === '\n' || ch === '\r') {
            currentRow.push(currentField.trim());
            rows.push(currentRow);
            currentRow = [];
            currentField = '';
        } else {
            currentField += ch;
        }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
        currentRow.push(currentField.trim());
        rows.push(currentRow);
    }

    return rows.filter(row => row.some(cell => cell.length > 0));
}
