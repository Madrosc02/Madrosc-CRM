import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  FlaskConical,
  MapPin,
  PhoneCall,
  Pill,
  Search,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import { TerritoryStatusPill } from './TerritoryStatusPill';
import { LeadDossierDrawer } from './LeadDossierDrawer';
import { ConvertLeadWizardModal } from './ConvertLeadWizardModal';
import type { Lead } from '../../types';

interface GrowthCommandBarProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export const GrowthCommandBar: React.FC<GrowthCommandBarProps> = ({ isOpen, onOpenChange }) => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const {
    leads,
    pitchCatalogProducts,
    territoryWhitespaceList,
    getDistrictAvailability,
  } = useLeads();

  const [query, setQuery] = useState('');
  const [dossierLeadId, setDossierLeadId] = useState<string | null>(null);
  const [convertLead, setConvertLead] = useState<Lead | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!isOpen);
      } else if (e.key === 'Escape' && isOpen) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  const trimmed = query.trim().toLowerCase();

  const matchedLeads = useMemo(() => {
    const base = !trimmed
      ? leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost').slice(0, 5)
      : leads
          .filter((l) => {
            const hay = `${l.firmName} ${l.leadCode} ${l.contactPerson} ${l.phoneNormalized} ${l.district} ${l.state} ${l.demandedMolecules.join(' ')}`.toLowerCase();
            return hay.includes(trimmed);
          })
          .slice(0, 6);
    return base;
  }, [leads, trimmed]);

  const matchedSkus = useMemo(() => {
    if (!trimmed) return pitchCatalogProducts.slice(0, 4);
    return pitchCatalogProducts
      .filter((p) => {
        const hay = `${p.brandName} ${p.composition} ${p.segment} ${p.packing} ${p.schemeLabel}`.toLowerCase();
        return hay.includes(trimmed);
      })
      .slice(0, 6);
  }, [pitchCatalogProducts, trimmed]);

  const matchedDistricts = useMemo(() => {
    if (!trimmed) {
      return [...territoryWhitespaceList]
        .sort((a, b) => b.whitespaceScore - a.whitespaceScore)
        .slice(0, 4);
    }
    return territoryWhitespaceList
      .filter((d) => `${d.district} ${d.state} ${d.availabilityStatus}`.toLowerCase().includes(trimmed))
      .slice(0, 6);
  }, [territoryWhitespaceList, trimmed]);

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-16 px-4 backdrop-blur-xs"
          onClick={() => onOpenChange(false)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Input Header */}
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search className="size-4 text-primary shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search lead, phone, molecule/SKU, or district... (Esc to close)"
                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto divide-y divide-border p-3 space-y-3 custom-scrollbar text-xs">
              {/* Group 1: Leads */}
              <div className="space-y-1.5">
                <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <User className="size-3 text-primary" />
                  Prospect Leads ({matchedLeads.length})
                </p>
                {matchedLeads.length === 0 ? (
                  <p className="px-2 py-1.5 text-muted-foreground">No matching leads.</p>
                ) : (
                  matchedLeads.map((lead) => (
                    <div
                      key={lead.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-muted/50"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-foreground truncate">
                          {lead.firmName}{' '}
                          <span className="font-mono text-[11px] font-normal text-muted-foreground">
                            ({lead.leadCode})
                          </span>
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {lead.contactPerson} · <span className="font-mono">{lead.phoneNormalized}</span> ·{' '}
                          {lead.district}, {lead.state} · {lead.stage}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            setDossierLeadId(lead.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 font-semibold text-foreground hover:bg-muted cursor-pointer"
                        >
                          <FileText className="size-3" />
                          Dossier
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            navigate(`/leads/call-mode?leadId=${lead.id}`);
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                        >
                          <PhoneCall className="size-3" />
                          Call Mode
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Group 2: Molecules / SKUs */}
              <div className="pt-2 space-y-1.5">
                <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Pill className="size-3 text-emerald-600 dark:text-emerald-400" />
                  Molecules &amp; SKUs ({matchedSkus.length})
                </p>
                {matchedSkus.length === 0 ? (
                  <p className="px-2 py-1.5 text-muted-foreground">No matching SKUs.</p>
                ) : (
                  matchedSkus.map((sku) => (
                    <button
                      key={sku.id}
                      type="button"
                      onClick={() => {
                        const rate = Number(sku.ptr) > 0 ? sku.ptr : Number(sku.pts) > 0 ? sku.pts : sku.mrp;
                        const snippet = `${sku.brandName} (${sku.composition}) · ${sku.packing} · Rate ₹${rate} | MRP ₹${sku.mrp} · Scheme: ${sku.schemeLabel}`;
                        navigator.clipboard?.writeText(snippet).catch(() => {});
                        addToast(`Copied ${sku.brandName} rates & scheme to clipboard.`, 'success');
                        onOpenChange(false);
                        navigate('/leads/catalog');
                      }}
                      className="w-full flex flex-wrap items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-foreground">
                          {sku.brandName}{' '}
                          <span className="rounded bg-emerald-50/75 dark:bg-emerald-950/35 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            {sku.schemeLabel}
                          </span>
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {sku.composition} · {sku.segment} · {sku.packing}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-foreground shrink-0">
                        Rate {formatINR(Number(sku.ptr) > 0 ? sku.ptr : Number(sku.pts) > 0 ? sku.pts : sku.mrp)} · MRP {formatINR(sku.mrp)}
                      </span>
                    </button>
                  ))
                )}
              </div>

              {/* Group 3: Districts & Live Availability */}
              <div className="pt-2 space-y-1.5">
                <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <MapPin className="size-3 text-amber-600 dark:text-amber-400" />
                  Districts &amp; Monopoly Availability ({matchedDistricts.length})
                </p>
                {matchedDistricts.length === 0 ? (
                  <p className="px-2 py-1.5 text-muted-foreground">No matching districts.</p>
                ) : (
                  matchedDistricts.map((dist) => {
                    const avail = getDistrictAvailability(dist.state, dist.district);
                    return (
                      <button
                        key={`${dist.state}__${dist.district}`}
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          navigate('/leads/territory');
                        }}
                        className="w-full flex flex-wrap items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 cursor-pointer"
                      >
                        <div>
                          <p className="font-bold text-foreground">
                            {dist.district}, {dist.state}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Whitespace Score: <strong>{dist.whitespaceScore}/100</strong> · {dist.opportunityTier} ·{' '}
                            {dist.inquiryCount30d} recent inquiries
                          </p>
                        </div>
                        <TerritoryStatusPill availability={avail} compact />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="border-t border-border bg-muted/40 px-4 py-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Sparkles className="size-3 text-primary" />
                Click a lead for Call Mode, or an SKU to copy Rate &amp; MRP + open Catalog
              </span>
              <span className="font-mono">Ctrl+K / Cmd+K</span>
            </div>
          </div>
        </div>
      )}

      <LeadDossierDrawer
        leadId={dossierLeadId}
        onClose={() => setDossierLeadId(null)}
        onOpenConvert={(lead) => setConvertLead(lead)}
      />
      <ConvertLeadWizardModal
        lead={convertLead}
        isOpen={Boolean(convertLead)}
        onClose={() => setConvertLead(null)}
      />
    </>
  );
};
