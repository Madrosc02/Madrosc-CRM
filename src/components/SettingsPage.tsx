import React, { useState, useEffect } from 'react';
import { useApp } from '../contexts/AppContext';
import { getWorkspaceBranding, setWorkspaceBranding } from '../lib/workspace';

const SettingsPage: React.FC = () => {
    const { userSettings, updateSettings, isDemoMode, toggleDemoMode, resetDemoData } = useApp();
    const [revenueTarget, setRevenueTarget] = useState<number>(2000);
    const [companyName, setCompanyName] = useState<string>(() => getWorkspaceBranding().companyName);
    const [editionLabel, setEditionLabel] = useState<string>(() => getWorkspaceBranding().editionLabel);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState<{type: 'success'|'error', text: string} | null>(null);

    useEffect(() => {
        if (userSettings) {
            setRevenueTarget(userSettings.monthlyRevenueTarget);
        }
    }, [userSettings]);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!Number.isFinite(revenueTarget) || revenueTarget < 0) {
            setMessage({ type: 'error', text: 'Please enter a valid non-negative revenue target.' });
            return;
        }
        setIsSaving(true);
        setMessage(null);
        try {
            setWorkspaceBranding({ companyName, editionLabel });
            await updateSettings(revenueTarget);
            setMessage({ type: 'success', text: 'Settings saved successfully!' });
            setTimeout(() => setMessage(null), 3000);
        } catch (error) {
            console.error(error);
            setMessage({ type: 'error', text: 'Failed to save settings. Please try again.' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="p-6 max-w-4xl mx-auto">
            <h1 className="text-2xl font-bold text-slate-800 dark:text-white mb-6">Settings</h1>
            
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="p-6 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                    <h2 className="text-lg font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                        <i className="fas fa-bullseye text-brand dark:text-brand-dark"></i>
                        Analytics Targets
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        Configure the default targets used in the Analytics Hub and Dashboard.
                    </p>
                </div>

                <div className="p-6">
                    <form onSubmit={handleSave} className="space-y-6">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                Default Monthly Revenue Target (₹)
                            </label>
                            <div className="relative max-w-md">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <span className="text-slate-500 dark:text-slate-400 sm:text-sm">₹</span>
                                </div>
                                <input
                                    type="number"
                                    min="0"
                                    step="1000"
                                    required
                                    value={Number.isFinite(revenueTarget) ? revenueTarget : ''}
                                    onChange={(e) => setRevenueTarget(e.target.value === '' ? 0 : Number(e.target.value))}
                                    className="block w-full pl-8 pr-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand sm:text-sm"
                                    placeholder="e.g. 100000"
                                />
                            </div>
                            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                                This value is used to calculate the Monthly Run Rate and target percentages across the app.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-700">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                    Active Company / Workspace Name
                                </label>
                                <input
                                    type="text"
                                    required
                                    maxLength={60}
                                    value={companyName}
                                    onChange={(e) => setCompanyName(e.target.value)}
                                    className="block w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand sm:text-sm"
                                    placeholder="Madrosc Pharma"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                    Workspace Edition Label
                                </label>
                                <input
                                    type="text"
                                    required
                                    maxLength={30}
                                    value={editionLabel}
                                    onChange={(e) => setEditionLabel(e.target.value)}
                                    className="block w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg shadow-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand sm:text-sm"
                                    placeholder="Enterprise"
                                />
                            </div>
                        </div>

                        {message && (
                            <div className={`p-4 rounded-lg text-sm ${message.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' : 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'}`}>
                                <i className={`fas ${message.type === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle'} mr-2`}></i>
                                {message.text}
                            </div>
                        )}

                        <div className="pt-4 flex justify-end">
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="inline-flex items-center justify-center px-4 py-2 border border-transparent text-sm font-medium rounded-lg shadow-sm text-white bg-brand hover:bg-brand-dark focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                                {isSaving ? (
                                    <>
                                        <i className="fas fa-spinner fa-spin mr-2"></i>
                                        Saving...
                                    </>
                                ) : (
                                    <>
                                        <i className="fas fa-save mr-2"></i>
                                        Save Changes
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            <div className="mt-6 bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="p-6 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                    <h2 className="text-lg font-semibold text-slate-800 dark:text-white flex items-center gap-2">
                        <i className="fas fa-flask text-amber-500"></i>
                        Demo Showcase Workspace
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        Safely preview every CRM module using sample pharma data without touching your live Supabase records.
                    </p>
                </div>
                <div className="p-6 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                            Status: <span className={isDemoMode ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>{isDemoMode ? 'Demo Mode Active' : 'Live Database Mode'}</span>
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Includes 12 sample clients, 8 pharma SKUs, 32 sales transactions, invoices, payments, remarks, and tasks.
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {isDemoMode && (
                            <button
                                type="button"
                                onClick={resetDemoData}
                                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                            >
                                Reset Sample Data
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={toggleDemoMode}
                            className={`px-4 py-2 text-sm font-semibold rounded-lg text-white cursor-pointer transition-colors ${
                                isDemoMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-[#0F4C81] hover:bg-[#0A3761]'
                            }`}
                        >
                            {isDemoMode ? 'Switch Back to Live Data' : 'Enable Demo Data'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SettingsPage;
