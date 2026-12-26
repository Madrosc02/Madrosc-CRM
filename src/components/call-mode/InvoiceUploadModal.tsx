import React, { useState, useRef, useEffect } from 'react';
import { UploadCloud, FileText, CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';
import { extractInvoiceData, ParsedInvoiceData } from '../../utils/PdfParser';
import { useApp } from '../../contexts/AppContext';

interface InvoiceUploadModalProps {
    isOpen: boolean;
    onClose: () => void;
    customerId: string;
}

export const InvoiceUploadModal: React.FC<InvoiceUploadModalProps> = ({ isOpen, onClose, customerId }) => {
    const { addInvoice } = useApp();
    const [file, setFile] = useState<File | null>(null);
    const [isScanning, setIsScanning] = useState(false);
    const [parsedData, setParsedData] = useState<ParsedInvoiceData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const resetState = () => {
        setFile(null);
        setParsedData(null);
        setError(null);
        setIsScanning(false);
        setIsSaving(false);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    useEffect(() => {
        resetState();
    }, [isOpen, customerId]);

    if (!isOpen) return null;

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFile = e.target.files?.[0];
        if (selectedFile) {
            const isPdf = selectedFile.type === 'application/pdf' || selectedFile.type === 'application/x-pdf' || selectedFile.name.toLowerCase().endsWith('.pdf');
            if (!isPdf) {
                setError('Please upload a valid PDF file.');
                return;
            }
            setFile(selectedFile);
            setError(null);
            await scanFile(selectedFile);
        }
    };

    const scanFile = async (fileToScan: File) => {
        setIsScanning(true);
        setParsedData(null);
        setError(null);

        try {
            // Artificial delay to show the scanning animation for better UX
            await new Promise(resolve => setTimeout(resolve, 1500));
            const data = await extractInvoiceData(fileToScan);
            setParsedData(data);
        } catch (err: any) {
            setError(err.message || 'Failed to read PDF. Ensure it is a text-based digital PDF.');
        } finally {
            setIsScanning(false);
        }
    };

    const handleApprove = async () => {
        if (!parsedData || !file) return;
        if (!customerId) {
            setError('No customer selected. Please select a customer and try again.');
            return;
        }
        setIsSaving(true);
        try {
            // Upload the PDF physically to storage first
            const { uploadInvoicePdf } = await import('../../services/api');
            const pdfUrl = await uploadInvoicePdf(file);
            
            await addInvoice({
                ...parsedData,
                customerId,
                pdfUrl
            });
            onClose();
        } catch (err) {
            console.error(err);
            setError('Failed to save invoice and update balances. Ensure you ran the SQL migration.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
            <div className="bg-card text-foreground border border-border rounded-2xl shadow-xl max-w-2xl w-full overflow-hidden">
                <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-6 text-white flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-bold">Smart GST Billing Scanner</h2>
                        <p className="text-blue-100 text-sm opacity-90 mt-1">Upload PDF invoice to auto-extract products and update balance</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-white/20 rounded-full transition-colors">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-6">
                    {!file && !isScanning && !parsedData && (
                        <div
                            className="border-2 border-dashed border-border rounded-xl p-10 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-muted/50 hover:border-primary transition-all"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <div className="w-16 h-16 bg-blue-500/10 rounded-full flex items-center justify-center mb-4">
                                <UploadCloud className="w-8 h-8 text-primary" />
                            </div>
                            <h3 className="text-lg font-semibold text-foreground mb-2">Click to Upload GST Invoice</h3>
                            <p className="text-sm text-muted-foreground max-w-sm">Only digital PDF invoices are supported for automatic text extraction.</p>
                            <input 
                                type="file" 
                                ref={fileInputRef} 
                                className="hidden" 
                                accept="application/pdf"
                                onChange={handleFileChange}
                            />
                        </div>
                    )}

                    {isScanning && (
                        <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
                            <div className="relative w-20 h-20">
                                <FileText className="w-full h-full text-slate-200 dark:text-slate-700" />
                                <div className="absolute top-0 left-0 w-full h-1 bg-blue-500 animate-[scan_2s_ease-in-out_infinite] shadow-[0_0_8px_rgba(59,130,246,0.8)]"></div>
                            </div>
                            <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
                                AI Engine Scanning Invoice...
                            </h3>
                            <p className="text-sm text-slate-500 dark:text-slate-400">Extracting totals, dates, and line items...</p>
                        </div>
                    )}

                    {error && (
                        <div className="bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300 p-4 rounded-lg flex items-start gap-3 mt-4">
                            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                            <div>
                                <h4 className="font-semibold">Error Scanning File</h4>
                                <p className="text-sm mt-1">{error}</p>
                                <button 
                                    onClick={resetState}
                                    className="mt-3 text-sm font-medium bg-white dark:bg-slate-800 px-3 py-1.5 rounded border border-red-200 dark:border-red-800/60 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                                >
                                    Try Another File
                                </button>
                            </div>
                        </div>
                    )}

                    {parsedData && !isScanning && (
                        <div className="animate-in fade-in zoom-in duration-300">
                            <div className="flex items-center gap-3 mb-6 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800/60">
                                <CheckCircle2 className="w-5 h-5" />
                                <span className="font-semibold">Invoice Successfully Scanned! Please verify the details below.</span>
                            </div>

                            <div className="grid grid-cols-2 gap-4 mb-6">
                                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700">
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">Invoice No</p>
                                    <p className="text-lg font-semibold text-slate-800 dark:text-slate-100">{parsedData.invoiceNo}</p>
                                </div>
                                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700">
                                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">Date</p>
                                    <p className="text-lg font-semibold text-slate-800 dark:text-slate-100 tabular-nums">{parsedData.date}</p>
                                </div>
                                <div className="col-span-2 p-4 bg-blue-50 dark:bg-blue-950/35 rounded-lg border border-blue-200 dark:border-blue-800/60 flex items-center justify-between">
                                    <div>
                                        <p className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase">Grand Total (Added to Outstanding)</p>
                                        <p className="text-3xl font-bold text-blue-900 dark:text-blue-200 tabular-nums">₹{Number(parsedData.totalAmount || 0).toLocaleString()}</p>
                                    </div>
                                </div>
                            </div>

                            <h4 className="font-semibold text-slate-800 dark:text-slate-100 mb-3 flex items-center justify-between">
                                Extracted Products 
                                <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs px-2 py-1 rounded-full tabular-nums">{parsedData.items.length} Items</span>
                            </h4>
                            
                            <div className="relative max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-lg">
                                <table className="w-full text-sm text-left">
                                    <thead className="text-[11px] font-semibold uppercase tracking-wider text-[#1E3A5F] bg-[#EBF2FC] dark:text-slate-200 dark:bg-slate-800/95 sticky top-0 border-b border-[#C7D9F2] dark:border-slate-700">
                                        <tr>
                                            <th className="px-4 py-2.5">Product Name</th>
                                            <th className="px-4 py-2.5">Pack</th>
                                            <th className="px-4 py-2.5 text-right">Qty</th>
                                            <th className="px-4 py-2.5 text-right">Rate</th>
                                            <th className="px-4 py-2.5 text-right">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700/70">
                                        {parsedData.items.map((item, idx) => (
                                            <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-100">{item.productName}</td>
                                                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{item.pack}</td>
                                                <td className="px-4 py-3 text-slate-600 dark:text-slate-300 text-right tabular-nums">{item.quantity}</td>
                                                <td className="px-4 py-3 text-slate-600 dark:text-slate-300 text-right tabular-nums">₹{Number(item.rate || 0).toFixed(2)}</td>
                                                <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-100 text-right tabular-nums">₹{Number(item.amount || 0).toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div className="flex items-center justify-end gap-3 mt-6 pt-6 border-t border-border">
                                <button
                                    onClick={resetState}
                                    className="px-4 py-2 text-muted-foreground hover:bg-muted rounded-lg font-medium transition-colors"
                                    disabled={isSaving}
                                >
                                    Cancel
                                </button>
                                <button 
                                    onClick={handleApprove}
                                    disabled={isSaving}
                                    className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors flex items-center gap-2 shadow-sm"
                                >
                                    {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                                    Approve & Save Billing
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            <style dangerouslySetInnerHTML={{__html: `
                @keyframes scan {
                    0% { top: 0; }
                    50% { top: 100%; }
                    100% { top: 0; }
                }
            `}} />
        </div>
    );
};
