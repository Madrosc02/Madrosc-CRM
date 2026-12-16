import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Award,
  Calculator,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  Copy,
  Droplets,
  ExternalLink,
  FolderKanban,
  Gift,
  Info,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  Newspaper,
  Package,
  Pause,
  Phone,
  PhoneCall,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildWhatsAppPitchMessage,
  DIALER_DISPOSITIONS,
  formatDurationMmSs,
  getMonopolyHoldStatus,
  getSlaStatus,
  isConnectedDisposition,
  LEAD_STAGES,
  matchProductsToProspectDemand,
} from '../../lib/leadsEngine';
import { formatINR } from '../../lib/currencyFormat';
import { buildWhatsAppUrl } from '../../utils';
import { locationService, type AreaPulseData } from '../../services/locationService';
import type {
  CompanyPitchAsset,
  Lead,
  LeadDeliveryStatus,
  LeadKitType,
  LeadStage,
  PitchCatalogProduct,
} from '../../types';
import { TerritoryStatusPill } from '../../components/leads/TerritoryStatusPill';
import { LeadDossierDrawer } from '../../components/leads/LeadDossierDrawer';
import { ConvertLeadWizardModal } from '../../components/leads/ConvertLeadWizardModal';
import { MarginSimulatorModal } from '../../components/leads/MarginSimulatorModal';
import {
  CallModeBattlecardsPanel,
  QuickCollateralDrawer,
} from '../../components/leads/CallModeBattlecardsAndVaultDrawer';
import Spinner from '../../components/ui/Spinner';

type QueueFilterId =
  | 'priority_sla'
  | 'due_today'
  | 'monopoly_expiring'
  | 'sample_delivered'
  | 'all_my_leads';

const KIT_TYPES: LeadKitType[] = [
  'Product Catalogue & Price List',
  'Visual Aid + Product Samples',
  'Complete PCD Starter Kit',
];

const COURIER_PARTNERS = ['Blue Dart', 'DTDC', 'Delhivery', 'Trackon', 'India Post Speed'] as const;

function toLocalDatetimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function WeatherGlyph({ condition, className = 'size-5' }: { condition: string; className?: string }) {
  const c = condition.toLowerCase();
  if (c.includes('thunder')) return <CloudLightning className={`${className} text-amber-500`} />;
  if (c.includes('rain') || c.includes('shower')) return <CloudRain className={`${className} text-blue-500`} />;
  if (c.includes('drizzle')) return <CloudDrizzle className={`${className} text-sky-500`} />;
  if (c.includes('fog')) return <CloudFog className={`${className} text-slate-400`} />;
  if (c.includes('cloud')) return <Cloud className={`${className} text-slate-400`} />;
  return <Sun className={`${className} text-amber-500`} />;
}

function deriveSeasonalPharmaCue(weather: AreaPulseData['weather'], areaLabel: string): string {
  const temp = weather?.temperature;
  const cond = (weather?.condition || '').toLowerCase();
  const humidity = weather?.humidity ?? 0;
  const rainLikely =
    /rain|drizzle|shower|thunder/.test(cond) ||
    (weather?.forecast5d || []).some((d) => d.precipProb >= 45);

  if (rainLikely) {
    return `Monsoon / Wet Spell in ${areaLabel}: Antibiotics, Gastro & Antifungal demand surge — pitch MADRO-CEF, PANMAD-DSR & DERMAMAD.`;
  }
  if (/fog|mist/.test(cond) || (typeof temp === 'number' && temp <= 19)) {
    return `Cold / Foggy conditions (${temp ?? '--'}°C) in ${areaLabel}: Respiratory, Anti-Allergic & Ortho pain demand surge — pitch PEDIAMAD & ORTHOMAD.`;
  }
  if (typeof temp === 'number' && temp >= 34) {
    return `High Heat (${temp}°C) in ${areaLabel}: GI, PPI & Electrolyte demand surge — lead with PANMAD-DSR & VITAMAD-GOLD.`;
  }
  if (humidity >= 70) {
    return `High Humidity (${humidity}%) in ${areaLabel}: Dermatology & Anti-Infective velocity rising — highlight DERMAMAD CREAM (10+2).`;
  }
  return `Steady seasonal demand in ${areaLabel}: Lead with high-margin Cardio-Diabetic (CARDIOMAD-AM, GLUCOMAD-M1) & Gastro core.`;
}

function getReadinessTone(score: number): {
  ring: string;
  text: string;
  bg: string;
  label: string;
} {
  if (score >= 80) {
    return {
      ring: 'stroke-emerald-500',
      text: 'text-emerald-700 dark:text-emerald-300',
      bg: 'bg-emerald-500/15',
      label: 'Hot Ready',
    };
  }
  if (score >= 60) {
    return {
      ring: 'stroke-blue-500',
      text: 'text-blue-700 dark:text-blue-300',
      bg: 'bg-blue-500/15',
      label: 'Warming',
    };
  }
  return {
    ring: 'stroke-amber-500',
    text: 'text-amber-700 dark:text-amber-300',
    bg: 'bg-amber-500/15',
    label: 'Nurture',
  };
}

