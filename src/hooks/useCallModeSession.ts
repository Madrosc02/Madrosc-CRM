import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

export type CallModeWorkspace = 'partner_crm' | 'leads_acquisition';

export interface QueueCheckpoint {
    lastEntityId: string | null;
    lastEntityName: string | null;
    lastEntityIndex: number;
    lastEntityCompleted: boolean;
    updatedAt: string;
}

export interface CallModeSessionSnapshot {
    workspace: CallModeWorkspace;
    lastEntityId: string | null;
    lastEntityName: string | null;
    lastEntityIndex: number;
    lastEntityCompleted: boolean;
    calledTodayIds: string[];
    sessionDate: string; // YYYY-MM-DD in IST
    activeFilters: Record<string, string>;
    updatedAt: string;
}

export function getIstDateIso(now = new Date()): string {
    try {
        // en-CA formats reliably as YYYY-MM-DD
        return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    } catch {
        const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
        return new Date(istMs).toISOString().slice(0, 10);
    }
}

function getStorageKey(workspace: CallModeWorkspace, userId?: string | null): string {
    return `madrosc_call_mode_session_${workspace}_${userId || 'anon'}`;
}

export function parseQueueCheckpoints(
    activeFilters?: Record<string, string> | null,
): Record<string, QueueCheckpoint> {
    if (!activeFilters?.queueCheckpoints) return {};
    try {
        const parsed = JSON.parse(activeFilters.queueCheckpoints);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, QueueCheckpoint>;
        }
    } catch {
        // Ignore malformed JSON
    }
    return {};
}

export function getQueueCheckpointSnapshot(
    snapshot: CallModeSessionSnapshot | null,
    queueKey: string,
): CallModeSessionSnapshot | null {
    if (!snapshot) return null;
    const map = parseQueueCheckpoints(snapshot.activeFilters);
    const cp = map[queueKey];
    if (!cp || !cp.lastEntityId) return null;
    return {
        ...snapshot,
        lastEntityId: cp.lastEntityId,
        lastEntityName: cp.lastEntityName,
        lastEntityIndex: Math.max(0, Number(cp.lastEntityIndex) || 0),
        lastEntityCompleted: Boolean(cp.lastEntityCompleted),
        updatedAt: cp.updatedAt || snapshot.updatedAt,
    };
}

function readLocalSession(
    workspace: CallModeWorkspace,
    userId?: string | null,
): CallModeSessionSnapshot | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(getStorageKey(workspace, userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<CallModeSessionSnapshot>;
        if (!parsed || typeof parsed !== 'object') return null;
        return {
            workspace,
            lastEntityId: parsed.lastEntityId || null,
            lastEntityName: parsed.lastEntityName || null,
            lastEntityIndex: Math.max(0, Number(parsed.lastEntityIndex) || 0),
            lastEntityCompleted: Boolean(parsed.lastEntityCompleted),
            calledTodayIds: Array.isArray(parsed.calledTodayIds)
                ? parsed.calledTodayIds.filter((x): x is string => typeof x === 'string')
                : [],
            sessionDate: typeof parsed.sessionDate === 'string' ? parsed.sessionDate : getIstDateIso(),
            activeFilters:
                parsed.activeFilters && typeof parsed.activeFilters === 'object'
                    ? (parsed.activeFilters as Record<string, string>)
                    : {},
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        };
    } catch {
        return null;
    }
}

function writeLocalSession(
    workspace: CallModeWorkspace,
    userId: string | null | undefined,
    snapshot: CallModeSessionSnapshot | null,
) {
    if (typeof window === 'undefined') return;
    try {
        const key = getStorageKey(workspace, userId);
        if (!snapshot) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(snapshot));
    } catch {
        // Ignore storage quota errors
    }
}

