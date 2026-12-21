import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { isProtectedOwnerEmail } from '../lib/adminGovernance';

export interface ActiveTeamMember {
  userId: string;
  email: string;
  displayName: string;
  role: string;
  enterpriseRole: string;
  workspaceAccess: 'partner_crm' | 'leads_acquisition' | 'both';
  isActive: boolean;
}

const DEMO_TEAM_MEMBERS: ActiveTeamMember[] = [
  {
    userId: 'demo-sneha',
    email: 'sneha@madroscpharma.in',
    displayName: 'Sneha M.',
    role: 'user',
    enterpriseRole: 'sales_manager',
    workspaceAccess: 'both',
    isActive: true,
  },
  {
    userId: 'demo-arjun',
    email: 'arjun@madroscpharma.in',
    displayName: 'Arjun V.',
    role: 'user',
    enterpriseRole: 'inside_sales_executive',
    workspaceAccess: 'leads_acquisition',
    isActive: true,
  },
  {
    userId: 'demo-rajesh',
    email: 'rajesh@madroscpharma.in',
    displayName: 'Rajesh K.',
    role: 'user',
    enterpriseRole: 'inside_sales_executive',
    workspaceAccess: 'partner_crm',
    isActive: true,
  },
];

function mapTeamRow(row: any): ActiveTeamMember {
  const email = String(row.email || '').trim();
  const displayName =
    (row.display_name && String(row.display_name).trim()) ||
    (row.name && String(row.name).trim()) ||
    email.split('@')[0] ||
    'Team Member';
  const rawWs = String(row.workspace_access || row.portal_access || '').toLowerCase();
  const workspaceAccess: ActiveTeamMember['workspaceAccess'] =
    isProtectedOwnerEmail(email) || rawWs === 'both'
      ? 'both'
      : rawWs === 'leads_acquisition' || rawWs === 'acquisition_portal'
      ? 'leads_acquisition'
      : 'partner_crm';
  return {
    userId: String(row.user_id || row.id || email),
    email,
    displayName,
    role: String(row.role || 'user'),
    enterpriseRole: String(
      row.enterprise_role || (row.role === 'admin' ? 'super_admin' : 'inside_sales_executive'),
    ),
    workspaceAccess,
    isActive: row.is_active !== false,
  };
}

/**
 * PHASE 4B: Real authenticated team directory hook.
 * Returns active users from public.user_roles via fetch_active_team_members() RPC.
 * Demo names are strictly isolated to isDemoMode = true.
 */
export function useTeamMembers(options?: {
  workspace?: 'partner_crm' | 'leads_acquisition';
  isDemoMode?: boolean;
}) {
  const workspace = options?.workspace;
  const isDemoMode = options?.isDemoMode ?? false;

  const [members, setMembers] = useState<ActiveTeamMember[]>(() =>
    isDemoMode
      ? DEMO_TEAM_MEMBERS.filter(
          (m) => !workspace || m.workspaceAccess === 'both' || m.workspaceAccess === workspace,
        )
      : [],
  );
  const [loading, setLoading] = useState(!isDemoMode);

  const loadMembers = useCallback(async () => {
    if (isDemoMode) {
      setMembers(
        DEMO_TEAM_MEMBERS.filter(
          (m) => !workspace || m.workspaceAccess === 'both' || m.workspaceAccess === workspace,
        ),
      );
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const rpcRes = await supabase.rpc('fetch_active_team_members', {
        p_workspace: workspace || null,
      });
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        setMembers(rpcRes.data.map(mapTeamRow));
        setLoading(false);
        return;
      }

      // Direct fallback if RPC hasn't been executed yet in live DB
      const { data, error } = await supabase
        .from('user_roles')
        .select('*')
        .order('email', { ascending: true });
      if (!error && Array.isArray(data)) {
        const mapped = data
          .filter((r: any) => (r.status || 'approved') === 'approved' && r.is_active !== false)
          .map(mapTeamRow)
          .filter(
            (m) => !workspace || m.workspaceAccess === 'both' || m.workspaceAccess === workspace,
          );
        setMembers(mapped);
      } else {
        setMembers([]);
      }
    } catch {
      setMembers([]);
    } finally {
      setLoading(false);
    }
  }, [workspace, isDemoMode]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const memberNames = members.map((m) => m.displayName);

  return {
    members,
    memberNames,
    loading,
    refreshTeamMembers: loadMembers,
  };
}
