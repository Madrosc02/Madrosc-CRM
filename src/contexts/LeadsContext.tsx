import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { useApp } from './AppContext';
import { createDefaultPitchAssets, createDemoLeadsDataset } from '../data/mockLeads';
import {
  buildDistrictAvailabilityMap,
  checkDuplicateLocally,
  computeNextReadinessScore,
  isConnectedDisposition,
  lookupDistrictAvailability,
  matchMasterStateAndDistrict,
  normalizeGstinCode,
  normalizeIndianPhone,
} from '../lib/leadsEngine';
import { inferDosageForm, loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import { upsertStructuredTag } from '../lib/partnerMetadata';
import * as leadsApi from '../services/leadsApi';
import {
  AcquisitionChannelSpend,
  AcquisitionSequence,
  CompanyPitchAsset,
  ConvertLeadPayload,
  DistrictAvailabilityInfo,
  Lead,
  LeadActivity,
  LeadDeliveryStatus,
  LeadDuplicateMatch,
  LeadFormData,
  LeadKitType,
  LeadLostReason,
  LeadSampleDispatch,
  LeadSource,
  LeadStage,
  PitchAssetType,
  PitchCatalogProduct,
} from '../types';

const DEMO_LEADS_STORAGE_KEY = 'madrosc_demo_leads_bundle_v2';

interface LeadsContextType {
  leads: Lead[];
  leadActivities: LeadActivity[];
  sampleDispatches: LeadSampleDispatch[];
  districtAvailabilityMap: Map<string, DistrictAvailabilityInfo>;
  pitchCatalogProducts: PitchCatalogProduct[];
  companyPitchAssets: CompanyPitchAsset[];
  sequences: AcquisitionSequence[];
  channelSpend: AcquisitionChannelSpend[];
  leadsLoading: boolean;
  refreshLeads: () => Promise<void>;
  getDistrictAvailability: (state?: string | null, district?: string | null) => DistrictAvailabilityInfo | null;
  checkDuplicate: (phone?: string | null, gstin?: string | null, excludeLeadId?: string) => Promise<LeadDuplicateMatch>;
  addLead: (form: LeadFormData) => Promise<Lead>;
  bulkImportLeads: (forms: LeadFormData[]) => Promise<Lead[]>;
  updateLeadStage: (leadId: string, stage: LeadStage, lostReason?: LeadLostReason | null) => Promise<Lead>;
  reassignLeads: (leadIds: string[], assignedTo: string) => Promise<void>;
  addDemandedMolecule: (leadId: string, molecule: string) => Promise<void>;
  removeDemandedMolecule: (leadId: string, molecule: string) => Promise<void>;
  updateLeadDemandNotes: (leadId: string, demandNotes: string) => Promise<void>;
  createPitchAsset: (input: {
    assetType: PitchAssetType;
    title: string;
    description: string;
    badgeTag: string;
    whatsappSnippet: string;
    isActive?: boolean;
  }) => Promise<CompanyPitchAsset>;
  updatePitchAsset: (
    id: string,
    patch: Partial<{
      assetType: PitchAssetType;
      title: string;
      description: string;
      badgeTag: string;
      whatsappSnippet: string;
      sortOrder: number;
      isActive: boolean;
    }>,
  ) => Promise<void>;
  reorderPitchAsset: (id: string, direction: 'up' | 'down') => Promise<void>;
  deletePitchAsset: (id: string) => Promise<void>;
  enrollLeadsInSequence: (leadIds: string[], sequenceId: string) => Promise<void>;
  advanceLeadSequenceStep: (leadId: string) => Promise<void>;
  createSequence: (input: {
    name: string;
    targetProfile: string;
    steps: AcquisitionSequence['steps'];
  }) => Promise<AcquisitionSequence>;
  upsertChannelSpend: (monthKey: string, source: LeadSource, spendAmount: number) => Promise<void>;
  logLeadCall: (params: {
    leadId: string;
    outcome: string;
    notes: string;
    nextFollowupAt?: string | null;
    nextStage?: LeadStage;
  }) => Promise<void>;
  logLeadWhatsApp: (params: {
    leadId: string;
    templateName: string;
    renderedBody: string;
    activityType?: 'WhatsApp Pitch' | 'Price List Shared';
    outcome?: string;
  }) => Promise<void>;
  reserveLeadMonopoly: (leadId: string, hours?: number) => Promise<Lead>;
  releaseLeadMonopoly: (leadId: string) => Promise<Lead>;
  dispatchSampleKit: (params: {
    leadId: string;
    kitType: LeadKitType;
    courierPartner: string;
    awbNumber?: string;
    dispatchDate?: string;
  }) => Promise<LeadSampleDispatch>;
  updateSampleDispatchStatus: (dispatchId: string, status: LeadDeliveryStatus) => Promise<void>;
  convertLeadToClient: (payload: ConvertLeadPayload) => Promise<{
    success: boolean;
    clientId: string;
    leadId: string;
    allocatedCrmExecutive: string;
  }>;
  resetDemoLeads: () => void;
}

const LeadsContext = createContext<LeadsContextType | undefined>(undefined);

function loadDemoBundle() {
  try {
    const raw = sessionStorage.getItem(DEMO_LEADS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.leads)) {
        const defaults = createDemoLeadsDataset();
        return {
          leads: parsed.leads as Lead[],
          activities: (parsed.activities || []) as LeadActivity[],
          dispatches: (parsed.dispatches || []) as LeadSampleDispatch[],
          pitchAssets: Array.isArray(parsed.pitchAssets) && parsed.pitchAssets.length > 0
            ? (parsed.pitchAssets as CompanyPitchAsset[])
            : defaults.pitchAssets,
          sequences: Array.isArray(parsed.sequences) && parsed.sequences.length > 0
            ? (parsed.sequences as AcquisitionSequence[])
            : defaults.sequences,
          channelSpend: Array.isArray(parsed.channelSpend) && parsed.channelSpend.length > 0
            ? (parsed.channelSpend as AcquisitionChannelSpend[])
            : defaults.channelSpend,
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return createDemoLeadsDataset();
}

function saveDemoBundle(bundle: {
  leads: Lead[];
  activities: LeadActivity[];
  dispatches: LeadSampleDispatch[];
  pitchAssets: CompanyPitchAsset[];
  sequences: AcquisitionSequence[];
  channelSpend: AcquisitionChannelSpend[];
}) {
  try {
    sessionStorage.setItem(DEMO_LEADS_STORAGE_KEY, JSON.stringify(bundle));
  } catch {
    // Ignore storage errors
  }
}

export const LeadsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, userDisplayName, enterpriseRole, workspaceAccess } = useAuth();
  const {
    isDemoMode,
    customers,
    products: appProducts,
    addCustomer,
    addTask,
    retryLoadData,
  } = useApp();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadActivities, setLeadActivities] = useState<LeadActivity[]>([]);
  const [sampleDispatches, setSampleDispatches] = useState<LeadSampleDispatch[]>([]);
  const [companyPitchAssets, setCompanyPitchAssets] = useState<CompanyPitchAsset[]>(() =>
    createDefaultPitchAssets(true),
  );
  const [sequences, setSequences] = useState<AcquisitionSequence[]>([]);
  const [channelSpend, setChannelSpend] = useState<AcquisitionChannelSpend[]>([]);
  const [dbAvailabilityRows, setDbAvailabilityRows] = useState<DistrictAvailabilityInfo[]>([]);
  const [livePitchProducts, setLivePitchProducts] = useState<PitchCatalogProduct[]>([]);
  const [leadsLoading, setLeadsLoading] = useState(false);

  const actorName = userDisplayName || user?.email?.split('@')[0] || 'Sneha M.';

  const resetDemoLeads = useCallback(() => {
    const fresh = createDemoLeadsDataset();
    saveDemoBundle(fresh);
    setLeads(fresh.leads);
    setLeadActivities(fresh.activities);
    setSampleDispatches(fresh.dispatches);
    setCompanyPitchAssets(fresh.pitchAssets);
    setSequences(fresh.sequences);
    setChannelSpend(fresh.channelSpend);
    setDbAvailabilityRows([]);
  }, []);

  const refreshLeads = useCallback(async () => {
    if (isDemoMode) {
      const bundle = loadDemoBundle();
      setLeads(bundle.leads);
      setLeadActivities(bundle.activities);
      setSampleDispatches(bundle.dispatches);
      setCompanyPitchAssets(bundle.pitchAssets);
      setSequences(bundle.sequences);
      setChannelSpend(bundle.channelSpend);
      setDbAvailabilityRows([]);
      setLeadsLoading(false);
      return;
    }

    if (!user?.id || !session?.access_token) {
      setLeads([]);
      setLeadActivities([]);
      setSampleDispatches([]);
      setCompanyPitchAssets(createDefaultPitchAssets(false));
      setSequences([]);
      setChannelSpend([]);
      setDbAvailabilityRows([]);
      setLivePitchProducts([]);
      setLeadsLoading(false);
      return;
    }

    setLeadsLoading(true);
    try {
      const canFetchPitchCatalog =
        workspaceAccess === 'leads_acquisition' || workspaceAccess === 'both';

      const [leadsRes, actsRes, dispRes, availRes, pitchRes, assetsRes, seqRes, spendRes] =
        await Promise.all([
          leadsApi.fetchLeadsFromDb(false).catch(() => []),
          leadsApi.fetchLeadActivitiesFromDb(false).catch(() => []),
          leadsApi.fetchSampleDispatchesFromDb(false).catch(() => []),
          leadsApi.fetchDistrictAvailabilityView().catch(() => []),
          canFetchPitchCatalog
            ? leadsApi.fetchPitchCatalogProductsFromDb().catch(() => [])
            : Promise.resolve([]),
          leadsApi.fetchCompanyPitchAssetsFromDb(false).catch(() => []),
          canFetchPitchCatalog
            ? leadsApi.fetchAcquisitionSequencesFromDb(false).catch(() => [])
            : Promise.resolve([]),
          canFetchPitchCatalog
            ? leadsApi.fetchChannelSpendFromDb(false).catch(() => [])
            : Promise.resolve([]),
        ]);

      setLeads(leadsRes);
      setLeadActivities(actsRes);
      setSampleDispatches(dispRes);
      setDbAvailabilityRows(availRes);
      setCompanyPitchAssets(assetsRes.length > 0 ? assetsRes : createDefaultPitchAssets(false));
      setSequences(seqRes);
      setChannelSpend(spendRes);
      if (canFetchPitchCatalog) {
        setLivePitchProducts(pitchRes);
      }
    } finally {
      setLeadsLoading(false);
    }
  }, [isDemoMode, user?.id, session?.access_token, workspaceAccess]);

  useEffect(() => {
    void refreshLeads();
  }, [refreshLeads]);

  useEffect(() => {
    const onDemoReset = () => {
      if (isDemoMode) {
        resetDemoLeads();
      }
    };
    window.addEventListener('madrosc:demo-reset', onDemoReset);
    return () => window.removeEventListener('madrosc:demo-reset', onDemoReset);
  }, [isDemoMode, resetDemoLeads]);

  // Persist Demo bundle mutations cleanly during session
  useEffect(() => {
    if (isDemoMode && leads.length > 0) {
      saveDemoBundle({
        leads,
        activities: leadActivities,
        dispatches: sampleDispatches,
        pitchAssets: companyPitchAssets,
        sequences,
        channelSpend,
      });
    }
  }, [isDemoMode, leads, leadActivities, sampleDispatches, companyPitchAssets, sequences, channelSpend]);

  // Build masked Pitch Catalog in Demo Mode from appProducts (strictly stripping landing cost, vendor, manufacturer)
  const pitchCatalogProducts = useMemo<PitchCatalogProduct[]>(() => {
    if (!isDemoMode && livePitchProducts.length > 0) {
      return livePitchProducts;
    }
    const overrides = loadPcdProductOverrides();
    return appProducts
      .filter((p) => p.status === 'Active')
      .map((p) => {
        const ov = overrides[p.id];
        const mrp = Number(p.mrp) || 0;
        const ptr = ov?.ptr && ov.ptr > 0 ? ov.ptr : Math.round(mrp * 0.714 * 100) / 100;
        const pts = ov?.pts && ov.pts > 0 ? ov.pts : Math.round(ptr * 0.9 * 100) / 100;
        const dosage = inferDosageForm(p);
        const defaultScheme =
          dosage === 'Injectables' || dosage === 'Syrups'
            ? '10+1'
            : dosage === 'Ointments'
            ? '10+2'
            : '10+1';
        return {
          id: p.id,
          brandName: p.brandName,
          composition: p.composition,
          mrp,
          ptr,
          pts,
          packing: p.packing,
          segment: p.segment || 'General',
          hsnCode: p.hsnCode || '3004',
          gstPercentage: p.gstPercentage || 12,
          schemeLabel: ov?.schemeLabel || defaultScheme,
          clinicalUses: ov?.clinicalUses || p.clinicalUses || [],
          lifecycleTag: ov?.lifecycleTag || p.lifecycleTag || 'Standard',
          peakSeasonMonths: ov?.peakSeasonMonths || p.peakSeasonMonths || [],
          status: p.status,
        };
      });
  }, [isDemoMode, livePitchProducts, appProducts]);

  const districtAvailabilityMap = useMemo(
    () =>
      buildDistrictAvailabilityMap({
        customers: isDemoMode || workspaceAccess !== 'leads_acquisition' ? customers : [],
        leads,
        isDemoMode,
        dbRows: dbAvailabilityRows,
      }),
    [customers, leads, isDemoMode, dbAvailabilityRows, workspaceAccess],
  );

  const getDistrictAvailability = useCallback(
    (state?: string | null, district?: string | null) =>
      lookupDistrictAvailability(districtAvailabilityMap, state, district),
    [districtAvailabilityMap],
  );

  const checkDuplicate = useCallback(
    async (phone?: string | null, gstin?: string | null, excludeLeadId?: string): Promise<LeadDuplicateMatch> => {
      if (isDemoMode) {
        return checkDuplicateLocally({
          phone,
          gstin,
          customers,
          leads,
          isDemoMode: true,
          excludeLeadId,
        });
      }

      const rpcRes = await leadsApi.checkLeadDuplicateInDb({
        phone,
        gstin,
        isDemo: false,
      });
      if (rpcRes && rpcRes.matchType !== 'NONE') {
        if (excludeLeadId && rpcRes.matchType === 'LEAD' && rpcRes.id === excludeLeadId) {
          return { matchType: 'NONE' };
        }
        return rpcRes;
      }

      return checkDuplicateLocally({
        phone,
        gstin,
        customers,
        leads,
        isDemoMode: false,
        excludeLeadId,
      });
    },
    [isDemoMode, customers, leads],
  );

  const addLead = useCallback(
    async (form: LeadFormData): Promise<Lead> => {
      const matched = matchMasterStateAndDistrict(form.state, form.district);
      const canonicalForm: LeadFormData = {
        ...form,
        state: matched.state || form.state,
        district: matched.district || form.district,
        phoneNormalized: normalizeIndianPhone(form.phoneNormalized),
      };

      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const nextNum = 101 + leads.length;
        const newLead: Lead = {
          id: `demo-lead-${Date.now()}`,
          leadCode: `LD-2026-0${nextNum}`,
          firmName: canonicalForm.firmName.trim(),
          contactPerson: canonicalForm.contactPerson.trim(),
          phoneNormalized: canonicalForm.phoneNormalized,
          alternatePhone: canonicalForm.alternatePhone ? normalizeIndianPhone(canonicalForm.alternatePhone) : null,
          whatsappNumber: canonicalForm.whatsappNumber
            ? normalizeIndianPhone(canonicalForm.whatsappNumber)
            : canonicalForm.phoneNormalized,
          email: canonicalForm.email?.trim() || null,
          state: canonicalForm.state,
          district: canonicalForm.district,
          cityTown: canonicalForm.cityTown?.trim() || null,
          source: canonicalForm.source,
          campaignName: canonicalForm.campaignName?.trim() || null,
          businessProfile: canonicalForm.businessProfile,
          licenseReadiness: canonicalForm.licenseReadiness,
          gstin: canonicalForm.gstin ? normalizeGstinCode(canonicalForm.gstin) : null,
          dl20bNumber: canonicalForm.dl20bNumber?.trim() || null,
          dl20bExpiry: canonicalForm.dl20bExpiry || null,
          dl21bNumber: canonicalForm.dl21bNumber?.trim() || null,
          dl21bExpiry: canonicalForm.dl21bExpiry || null,
          expectedFirstOrderValue: Number(canonicalForm.expectedFirstOrderValue) || 0,
          interestedSegments: canonicalForm.interestedSegments || [],
          demandedMolecules: canonicalForm.demandedMolecules || [],
          demandNotes: canonicalForm.demandNotes?.trim() || null,
          readinessScore: canonicalForm.licenseReadiness === 'Verified 20B/21B + GST' ? 75 : 55,
          callAttempts: 0,
          callsConnected: 0,
          lastCallDisposition: null,
          sequenceId: null,
          sequenceStep: 0,
          nextBestAction: 'First-touch dial within 15m SLA window',
          stage: 'New',
          assignedTo: canonicalForm.assignedTo || 'Sneha M.',
          assignedAt: nowIso,
          firstContactedAt: null,
          nextFollowupAt: canonicalForm.nextFollowupAt || new Date(Date.now() + 15 * 60_000).toISOString(),
          slaBreached: false,
          isDemo: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const initAct: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: newLead.id,
          activityType: 'Note',
          outcome: 'Lead Created',
          notes: `Captured from ${newLead.source}. 15-min Speed-to-Lead SLA active.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => [newLead, ...prev]);
        setLeadActivities((prev) => [initAct, ...prev]);
        return newLead;
      }

      const created = await leadsApi.createLeadInDb(canonicalForm, false);
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: created.id,
          activityType: 'Note',
          outcome: 'Lead Created',
          notes: `Captured from ${created.source}. 15-min Speed-to-Lead SLA active.`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => [created, ...prev]);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return created;
    },
    [isDemoMode, leads.length, actorName],
  );

  const bulkImportLeads = useCallback(
    async (forms: LeadFormData[]): Promise<Lead[]> => {
      if (forms.length === 0) return [];
      const canonicalForms = forms.map((f) => {
        const matched = matchMasterStateAndDistrict(f.state, f.district);
        return {
          ...f,
          state: matched.state || f.state,
          district: matched.district || f.district,
          phoneNormalized: normalizeIndianPhone(f.phoneNormalized),
        };
      });

      if (isDemoMode) {
        const nowIso = new Date().toISOString();
        const created: Lead[] = canonicalForms.map((f, idx) => ({
          id: `demo-lead-csv-${Date.now()}-${idx}`,
          leadCode: `LD-2026-0${200 + leads.length + idx}`,
          firmName: f.firmName.trim(),
          contactPerson: f.contactPerson.trim(),
          phoneNormalized: f.phoneNormalized,
          whatsappNumber: f.phoneNormalized,
          email: f.email?.trim() || null,
          state: f.state,
          district: f.district,
          cityTown: f.cityTown?.trim() || f.district,
          source: f.source || 'Bulk CSV',
          campaignName: f.campaignName?.trim() || 'Bulk CSV Import',
          businessProfile: f.businessProfile || 'Existing Pharma Distributor',
          licenseReadiness: f.licenseReadiness || 'Applied / Under Process',
          gstin: f.gstin ? normalizeGstinCode(f.gstin) : null,
          expectedFirstOrderValue: Number(f.expectedFirstOrderValue) || 85000,
          interestedSegments: f.interestedSegments || ['General'],
          demandedMolecules: f.demandedMolecules || [],
          demandNotes: f.demandNotes?.trim() || null,
          readinessScore: 55,
          callAttempts: 0,
          callsConnected: 0,
          lastCallDisposition: null,
          sequenceId: null,
          sequenceStep: 0,
          nextBestAction: 'First-touch dial within 15m SLA window',
          stage: 'New',
          assignedTo: f.assignedTo || 'Sneha M.',
          assignedAt: nowIso,
          nextFollowupAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          slaBreached: false,
          isDemo: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        }));
        setLeads((prev) => [...created, ...prev]);
        return created;
      }

      const created = await leadsApi.bulkCreateLeadsInDb(canonicalForms, false);
      setLeads((prev) => [...created, ...prev]);
      return created;
    },
    [isDemoMode, leads.length],
  );

  const updateLeadStage = useCallback(
    async (leadId: string, stage: LeadStage, lostReason?: LeadLostReason | null): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Converted leads are read-only.');

      const nowIso = new Date().toISOString();
      const clearingHold = target.stage === 'Monopoly Reserved' && stage !== 'Monopoly Reserved';

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          stage,
          lostReason: stage === 'Lost' ? (lostReason || 'Other') : null,
          monopolyReservedUntil: clearingHold ? null : target.monopolyReservedUntil,
          territoryLockType: clearingHold ? null : target.territoryLockType,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId,
          activityType: 'Stage Change',
          outcome: stage,
          notes: stage === 'Lost' && lostReason ? `Marked Lost · Reason: ${lostReason}` : `Moved stage to ${stage}`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return updated;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, {
        stage,
        lostReason: stage === 'Lost' ? (lostReason || 'Other') : null,
        ...(clearingHold ? { monopolyReservedUntil: null, territoryLockType: null } : {}),
      });
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId,
          activityType: 'Stage Change',
          outcome: stage,
          notes: stage === 'Lost' && lostReason ? `Marked Lost · Reason: ${lostReason}` : `Moved stage to ${stage}`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return updated;
    },
    [leads, isDemoMode, actorName],
  );

  const reassignLeads = useCallback(
    async (leadIds: string[], assignedTo: string) => {
      if (leadIds.length === 0) return;
      if (isDemoMode) {
        const idSet = new Set(leadIds);
        setLeads((prev) =>
          prev.map((l) =>
            idSet.has(l.id) && l.stage !== 'Converted'
              ? { ...l, assignedTo, updatedAt: new Date().toISOString() }
              : l,
          ),
        );
        return;
      }
      await Promise.all(
        leadIds.map((id) => leadsApi.updateLeadInDb(id, { assignedTo })),
      );
      setLeads((prev) =>
        prev.map((l) => (leadIds.includes(l.id) ? { ...l, assignedTo } : l)),
      );
    },
    [isDemoMode],
  );

  const addDemandedMolecule = useCallback(
    async (leadId: string, molecule: string) => {
      const clean = molecule.trim();
      if (!clean) return;
      const target = leads.find((l) => l.id === leadId);
      if (!target) return;
      const exists = (target.demandedMolecules || []).some(
        (m) => m.toLowerCase() === clean.toLowerCase(),
      );
      if (exists) return;
      const nextList = [...(target.demandedMolecules || []), clean];

      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, demandedMolecules: nextList, updatedAt: new Date().toISOString() } : l,
          ),
        );
        return;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, { demandedMolecules: nextList });
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...updated, demandedMolecules: nextList } : l)),
      );
    },
    [leads, isDemoMode],
  );

  const removeDemandedMolecule = useCallback(
    async (leadId: string, molecule: string) => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) return;
      const nextList = (target.demandedMolecules || []).filter((m) => m !== molecule);

      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, demandedMolecules: nextList, updatedAt: new Date().toISOString() } : l,
          ),
        );
        return;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, { demandedMolecules: nextList });
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...updated, demandedMolecules: nextList } : l)),
      );
    },
    [leads, isDemoMode],
  );

  const updateLeadDemandNotes = useCallback(
    async (leadId: string, demandNotes: string) => {
      const clean = demandNotes.trim() || null;
      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId ? { ...l, demandNotes: clean, updatedAt: new Date().toISOString() } : l,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, { demandNotes: clean });
      setLeads((prev) =>
        prev.map((l) => (l.id === leadId ? { ...updated, demandNotes: clean } : l)),
      );
    },
    [isDemoMode],
  );

  const createPitchAsset = useCallback(
    async (input: {
      assetType: PitchAssetType;
      title: string;
      description: string;
      badgeTag: string;
      whatsappSnippet: string;
      isActive?: boolean;
    }): Promise<CompanyPitchAsset> => {
      const sameType = companyPitchAssets.filter((a) => a.assetType === input.assetType);
      const nextOrder = sameType.length > 0 ? Math.max(...sameType.map((a) => a.sortOrder)) + 1 : 1;
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        const created: CompanyPitchAsset = {
          id: `demo-asset-${Date.now()}`,
          assetType: input.assetType,
          title: input.title.trim(),
          description: input.description.trim(),
          badgeTag: input.badgeTag.trim(),
          whatsappSnippet: input.whatsappSnippet.trim() || `• *${input.title.trim()}*`,
          sortOrder: nextOrder,
          isActive: input.isActive ?? true,
          isDemo: true,
          updatedBy: actorName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setCompanyPitchAssets((prev) => [...prev, created]);
        return created;
      }

      const created = await leadsApi.createCompanyPitchAssetInDb({
        assetType: input.assetType,
        title: input.title,
        description: input.description,
        badgeTag: input.badgeTag,
        whatsappSnippet: input.whatsappSnippet,
        sortOrder: nextOrder,
        isActive: input.isActive ?? true,
        isDemo: false,
        updatedBy: actorName,
      });
      setCompanyPitchAssets((prev) => [...prev, created]);
      return created;
    },
    [companyPitchAssets, isDemoMode, actorName],
  );

  const updatePitchAsset = useCallback(
    async (
      id: string,
      patch: Partial<{
        assetType: PitchAssetType;
        title: string;
        description: string;
        badgeTag: string;
        whatsappSnippet: string;
        sortOrder: number;
        isActive: boolean;
      }>,
    ) => {
      const nowIso = new Date().toISOString();
      if (isDemoMode) {
        setCompanyPitchAssets((prev) =>
          prev.map((a) =>
            a.id === id ? { ...a, ...patch, updatedBy: actorName, updatedAt: nowIso } : a,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateCompanyPitchAssetInDb(id, {
        ...patch,
        updatedBy: actorName,
      });
      setCompanyPitchAssets((prev) => prev.map((a) => (a.id === id ? updated : a)));
    },
    [isDemoMode, actorName],
  );

  const reorderPitchAsset = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      const target = companyPitchAssets.find((a) => a.id === id);
      if (!target) return;
      const siblings = companyPitchAssets
        .filter((a) => a.assetType === target.assetType)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const idx = siblings.findIndex((a) => a.id === id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;
      const other = siblings[swapIdx];

      if (isDemoMode) {
        setCompanyPitchAssets((prev) =>
          prev.map((a) => {
            if (a.id === target.id) return { ...a, sortOrder: other.sortOrder };
            if (a.id === other.id) return { ...a, sortOrder: target.sortOrder };
            return a;
          }),
        );
        return;
      }

      await Promise.all([
        leadsApi.updateCompanyPitchAssetInDb(target.id, {
          sortOrder: other.sortOrder,
          updatedBy: actorName,
        }),
        leadsApi.updateCompanyPitchAssetInDb(other.id, {
          sortOrder: target.sortOrder,
          updatedBy: actorName,
        }),
      ]);
      setCompanyPitchAssets((prev) =>
        prev.map((a) => {
          if (a.id === target.id) return { ...a, sortOrder: other.sortOrder };
          if (a.id === other.id) return { ...a, sortOrder: target.sortOrder };
          return a;
        }),
      );
    },
    [companyPitchAssets, isDemoMode, actorName],
  );

  const deletePitchAsset = useCallback(
    async (id: string) => {
      if (isDemoMode) {
        setCompanyPitchAssets((prev) => prev.filter((a) => a.id !== id));
        return;
      }
      await leadsApi.deleteCompanyPitchAssetInDb(id);
      setCompanyPitchAssets((prev) => prev.filter((a) => a.id !== id));
    },
    [isDemoMode],
  );

  const enrollLeadsInSequence = useCallback(
    async (leadIds: string[], sequenceId: string) => {
      if (leadIds.length === 0) return;
      const seq = sequences.find((s) => s.id === sequenceId);
      const nextAction = seq?.steps?.[0]?.title || 'Sequence Step 1';
      if (isDemoMode) {
        const idSet = new Set(leadIds);
        setLeads((prev) =>
          prev.map((l) =>
            idSet.has(l.id) && l.stage !== 'Converted'
              ? {
                  ...l,
                  sequenceId,
                  sequenceStep: 1,
                  nextBestAction: nextAction,
                  updatedAt: new Date().toISOString(),
                }
              : l,
          ),
        );
        return;
      }
      await Promise.all(
        leadIds.map((id) =>
          leadsApi.updateLeadInDb(id, {
            sequenceId,
            sequenceStep: 1,
            nextBestAction: nextAction,
          }),
        ),
      );
      setLeads((prev) =>
        prev.map((l) =>
          leadIds.includes(l.id) && l.stage !== 'Converted'
            ? { ...l, sequenceId, sequenceStep: 1, nextBestAction: nextAction }
            : l,
        ),
      );
    },
    [sequences, isDemoMode],
  );

  const advanceLeadSequenceStep = useCallback(
    async (leadId: string) => {
      const target = leads.find((l) => l.id === leadId);
      if (!target || !target.sequenceId) return;
      const seq = sequences.find((s) => s.id === target.sequenceId);
      const total = seq?.steps?.length || 5;
      const nextStep = Math.min(total, (target.sequenceStep || 0) + 1);
      const stepObj = seq?.steps?.find((s) => s.step === nextStep);
      const nextAction = stepObj?.title || `Step ${nextStep} of ${total}`;

      if (isDemoMode) {
        setLeads((prev) =>
          prev.map((l) =>
            l.id === leadId
              ? {
                  ...l,
                  sequenceStep: nextStep,
                  nextBestAction: nextAction,
                  updatedAt: new Date().toISOString(),
                }
              : l,
          ),
        );
        return;
      }
      const updated = await leadsApi.updateLeadInDb(leadId, {
        sequenceStep: nextStep,
        nextBestAction: nextAction,
      });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
    },
    [leads, sequences, isDemoMode],
  );

  const createSequence = useCallback(
    async (input: {
      name: string;
      targetProfile: string;
      steps: AcquisitionSequence['steps'];
    }): Promise<AcquisitionSequence> => {
      if (isDemoMode) {
        const created: AcquisitionSequence = {
          id: `demo-seq-${Date.now()}`,
          name: input.name.trim(),
          targetProfile: input.targetProfile.trim(),
          steps: input.steps,
          isActive: true,
          isDemo: true,
          createdAt: new Date().toISOString(),
        };
        setSequences((prev) => [...prev, created]);
        return created;
      }
      const created = await leadsApi.createAcquisitionSequenceInDb({
        ...input,
        isDemo: false,
      });
      setSequences((prev) => [...prev, created]);
      return created;
    },
    [isDemoMode],
  );

  const upsertChannelSpend = useCallback(
    async (monthKey: string, source: LeadSource, spendAmount: number) => {
      if (isDemoMode) {
        setChannelSpend((prev) => {
          const idx = prev.findIndex((c) => c.monthKey === monthKey && c.source === source);
          if (idx >= 0) {
            return prev.map((c, i) => (i === idx ? { ...c, spendAmount } : c));
          }
          return [
            ...prev,
            {
              id: `demo-sp-${Date.now()}`,
              monthKey,
              source,
              spendAmount,
              isDemo: true,
            },
          ];
        });
        return;
      }
      const saved = await leadsApi.upsertChannelSpendInDb({
        monthKey,
        source,
        spendAmount,
        isDemo: false,
      });
      setChannelSpend((prev) => {
        const idx = prev.findIndex((c) => c.monthKey === monthKey && c.source === source);
        if (idx >= 0) return prev.map((c, i) => (i === idx ? saved : c));
        return [...prev, saved];
      });
    },
    [isDemoMode],
  );

  const logLeadCall = useCallback(
    async (params: {
      leadId: string;
      outcome: string;
      notes: string;
      nextFollowupAt?: string | null;
      nextStage?: LeadStage;
    }) => {
      const target = leads.find((l) => l.id === params.leadId);
      if (!target || target.stage === 'Converted') return;

      const nowIso = new Date().toISOString();
      const firstContactedAt = target.firstContactedAt || nowIso;
      const elapsedMins = Math.round(
        (new Date(firstContactedAt).getTime() - new Date(target.createdAt).getTime()) / 60_000,
      );
      const connected = isConnectedDisposition(params.outcome);
      const nextAttempts = (target.callAttempts || 0) + 1;
      const nextConnected = (target.callsConnected || 0) + (connected ? 1 : 0);
      const nextReadiness = computeNextReadinessScore(target, params.outcome);

      let resolvedStage = params.nextStage;
      if (!resolvedStage) {
        if (params.outcome === 'Not Qualified / Lost') resolvedStage = 'Lost';
        else if (params.outcome === 'Connected — Price List Sent' && target.stage === 'New')
          resolvedStage = 'Price List / Sample Kit Sent';
        else if (target.stage === 'New' && connected) resolvedStage = 'Qualified';
        else resolvedStage = target.stage;
      }

      const resolvedFollowup =
        params.nextFollowupAt !== undefined
          ? params.nextFollowupAt
          : params.outcome.startsWith('Busy')
          ? new Date(Date.now() + 2 * 3_600_000).toISOString()
          : target.nextFollowupAt;

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          firstContactedAt,
          slaBreached: target.firstContactedAt ? target.slaBreached : elapsedMins > 15,
          nextFollowupAt: resolvedFollowup,
          stage: resolvedStage,
          callAttempts: nextAttempts,
          callsConnected: nextConnected,
          lastCallDisposition: params.outcome,
          readinessScore: nextReadiness,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Call',
          outcome: params.outcome,
          notes: params.notes,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return;
      }

      const updated = await leadsApi.updateLeadInDb(target.id, {
        firstContactedAt,
        slaBreached: target.firstContactedAt ? target.slaBreached : elapsedMins > 15,
        nextFollowupAt: resolvedFollowup,
        stage: resolvedStage,
        callAttempts: nextAttempts,
        callsConnected: nextConnected,
        lastCallDisposition: params.outcome,
        readinessScore: nextReadiness,
      });
      const act = await leadsApi.logLeadActivityInDb({
        leadId: target.id,
        activityType: 'Call',
        outcome: params.outcome,
        notes: params.notes,
        performedBy: actorName,
        isDemo: false,
      });
      setLeads((prev) =>
        prev.map((l) =>
          l.id === target.id
            ? {
                ...updated,
                callAttempts: nextAttempts,
                callsConnected: nextConnected,
                lastCallDisposition: params.outcome,
                readinessScore: nextReadiness,
              }
            : l,
        ),
      );
      setLeadActivities((prev) => [act, ...prev]);
    },
    [leads, isDemoMode, actorName],
  );

  const logLeadWhatsApp = useCallback(
    async (params: {
      leadId: string;
      templateName: string;
      renderedBody: string;
      activityType?: 'WhatsApp Pitch' | 'Price List Shared';
      outcome?: string;
    }) => {
      const target = leads.find((l) => l.id === params.leadId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const firstContactedAt = target.firstContactedAt || nowIso;
      const activityType = params.activityType || 'WhatsApp Pitch';
      const nextStage =
        target.stage === 'New' || target.stage === 'Qualified'
          ? activityType === 'Price List Shared'
            ? 'Price List / Sample Kit Sent'
            : target.stage
          : target.stage;

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          firstContactedAt,
          stage: target.stage === 'Converted' ? 'Converted' : nextStage,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType,
          outcome: params.outcome || params.templateName,
          notes: params.renderedBody.slice(0, 220),
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return;
      }

      if (target.stage !== 'Converted') {
        const updated = await leadsApi.updateLeadInDb(target.id, {
          firstContactedAt,
          stage: nextStage,
        });
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
      }
      const act = await leadsApi.logLeadActivityInDb({
        leadId: target.id,
        activityType,
        outcome: params.outcome || params.templateName,
        notes: params.renderedBody.slice(0, 220),
        performedBy: actorName,
        isDemo: false,
      });
      setLeadActivities((prev) => [act, ...prev]);
    },
    [leads, isDemoMode, actorName],
  );

  const reserveLeadMonopoly = useCallback(
    async (leadId: string, hours = 72): Promise<Lead> => {
      const target = leads.find((l) => l.id === leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Lead already converted.');

      const avail = getDistrictAvailability(target.state, target.district);
      if (avail?.availabilityStatus === 'Locked') {
        throw new Error(
          `District Locked: ${avail.lockedByName} already holds active Monopoly rights in ${target.district}, ${target.state}.`,
        );
      }
      if (
        avail?.availabilityStatus === 'Monopoly Reserved' &&
        avail.lockedByName &&
        avail.lockedByName !== target.firmName
      ) {
        throw new Error(
          `Already Soft-Locked: ${avail.lockedByName} (${avail.assignedTo}) holds ${target.district}, ${target.state} until ${
            avail.reservedUntil ? new Date(avail.reservedUntil).toLocaleString('en-IN') : 'expiry'
          }.`,
        );
      }

      const reservedUntil = new Date(Date.now() + hours * 3_600_000).toISOString();
      const nowIso = new Date().toISOString();

      if (isDemoMode) {
        const updated: Lead = {
          ...target,
          stage: 'Monopoly Reserved',
          territoryLockType: 'Monopoly',
          monopolyReservedUntil: reservedUntil,
          updatedAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Monopoly Reserved',
          outcome: `${hours}h Soft Lock`,
          notes: `Reserved exclusive Monopoly hold on ${target.district}, ${target.state} for ${hours} hours.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
        setLeadActivities((prev) => [act, ...prev]);
        return updated;
      }

      const updated = await leadsApi.updateLeadInDb(leadId, {
        stage: 'Monopoly Reserved',
        territoryLockType: 'Monopoly',
        monopolyReservedUntil: reservedUntil,
      });
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId,
          activityType: 'Monopoly Reserved',
          outcome: `${hours}h Soft Lock`,
          notes: `Reserved exclusive Monopoly hold on ${target.district}, ${target.state} for ${hours} hours.`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return updated;
    },
    [leads, getDistrictAvailability, isDemoMode, actorName],
  );

  const releaseLeadMonopoly = useCallback(
    async (leadId: string): Promise<Lead> => {
      return updateLeadStage(leadId, 'Pitching & Negotiation');
    },
    [updateLeadStage],
  );

  const dispatchSampleKit = useCallback(
    async (params: {
      leadId: string;
      kitType: LeadKitType;
      courierPartner: string;
      awbNumber?: string;
      dispatchDate?: string;
    }): Promise<LeadSampleDispatch> => {
      const target = leads.find((l) => l.id === params.leadId);
      const nowIso = new Date().toISOString();
      const dispatchDate = params.dispatchDate || nowIso.slice(0, 10);

      if (isDemoMode) {
        const created: LeadSampleDispatch = {
          id: `demo-sd-${Date.now()}`,
          leadId: params.leadId,
          kitType: params.kitType,
          courierPartner: params.courierPartner,
          awbNumber: params.awbNumber?.trim() || null,
          dispatchDate,
          deliveryStatus: 'Packed',
          isDemo: true,
          createdAt: nowIso,
        };
        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: params.leadId,
          activityType: 'Sample Kit Dispatched',
          outcome: `${params.courierPartner} · ${params.awbNumber || 'AWB Pending'}`,
          notes: `Dispatched ${params.kitType} via ${params.courierPartner}.`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };
        setSampleDispatches((prev) => [created, ...prev]);
        setLeadActivities((prev) => [act, ...prev]);
        if (target && (target.stage === 'New' || target.stage === 'Qualified')) {
          setLeads((prev) =>
            prev.map((l) =>
              l.id === target.id
                ? { ...l, stage: 'Price List / Sample Kit Sent', updatedAt: nowIso }
                : l,
            ),
          );
        }
        return created;
      }

      const created = await leadsApi.createSampleDispatchInDb({
        ...params,
        dispatchDate,
        isDemo: false,
      });
      if (target && (target.stage === 'New' || target.stage === 'Qualified')) {
        const updated = await leadsApi.updateLeadInDb(target.id, {
          stage: 'Price List / Sample Kit Sent',
        });
        setLeads((prev) => prev.map((l) => (l.id === target.id ? updated : l)));
      }
      const act = await leadsApi
        .logLeadActivityInDb({
          leadId: params.leadId,
          activityType: 'Sample Kit Dispatched',
          outcome: `${params.courierPartner} · ${params.awbNumber || 'AWB Pending'}`,
          notes: `Dispatched ${params.kitType} via ${params.courierPartner}.`,
          performedBy: actorName,
          isDemo: false,
        })
        .catch(() => null);
      setSampleDispatches((prev) => [created, ...prev]);
      if (act) setLeadActivities((prev) => [act, ...prev]);
      return created;
    },
    [leads, isDemoMode, actorName],
  );

  const updateSampleDispatchStatus = useCallback(
    async (dispatchId: string, status: LeadDeliveryStatus) => {
      if (isDemoMode) {
        setSampleDispatches((prev) =>
          prev.map((d) => (d.id === dispatchId ? { ...d, deliveryStatus: status } : d)),
        );
        return;
      }
      const updated = await leadsApi.updateSampleDispatchStatusInDb(dispatchId, status);
      setSampleDispatches((prev) => prev.map((d) => (d.id === dispatchId ? updated : d)));
    },
    [isDemoMode],
  );

  const convertLeadToClient = useCallback(
    async (payload: ConvertLeadPayload) => {
      const target = leads.find((l) => l.id === payload.leadId);
      if (!target) throw new Error('Lead not found');
      if (target.stage === 'Converted') throw new Error('Lead is already converted.');

      const isSuperAdmin = enterpriseRole === 'super_admin';
      if (payload.adminOverride && !isSuperAdmin) {
        throw new Error('Only Super Admin can override statutory GSTIN/DL compliance gates.');
      }

      if (isDemoMode) {
        const matched = matchMasterStateAndDistrict(payload.state, payload.district);
        const finalState = matched.state || payload.state;
        const finalDist = matched.district || payload.district;
        const avail = getDistrictAvailability(finalState, finalDist);
        if (payload.territoryLockType === 'Monopoly' && avail?.availabilityStatus === 'Locked') {
          throw new Error(
            `Territory conflict: ${avail.lockedByName} already holds Monopoly rights in ${finalDist}, ${finalState}.`,
          );
        }

        let tags = upsertStructuredTag([], 'Owner:', payload.allocatedCrmExecutive);
        tags = upsertStructuredTag(tags, 'CreditLimit:', String(payload.creditLimit || 300000));
        tags = upsertStructuredTag(tags, 'CreditDays:', String(payload.creditDays || 30));
        tags = upsertStructuredTag(tags, 'Source:', target.source);
        tags = upsertStructuredTag(tags, 'LeadCode:', target.leadCode);
        tags = upsertStructuredTag(tags, 'NewPartnerHandover:', new Date().toISOString().slice(0, 10));
        if (payload.gstin) tags = upsertStructuredTag(tags, 'GSTIN:', normalizeGstinCode(payload.gstin));
        if (payload.dl20bNumber) tags = upsertStructuredTag(tags, 'DL20BNo:', payload.dl20bNumber);
        if (payload.dl20bExpiry) tags = upsertStructuredTag(tags, 'DL20B:', payload.dl20bExpiry);
        if (payload.dl21bNumber) tags = upsertStructuredTag(tags, 'DL21BNo:', payload.dl21bNumber);
        if (payload.dl21bExpiry) tags = upsertStructuredTag(tags, 'DL21B:', payload.dl21bExpiry);

        const newCustomer = await addCustomer({
          firmName: target.firmName,
          personName: target.contactPerson,
          email: target.email || undefined,
          contact: target.phoneNormalized,
          alternateContact: target.alternatePhone || undefined,
          state: finalState,
          district: finalDist,
          city: target.cityTown || finalDist,
          gstin: payload.gstin ? normalizeGstinCode(payload.gstin) : undefined,
          dl20bExpiry: payload.dl20bExpiry || undefined,
          dl21bExpiry: payload.dl21bExpiry || undefined,
          dlExpiryDate: payload.dl20bExpiry || payload.dl21bExpiry || undefined,
          agreementSigned: true,
          agreementStatus: 'Signed',
          coveredDivisions: target.interestedSegments,
          monthlyPotential: target.expectedFirstOrderValue,
          preferredPaymentMode: payload.paymentTerms || 'NEFT',
          tier: 'Bronze',
          monopolyStatus: payload.territoryLockType,
          tags,
        });

        await addTask({
          customerId: newCustomer.id,
          customerName: newCustomer.firmName,
          task: `[TaskType:General Follow-Up | Priority:High | Exec:${payload.allocatedCrmExecutive}] New Partner Onboarded — Welcome Call & First Order Setup (${finalDist}, ${finalState})`,
          dueDate: new Date(Date.now() + 4 * 3_600_000).toISOString(),
          taskType: 'General Follow-Up',
          priority: 'High',
          assignedExecutive: payload.allocatedCrmExecutive,
        });

        const nowIso = new Date().toISOString();
        const convertedLead: Lead = {
          ...target,
          stage: 'Converted',
          state: finalState,
          district: finalDist,
          territoryLockType: payload.territoryLockType,
          monopolyReservedUntil: null,
          gstin: payload.gstin ? normalizeGstinCode(payload.gstin) : target.gstin,
          dl20bNumber: payload.dl20bNumber || target.dl20bNumber,
          dl20bExpiry: payload.dl20bExpiry || target.dl20bExpiry,
          dl21bNumber: payload.dl21bNumber || target.dl21bNumber,
          dl21bExpiry: payload.dl21bExpiry || target.dl21bExpiry,
          licenseReadiness:
            payload.gstin && payload.dl20bNumber && payload.dl21bNumber
              ? 'Verified 20B/21B + GST'
              : target.licenseReadiness,
          convertedClientId: newCustomer.id,
          convertedAt: nowIso,
          convertedBy: target.assignedTo || actorName,
          allocatedCrmExecutive: payload.allocatedCrmExecutive,
          updatedAt: nowIso,
        };

        const act: LeadActivity = {
          id: `demo-la-${Date.now()}`,
          leadId: target.id,
          activityType: 'Stage Change',
          outcome: 'Converted',
          notes: `Converted by ${convertedLead.convertedBy} and handed over to Partner CRM Executive ${payload.allocatedCrmExecutive} (${payload.territoryLockType} in ${finalDist}, ${finalState}).`,
          performedBy: actorName,
          isDemo: true,
          createdAt: nowIso,
        };

        setLeads((prev) => prev.map((l) => (l.id === target.id ? convertedLead : l)));
        setLeadActivities((prev) => [act, ...prev]);

        return {
          success: true,
          clientId: newCustomer.id,
          leadId: target.id,
          allocatedCrmExecutive: payload.allocatedCrmExecutive,
        };
      }

      const res = await leadsApi.convertLeadToClientInDb(
        payload,
        user?.email || undefined,
        actorName,
        target.assignedTo || actorName,
      );
      await refreshLeads();
      retryLoadData();
      return res;
    },
    [
      leads,
      enterpriseRole,
      isDemoMode,
      getDistrictAvailability,
      addCustomer,
      addTask,
      actorName,
      user?.email,
      refreshLeads,
      retryLoadData,
    ],
  );

  const value = useMemo<LeadsContextType>(
    () => ({
      leads,
      leadActivities,
      sampleDispatches,
      districtAvailabilityMap,
      pitchCatalogProducts,
      companyPitchAssets,
      sequences,
      channelSpend,
      leadsLoading,
      refreshLeads,
      getDistrictAvailability,
      checkDuplicate,
      addLead,
      bulkImportLeads,
      updateLeadStage,
      reassignLeads,
      addDemandedMolecule,
      removeDemandedMolecule,
      updateLeadDemandNotes,
      createPitchAsset,
      updatePitchAsset,
      reorderPitchAsset,
      deletePitchAsset,
      enrollLeadsInSequence,
      advanceLeadSequenceStep,
      createSequence,
      upsertChannelSpend,
      logLeadCall,
      logLeadWhatsApp,
      reserveLeadMonopoly,
      releaseLeadMonopoly,
      dispatchSampleKit,
      updateSampleDispatchStatus,
      convertLeadToClient,
      resetDemoLeads,
    }),
    [
      leads,
      leadActivities,
      sampleDispatches,
      districtAvailabilityMap,
      pitchCatalogProducts,
      companyPitchAssets,
      sequences,
      channelSpend,
      leadsLoading,
      refreshLeads,
      getDistrictAvailability,
      checkDuplicate,
      addLead,
      bulkImportLeads,
      updateLeadStage,
      reassignLeads,
      addDemandedMolecule,
      removeDemandedMolecule,
      updateLeadDemandNotes,
      createPitchAsset,
      updatePitchAsset,
      reorderPitchAsset,
      deletePitchAsset,
      enrollLeadsInSequence,
      advanceLeadSequenceStep,
      createSequence,
      upsertChannelSpend,
      logLeadCall,
      logLeadWhatsApp,
      reserveLeadMonopoly,
      releaseLeadMonopoly,
      dispatchSampleKit,
      updateSampleDispatchStatus,
      convertLeadToClient,
      resetDemoLeads,
    ],
  );

  return <LeadsContext.Provider value={value}>{children}</LeadsContext.Provider>;
};

export const useLeads = () => {
  const ctx = useContext(LeadsContext);
  if (!ctx) throw new Error('useLeads must be used within a LeadsProvider');
  return ctx;
};
