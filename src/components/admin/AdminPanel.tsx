import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { supabaseSecondary } from '../../lib/supabase-secondary';
import { useAuth } from '../../contexts/AuthContext';
import { useApp } from '../../contexts/AppContext';
import Spinner from '../ui/Spinner';

interface UserRoleData {
    id: string;
    user_id: string;
    email: string;
    name: string | null;
    role: string;
    status: string;
    created_at: string;
}

const AdminPanel: React.FC = () => {
    const { userRole, user: currentUser } = useAuth();
    const { customers, deleteAllCustomers } = useApp();
    const [users, setUsers] = useState<UserRoleData[]>([]);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Add User State
    const [isAddUserOpen, setIsAddUserOpen] = useState(false);
    const [newName, setNewName] = useState('');
    const [newEmail, setNewEmail] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [newRole, setNewRole] = useState('user');
    const [isAdding, setIsAdding] = useState(false);
    const [addError, setAddError] = useState<string | null>(null);

    const fetchUsers = async () => {
        setLoading(true);
        setError(null);
        try {
            const { data, error } = await supabase
                .from('user_roles')
                .select('*')
                .order('created_at', { ascending: false });
            
            if (error) throw error;
            setUsers(data || []);
        } catch (err: any) {
            console.error(err);
            setError(err.message || 'Failed to fetch users');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (userRole === 'admin') {
            fetchUsers();
        }
    }, [userRole]);

    const updateUser = async (userId: string, updates: { role?: string; status?: string }) => {
        setActionLoading(userId);
        try {
            const { error } = await supabase
                .from('user_roles')
                .update(updates)
                .eq('id', userId);
            
            if (error) throw error;
            
            setUsers(users.map(u => u.id === userId ? { ...u, ...updates } : u));
        } catch (err: any) {
            console.error(err);
            alert('Failed to update user: ' + (err.message || 'Unknown error'));
        } finally {
            setActionLoading(null);
        }
    };

    const handleResetPassword = async (email: string) => {
        const confirmed = window.confirm(`Send a password reset email to ${email}?`);
        if (!confirmed) return;
        
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: `${window.location.origin}/settings`,
            });
            if (error) throw error;
            alert(`Password reset email successfully sent to ${email}`);
        } catch (err: any) {
            console.error(err);
            alert('Failed to send reset email: ' + (err.message || 'Unknown error'));
        }
    };

    const handleAddUser = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsAdding(true);
        setAddError(null);

        try {
            // 1. Create user in auth.users using the secondary client to avoid logging out the admin
            const { data, error } = await supabaseSecondary.auth.signUp({
                email: newEmail,
                password: newPassword,
            });

            if (error) throw error;
            if (!data.user) throw new Error('User creation failed, no user returned.');

            // 2. Wait for the database trigger to insert the row in user_roles
            // We check immediately, then poll with a short delay if not found yet
            let roleUpdated = false;
            for (let i = 0; i < 10; i++) {
                const { data: roleData, error: roleError } = await supabase
                    .from('user_roles')
                    .select('id')
                    .eq('user_id', data.user.id)
                    .single();
                
                if (roleData && !roleError) {
                    // Update the newly created user's role, status, and name
                    const { error: updateError } = await supabase
                        .from('user_roles')
                        .update({ role: newRole, status: 'approved', name: newName })
                        .eq('user_id', data.user.id);
                    
                    if (updateError) throw updateError;
                    roleUpdated = true;
                    break;
                }
                // Wait 300ms before checking again
                await new Promise(r => setTimeout(r, 300));
            }

            if (!roleUpdated) {
                throw new Error('User account was created, but role provisioning timed out. Please refresh and approve manually.');
            }

            // Close modal, reset form, and refresh
            setIsAddUserOpen(false);
            setNewName('');
            setNewEmail('');
            setNewPassword('');
            setNewRole('user');
            fetchUsers();
            alert('User added successfully!');
        } catch (err: any) {
            console.error(err);
            setAddError(err.message || 'Failed to create user');
        } finally {
            setIsAdding(false);
        }
    };

    // Change Password State
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [isChangingPassword, setIsChangingPassword] = useState(false);
    const [passwordMsg, setPasswordMsg] = useState<{type: 'success'|'error', text: string} | null>(null);

    const handleChangePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        setPasswordMsg(null);

        if (password !== confirmPassword) {
            setPasswordMsg({ type: 'error', text: 'Passwords do not match.' });
            return;
        }

        setIsChangingPassword(true);
        try {
            const { error } = await supabase.auth.updateUser({ password });
            if (error) throw error;
            setPasswordMsg({ type: 'success', text: 'Password successfully updated!' });
            setPassword('');
            setConfirmPassword('');
            setTimeout(() => setPasswordMsg(null), 3000);
        } catch (err: any) {
            console.error(err);
            setPasswordMsg({ type: 'error', text: err.message || 'Failed to update password.' });
        } finally {
            setIsChangingPassword(false);
        }
    };

    // Danger Zone Bulk Delete State
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [deleteAckChecked, setDeleteAckChecked] = useState(false);
    const [isDeletingAllClients, setIsDeletingAllClients] = useState(false);
    const [deleteAllMsg, setDeleteAllMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const handleDeleteAllClients = async (e: React.FormEvent) => {
        e.preventDefault();
        setDeleteAllMsg(null);
        if (deleteConfirmText.trim() !== 'DELETE ALL CLIENTS' || !deleteAckChecked) {
            setDeleteAllMsg({
                type: 'error',
                text: 'Check the acknowledgment box and type DELETE ALL CLIENTS exactly to proceed.',
            });
            return;
        }
        if (
            !window.confirm(
                `FINAL CONFIRMATION: Permanently delete all ${customers.length} franchise client records? This cannot be undone.`,
            )
        ) {
            return;
        }
        setIsDeletingAllClients(true);
        try {
            await deleteAllCustomers();
            setDeleteConfirmText('');
            setDeleteAckChecked(false);
            setDeleteAllMsg({ type: 'success', text: 'All franchise client records have been deleted.' });
        } catch (err: any) {
            setDeleteAllMsg({ type: 'error', text: err?.message || 'Failed to delete client records.' });
        } finally {
            setIsDeletingAllClients(false);
        }
    };

    if (userRole !== 'admin') {
        return <div className="p-6 text-center text-red-500">Access Denied. You must be an administrator to view this page.</div>;
    }

    return (
        <div className="max-w-6xl mx-auto space-y-6">
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Admin Control Panel</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">Manage user access and roles for the CRM.</p>
                </div>
                <div className="flex gap-2">
                    <button 
                        onClick={() => setIsAddUserOpen(true)}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium transition-colors text-sm flex items-center gap-2"
                    >
                        <i className="fas fa-plus"></i> Add User
                    </button>
                    <button 
                        onClick={fetchUsers}
                        className="p-2 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                        title="Refresh"
                    >
                        <i className="fas fa-sync-alt text-slate-600 dark:text-slate-300"></i>
                    </button>
                </div>
            </div>

            {error && (
                <div className="bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 p-4 rounded-lg border border-red-200 dark:border-red-800">
                    {error}
                </div>
            )}

            <div className="bg-white dark:bg-[#161b22] border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                        <thead className="bg-gray-50 dark:bg-[#0d1117] border-b border-gray-200 dark:border-gray-800">
                            <tr>
                                <th className="px-6 py-4 font-semibold text-gray-900 dark:text-gray-100">User Email</th>
                                <th className="px-6 py-4 font-semibold text-gray-900 dark:text-gray-100">Name</th>
                                <th className="px-6 py-4 font-semibold text-gray-900 dark:text-gray-100">Status</th>
                                <th className="px-6 py-4 font-semibold text-gray-900 dark:text-gray-100">Role</th>
                                <th className="px-6 py-4 font-semibold text-gray-900 dark:text-gray-100">Joined Date</th>
                                <th className="px-6 py-4 font-semibold text-gray-900 dark:text-gray-100 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 dark:divide-gray-800">
                            {loading ? (
                                <tr>
                                    <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                                        <Spinner className="w-6 h-6 mx-auto mb-2" />
                                        Loading users...
                                    </td>
                                </tr>
                            ) : users.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                                        No users found.
                                    </td>
                                </tr>
                            ) : (
                                users.map(user => {
                                    const status = user.status || 'approved';
                                    const role = user.role || 'user';
                                    const isSelf = currentUser?.id === user.user_id;
                                    const joinedDate = user.created_at ? new Date(user.created_at) : null;
                                    return (
                                    <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
                                        <td className="px-6 py-4 text-gray-900 dark:text-gray-100">
                                            {user.email || 'No email'}
                                        </td>
                                        <td className="px-6 py-4 text-gray-900 dark:text-gray-100">
                                            {user.name || <span className="text-gray-400 italic">No name</span>}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                                status === 'approved' 
                                                    ? 'bg-green-100 text-green-800 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' 
                                                    : status === 'pending'
                                                    ? 'bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-900/30 dark:text-yellow-400 dark:border-yellow-800'
                                                    : 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'
                                            }`}>
                                                {status.charAt(0).toUpperCase() + status.slice(1)}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                                role === 'admin' 
                                                    ? 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-900/30 dark:text-purple-400 dark:border-purple-800' 
                                                    : 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800'
                                            }`}>
                                                {role.charAt(0).toUpperCase() + role.slice(1)}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-gray-500 dark:text-gray-400">
                                            {joinedDate && !Number.isNaN(joinedDate.getTime()) ? joinedDate.toLocaleDateString() : '—'}
                                        </td>
                                        <td className="px-6 py-4 text-right space-x-2">
                                            {actionLoading === user.id ? (
                                                <Spinner className="w-5 h-5 inline-block" />
                                            ) : (
                                                <>
                                                    {status === 'pending' && (
                                                        <>
                                                            <button 
                                                                onClick={() => updateUser(user.id, { status: 'approved' })}
                                                                className="text-xs font-medium px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-md transition-colors"
                                                            >
                                                                Approve
                                                            </button>
                                                            <button 
                                                                onClick={() => updateUser(user.id, { status: 'rejected' })}
                                                                className="text-xs font-medium px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-md transition-colors"
                                                            >
                                                                Reject
                                                            </button>
                                                        </>
                                                    )}

                                                    {status === 'rejected' && (
                                                        <button 
                                                            onClick={() => updateUser(user.id, { status: 'approved' })}
                                                            className="text-xs font-medium px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-md transition-colors"
                                                        >
                                                            Re-approve
                                                        </button>
                                                    )}
                                                    
                                                    {status === 'approved' && role === 'user' && (
                                                        <button 
                                                            onClick={() => updateUser(user.id, { role: 'admin' })}
                                                            className="text-xs font-medium px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-md transition-colors"
                                                        >
                                                            Make Admin
                                                        </button>
                                                    )}
                                                    
                                                    {status === 'approved' && role === 'admin' && !isSelf && (
                                                        <button 
                                                            onClick={() => updateUser(user.id, { role: 'user' })}
                                                            className="text-xs font-medium px-3 py-1.5 bg-slate-600 hover:bg-slate-700 text-white rounded-md transition-colors"
                                                        >
                                                            Remove Admin
                                                        </button>
                                                    )}

                                                    {status === 'approved' && !isSelf && (
                                                        <button 
                                                            onClick={() => updateUser(user.id, { status: 'rejected' })}
                                                            className="text-xs font-medium px-3 py-1.5 bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-900/30 dark:hover:bg-red-900/50 dark:text-red-400 rounded-md transition-colors ml-2"
                                                        >
                                                            Revoke
                                                        </button>
                                                    )}

                                                    {user.email && (
                                                        <button
                                                            onClick={() => handleResetPassword(user.email)}
                                                            className="text-xs font-medium px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-300 rounded-md transition-colors ml-2"
                                                            title="Send Password Reset Email"
                                                        >
                                                            <i className="fas fa-key mr-1"></i> Reset
                                                        </button>
                                                    )}
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Change Password Section */}
            <div className="bg-white dark:bg-[#161b22] border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden shadow-sm mt-8">
                <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-[#0d1117]">
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                        <i className="fas fa-lock text-brand dark:text-brand-dark"></i>
                        Security: Change My Password
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        Update your administrator password here.
                    </p>
                </div>
                <div className="p-6">
                    <form onSubmit={handleChangePassword} className="max-w-md space-y-4">
                        {passwordMsg && (
                            <div className={`p-3 rounded-lg text-sm border ${passwordMsg.type === 'success' ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'}`}>
                                {passwordMsg.text}
                            </div>
                        )}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">New Password</label>
                            <input 
                                type="password" 
                                required
                                minLength={6}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-brand bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white"
                                placeholder="Minimum 6 characters"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Confirm New Password</label>
                            <input 
                                type="password" 
                                required
                                minLength={6}
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-brand bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white"
                                placeholder="Re-enter password"
                            />
                        </div>
                        <div className="pt-2">
                            <button 
                                type="submit"
                                disabled={isChangingPassword}
                                className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-dark disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors flex items-center gap-2"
                            >
                                {isChangingPassword ? <><Spinner className="w-4 h-4" /> Updating...</> : 'Update Password'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            {/* Danger Zone: Relocated Bulk Client Deletion */}
            <div className="bg-white dark:bg-[#161b22] border border-red-200 dark:border-red-900/50 rounded-xl overflow-hidden shadow-sm mt-8">
                <div className="px-6 py-4 border-b border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30">
                    <h3 className="text-lg font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
                        <i className="fas fa-exclamation-triangle"></i>
                        Danger Zone: Bulk Client Data Management
                    </h3>
                    <p className="text-sm text-red-600/80 dark:text-red-300/80 mt-1">
                        Destructive bulk deletion is restricted to Administrators. Currently managing {customers.length} client records.
                    </p>
                </div>
                <form onSubmit={handleDeleteAllClients} className="p-6 max-w-xl space-y-4">
                    {deleteAllMsg && (
                        <div className={`p-3 rounded-lg text-sm border ${
                            deleteAllMsg.type === 'success'
                                ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800'
                                : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'
                        }`}>
                            {deleteAllMsg.text}
                        </div>
                    )}
                    <label className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={deleteAckChecked}
                            onChange={(e) => setDeleteAckChecked(e.target.checked)}
                            className="mt-0.5 w-4 h-4 rounded border-red-300 text-red-600 focus:ring-red-500"
                        />
                        <span>
                            I understand this will permanently purge all franchise client records, associated tasks, remarks, and ledgers in the active workspace.
                        </span>
                    </label>
                    <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400 mb-1">
                            Type <code className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">DELETE ALL CLIENTS</code> to confirm
                        </label>
                        <input
                            type="text"
                            value={deleteConfirmText}
                            onChange={(e) => setDeleteConfirmText(e.target.value)}
                            placeholder="DELETE ALL CLIENTS"
                            className="w-full px-3 py-2 border border-red-200 dark:border-red-900/60 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white text-sm"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={isDeletingAllClients || !deleteAckChecked || deleteConfirmText.trim() !== 'DELETE ALL CLIENTS'}
                        className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors inline-flex items-center gap-2 cursor-pointer"
                    >
                        {isDeletingAllClients ? <><Spinner className="w-4 h-4" /> Deleting...</> : <><i className="fas fa-trash-alt"></i> Delete All Clients ({customers.length})</>}
                    </button>
                </form>
            </div>

            {/* Add User Modal */}
            {isAddUserOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white dark:bg-[#161b22] rounded-xl shadow-xl border border-gray-200 dark:border-gray-800 w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-800 flex justify-between items-center bg-gray-50 dark:bg-[#0d1117]">
                            <h3 className="text-lg font-bold text-gray-900 dark:text-white">Add New User</h3>
                            <button 
                                onClick={() => setIsAddUserOpen(false)}
                                className="text-gray-400 hover:text-gray-500 transition-colors"
                            >
                                <i className="fas fa-times"></i>
                            </button>
                        </div>
                        <form onSubmit={handleAddUser} className="p-6 space-y-4">
                            {addError && (
                                <div className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 p-3 rounded-lg border border-red-200 dark:border-red-800">
                                    {addError}
                                </div>
                            )}
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Full Name</label>
                                <input 
                                    type="text" 
                                    required
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white"
                                    placeholder="John Doe"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Email Address</label>
                                <input 
                                    type="email" 
                                    required
                                    value={newEmail}
                                    onChange={(e) => setNewEmail(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white"
                                    placeholder="user@example.com"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Password</label>
                                <input 
                                    type="password" 
                                    required
                                    minLength={6}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white"
                                    placeholder="Minimum 6 characters"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Role</label>
                                <select 
                                    value={newRole}
                                    onChange={(e) => setNewRole(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-[#0d1117] text-gray-900 dark:text-white"
                                >
                                    <option value="user">User</option>
                                    <option value="admin">Admin</option>
                                </select>
                            </div>
                            <div className="pt-4 flex justify-end gap-3">
                                <button 
                                    type="button"
                                    onClick={() => setIsAddUserOpen(false)}
                                    className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md transition-colors"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit"
                                    disabled={isAdding}
                                    className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-md transition-colors flex items-center gap-2"
                                >
                                    {isAdding ? <><Spinner className="w-4 h-4" /> Creating...</> : 'Create User'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminPanel;