function normalizeForToday(
    raw: CallModeSessionSnapshot | null,
): { snapshot: CallModeSessionSnapshot | null; isFromPreviousDay: boolean } {
    if (!raw || (!raw.lastEntityId && !raw.activeFilters?.queueCheckpoints)) {
        return { snapshot: null, isFromPreviousDay: false };
    }
    const todayIst = getIstDateIso();
    if (raw.sessionDate !== todayIst) {
        return {
            isFromPreviousDay: true,
            snapshot: {
                ...raw,
                calledTodayIds: [],
                sessionDate: todayIst,
            },
        };
    }
    return { snapshot: raw, isFromPreviousDay: false };
}

function mapRemoteRow(
    workspace: CallModeWorkspace,
    row: any,
): CallModeSessionSnapshot {
    return {
        workspace,
        lastEntityId: row.last_entity_id || null,
        lastEntityName: row.last_entity_name || null,
        lastEntityIndex: Math.max(0, Number(row.last_entity_index) || 0),
        lastEntityCompleted: Boolean(row.last_entity_completed),
        calledTodayIds: Array.isArray(row.called_today_ids) ? row.called_today_ids : [],
        sessionDate: typeof row.session_date === 'string' ? row.session_date : getIstDateIso(),
        activeFilters:
            row.active_filters && typeof row.active_filters === 'object' ? row.active_filters : {},
        updatedAt: row.updated_at || new Date().toISOString(),
    };
}

/**
 * Resolves the exact resume target index in an active queue:
 * - If lastEntityCompleted === true -> jump to NEXT uncalled entity after lastEntityId
 * - If lastEntityCompleted === false -> jump to EXACT SAME lastEntityId
 * - If lastEntityId missing from queue -> land cleanly at #1 (startIdx clamped)
 */
export function resolveResumeQueueIndex<T extends { id: string }>(
    queue: T[],
    snapshot: CallModeSessionSnapshot | null,
    skipCalledToday: boolean,
): { index: number; entity: T | null; reason: 'same' | 'next' | 'nearest' | 'start' } {
    if (queue.length === 0) return { index: 0, entity: null, reason: 'start' };
    if (!snapshot || !snapshot.lastEntityId) {
        return { index: 0, entity: queue[0], reason: 'start' };
    }

    const calledSet = new Set(skipCalledToday ? snapshot.calledTodayIds : []);
    const foundIdx = queue.findIndex((item) => item.id === snapshot.lastEntityId);

    const findNextUncalled = (startIdx: number): number => {
        for (let i = startIdx; i < queue.length; i++) {
            if (!calledSet.has(queue[i].id)) return i;
        }
        return Math.min(Math.max(0, startIdx), queue.length - 1);
    };

    if (foundIdx >= 0) {
        if (!snapshot.lastEntityCompleted) {
            return { index: foundIdx, entity: queue[foundIdx], reason: 'same' };
        }
        const nextIdx = findNextUncalled(foundIdx + 1 < queue.length ? foundIdx + 1 : foundIdx);
        return { index: nextIdx, entity: queue[nextIdx], reason: 'next' };
    }

    // Fallback when entity was removed/graduated/filtered out — land safely at #1 uncalled
    const nearest = findNextUncalled(0);
    return { index: nearest, entity: queue[nearest], reason: 'start' };
}

