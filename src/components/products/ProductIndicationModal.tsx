import React from 'react';
import { CheckCircle2, Sparkles, Stethoscope, X } from 'lucide-react';
import {
  inferClinicalIndications,
  type SearchableProductLike,
} from '../../lib/smartProductSearch';

interface ProductIndicationModalProps {
  product: SearchableProductLike | null;
  onClose: () => void;
}

export const ProductIndicationModal: React.FC<ProductIndicationModalProps> = ({
  product,
  onClose,
}) => {
  if (!product) return null;

  const bullets = inferClinicalIndications(product);

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border bg-gradient-to-r from-cyan-600/15 via-blue-600/10 to-transparent px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-600 text-white shadow-sm">
              <Stethoscope className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-foreground">
                {product.brandName || 'Product Indication'}
              </h3>
              <p className="truncate text-[11px] text-muted-foreground">
                {product.segment || 'General'} · {product.packing || 'Standard Pack'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            aria-label="Close indication popup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          <div className="rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Salt / Composition
            </p>
            <p className="mt-1 font-semibold text-foreground leading-relaxed">
              {product.composition || 'Refer to product pack insert'}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
              Clinical Indications &amp; Uses
            </p>
            <ul className="space-y-1.5">
              {bullets.map((b, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 rounded-lg border border-border/70 bg-background px-3 py-2 text-foreground leading-snug"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-3 text-[11px] text-blue-800 dark:text-blue-200">
            <p className="flex items-center gap-1.5 font-bold">
              <Sparkles className="h-3.5 w-3.5" /> Key Doctor Pitch Note
            </p>
            <p className="mt-1 leading-relaxed">
              Highlight {product.brandName} ({product.packing || 'standard pack'}) for fast symptomatic relief, compliant dosing, and steady repeat prescriptions within the {product.segment || 'general'} clinic segment.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
