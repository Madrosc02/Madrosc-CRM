import React from 'react';
import { ClipboardList, X } from 'lucide-react';
import { ProformaPosTab } from './ProformaPosTab';
import type {
  Manufacturer,
  ManufacturerApprovalWithVendor,
  PurchaseOrder,
  StagedPoItem,
} from '../../types/purchase';

interface SharedPoBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  initialSubView?: 'builder' | 'tracker' | 'reorder';
  initialManufacturerId?: string | null;
  initialEditPo?: PurchaseOrder | null;
  initialRepeatPo?: PurchaseOrder | null;
  manufacturers: Manufacturer[];
  approvals: ManufacturerApprovalWithVendor[];
  purchaseOrders: PurchaseOrder[];
  poSchemaMissing: boolean;
  stagedItems: StagedPoItem[];
  onClearStagedForManufacturer: (manufacturerId: string) => void;
  onRefreshOrders: () => void;
}

export const SharedPoBuilderModal: React.FC<SharedPoBuilderModalProps> = ({
  isOpen,
  onClose,
  title = 'Proforma PO Builder & Orders Engine',
  initialSubView = 'builder',
  initialManufacturerId,
  initialEditPo,
  initialRepeatPo,
  manufacturers,
  approvals,
  purchaseOrders,
  poSchemaMissing,
  stagedItems,
  onClearStagedForManufacturer,
  onRefreshOrders,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 backdrop-blur-sm p-2 md:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-[1400px] rounded-2xl border border-slate-200 dark:border-border bg-[#F8FAFC] dark:bg-background shadow-2xl overflow-hidden my-auto">
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-border bg-white dark:bg-card px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[#0F172A] text-white dark:bg-primary">
              <ClipboardList className="size-4" />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-foreground">
                {title}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-muted-foreground">
                Single source of truth for Proforma Purchase Orders, A4 PDF generation &amp; rate benchmarking.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-muted-foreground dark:hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
            Close
          </button>
        </div>

        <div className="max-h-[84vh] overflow-y-auto p-4 md:p-5">
          <ProformaPosTab
            manufacturers={manufacturers}
            approvals={approvals}
            purchaseOrders={purchaseOrders}
            poSchemaMissing={poSchemaMissing}
            stagedItems={stagedItems}
            onClearStagedForManufacturer={onClearStagedForManufacturer}
            onRefreshOrders={onRefreshOrders}
            requestedSubView={initialSubView}
            initialManufacturerId={initialManufacturerId}
            initialEditPo={initialEditPo}
            initialRepeatPo={initialRepeatPo}
          />
        </div>
      </div>
    </div>
  );
};