export const AcquisitionCallModePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userDisplayName, user, enterpriseRole, selectWorkspace } = useAuth();
  const {
    leads,
    leadActivities,
    sampleDispatches,
    pitchCatalogProducts,
    companyPitchAssets,
    sequences,
    collateralShareEvents,
    getDistrictAvailability,
    addDemandedMolecule,
    removeDemandedMolecule,
    updateLeadDemandNotes,
    logLeadCall,
    logLeadWhatsApp,
    reserveLeadMonopoly,
    releaseLeadMonopoly,
    dispatchSampleKit,
    advanceLeadSequenceStep,
    toggleLeadDndOptOut,
  } = useLeads();
  const { addToast } = useToast();

  const execName = userDisplayName || user?.email?.split('@')[0] || 'Sneha M.';
  const isSuperAdmin = enterpriseRole === 'super_admin';

  // Queue state
  const [queueFilter, setQueueFilter] = useState<QueueFilterId>('priority_sla');
  const [cursor, setCursor] = useState(0);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [pinnedLeadId, setPinnedLeadId] = useState<string | null>(() => searchParams.get('leadId'));

  // Demand & Pitch Tray state
  const [newMoleculeInput, setNewMoleculeInput] = useState('');
  const [editingDemandNotes, setEditingDemandNotes] = useState(false);
  const [demandNotesDraft, setDemandNotesDraft] = useState('');
  const [catalogMode, setCatalogMode] = useState<'matched' | 'all'>('matched');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedSkuIds, setSelectedSkuIds] = useState<string[]>([]);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [customPitchBody, setCustomPitchBody] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [copiedPitch, setCopiedPitch] = useState(false);

  // Modals / Drawers
  const [usesModalBrand, setUsesModalBrand] = useState<{ brand: string; uses: string[] } | null>(null);
  const [dossierLeadId, setDossierLeadId] = useState<string | null>(null);
  const [convertLead, setConvertLead] = useState<Lead | null>(null);
  const [sampleModalOpen, setSampleModalOpen] = useState(false);
  const [marginModalOpen, setMarginModalOpen] = useState(false);
  const [collateralDrawerOpen, setCollateralDrawerOpen] = useState(false);
  const [kitType, setKitType] = useState<LeadKitType>('Visual Aid + Product Samples');
  const [courierPartner, setCourierPartner] = useState<string>('Blue Dart');
  const [awbNumber, setAwbNumber] = useState('');
  const [isDispatchingKit, setIsDispatchingKit] = useState(false);

  // Call Outcome Logger state
  const [disposition, setDisposition] = useState<string>(DIALER_DISPOSITIONS[0]);
  const [nextStage, setNextStage] = useState<LeadStage | ''>('');
  const [nextFollowup, setNextFollowup] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [isLoggingCall, setIsLoggingCall] = useState(false);
  const [isTogglingHold, setIsTogglingHold] = useState(false);
  const [isTogglingDnd, setIsTogglingDnd] = useState(false);
  const [callDurationSecs, setCallDurationSecs] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);

  // Voice-to-Text Dictation state
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  // Weather & News state
  const [areaPulse, setAreaPulse] = useState<AreaPulseData | null>(null);
  const [pulseLoading, setPulseLoading] = useState(false);
  const [pulseRefreshTick, setPulseRefreshTick] = useState(0);

  // Sync URL ?leadId=...
  useEffect(() => {
    const paramId = searchParams.get('leadId');
    if (paramId) {
      setPinnedLeadId(paramId);
      setQueueFilter('all_my_leads');
    }
  }, [searchParams]);

  const activeLeads = useMemo(
    () => leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost'),
    [leads],
  );

  const deliveredLeadIds = useMemo(
    () =>
      new Set(
        sampleDispatches
          .filter((d) => d.deliveryStatus === ('Delivered' as LeadDeliveryStatus))
          .map((d) => d.leadId),
      ),
    [sampleDispatches],
  );

  const myLeadsPool = useMemo(() => {
    if (isSuperAdmin || enterpriseRole === 'sales_manager') return activeLeads;
    const exactMine = activeLeads.filter(
      (l) => l.assignedTo.toLowerCase() === execName.toLowerCase(),
    );
    return exactMine.length > 0 ? exactMine : activeLeads;
  }, [activeLeads, isSuperAdmin, enterpriseRole, execName]);

  const queues = useMemo(() => {
    const priority_sla = activeLeads
      .filter((l) => {
        const sla = getSlaStatus(l);
        return l.stage === 'New' || sla.isSlaBreached;
      })
      .sort((a, b) => (b.readinessScore || 0) - (a.readinessScore || 0));

    const due_today = activeLeads.filter((l) => getSlaStatus(l).isDueToday);

    const monopoly_expiring = activeLeads.filter((l) => {
      const hold = getMonopolyHoldStatus(l);
      return hold.isActiveHold && (hold.hoursRemaining ?? 99) <= 24;
    });

    const sample_delivered = activeLeads.filter((l) => deliveredLeadIds.has(l.id));

    return {
      priority_sla,
      due_today,
      monopoly_expiring,
      sample_delivered,
      all_my_leads: myLeadsPool,
    };
  }, [activeLeads, deliveredLeadIds, myLeadsPool]);

  const activeQueue = queues[queueFilter];
  const safeIndex = useMemo(() => {
    if (pinnedLeadId) {
      const idx = activeQueue.findIndex((l) => l.id === pinnedLeadId);
      if (idx >= 0) return idx;
    }
    return activeQueue.length > 0 ? Math.min(cursor, activeQueue.length - 1) : 0;
  }, [activeQueue, cursor, pinnedLeadId]);

  const currentLead = activeQueue[safeIndex] || null;

  // Reset per-lead drafts when currentLead changes
  useEffect(() => {
    if (!currentLead) return;
    setDemandNotesDraft(currentLead.demandNotes || '');
    setEditingDemandNotes(false);
    setCustomPitchBody(null);
    setSelectedSkuIds([]);
    setCallDurationSecs(0);
    setIsTimerRunning(false);
    setSelectedAssetIds(
      companyPitchAssets
        .filter((a) => a.isActive && a.assetType === 'USP')
        .slice(0, 2)
        .map((a) => a.id),
    );
  }, [currentLead?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live 1-second Call Stopwatch tick
  useEffect(() => {
    if (!isTimerRunning) return;
    const id = window.setInterval(() => {
      setCallDurationSecs((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isTimerRunning]);

  // Fetch live Open-Meteo Weather & Regional News for currentLead
  useEffect(() => {
    if (!currentLead) {
      setAreaPulse(null);
      return;
    }
    let cancelled = false;
    setPulseLoading(true);
    locationService
      .getAreaPulse(currentLead.cityTown || '', currentLead.district, currentLead.state, {
        forceRefresh: pulseRefreshTick > 0,
      })
      .then((data) => {
        if (!cancelled) setAreaPulse(data);
      })
      .catch(() => {
        if (!cancelled) setAreaPulse(null);
      })
      .finally(() => {
        if (!cancelled) setPulseLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentLead?.id, currentLead?.district, currentLead?.state, currentLead?.cityTown, pulseRefreshTick]);

  const activeUsps = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.isActive && a.assetType === 'USP')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets],
  );

  const activeOffers = useMemo(
    () =>
      companyPitchAssets
        .filter((a) => a.isActive && a.assetType === 'FRANCHISE_OFFER')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [companyPitchAssets],
  );

  const matchedCatalog = useMemo(() => {
    const scored = matchProductsToProspectDemand(currentLead, pitchCatalogProducts);
    const q = catalogSearch.trim().toLowerCase();
    return scored.filter((item) => {
      if (catalogMode === 'matched' && item.matchScore === 0) return false;
      if (q) {
        const hay = `${item.product.brandName} ${item.product.composition} ${item.product.segment} ${item.product.packing}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [currentLead, pitchCatalogProducts, catalogMode, catalogSearch]);

  const topSchemeProducts = useMemo(
    () =>
      pitchCatalogProducts
        .filter((p) => p.isNewLaunch || p.isSlowMovingOffer || /(10\+2|5\+1|20\+3)/.test(p.schemeLabel))
        .slice(0, 4),
    [pitchCatalogProducts],
  );

  const selectedSkus = useMemo(
    () => pitchCatalogProducts.filter((p) => selectedSkuIds.includes(p.id)),
    [pitchCatalogProducts, selectedSkuIds],
  );

  const selectedAssets = useMemo(
    () => companyPitchAssets.filter((a) => selectedAssetIds.includes(a.id)),
    [companyPitchAssets, selectedAssetIds],
  );

  const compiledPitchText = useMemo(() => {
    if (customPitchBody !== null) return customPitchBody;
    if (!currentLead) return '';
    return buildWhatsAppPitchMessage({
      lead: currentLead,
      execName,
      selectedSkus,
      selectedAssets,
    });
  }, [customPitchBody, currentLead, execName, selectedSkus, selectedAssets]);

  const currentActivities = useMemo(
    () => (currentLead ? leadActivities.filter((a) => a.leadId === currentLead.id).slice(0, 8) : []),
    [leadActivities, currentLead],
  );

  const currentSequence = useMemo(
    () =>
      currentLead?.sequenceId ? sequences.find((s) => s.id === currentLead.sequenceId) || null : null,
    [currentLead?.sequenceId, sequences],
  );

  const toggleSkuInPitch = (sku: PitchCatalogProduct) => {
    setCustomPitchBody(null);
    setSelectedSkuIds((prev) =>
      prev.includes(sku.id) ? prev.filter((id) => id !== sku.id) : [...prev, sku.id],
    );
  };

  const toggleAssetInPitch = (asset: CompanyPitchAsset) => {
    setCustomPitchBody(null);
    setSelectedAssetIds((prev) =>
      prev.includes(asset.id) ? prev.filter((id) => id !== asset.id) : [...prev, asset.id],
    );
  };

  const stepLead = (delta: number) => {
    if (activeQueue.length <= 1) return;
    setPinnedLeadId(null);
    if (searchParams.has('leadId')) {
      searchParams.delete('leadId');
      setSearchParams(searchParams, { replace: true });
    }
    setCursor((safeIndex + delta + activeQueue.length) % activeQueue.length);
  };

  const handleCopyPhone = async () => {
    if (!currentLead) return;
    try {
      await navigator.clipboard.writeText(`+91${currentLead.phoneNormalized}`);
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1500);
      addToast('Phone number copied.', 'success');
    } catch {
      addToast('Copy failed.', 'error');
    }
  };

  const handleCopyPitch = async () => {
    if (!compiledPitchText) return;
    try {
      await navigator.clipboard.writeText(compiledPitchText);
      setCopiedPitch(true);
      setTimeout(() => setCopiedPitch(false), 1500);
      addToast('WhatsApp pitch copied to clipboard.', 'success');
    } catch {
      addToast('Copy failed.', 'error');
    }
  };

  const appendSnippetToPitch = (snippet: string, label = 'Snippet') => {
    const clean = snippet.trim();
    if (!clean) return;
    setCustomPitchBody((prev) => {
      const base = (prev !== null ? prev : compiledPitchText).trim();
      return base ? `${base}\n\n${clean}` : clean;
    });
    addToast(`${label} added to WhatsApp Pitch Tray.`, 'success');
  };

  const toggleVoiceDictation = () => {
    if (!speechSupported) {
      addToast('Voice dictation is not supported in this browser. Type notes directly.', 'info');
      return;
    }
    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      setIsListening(false);
      return;
    }
    try {
      const SpeechCtor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const rec = new SpeechCtor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.continuous = true;
      rec.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (event.results[i]?.isFinal) {
            transcript += `${event.results[i][0]?.transcript || ''} `;
          }
        }
        const cleaned = transcript.trim();
        if (cleaned) {
          setCallNotes((prev) => (prev.trim() ? `${prev.trim()} ${cleaned}` : cleaned));
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        addToast('Microphone dictation stopped or permission denied.', 'error');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      addToast('Unable to start browser voice recognition.', 'error');
    }
  };

  const handleToggleDnd = async () => {
    if (!currentLead || isTogglingDnd) return;
    setIsTogglingDnd(true);
    try {
      const nextDnd = !currentLead.doNotDisturb;
      await toggleLeadDndOptOut(
        currentLead.id,
        nextDnd,
        nextDnd ? 'Marked Opt-Out / DND during call' : null,
      );
      addToast(
        nextDnd
          ? `${currentLead.firmName} marked Do Not Disturb. WhatsApp marketing locked.`
          : `WhatsApp opt-in restored for ${currentLead.firmName}.`,
        nextDnd ? 'info' : 'success',
      );
    } catch (err: any) {
      addToast(err?.message || 'Unable to update DPDP consent status', 'error');
    } finally {
      setIsTogglingDnd(false);
    }
  };

  const handleSendWhatsAppPitch = async () => {
    if (!currentLead) return;
    if (currentLead.doNotDisturb || !currentLead.whatsappOptIn) {
      addToast(
        'WhatsApp outreach blocked: prospect opted out / Do Not Disturb under DPDP policy.',
        'error',
      );
      return;
    }
    const url = buildWhatsAppUrl(
      currentLead.whatsappNumber || currentLead.phoneNormalized,
      compiledPitchText,
    );
    if (!url) {
      addToast('Valid WhatsApp mobile number required.', 'error');
      return;
    }
    await logLeadWhatsApp({
      leadId: currentLead.id,
      templateName: `Call Mode Pitch (${selectedSkus.length} SKUs, ${selectedAssets.length} USPs/Offers)`,
      renderedBody: compiledPitchText,
      activityType: selectedSkus.length > 0 ? 'Price List Shared' : 'WhatsApp Pitch',
      outcome:
        selectedSkus.length > 0
          ? `Shared ${selectedSkus.length} SKU Rate Card + USPs`
          : 'Shared Madrosc USPs & Offers',
    });
    window.open(url, '_blank', 'noopener,noreferrer');
    addToast(`WhatsApp pitch sent to ${currentLead.firmName} & logged.`, 'success');
  };

  const handleToggleMonopolyHold = async () => {
    if (!currentLead || isTogglingHold) return;
    setIsTogglingHold(true);
    try {
      if (currentLead.stage === 'Monopoly Reserved') {
        await releaseLeadMonopoly(currentLead.id);
        addToast(`Released 72h Monopoly hold on ${currentLead.district}.`, 'info');
      } else {
        await reserveLeadMonopoly(currentLead.id, 72);
        addToast(`Locked 72h Monopoly soft-hold for ${currentLead.district}!`, 'success');
      }
    } catch (err: any) {
      addToast(err?.message || 'Unable to update Monopoly hold', 'error');
    } finally {
      setIsTogglingHold(false);
    }
  };

  const handleAddMolecule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentLead || !newMoleculeInput.trim()) return;
    await addDemandedMolecule(currentLead.id, newMoleculeInput.trim());
    setNewMoleculeInput('');
    addToast('Demanded molecule added & catalog re-matched.', 'success');
  };

  const handleSaveDemandNotes = async () => {
    if (!currentLead) return;
    await updateLeadDemandNotes(currentLead.id, demandNotesDraft);
    setEditingDemandNotes(false);
    addToast('Demand notes saved.', 'success');
  };

  const setQuickFollowupPreset = (mode: '2h' | 'tomorrow' | '3d') => {
    const d = new Date();
    if (mode === '2h') d.setHours(d.getHours() + 2);
    else if (mode === 'tomorrow') {
      d.setDate(d.getDate() + 1);
      d.setHours(11, 0, 0, 0);
    } else {
      d.setDate(d.getDate() + 3);
      d.setHours(11, 0, 0, 0);
    }
    setNextFollowup(toLocalDatetimeInputValue(d));
  };

  const handleLogCall = async (advanceAfter: boolean) => {
    if (!currentLead || isLoggingCall) return;
    if (nextStage === 'Converted') {
      setConvertLead(currentLead);
      return;
    }
    setIsLoggingCall(true);
    try {
      const connected = isConnectedDisposition(disposition);
      await logLeadCall({
        leadId: currentLead.id,
        outcome: disposition,
        notes: callNotes.trim() || `${disposition} logged in Acquisition Call Mode.`,
        nextFollowupAt: nextFollowup ? new Date(nextFollowup).toISOString() : undefined,
        nextStage: nextStage || undefined,
        durationSeconds: callDurationSecs,
        isConnected: connected,
      });
      setCallNotes('');
      setNextFollowup('');
      setNextStage('');
      setCallDurationSecs(0);
      setIsTimerRunning(false);
      addToast(`Call logged for ${currentLead.firmName} (${formatDurationMmSs(callDurationSecs)})`, 'success');
      if (advanceAfter && autoAdvance && activeQueue.length > 1) {
        stepLead(1);
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to log call', 'error');
    } finally {
      setIsLoggingCall(false);
    }
  };

  const handleDispatchSample = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentLead || isDispatchingKit) return;
    setIsDispatchingKit(true);
    try {
      await dispatchSampleKit({
        leadId: currentLead.id,
        kitType,
        courierPartner,
        awbNumber: awbNumber.trim() || undefined,
      });
      setAwbNumber('');
      setSampleModalOpen(false);
      addToast(`Sample Kit dispatched to ${currentLead.firmName} via ${courierPartner}.`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Sample dispatch failed', 'error');
    } finally {
      setIsDispatchingKit(false);
    }
  };

  const QUEUE_TABS: { id: QueueFilterId; label: string; count: number }[] = [
    { id: 'priority_sla', label: 'Priority SLA & Breached', count: queues.priority_sla.length },
    { id: 'due_today', label: 'Follow-Ups Due Today', count: queues.due_today.length },
    { id: 'monopoly_expiring', label: 'Monopoly Expiring <24h', count: queues.monopoly_expiring.length },
    { id: 'sample_delivered', label: 'Sample Delivered', count: queues.sample_delivered.length },
    { id: 'all_my_leads', label: 'All My Leads', count: queues.all_my_leads.length },
  ];

  const availability = currentLead
    ? getDistrictAvailability(currentLead.state, currentLead.district)
    : null;
  const sla = currentLead ? getSlaStatus(currentLead) : null;
  const hold = currentLead ? getMonopolyHoldStatus(currentLead) : null;
  const readiness = currentLead ? getReadinessTone(currentLead.readinessScore) : null;
  const areaLabel = currentLead
    ? [currentLead.cityTown, currentLead.district, currentLead.state].filter(Boolean).join(', ')
    : '';
  const seasonalCue = currentLead
    ? deriveSeasonalPharmaCue(areaPulse?.weather ?? null, currentLead.district)
    : '';
  const leadCollateralAlerts = useMemo(
    () =>
      currentLead
        ? collateralShareEvents.filter((ev) => ev.leadId === currentLead.id && ev.openCount > 0)
        : [],
    [collateralShareEvents, currentLead],
  );
  const whatsappBlocked = Boolean(
    currentLead && (currentLead.doNotDisturb || !currentLead.whatsappOptIn),
  );

  return (
    <div className="space-y-4">
      {/* 1. TOP QUEUE NAVIGATION BAR */}
      <div className="card-base p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {QUEUE_TABS.map((tab) => {
            const active = queueFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPinnedLeadId(null);
                  setQueueFilter(tab.id);
                  setCursor(0);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-background text-foreground'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
            />
            Auto-Advance on Log
          </label>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={activeQueue.length <= 1}
              onClick={() => stepLead(-1)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="size-3.5" /> Prev
            </button>
            <span className="px-2 text-xs font-semibold text-muted-foreground tabular-nums">
              {activeQueue.length > 0 ? `Lead ${safeIndex + 1} of ${activeQueue.length}` : '0 Leads'}
            </span>
            <button
              type="button"
              disabled={activeQueue.length <= 1}
              onClick={() => stepLead(1)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
            >
              Next <ChevronRight className="size-3.5" />
            </button>
          </div>

          {currentLead && (
            <>
              <button
                type="button"
                onClick={() => setMarginModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:opacity-90 cursor-pointer"
              >
                <Calculator className="size-3.5" />
                Margin &amp; ROI
              </button>
              <button
                type="button"
                onClick={() => setCollateralDrawerOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-50/75 dark:bg-sky-950/35 px-2.5 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:opacity-90 cursor-pointer"
              >
                <FolderKanban className="size-3.5" />
                Collaterals
              </button>
              <button
                type="button"
                onClick={() => setDossierLeadId(currentLead.id)}
                className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                Open 360° Dossier
              </button>
              <button
                type="button"
                onClick={() => setConvertLead(currentLead)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <ShieldCheck className="size-3.5" />
                Convert &amp; Onboard
              </button>
            </>
          )}
        </div>
      </div>

      {!currentLead ? (
        <div className="card-base p-12 text-center space-y-3">
          <Sparkles className="mx-auto size-9 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-bold text-foreground">Queue Clear for This Filter!</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            No prospects match this queue right now. Switch to All My Leads to continue outbound calling.
          </p>
          <button
            type="button"
            onClick={() => setQueueFilter('all_my_leads')}
            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
          >
            Load All My Leads ({queues.all_my_leads.length})
          </button>
        </div>
      ) : (
        <>
          {/* 2. STICKY PROSPECT IDENTITY, TERRITORY & LOCAL AREA INTELLIGENCE HEADER */}
          <div className="card-base p-4 lg:p-5">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
              {/* Left: Prospect Identity & Readiness */}
              <div className="xl:col-span-7 flex flex-col justify-between gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                        {currentLead.leadCode}
                      </span>
                      <span className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-semibold text-foreground">
                        {currentLead.stage}
                      </span>
                      <TerritoryStatusPill availability={availability} />
                      {sla && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            sla.tone === 'rose'
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : sla.tone === 'amber'
                              ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {sla.label}
                        </span>
                      )}
                    </div>

                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                      {currentLead.firmName}
                    </h1>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{currentLead.contactPerson}</span>
                      <a
                        href={`tel:+91${currentLead.phoneNormalized}`}
                        onClick={() => setIsTimerRunning(true)}
                        title="Dial & Auto-Start Call Stopwatch"
                        className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-info-soft px-2 py-0.5 font-mono font-bold text-primary hover:opacity-90"
                      >
                        <PhoneCall className="size-3" />
                        +91 {currentLead.phoneNormalized}
                      </a>
                      <button
                        type="button"
                        onClick={handleCopyPhone}
                        className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] text-foreground hover:bg-muted cursor-pointer"
                      >
                        {copiedPhone ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                        {copiedPhone ? 'Copied' : 'Copy'}
                      </button>
                      <span>· {currentLead.businessProfile}</span>
                      <span>· {areaLabel}</span>
                    </div>
                  </div>

                  {/* Buyer Readiness Score Gauge (0-100) */}
                  {readiness && (
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/35 px-3 py-2 shrink-0">
                      <div className="relative size-12 flex items-center justify-center">
                        <svg className="size-12 -rotate-90" viewBox="0 0 36 36">
                          <circle
                            cx="18"
                            cy="18"
                            r="15"
                            fill="none"
                            className="stroke-muted"
                            strokeWidth="3.2"
                          />
                          <circle
                            cx="18"
                            cy="18"
                            r="15"
                            fill="none"
                            className={readiness.ring}
                            strokeWidth="3.2"
                            strokeDasharray={`${(currentLead.readinessScore / 100) * 94.2} 94.2`}
                            strokeLinecap="round"
                          />
                        </svg>
                        <span className="absolute text-xs font-bold tabular-nums text-foreground">
                          {currentLead.readinessScore}
                        </span>
                      </div>
                      <div className="text-xs">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          Buyer Readiness
                        </p>
                        <p className={`font-bold ${readiness.text}`}>{readiness.label}</p>
                        <p className="text-[10px] text-muted-foreground tabular-nums">
                          {currentLead.callsConnected}/{currentLead.callAttempts} connected
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Bottom Identity Strip: License, DPDP Consent, Collateral Alert & 1-Click 72h Monopoly Hold */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold ${
                        currentLead.licenseReadiness === 'Verified 20B/21B + GST'
                          ? 'border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                          : 'border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <ShieldCheck className="size-3.5" />
                      {currentLead.licenseReadiness}
                    </span>
                    <span className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-medium text-foreground">
                      Est. 1st Order:{' '}
                      <strong className="font-mono">{formatINR(currentLead.expectedFirstOrderValue)}</strong>
                    </span>
                    <span
                      title={`Consent captured via ${currentLead.consentSource} on ${new Date(currentLead.consentCapturedAt).toLocaleDateString('en-IN')}`}
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold ${
                        whatsappBlocked
                          ? 'border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300'
                          : 'border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {whatsappBlocked ? (
                        <ShieldAlert className="size-3.5" />
                      ) : (
                        <ShieldCheck className="size-3.5" />
                      )}
                      {whatsappBlocked
                        ? 'Opt-Out / DND'
                        : `DPDP Opt-In · ${currentLead.consentSource}`}
                    </span>
                    <button
                      type="button"
                      disabled={isTogglingDnd}
                      onClick={handleToggleDnd}
                      className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                    >
                      {whatsappBlocked ? 'Restore Opt-In' : 'Mark Opt-Out / DND'}
                    </button>
                    {leadCollateralAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCollateralDrawerOpen(true)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-50/75 dark:bg-sky-950/35 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
                      >
                        <Sparkles className="size-3" />
                        Collateral Viewed (
                        {leadCollateralAlerts.reduce((sum, ev) => sum + ev.openCount, 0)}x) — Call Now
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isTogglingHold}
                    onClick={handleToggleMonopolyHold}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      hold?.isActiveHold
                        ? 'border-amber-500/45 bg-amber-50/75 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200 hover:opacity-90'
                        : 'border-primary/40 bg-info-soft text-primary hover:opacity-90'
                    }`}
                  >
                    <Clock className="size-3.5" />
                    {hold?.isActiveHold
                      ? `72h Monopoly Active (${hold.label}) · Release`
                      : '1-Click 72h Monopoly Soft-Lock'}
                  </button>
                </div>
              </div>

              {/* Right: Local Area Weather (Open-Meteo) & Regional News Card */}
              <div className="xl:col-span-5 rounded-xl border border-border bg-muted/30 p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {areaPulse?.weather ? (
                      <div className="flex items-center gap-2">
                        <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-card">
                          <WeatherGlyph condition={areaPulse.weather.condition} className="size-5" />
                        </div>
                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-lg font-bold tabular-nums text-foreground">
                              {areaPulse.weather.temperature}°C
                            </span>
                            <span className="text-xs font-semibold text-foreground/85">
                              {areaPulse.weather.condition}
                            </span>
                          </div>
                          <p className="text-[10px] text-muted-foreground flex items-center gap-1.5">
                            <span>{areaPulse.weather.resolvedPlace || currentLead.district}</span>
                            {typeof areaPulse.weather.humidity === 'number' && (
                              <span className="inline-flex items-center gap-0.5">
                                · <Droplets className="size-2.5 text-sky-500" />
                                {areaPulse.weather.humidity}%
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-muted-foreground">
                        {pulseLoading
                          ? `Fetching Open-Meteo weather for ${currentLead.district}...`
                          : `Weather pulse (${currentLead.district}, ${currentLead.state})`}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPulseRefreshTick((t) => t + 1)}
                    disabled={pulseLoading}
                    title="Refresh live Open-Meteo & regional news"
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <RefreshCw className={`size-3 ${pulseLoading ? 'animate-spin' : ''}`} />
                    Pulse
                  </button>
                </div>

                {/* Seasonal Pharma Demand Cue */}
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200 flex items-start gap-1.5 leading-snug">
                  <Sparkles className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                  <span>{seasonalCue}</span>
                </div>

                {/* Verified Regional News / Clean Fallback */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      {areaPulse?.news?.length ? (
                        <Newspaper className="size-3 text-primary" />
                      ) : (
                        <Activity className="size-3 text-primary" />
                      )}
                      {areaPulse?.news?.length
                        ? `${currentLead.state} Healthcare Headlines`
                        : 'Regional Feed Status'}
                    </span>
                    <span>{areaPulse?.newsScopeLabel || 'Live Feed'}</span>
                  </div>

                  {areaPulse?.news && areaPulse.news.length > 0 ? (
                    <ul className="space-y-1">
                      {areaPulse.news.slice(0, 2).map((item) => (
                        <li
                          key={item.id}
                          className="rounded-md border border-border bg-card/85 px-2.5 py-1 text-[11px]"
                        >
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-start justify-between gap-1.5 font-medium text-foreground hover:text-primary"
                          >
                            <span className="line-clamp-1">{item.title}</span>
                            <ExternalLink className="size-3 shrink-0 mt-0.5 text-muted-foreground" />
                          </a>
                          <span className="text-[10px] text-muted-foreground">
                            {item.source} · {item.time}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="rounded-md border border-border bg-card/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                      {pulseLoading
                        ? 'Checking verified regional healthcare news feed...'
                        : `No verified live RSS headlines returned for ${currentLead.state} right now — using Open-Meteo seasonal demand cues above.`}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 3. 3-COLUMN HIGH-DENSITY INSIDE-SALES COCKPIT BODY */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* COLUMN 1 (3 cols): Demanding Requirements, Admin USPs & Cadence */}
            <div className="lg:col-span-3 space-y-4">
              {/* Top Demanding Requirements Card */}
              <section className="card-base p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <Sparkles className="size-3.5 text-primary" />
                    Demanding Requirements
                  </h2>
                  <span className="rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                    {currentLead.demandedMolecules.length} Salts
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {currentLead.demandedMolecules.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      No molecules captured yet. Add below during discovery.
                    </p>
                  ) : (
                    currentLead.demandedMolecules.map((mol) => (
                      <span
                        key={mol}
                        className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-info-soft px-2.5 py-0.5 text-[11px] font-semibold text-primary"
                      >
                        <span>{mol}</span>
                        <button
                          type="button"
                          onClick={() => void removeDemandedMolecule(currentLead.id, mol)}
                          title="Remove molecule"
                          className="rounded-full hover:bg-primary/20 p-0.5 cursor-pointer"
                        >
                          <X className="size-2.5" />
                        </button>
                      </span>
                    ))
                  )}
                </div>

                <form onSubmit={handleAddMolecule} className="flex gap-1.5">
                  <input
                    type="text"
                    value={newMoleculeInput}
                    onChange={(e) => setNewMoleculeInput(e.target.value)}
                    placeholder="+ Add Demanded Molecule..."
                    className="min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </form>

                <div className="border-t border-border pt-2.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Demand Notes
                    </span>
                    {!editingDemandNotes ? (
                      <button
                        type="button"
                        onClick={() => setEditingDemandNotes(true)}
                        className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSaveDemandNotes()}
                        className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Save
                      </button>
                    )}
                  </div>
                  {editingDemandNotes ? (
                    <textarea
                      rows={2}
                      value={demandNotesDraft}
                      onChange={(e) => setDemandNotesDraft(e.target.value)}
                      className="w-full rounded-lg border border-input bg-background p-2 text-xs text-foreground"
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {currentLead.demandNotes || 'No demand notes logged yet.'}
                    </p>
                  )}
                </div>
              </section>

              {/* Why Madrosc Pharma (Admin USPs) Card */}
              <section className="card-base p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <Award className="size-3.5 text-indigo-500" />
                    Why Madrosc Pharma
                  </h2>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        selectWorkspace('partner_crm');
                        navigate('/admin?tab=usps');
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      <Settings2 className="size-3" />
                      Edit USPs
                    </button>
                  )}
                </div>

                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1 custom-scrollbar">
                  {activeUsps.map((usp) => {
                    const added = selectedAssetIds.includes(usp.id);
                    return (
                      <div
                        key={usp.id}
                        className={`rounded-lg border p-2.5 transition-colors ${
                          added
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : 'border-border bg-muted/25'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            {usp.badgeTag && (
                              <span className="inline-block rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                                {usp.badgeTag}
                              </span>
                            )}
                            <p className="text-xs font-bold text-foreground leading-snug">{usp.title}</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
                              {usp.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleAssetInPitch(usp)}
                            className={`shrink-0 rounded-md border px-2 py-1 text-[10px] font-bold cursor-pointer ${
                              added
                                ? 'border-emerald-500 bg-emerald-600 text-white'
                                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                            }`}
                          >
                            {added ? 'Added ✓' : '+ Pitch'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Active Sequence & Recent Touchpoints */}
              <section className="card-base p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <Layers className="size-3.5 text-primary" />
                    Cadence &amp; History
                  </h2>
                  {currentSequence && (
                    <span className="rounded-full bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                      Step {currentLead.sequenceStep || 1}/{currentSequence.steps.length}
                    </span>
                  )}
                </div>

                {currentSequence ? (
                  <div className="rounded-lg border border-purple-500/30 bg-purple-500/10 p-2.5 text-xs space-y-1.5">
                    <p className="font-bold text-foreground">{currentSequence.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Next: {currentLead.nextBestAction || currentSequence.steps[0]?.title}
                    </p>
                    <button
                      type="button"
                      onClick={() => void advanceLeadSequenceStep(currentLead.id)}
                      className="rounded border border-purple-500/40 bg-card px-2 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300 hover:bg-muted cursor-pointer"
                    >
                      Advance Sequence Step →
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Next Best Action: {currentLead.nextBestAction || 'Complete discovery call & share PTR sheet'}
                  </p>
                )}

                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                  {currentActivities.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No touchpoints logged yet.</p>
                  ) : (
                    currentActivities.map((act) => (
                      <div
                        key={act.id}
                        className="rounded-lg border border-border bg-muted/25 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-foreground">
                            {act.activityType}
                            {act.outcome ? ` · ${act.outcome}` : ''}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {new Date(act.createdAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                            })}
                          </span>
                        </div>
                        {act.notes && <p className="text-muted-foreground line-clamp-2">{act.notes}</p>}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>

            {/* COLUMN 2 (5 cols): Matched Segment Products, Active Schemes & WhatsApp Pitch Builder */}
            <div className="lg:col-span-5 space-y-4">
              {/* Auto-Matched Segment & Demanded SKUs Table */}
              <section className="card-base overflow-hidden">
                <div className="border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Matched Segment &amp; Demanded SKUs
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Segments: {currentLead.interestedSegments.join(', ') || 'General'} · Cost-masked live PTR/PTS
                    </p>
                  </div>

                  <div className="flex rounded-lg border border-border bg-muted/60 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setCatalogMode('matched')}
                      className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                        catalogMode === 'matched'
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Matched Demand
                    </button>
                    <button
                      type="button"
                      onClick={() => setCatalogMode('all')}
                      className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                        catalogMode === 'all'
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Full Catalog ({pitchCatalogProducts.length})
                    </button>
                  </div>
                </div>

                <div className="border-b border-border px-4 py-2 bg-muted/20">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="search"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Filter SKUs by brand, salt/composition, packing..."
                      className="w-full rounded-lg border border-input bg-background py-1.5 pl-8 pr-3 text-xs text-foreground"
                    />
                  </div>
                </div>

                <div className="max-h-[290px] overflow-y-auto overflow-x-auto custom-scrollbar">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-border bg-muted/85 backdrop-blur text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Brand &amp; Salt</th>
                        <th className="px-2 py-2 text-right">MRP</th>
                        <th className="px-2 py-2 text-right">PTR</th>
                        <th className="px-2 py-2 text-right">PTS</th>
                        <th className="px-2 py-2">Scheme</th>
                        <th className="px-3 py-2 text-right">Pitch</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {matchedCatalog.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-xs text-muted-foreground">
                            No SKUs matched current demand filter.{' '}
                            <button
                              type="button"
                              onClick={() => setCatalogMode('all')}
                              className="font-semibold text-primary underline cursor-pointer"
                            >
                              Show Full Catalog
                            </button>
                          </td>
                        </tr>
                      ) : (
                        matchedCatalog.map(({ product: p, matchReason }) => {
                          const inPitch = selectedSkuIds.includes(p.id);
                          return (
                            <tr
                              key={p.id}
                              className={inPitch ? 'bg-emerald-500/10' : 'hover:bg-muted/30'}
                            >
                              <td className="px-3 py-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-foreground">{p.brandName}</span>
                                  {matchReason === 'Matches Demanded Salt' && (
                                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                                      Salt Match
                                    </span>
                                  )}
                                  {matchReason === 'Matches Segment' && (
                                    <span className="rounded bg-info-soft px-1.5 py-0.5 text-[9px] font-bold text-primary">
                                      {p.segment}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setUsesModalBrand({
                                        brand: p.brandName,
                                        uses:
                                          p.clinicalUses.length > 0
                                            ? p.clinicalUses
                                            : [`Therapeutic ${p.segment} formulation (${p.composition})`],
                                      })
                                    }
                                    title="Medical Uses"
                                    className="text-muted-foreground hover:text-primary cursor-pointer"
                                  >
                                    <Info className="size-3" />
                                  </button>
                                </div>
                                <p className="text-[10px] text-muted-foreground line-clamp-1">
                                  {p.composition} · {p.packing}
                                </p>
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                                {formatINR(p.mrp)}
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono font-semibold text-primary tabular-nums">
                                {formatINR(p.ptr)}
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                {formatINR(p.pts)}
                              </td>
                              <td className="px-2 py-2.5">
                                <span className="rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200 whitespace-nowrap">
                                  {p.schemeLabel}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => toggleSkuInPitch(p)}
                                  className={`rounded-md border px-2 py-1 text-[10px] font-bold cursor-pointer whitespace-nowrap ${
                                    inPitch
                                      ? 'border-emerald-600 bg-emerald-600 text-white'
                                      : 'border-border bg-background text-foreground hover:bg-muted'
                                  }`}
                                >
                                  {inPitch ? 'Added ✓' : '+ Add'}
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Current Company Schemes & Introductory Offers Strip */}
              <section className="card-base p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <Gift className="size-3.5 text-amber-500" />
                    Active Franchise Offers &amp; Trade Schemes
                  </h2>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        selectWorkspace('partner_crm');
                        navigate('/admin?tab=usps');
                      }}
                      className="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                      Configure Offers
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeOffers.map((offer) => {
                    const added = selectedAssetIds.includes(offer.id);
                    return (
                      <div
                        key={offer.id}
                        className={`rounded-lg border p-2.5 flex flex-col justify-between gap-2 ${
                          added
                            ? 'border-emerald-500/50 bg-emerald-500/10'
                            : 'border-amber-500/35 bg-amber-500/10'
                        }`}
                      >
                        <div>
                          <span className="inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-900 dark:text-amber-200 mb-1">
                            {offer.badgeTag || 'Franchise Offer'}
                          </span>
                          <p className="text-[11px] font-bold text-foreground leading-snug">
                            {offer.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleAssetInPitch(offer)}
                          className={`self-start rounded-md border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                            added
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-amber-500/50 bg-card text-foreground hover:bg-muted'
                          }`}
                        >
                          {added ? 'Added to Pitch ✓' : '+ Add Offer to Pitch'}
                        </button>
                      </div>
                    );
                  })}

                  {topSchemeProducts.map((sp) => {
                    const added = selectedSkuIds.includes(sp.id);
                    return (
                      <div
                        key={`scheme-${sp.id}`}
                        className="rounded-lg border border-border bg-muted/30 p-2.5 flex flex-col justify-between gap-1.5"
                      >
                        <div>
                          <span className="inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300 mb-1">
                            SKU Scheme · {sp.schemeLabel}
                          </span>
                          <p className="text-[11px] font-bold text-foreground">
                            {sp.brandName} ({sp.segment})
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            PTR {formatINR(sp.ptr)} · PTS {formatINR(sp.pts)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSkuInPitch(sp)}
                          className={`self-start rounded-md border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                            added
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-border bg-card text-foreground hover:bg-muted'
                          }`}
                        >
                          {added ? 'In Pitch ✓' : '+ Add SKU Scheme'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Interactive WhatsApp Pitch & Rate Sheet Tray */}
              <section className="card-base p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <MessageSquare className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    WhatsApp Pitch &amp; Rate Sheet Tray
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMarginModalOpen(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:opacity-90 cursor-pointer"
                    >
                      <Calculator className="size-3" /> + Margin ROI
                    </button>
                    <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                      {selectedSkus.length} SKUs · {selectedAssets.length} USPs/Offers
                    </span>
                  </div>
                </div>

                {whatsappBlocked && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-50/75 dark:bg-rose-950/35 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                    <ShieldAlert className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    <span>
                      <strong>Prospect opted out</strong> — WhatsApp marketing blocked per DPDP &amp; Meta policy.
                    </span>
                  </div>
                )}

                <textarea
                  rows={6}
                  value={compiledPitchText}
                  onChange={(e) => setCustomPitchBody(e.target.value)}
                  className="w-full rounded-xl border border-input bg-background p-3 font-sans text-xs text-foreground leading-relaxed"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleCopyPitch}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    {copiedPitch ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                    {copiedPitch ? 'Copied Pitch' : 'Copy Pitch'}
                  </button>

                  <button
                    type="button"
                    disabled={whatsappBlocked}
                    onClick={() => void handleSendWhatsAppPitch()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Send className="size-3.5" />
                    Send on WhatsApp &amp; Log
                  </button>
                </div>
              </section>
            </div>

            {/* COLUMN 3 (4 cols): 1-Click Call Outcome, Sample Dispatch & Follow-Up Logger */}
            <div className="lg:col-span-4 space-y-4">
              <section className="card-base p-4 space-y-4">
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <Phone className="size-3.5 text-primary" />
                    Call Outcome &amp; Next Follow-Up
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSampleModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-info-soft px-2.5 py-1 text-[11px] font-semibold text-primary hover:opacity-90 cursor-pointer"
                  >
                    <Package className="size-3" />
                    Dispatch Sample Kit
                  </button>
                </div>

                {/* Live Call Duration Stopwatch + Manual Override */}
                <div className="rounded-xl border border-border bg-muted/35 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block size-2 rounded-full ${
                          isTimerRunning ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground/50'
                        }`}
                      />
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Talk-Time Stopwatch
                      </span>
                    </div>
                    <span className="font-mono text-base font-bold text-foreground tabular-nums">
                      {formatDurationMmSs(callDurationSecs)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsTimerRunning((r) => !r)}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          isTimerRunning
                            ? 'bg-amber-600 text-white hover:bg-amber-700'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        {isTimerRunning ? (
                          <>
                            <Pause className="size-3" /> Pause
                          </>
                        ) : (
                          <>
                            <Play className="size-3" /> Start Timer
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsTimerRunning(false);
                          setCallDurationSecs(0);
                        }}
                        title="Reset stopwatch"
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                      >
                        <RotateCcw className="size-3" /> Reset
                      </button>
                    </div>

                    <div className="flex items-center gap-1 text-[11px]">
                      <span className="text-muted-foreground">Manual:</span>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        aria-label="Manual Call Minutes"
                        value={Math.floor(callDurationSecs / 60)}
                        onChange={(e) => {
                          const mins = Math.max(0, Math.min(120, Number(e.target.value) || 0));
                          const secs = callDurationSecs % 60;
                          setCallDurationSecs(mins * 60 + secs);
                        }}
                        className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-foreground"
                      />
                      <span className="text-muted-foreground">m</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        aria-label="Manual Call Seconds"
                        value={callDurationSecs % 60}
                        onChange={(e) => {
                          const secs = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                          const mins = Math.floor(callDurationSecs / 60);
                          setCallDurationSecs(mins * 60 + secs);
                        }}
                        className="w-12 rounded border border-input bg-background px-1.5 py-0.5 text-center font-mono text-foreground"
                      />
                      <span className="text-muted-foreground">s</span>
                    </div>
                  </div>
                </div>

                {/* 1-Click Disposition Chips */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    1-Click Call Disposition
                  </label>
                  <div className="grid grid-cols-1 gap-1.5">
                    {DIALER_DISPOSITIONS.map((opt) => {
                      const active = disposition === opt;
                      const isLoss = opt === 'Not Qualified / Lost';
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setDisposition(opt);
                            if (opt.startsWith('Busy')) setQuickFollowupPreset('2h');
                          }}
                          className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? isLoss
                                ? 'border-rose-500 bg-rose-600 text-white'
                                : 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background text-foreground hover:bg-muted'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Stage Selector */}
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Pipeline Stage
                  </label>
                  <select
                    value={nextStage}
                    onChange={(e) => setNextStage(e.target.value as LeadStage | '')}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
                  >
                    <option value="">
                      Auto-Advance ({currentLead.stage === 'New' ? 'Qualified' : currentLead.stage})
                    </option>
                    {LEAD_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Next Follow-Up Quick Chips + Custom Input */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Next Follow-Up Schedule
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQuickFollowupPreset('2h')}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                    >
                      +2 Hours
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickFollowupPreset('tomorrow')}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                    >
                      Tomorrow 11 AM
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickFollowupPreset('3d')}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                    >
                      +3 Days
                    </button>
                  </div>
                  <input
                    type="datetime-local"
                    value={nextFollowup}
                    onChange={(e) => setNextFollowup(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground"
                  />
                </div>

                {/* Call Summary Notes + Hands-Free Voice Dictation */}
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Call Summary &amp; Closing Notes
                    </label>
                    <button
                      type="button"
                      onClick={toggleVoiceDictation}
                      title={
                        speechSupported
                          ? 'Dictate call summary hands-free via browser Speech Recognition'
                          : 'Voice dictation unsupported in this browser'
                      }
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        isListening
                          ? 'border-rose-500/45 bg-rose-50/75 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 animate-pulse'
                          : speechSupported
                          ? 'border-border bg-background text-foreground hover:bg-muted'
                          : 'border-border bg-muted/40 text-muted-foreground opacity-70'
                      }`}
                    >
                      {isListening ? <MicOff className="size-3" /> : <Mic className="size-3" />}
                      {isListening ? 'Stop Dictation' : 'Dictate Note'}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="Capture MR strength, competing brand, DL 20B/21B status, requested scheme..."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground"
                  />
                </div>

                {/* Primary & Secondary CTAs */}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isLoggingCall}
                    onClick={() => void handleLogCall(false)}
                    className="rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Log Call
                  </button>
                  <button
                    type="button"
                    disabled={isLoggingCall}
                    onClick={() => void handleLogCall(true)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover shadow-sm cursor-pointer"
                  >
                    {isLoggingCall ? <Spinner className="size-3.5" /> : <PhoneCall className="size-3.5" />}
                    Log Call &amp; Next Lead
                  </button>
                </div>
              </section>

              {/* Live Competitor & Objection Battlecards */}
              <CallModeBattlecardsPanel
                onAddProofToPitch={(snippet) => appendSnippetToPitch(snippet, 'Objection proof')}
              />
            </div>
          </div>
        </>
      )}

      {/* Medical Uses Info Modal */}
      {usesModalBrand && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setUsesModalBrand(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-border bg-card p-5 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                {usesModalBrand.brand} — Medical Uses
              </h3>
              <button
                type="button"
                onClick={() => setUsesModalBrand(null)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-foreground">
              {usesModalBrand.uses.map((u) => (
                <li key={u}>{u}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Quick Sample Kit Dispatch Modal */}
      {sampleModalOpen && currentLead && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setSampleModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Truck className="size-4 text-primary" />
                Dispatch Sample Kit · {currentLead.firmName}
              </h3>
              <button
                type="button"
                onClick={() => setSampleModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleDispatchSample} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Kit Type</label>
                <select
                  value={kitType}
                  onChange={(e) => setKitType(e.target.value as LeadKitType)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                >
                  {KIT_TYPES.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">Courier Partner</label>
                <select
                  value={courierPartner}
                  onChange={(e) => setCourierPartner(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
                >
                  {COURIER_PARTNERS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-muted-foreground">
                  AWB / Docket Number (Optional)
                </label>
                <input
                  type="text"
                  value={awbNumber}
                  onChange={(e) => setAwbNumber(e.target.value)}
                  placeholder="e.g. BD784512094IN"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-foreground"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSampleModalOpen(false)}
                  className="rounded-lg border border-border px-3 py-2 font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDispatchingKit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                >
                  {isDispatchingKit ? <Spinner className="size-3.5" /> : <Truck className="size-3.5" />}
                  Log Dispatch
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 360° Lead Dossier, Margin Simulator, Quick Collateral Drawer & Conversion Wizard */}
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
      <MarginSimulatorModal
        isOpen={marginModalOpen}
        onClose={() => setMarginModalOpen(false)}
        prospectFirm={currentLead?.firmName}
        initialOrderValue={currentLead?.expectedFirstOrderValue || 100_000}
        onInsertIntoPitch={(summaryText) =>
          appendSnippetToPitch(summaryText, 'Margin & ROI projection')
        }
      />
      <QuickCollateralDrawer
        isOpen={collateralDrawerOpen}
        onClose={() => setCollateralDrawerOpen(false)}
        lead={currentLead}
      />
    </div>
  );
};

export default AcquisitionCallModePage;