export function useCallModeSession(workspace: CallModeWorkspace) {
    const { user } = useAuth();
    const userId = user?.id ?? null;

    const initialNorm = normalizeForToday(readLocalSession(workspace, userId));
    const [session, setSession] = useState<CallModeSessionSnapshot | null>(initialNorm.snapshot);
    const [isFromPreviousDay, setIsFromPreviousDay] = useState(initialNorm.isFromPreviousDay);
    const [remoteReady, setRemoteReady] = useState(false);

    const sessionRef = useRef<CallModeSessionSnapshot | null>(session);
    sessionRef.current = session;

    const upsertTimerRef = useRef<number | null>(null);
    const remoteDisabledRef = useRef(false);

    // Hydrate from localStorage when userId resolves
    useEffect(() => {
        const local = normalizeForToday(readLocalSession(workspace, userId));
        setSession(local.snapshot);
        setIsFromPreviousDay(local.isFromPreviousDay);
    }, [workspace, userId]);

    // Sync latest checkpoint from Supabase (non-blocking; silently skips if migration not run yet)
    useEffect(() => {
        if (!userId || !isSupabaseConfigured) {
            setRemoteReady(true);
            return;
        }

        let cancelled = false;
        void (async () => {
            try {
                const { data, error } = await supabase
                    .from('call_mode_sessions')
                    .select('*')
                    .eq('user_id', userId)
                    .eq('workspace', workspace)
                    .maybeSingle();
                if (cancelled) return;
                if (error) {
                    if (/relation .* does not exist|PGRST205|42P01|schema cache/i.test(error.message || '')) {
                        remoteDisabledRef.current = true;
                    }
                    return;
                }
                if (!data) return;
                const remoteSnap = mapRemoteRow(workspace, data);
                const localSnap = readLocalSession(workspace, userId);
                const remoteTime = Date.parse(remoteSnap.updatedAt) || 0;
                const localTime = localSnap ? Date.parse(localSnap.updatedAt) || 0 : 0;

                if (remoteTime >= localTime) {
                    const norm = normalizeForToday(remoteSnap);
                    setSession(norm.snapshot);
                    setIsFromPreviousDay(norm.isFromPreviousDay);
                    writeLocalSession(workspace, userId, norm.snapshot);
                }
            } catch {
                // Gracefully keep localStorage checkpoint
            } finally {
                if (!cancelled) setRemoteReady(true);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [workspace, userId]);

    // Cleanup pending debounce timer on unmount
    useEffect(() => {
        return () => {
            if (upsertTimerRef.current !== null) {
                window.clearTimeout(upsertTimerRef.current);
            }
        };
    }, []);

    const scheduleRemoteUpsert = useCallback(
        (snapshot: CallModeSessionSnapshot) => {
            if (!userId || !isSupabaseConfigured || remoteDisabledRef.current) return;
            if (upsertTimerRef.current !== null) {
                window.clearTimeout(upsertTimerRef.current);
            }
            upsertTimerRef.current = window.setTimeout(() => {
                upsertTimerRef.current = null;
                void (async () => {
                    try {
                        const { error } = await supabase
                            .from('call_mode_sessions')
                            .upsert(
                                {
                                    user_id: userId,
                                    workspace,
                                    last_entity_id: snapshot.lastEntityId,
                                    last_entity_name: snapshot.lastEntityName,
                                    last_entity_index: snapshot.lastEntityIndex,
                                    last_entity_completed: snapshot.lastEntityCompleted,
                                    called_today_ids: snapshot.calledTodayIds,
                                    session_date: snapshot.sessionDate,
                                    active_filters: snapshot.activeFilters,
                                    updated_at: snapshot.updatedAt,
                                },
                                { onConflict: 'user_id,workspace' },
                            );
                        if (
                            error &&
                            /relation .* does not exist|PGRST205|42P01|schema cache/i.test(error.message || '')
                        ) {
                            remoteDisabledRef.current = true;
                        }
                    } catch {
                        // Keep localStorage copy silently
                    }
                })();
            }, 600);
        },
        [userId, workspace],
    );

    const persistSnapshot = useCallback(
        (next: CallModeSessionSnapshot) => {
            sessionRef.current = next;
            setSession(next);
            writeLocalSession(workspace, userId, next);
            scheduleRemoteUpsert(next);
        },
        [workspace, userId, scheduleRemoteUpsert],
    );

    const recordPosition = useCallback(
        (params: {
            entityId: string;
            entityName: string;
            index: number;
            queueKey?: string;
            activeFilters?: Record<string, string>;
        }) => {
            const todayIst = getIstDateIso();
            const nowIso = new Date().toISOString();
            const prev = sessionRef.current;
            const sameDayCalled =
                prev && prev.sessionDate === todayIst ? prev.calledTodayIds : [];
            const prevMap = parseQueueCheckpoints(prev?.activeFilters);
            const mergedFilters: Record<string, string> = {
                ...(prev?.activeFilters || {}),
                ...(params.activeFilters || {}),
            };
            const prevQueueCp = params.queueKey ? prevMap[params.queueKey] : undefined;
            const alreadyCompleted =
                (prevQueueCp
                    ? prevQueueCp.lastEntityId === params.entityId && prevQueueCp.lastEntityCompleted
                    : prev?.lastEntityId === params.entityId && prev.lastEntityCompleted) &&
                prev?.sessionDate === todayIst;

            if (params.queueKey) {
                prevMap[params.queueKey] = {
                    lastEntityId: params.entityId,
                    lastEntityName: params.entityName,
                    lastEntityIndex: Math.max(0, params.index),
                    lastEntityCompleted: Boolean(alreadyCompleted),
                    updatedAt: nowIso,
                };
                mergedFilters.queueCheckpoints = JSON.stringify(prevMap);
            }

            const next: CallModeSessionSnapshot = {
                workspace,
                lastEntityId: params.entityId,
                lastEntityName: params.entityName,
                lastEntityIndex: Math.max(0, params.index),
                lastEntityCompleted: Boolean(alreadyCompleted),
                calledTodayIds: sameDayCalled,
                sessionDate: todayIst,
                activeFilters: mergedFilters,
                updatedAt: nowIso,
            };
            persistSnapshot(next);
        },
        [workspace, persistSnapshot],
    );

    const markCalled = useCallback(
        (params: {
            entityId: string;
            entityName: string;
            index: number;
            queueKey?: string;
            activeFilters?: Record<string, string>;
        }) => {
            const todayIst = getIstDateIso();
            const nowIso = new Date().toISOString();
            const prev = sessionRef.current;
            const baseIds =
                prev && prev.sessionDate === todayIst ? prev.calledTodayIds : [];
            const calledSet = new Set(baseIds);
            calledSet.add(params.entityId);

            const prevMap = parseQueueCheckpoints(prev?.activeFilters);
            const mergedFilters: Record<string, string> = {
                ...(prev?.activeFilters || {}),
                ...(params.activeFilters || {}),
            };
            if (params.queueKey) {
                prevMap[params.queueKey] = {
                    lastEntityId: params.entityId,
                    lastEntityName: params.entityName,
                    lastEntityIndex: Math.max(0, params.index),
                    lastEntityCompleted: true,
                    updatedAt: nowIso,
                };
                mergedFilters.queueCheckpoints = JSON.stringify(prevMap);
            }

            const next: CallModeSessionSnapshot = {
                workspace,
                lastEntityId: params.entityId,
                lastEntityName: params.entityName,
                lastEntityIndex: Math.max(0, params.index),
                lastEntityCompleted: true,
                calledTodayIds: Array.from(calledSet),
                sessionDate: todayIst,
                activeFilters: mergedFilters,
                updatedAt: nowIso,
            };
            persistSnapshot(next);
        },
        [workspace, persistSnapshot],
    );

    const restartSession = useCallback(
        (activeFilters?: Record<string, string>, queueKey?: string) => {
            const todayIst = getIstDateIso();
            const prev = sessionRef.current;
            const prevMap = parseQueueCheckpoints(prev?.activeFilters);
            const mergedFilters: Record<string, string> = {
                ...(activeFilters ?? prev?.activeFilters ?? {}),
            };

            if (queueKey) {
                delete prevMap[queueKey];
                mergedFilters.queueCheckpoints = JSON.stringify(prevMap);
            } else {
                delete mergedFilters.queueCheckpoints;
            }

            const next: CallModeSessionSnapshot = {
                workspace,
                lastEntityId: null,
                lastEntityName: null,
                lastEntityIndex: 0,
                lastEntityCompleted: false,
                calledTodayIds: queueKey && prev?.sessionDate === todayIst ? prev.calledTodayIds : [],
                sessionDate: todayIst,
                activeFilters: mergedFilters,
                updatedAt: new Date().toISOString(),
            };
            setIsFromPreviousDay(false);
            persistSnapshot(next);
        },
        [workspace, persistSnapshot],
    );

    return {
        session,
        remoteReady,
        isFromPreviousDay,
        calledTodayCount: session?.calledTodayIds.length || 0,
        recordPosition,
        markCalled,
        restartSession,
    };
}
