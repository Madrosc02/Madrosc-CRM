import * as pdfjsLib from 'pdfjs-dist';

// Point to the worker correctly for Vite
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.mjs',
    import.meta.url
).toString();

export interface ParsedInvoiceData {
    invoiceNo: string;
    date: string;
    totalAmount: number;
    items: {
        productName: string;
        pack: string;
        quantity: number;
        rate: number;
        amount: number;
    }[];
}

export const extractInvoiceData = async (file: File): Promise<ParsedInvoiceData> => {
    try {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        
        let fullText = '';
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            // pdfjs returns text items. We join them with a space.
            const pageText = textContent.items.map((item: any) => item.str).join(' ');
            fullText += pageText + ' \n ';
        }

        console.log("Extracted PDF Text:", fullText);

        // 1. Invoice No
        const invoiceNoMatch = fullText.match(/Invoice No\s+([A-Z0-9]+)/i);
        const invoiceNo = invoiceNoMatch ? invoiceNoMatch[1] : `INV-${Math.floor(Math.random() * 10000)}`;

        // 2. Date
        const dateMatch = fullText.match(/Invoice Date\s+(\d{2}-\d{2}-\d{4})/i);
        let date = new Date().toISOString().split('T')[0];
        if (dateMatch) {
            const dateStr = dateMatch[1];
            // Convert DD-MM-YYYY to YYYY-MM-DD for valid JS Date parsing
            const parts = dateStr.split('-');
            date = parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateStr;
        }

        // 3. Grand Total
        const totalMatch = fullText.match(/Grand Total\s+([\d,]+(?:\.\d{2})?)/i) || fullText.match(/TOTAL\s+([\d,]+(?:\.\d{2})?)/i);
        let totalAmount = 0;
        if (totalMatch) {
            const parsedTotal = parseFloat(totalMatch[1].replace(/,/g, ''));
            totalAmount = Number.isFinite(parsedTotal) ? parsedTotal : 0;
        }

        // 4. Products Extraction
        const items: ParsedInvoiceData['items'] = [];

        const rowRegex = /(?:^|\s)(\d{1,3})\s+(\d{6,8})\s+([A-Za-z0-9\- ]+?)\s+([\d\*]+(?:\s*[A-Za-z]+)?)\s+(\d+(?:\.\d+)?)\s+[\w\-]+\s+[\d\/]+\s+\d+(?:\.\d+)?\s+(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+(\d+(?:\.\d+)?)/g;

        let match;
        while ((match = rowRegex.exec(fullText)) !== null) {
            const quantity = parseFloat(match[5]);
            const rate = parseFloat(match[6]);
            const amount = parseFloat(match[7]);
            if (!Number.isFinite(quantity) || !Number.isFinite(rate) || !Number.isFinite(amount)) continue;

            items.push({
                productName: match[3].trim(),
                pack: match[4].trim(),
                quantity,
                rate,
                amount
            });
        }

        // Fallback for specific known item layout if generic regex fails due to spacing
        if (items.length === 0) {
            const madroCharge = fullText.match(/MADRO CHARGE\s+(.*?)\s+(\d+(?:\.\d+)?)\s+.*?\s+(\d+(?:\.\d+)?)\s+.*?\s+(\d+(?:\.\d+)?)$/m);
            if (madroCharge) {
                const quantity = parseFloat(madroCharge[2]) || 0;
                const rate = parseFloat(madroCharge[3]) || 0;
                const amount = parseFloat(madroCharge[4]) || 0;
                items.push({ productName: "MADRO CHARGE", pack: madroCharge[1].trim(), quantity, rate, amount });
            }
        }

        return {
            invoiceNo,
            date,
            totalAmount,
            items
        };

    } catch (error) {
        console.error("Failed to parse PDF", error);
        throw new Error("Could not extract text from PDF. Ensure it's a digital text-based PDF.");
    }
};
