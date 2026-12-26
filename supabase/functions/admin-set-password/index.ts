import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const PRIMARY_OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'Server authentication environment variables are not configured.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return new Response(
        JSON.stringify({ error: 'Missing Authorization bearer token.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user: callerUser },
      error: callerErr,
    } = await callerClient.auth.getUser(token);

    if (callerErr || !callerUser) {
      return new Response(
        JSON.stringify({ error: 'Invalid or expired caller session.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const callerEmail = (callerUser.email || '').trim().toLowerCase();
    let isAuthorizedAdmin = callerEmail === PRIMARY_OWNER_EMAIL;

    if (!isAuthorizedAdmin) {
      const { data: roleRow } = await adminClient
        .from('user_roles')
        .select('role, enterprise_role, status')
        .eq('user_id', callerUser.id)
        .maybeSingle();

      if (
        roleRow &&
        roleRow.status === 'approved' &&
        (roleRow.role === 'admin' || roleRow.enterprise_role === 'super_admin')
      ) {
        isAuthorizedAdmin = true;
      }
    }

    if (!isAuthorizedAdmin) {
      return new Response(
        JSON.stringify({ error: 'Forbidden: Only Super Admins may directly set user passwords.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const body = await req.json();
    const targetUserId = String(body?.targetUserId || '').trim();
    const targetEmail = String(body?.targetEmail || '').trim();
    const newPassword = String(body?.newPassword || '');

    if (!targetUserId) {
      return new Response(
        JSON.stringify({ error: 'Missing targetUserId.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Protect primary Super Admin owner account from password resets by secondary admins
    if (callerEmail !== PRIMARY_OWNER_EMAIL) {
      const { data: targetUserRes, error: targetLookupErr } =
        await adminClient.auth.admin.getUserById(targetUserId);
      const resolvedTargetEmail = (
        targetUserRes?.user?.email ||
        targetEmail ||
        ''
      )
        .trim()
        .toLowerCase();

      if (targetLookupErr) {
        return new Response(
          JSON.stringify({ error: 'Unable to verify target user identity.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }

      if (
        resolvedTargetEmail === PRIMARY_OWNER_EMAIL ||
        targetEmail.trim().toLowerCase() === PRIMARY_OWNER_EMAIL
      ) {
        return new Response(
          JSON.stringify({
            error: 'Forbidden: Only the primary Super Admin owner may change their own password.',
          }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        );
      }
    }

    if (newPassword.length < 8) {
      return new Response(
        JSON.stringify({ error: 'Password must be at least 8 characters long.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const { error: updateErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
      password: newPassword,
    });

    if (updateErr) {
      return new Response(
        JSON.stringify({ error: updateErr.message || 'Unable to update user password.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    await adminClient
      .from('admin_audit_logs')
      .insert({
        actor_email: callerUser.email || 'Super Admin',
        category: 'Security',
        action_title: 'Admin Password Changed / Generated',
        target_record: targetEmail || targetUserId,
        details: 'Super Admin assigned a new password directly via admin-set-password.',
        severity: 'warning',
      })
      .then(() => undefined, () => undefined);

    return new Response(
      JSON.stringify({ ok: true, userId: targetUserId }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
});
