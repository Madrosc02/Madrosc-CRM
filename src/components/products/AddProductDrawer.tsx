import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { determineProductSegment } from '../../utils/productAI';
import { ProductFormData, type PackagingArtworkStatus, type ProductLifecycleTag } from '../../types';
import { Bot, Calculator, PackageCheck, Sparkles, Stethoscope, X } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import {
  computePcdPricingBreakdown,
  getPcdUnitEconomics,
  inferClinicalUsesAndLifecycle,
  savePcdProductOverride,
  type DosageForm,
} from '../../lib/pcdUnitEconomics';

const EMPTY_FORM: ProductFormData = {
  brandName: '',
  composition: '',
  mrp: 150,
  purchaseRate: 78,
  packing: '10x10 Alu-Alu',
  segment: '',
  hsnCode: '30049099',
  gstPercentage: 5,
  manufacturer: 'SJS Pharma',
  status: 'Active',
};

const DOSAGE_FORMS: DosageForm[] = [
  'Tablets',
  'Capsules',
  'Syrups',
  'Injectables',
  'Ointments',
  'Nutraceuticals',
];

const SCHEME_PRESETS = ['10+1', '10+2', '5+1', 'Net Rate'];
const ARTWORK_STATUS_OPTIONS: PackagingArtworkStatus[] = [
  'Market Ready',
  'Artwork Approval',
  'Under Printing',
];
const LIFECYCLE_TAG_OPTIONS: ProductLifecycleTag[] = ['Standard', 'New Launch', 'Seasonal Peak'];
const MONTH_PILLS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const AddProductDrawer: React.FC = () => {
  const { isAddProductModalOpen, editingProduct, closeAddProductModal, addProduct, updateProduct } = useApp();
  const { addToast } = useToast();

  const [formData, setFormData] = useState<ProductFormData>(EMPTY_FORM);
  const [dosageForm, setDosageForm] = useState<DosageForm>('Tablets');
  const [ptr, setPtr] = useState<number>(102.86);
  const [pts, setPts] = useState<number>(92.57);
  const [netPcdRate, setNetPcdRate] = useState<number>(78);
  const [landingCost, setLandingCost] = useState<number>(42);
  const [schemeLabel, setSchemeLabel] = useState<string>('10+1');
  const [stockBoxes, setStockBoxes] = useState<number>(250);
  const [batchNo, setBatchNo] = useState<string>('');
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [vendorName, setVendorName] = useState<string>('SJS Pharma Pvt. Ltd. (Baddi)');
  const [batchMoq, setBatchMoq] = useState<number>(250);
  const [leadTimeDays, setLeadTimeDays] = useState<number>(25);
  const [safetyStockDays, setSafetyStockDays] = useState<number>(15);
  const [artworkStatus, setArtworkStatus] = useState<PackagingArtworkStatus>('Market Ready');
  const [lifecycleTag, setLifecycleTag] = useState<ProductLifecycleTag>('Standard');
  const [peakSeasonMonths, setPeakSeasonMonths] = useState<string[]>([]);
  const [clinicalUseBullets, setClinicalUseBullets] = useState<[string, string, string]>(['', '', '']);
  const [autoSyncFromMrp, setAutoSyncFromMrp] = useState<boolean>(true);

  const [isSegmentManuallyEdited, setIsSegmentManuallyEdited] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isAddProductModalOpen) return;
    if (editingProduct) {
      const econ = getPcdUnitEconomics(editingProduct);
      setFormData({
        brandName: editingProduct.brandName || '',
        composition: editingProduct.composition || '',
        mrp: editingProduct.mrp ?? 0,
        purchaseRate: econ.netPcdRate,
        packing: editingProduct.packing || '',
        segment: editingProduct.segment || '',
        hsnCode: editingProduct.hsnCode || '',
        gstPercentage: econ.gstPercentage,
        manufacturer: editingProduct.manufacturer || '',
        status: editingProduct.status || 'Active',
      });
      setDosageForm(econ.dosageForm);
      setPtr(econ.ptr);
      setPts(econ.pts);
      setNetPcdRate(econ.netPcdRate);
      setLandingCost(econ.landingCost);
      setSchemeLabel(econ.schemeLabel);
      setStockBoxes(econ.availableBoxes);
      setBatchNo(econ.batches[0]?.batchNo || '');
      setExpiryDate(econ.batches[0]?.expiryDate || '');
      setVendorName(econ.vendorName);
      setBatchMoq(econ.batchMoq);
      setLeadTimeDays(econ.leadTimeDays);
      setSafetyStockDays(econ.safetyStockDays);
      setArtworkStatus(econ.artworkStatus);
      setLifecycleTag(econ.lifecycleTag);
      setPeakSeasonMonths(econ.peakSeasonMonths || []);
      setClinicalUseBullets([
        econ.clinicalUses[0] || '',
        econ.clinicalUses[1] || '',
        econ.clinicalUses[2] || '',
      ]);
      setAutoSyncFromMrp(false);
      setIsSegmentManuallyEdited(Boolean(editingProduct.segment));
    } else {
      setFormData(EMPTY_FORM);
      setDosageForm('Tablets');
      const initPtr = Math.round((150 / 1.05) * 0.72 * 100) / 100;
      const initPts = Math.round(initPtr * 0.9 * 100) / 100;
      setPtr(initPtr);
      setPts(initPts);
      setNetPcdRate(78);
      setLandingCost(42);
      setSchemeLabel('10+1');
      setStockBoxes(250);
      setBatchNo('');
      setExpiryDate('');
      setVendorName('SJS Pharma Pvt. Ltd. (Baddi)');
      setBatchMoq(250);
      setLeadTimeDays(25);
      setSafetyStockDays(15);
      setArtworkStatus('Market Ready');
      setLifecycleTag('Standard');
      setPeakSeasonMonths([]);
      setClinicalUseBullets(['', '', '']);
      setAutoSyncFromMrp(true);
      setIsSegmentManuallyEdited(false);
    }
  }, [isAddProductModalOpen, editingProduct]);

  useEffect(() => {
    if (isSegmentManuallyEdited) return;
    if (formData.composition && formData.composition.length > 3) {
      const suggestedSegment = determineProductSegment(formData.composition);
      setFormData(prev => (prev.segment === suggestedSegment ? prev : { ...prev, segment: suggestedSegment }));
    }
  }, [formData.composition, isSegmentManuallyEdited]);

  const livePricing = useMemo(
    () =>
      computePcdPricingBreakdown({
        mrp: formData.mrp,
        ptr,
        pts,
        netPcdRate,
        landingCost,
        gstPercentage: formData.gstPercentage ?? 5,
        schemeLabel,
      }),
    [formData.mrp, formData.gstPercentage, ptr, pts, netPcdRate, landingCost, schemeLabel],
  );

  if (!isAddProductModalOpen) return null;

  const handleMrpOrGstChange = (nextMrp: number, nextGst: number) => {
    setFormData(prev => ({ ...prev, mrp: nextMrp, gstPercentage: nextGst }));
    if (autoSyncFromMrp) {
      const calcPtr = Math.round((nextMrp / (1 + nextGst / 100)) * 0.72 * 100) / 100;
      const calcPts = Math.round(calcPtr * 0.9 * 100) / 100;
      const calcNet = Math.round(calcPts * 0.9 * 100) / 100;
      setPtr(calcPtr);
      setPts(calcPts);
      setNetPcdRate(calcNet);
      setFormData(prev => ({ ...prev, mrp: nextMrp, gstPercentage: nextGst, purchaseRate: calcNet }));
    }
  };

  const handleApplyAutoRates = () => {
    const gst = formData.gstPercentage ?? 5;
    const calcPtr = Math.round((formData.mrp / (1 + gst / 100)) * 0.72 * 100) / 100;
    const calcPts = Math.round(calcPtr * 0.9 * 100) / 100;
    const calcNet = Math.round(calcPts * 0.9 * 100) / 100;
    setPtr(calcPtr);
    setPts(calcPts);
    setNetPcdRate(calcNet);
    setFormData(prev => ({ ...prev, purchaseRate: calcNet }));
    setAutoSyncFromMrp(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const cleanedUses = clinicalUseBullets.map(u => u.trim()).filter(Boolean);
      const effectiveUses =
        cleanedUses.length > 0
          ? cleanedUses
          : inferClinicalUsesAndLifecycle({
              brandName: formData.brandName,
              composition: formData.composition,
              segment: formData.segment,
            }).clinicalUses;

      const payload: ProductFormData = {
        ...formData,
        manufacturer: vendorName.trim() || formData.manufacturer,
        vendorName: vendorName.trim() || undefined,
        batchMoq: Math.max(50, Math.round(batchMoq)),
        leadTimeDays: Math.max(7, Math.round(leadTimeDays)),
        safetyStockDays: Math.max(5, Math.round(safetyStockDays)),
        artworkStatus,
        clinicalUses: effectiveUses,
        lifecycleTag,
        peakSeasonMonths,
        purchaseRate: netPcdRate,
      };
      const saved = editingProduct
        ? await updateProduct(editingProduct.id, payload)
        : await addProduct(payload);

      savePcdProductOverride(saved.id, {
        dosageForm,
        ptr,
        pts,
        netPcdRate,
        landingCost,
        gstPercentage: formData.gstPercentage ?? 5,
        schemeLabel: schemeLabel.trim() || 'Net Rate',
        stockBoxes: Math.max(0, Math.round(stockBoxes)),
        batchNo: batchNo.trim() || undefined,
        expiryDate: expiryDate || undefined,
        vendorName: vendorName.trim() || undefined,
        batchMoq: Math.max(50, Math.round(batchMoq)),
        leadTimeDays: Math.max(7, Math.round(leadTimeDays)),
        safetyStockDays: Math.max(5, Math.round(safetyStockDays)),
        artworkStatus,
        clinicalUses: effectiveUses,
        lifecycleTag,
        peakSeasonMonths,
      });
      window.dispatchEvent(new Event('pcd-product-overrides-updated'));

      addToast(editingProduct ? 'Product & PCD pricing updated!' : 'Product added to catalog!', 'success');
      closeAddProductModal();
      setFormData(EMPTY_FORM);
      setIsSegmentManuallyEdited(false);
    } catch (error) {
      console.error('Failed to save product', error);
      addToast(editingProduct ? 'Failed to update product.' : 'Failed to add product.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputCls =
    'w-full p-2.5 text-sm border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#141e33] text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none transition-all';

  return (
    <>
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100]" onClick={closeAddProductModal} />
      <div className="fixed top-0 right-0 h-full w-full sm:w-[560px] bg-white dark:bg-[#0e1525] border-l border-slate-200 dark:border-slate-800 shadow-2xl z-[101] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141e33]">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {editingProduct ? `Edit SKU: ${editingProduct.brandName}` : 'Add PCD Pharma Product'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Includes live PCD Pricing, GST Split &amp; Scheme Margin Calculator
            </p>
          </div>
          <button
            type="button"
            onClick={closeAddProductModal}
            className="p-2 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 custom-scrollbar">
          <form id="add-product-form" onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Brand Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.brandName}
                  onChange={e => setFormData({ ...formData, brandName: e.target.value })}
                  className={inputCls}
                  placeholder="e.g. MADRO-CEF 200"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Dosage Form
                </label>
                <select
                  value={dosageForm}
                  onChange={e => setDosageForm(e.target.value as DosageForm)}
                  className={inputCls}
                >
                  {DOSAGE_FORMS.map(df => (
                    <option key={df} value={df}>
                      {df}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Generic Composition / Salt *
              </label>
              <textarea
                required
                value={formData.composition}
                onChange={e => setFormData({ ...formData, composition: e.target.value })}
                className={inputCls}
                placeholder="e.g. Cefixime 200mg Dispersible Tablets"
                rows={2}
              />
            </div>

            <div className="bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/50 flex items-start gap-3">
              <Bot className="w-5 h-5 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
              <div className="flex-1">
                <label className="block text-xs font-bold text-indigo-900 dark:text-indigo-200 mb-1">
                  Therapeutic Segment (AI Auto-Allocated)
                </label>
                <input
                  type="text"
                  required
                  value={formData.segment}
                  onChange={e => {
                    setIsSegmentManuallyEdited(true);
                    setFormData({ ...formData, segment: e.target.value });
                  }}
                  className={inputCls}
                  placeholder="e.g. Antibiotics, Cardio-Diabetic"
                />
              </div>
            </div>

            {/* Live PCD Pricing & Scheme Margin Calculator */}
            <div className="p-4 rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/50 dark:bg-[#141e33]/80 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300 flex items-center gap-1.5">
                  <Calculator className="w-4 h-4" />
                  Live PCD Pricing &amp; Scheme Margin Calculator
                </h3>
                <button
                  type="button"
                  onClick={handleApplyAutoRates}
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Auto-Calc PTR/PTS from MRP
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    MRP (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={Number.isFinite(formData.mrp) ? formData.mrp : ''}
                    onChange={e =>
                      handleMrpOrGstChange(
                        e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                        formData.gstPercentage ?? 5,
                      )
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    PTR (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={Number.isFinite(ptr) ? ptr : ''}
                    onChange={e => {
                      const nextPtr = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
                      setAutoSyncFromMrp(false);
                      setPtr(nextPtr);
                      setPts(Math.round(nextPtr * 0.9 * 100) / 100);
                    }}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    PTS (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={Number.isFinite(pts) ? pts : ''}
                    onChange={e => {
                      setAutoSyncFromMrp(false);
                      setPts(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0);
                    }}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Net PCD Rate (₹) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={Number.isFinite(netPcdRate) ? netPcdRate : ''}
                    onChange={e => {
                      const v = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
                      setAutoSyncFromMrp(false);
                      setNetPcdRate(v);
                      setFormData(prev => ({ ...prev, purchaseRate: v }));
                    }}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Landing Cost / COGS (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={Number.isFinite(landingCost) ? landingCost : ''}
                    onChange={e =>
                      setLandingCost(e.target.value === '' ? 0 : parseFloat(e.target.value) || 0)
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Trade Scheme
                  </label>
                  <input
                    type="text"
                    list="pcd-scheme-presets"
                    value={schemeLabel}
                    onChange={e => setSchemeLabel(e.target.value)}
                    placeholder="10+1, 10+2, Net Rate"
                    className={inputCls}
                  />
                  <datalist id="pcd-scheme-presets">
                    {SCHEME_PRESETS.map(s => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Live Calculated Readout */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-blue-200/70 dark:border-slate-700 text-[11px]">
                <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/70 dark:border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">GST Split</p>
                  <p className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    {livePricing.cgstRate}% + {livePricing.sgstRate}%
                  </p>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/70 dark:border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">Scheme Dilution</p>
                  <p className="font-mono font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                    -{livePricing.schemeDilutionPct.toFixed(1)}%
                  </p>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/70 dark:border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">Net Realization</p>
                  <p className="font-mono font-bold text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums">
                    {formatINR(livePricing.effectiveNetRealization)}
                  </p>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-[#0e1525] border border-slate-200/70 dark:border-slate-800">
                  <p className="text-[10px] text-slate-400 uppercase font-semibold">Net Margin %</p>
                  <p className={`font-mono font-extrabold mt-0.5 tabular-nums ${
                    livePricing.netMarginPercent >= 35
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : livePricing.netMarginPercent >= 20
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                  }`}>
                    {livePricing.netMarginPercent.toFixed(1)}% ({formatINR(livePricing.netMarginAmount)})
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Packing *
                </label>
                <input
                  type="text"
                  required
                  value={formData.packing}
                  onChange={e => setFormData({ ...formData, packing: e.target.value })}
                  className={inputCls}
                  placeholder="10x10 Alu-Alu"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  HSN / SAC Code
                </label>
                <input
                  type="text"
                  value={formData.hsnCode}
                  onChange={e => {
                    const hsn = e.target.value;
                    const autoGst = hsn.startsWith('2106') ? 18 : hsn.startsWith('3004') ? 5 : formData.gstPercentage ?? 5;
                    setFormData({ ...formData, hsnCode: hsn, gstPercentage: autoGst });
                  }}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  GST %
                </label>
                <select
                  value={formData.gstPercentage}
                  onChange={e =>
                    handleMrpOrGstChange(formData.mrp, parseInt(e.target.value, 10))
                  }
                  className={inputCls}
                >
                  <option value={0}>0%</option>
                  <option value={5}>5% (HSN 3004)</option>
                  <option value={12}>12%</option>
                  <option value={18}>18% (Nutra 2106)</option>
                  <option value={28}>28%</option>
                </select>
              </div>
            </div>

            {/* Batch, Stock Boxes & Expiry */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Stock (Boxes)
                </label>
                <input
                  type="number"
                  min={0}
                  value={stockBoxes}
                  onChange={e => setStockBoxes(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Marg ERP Batch #
                </label>
                <input
                  type="text"
                  value={batchNo}
                  onChange={e => setBatchNo(e.target.value)}
                  placeholder="MDR-2641"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Batch Expiry Date
                </label>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={e => setExpiryDate(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            {/* 90-Day Procurement & Packaging Status */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#141e33]/75 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <PackageCheck className="w-4 h-4 text-emerald-500" />
                  Procurement, 90-Day Reorder &amp; Artwork
                </h3>
                <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                  ROP = (Velocity × {leadTimeDays}d) + {safetyStockDays}d Safety
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Contract Manufacturer / Vendor Name
                  </label>
                  <input
                    type="text"
                    value={vendorName}
                    onChange={e => {
                      setVendorName(e.target.value);
                      setFormData({ ...formData, manufacturer: e.target.value });
                    }}
                    placeholder="e.g. SJS Pharma Pvt. Ltd."
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Packaging / Artwork Status
                  </label>
                  <select
                    value={artworkStatus}
                    onChange={e => setArtworkStatus(e.target.value as PackagingArtworkStatus)}
                    className={inputCls}
                  >
                    {ARTWORK_STATUS_OPTIONS.map(st => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Batch MOQ (boxes)
                  </label>
                  <input
                    type="number"
                    min={50}
                    step={50}
                    value={batchMoq}
                    onChange={e => setBatchMoq(Math.max(50, parseInt(e.target.value, 10) || 50))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Lead Time (days)
                  </label>
                  <input
                    type="number"
                    min={7}
                    value={leadTimeDays}
                    onChange={e => setLeadTimeDays(Math.max(7, parseInt(e.target.value, 10) || 7))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Safety Stock (days)
                  </label>
                  <input
                    type="number"
                    min={5}
                    value={safetyStockDays}
                    onChange={e => setSafetyStockDays(Math.max(5, parseInt(e.target.value, 10) || 5))}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-[#141e33] border border-indigo-200/70 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-300">
                  <Stethoscope className="w-3.5 h-3.5" />
                  Lifecycle Tag &amp; Clinical Pitch Bullets
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const suggested = inferClinicalUsesAndLifecycle({
                      brandName: formData.brandName,
                      composition: formData.composition,
                      segment: formData.segment,
                    });
                    setClinicalUseBullets([
                      suggested.clinicalUses[0] || '',
                      suggested.clinicalUses[1] || '',
                      suggested.clinicalUses[2] || '',
                    ]);
                    if (suggested.peakSeasonMonths.length > 0 && peakSeasonMonths.length === 0) {
                      setPeakSeasonMonths(suggested.peakSeasonMonths);
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> Auto-Suggest Uses
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Lifecycle Tag
                  </label>
                  <select
                    value={lifecycleTag}
                    onChange={e => setLifecycleTag(e.target.value as ProductLifecycleTag)}
                    className={inputCls}
                  >
                    {LIFECYCLE_TAG_OPTIONS.map(tag => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Peak Season Months ({peakSeasonMonths.length} selected)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {MONTH_PILLS.map(m => {
                      const active = peakSeasonMonths.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setPeakSeasonMonths(prev =>
                              prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]
                            )
                          }
                          className={`px-2 py-1 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-[#0e1525] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                          }`}
                        >
                          {m}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Clinical Uses / Key Indications (2–3 concise pitch bullets for reps)
                </label>
                {[0, 1, 2].map(idx => (
                  <input
                    key={idx}
                    type="text"
                    value={clinicalUseBullets[idx]}
                    onChange={e => {
                      const next: [string, string, string] = [...clinicalUseBullets] as [string, string, string];
                      next[idx] = e.target.value;
                      setClinicalUseBullets(next);
                    }}
                    placeholder={
                      idx === 0
                        ? 'Pitch bullet 1 (e.g. URTI / LRTI & typhoid recovery)'
                        : idx === 1
                          ? 'Pitch bullet 2 (e.g. Fast symptom relief with BD compliance)'
                          : 'Pitch bullet 3 (optional)'
                    }
                    className={`${inputCls} text-xs`}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Status
                </label>
                <select
                  value={formData.status}
                  onChange={e => setFormData({ ...formData, status: e.target.value as 'Active' | 'Inactive' })}
                  className={inputCls}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Manufacturer Short Tag
                </label>
                <input
                  type="text"
                  value={formData.manufacturer}
                  onChange={e => setFormData({ ...formData, manufacturer: e.target.value })}
                  className={inputCls}
                  placeholder="e.g. SJS Pharma"
                />
              </div>
            </div>
          </form>
        </div>

        <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141e33] flex gap-3">
          <button
            type="button"
            onClick={closeAddProductModal}
            className="flex-1 py-2.5 px-4 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-sm cursor-pointer"
          >
            Cancel
          </button>
          <button
            form="add-product-form"
            type="submit"
            disabled={isSubmitting}
            className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition-colors disabled:opacity-50 text-sm cursor-pointer"
          >
            {isSubmitting ? (editingProduct ? 'Saving...' : 'Adding...') : editingProduct ? 'Save Changes' : 'Add Product'}
          </button>
        </div>
      </div>
    </>
  );
};

export default AddProductDrawer;
