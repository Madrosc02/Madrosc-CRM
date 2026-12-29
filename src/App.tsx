import React, { Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { useToast } from './contexts/ToastContext';
import { useUserPermissions } from './hooks/useUserPermissions';
import { isSupabaseConfigured } from './lib/supabase';
import Layout from './components/layout/Layout';
import { AcquisitionLayout } from './components/leads/AcquisitionLayout';
import Login from './components/Login';
import WorkspaceSelector from './components/WorkspaceSelector';
import { useApp } from './contexts/AppContext';
import { GlobalNotificationProvider } from './components/notifications/GlobalNotificationCenter';
import Spinner from './components/ui/Spinner';
import PendingApproval from './components/PendingApproval';
import AdminPanel from './components/admin/AdminPanel';

// Lazy load Partner CRM (Phase 1) pages
const Dashboard = React.lazy(() => import('./components/Dashboard'));
const AnalyticsPage = React.lazy(() => import('./components/analytics/AnalyticsPage'));
const ClientsPage = React.lazy(() => import('./components/ClientsPage'));
const PartyLedgerPage = React.lazy(() => import('./pages/PartyLedgerPage'));
const MargDailySyncPage = React.lazy(() => import('./pages/MargDailySyncPage'));
const PurchasePage = React.lazy(() => import('./pages/PurchasePage'));
const PurchaseVendorsPage = React.lazy(() => import('./pages/PurchaseVendorsPage'));
const ProductsPage = React.lazy(() => import('./components/products/ProductsPage'));
const ReportsPage = React.lazy(() => import('./components/ReportsPage'));
const SettingsPage = React.lazy(() => import('./components/SettingsPage'));
const CallMode = React.lazy(() => import('./components/CallMode'));
const TasksCommandCenterPage = React.lazy(() => import('./pages/TasksCommandCenterPage'));
const ActivityCommandCenterPage = React.lazy(() => import('./pages/ActivityCommandCenterPage'));

// Lazy load Growth & Acquisition (Phase 2) pages
const AcquisitionDashboardPage = React.lazy(() => import('./pages/leads/AcquisitionDashboardPage'));
const AcquisitionCallModePage = React.lazy(() => import('./pages/leads/AcquisitionCallModePage'));
const PartnerProformaPage = React.lazy(() => import('./pages/PartnerProformaPage'));
const LeadsHubPage = React.lazy(() => import('./pages/leads/LeadsHubPage'));
const SmartSequencesPage = React.lazy(() => import('./pages/leads/SmartSequencesPage'));
const AcquisitionAnalyticsPage = React.lazy(() => import('./pages/leads/AcquisitionAnalyticsPage'));
const TerritoryRadarPage = React.lazy(() => import('./pages/leads/TerritoryRadarPage'));
const SampleTrackerPage = React.lazy(() => import('./pages/leads/SampleTrackerPage'));
const PitchCatalogPage = React.lazy(() => import('./pages/leads/PitchCatalogPage'));
const CollateralVaultPage = React.lazy(() => import('./pages/leads/CollateralVaultPage'));
const CollateralShareViewerPage = React.lazy(() => import('./pages/leads/CollateralShareViewerPage'));
const SuperAdminLeadIntelligencePage = React.lazy(() => import('./pages/leads/SuperAdminLeadIntelligencePage'));

// Lazy load Partner CRM heavy modals
const CustomerDetailDrawer = React.lazy(() => import('./components/CustomerDetailDrawer'));
const AddCustomerModal = React.lazy(() => import('./components/AddCustomerModal'));
const BulkImportModal = React.lazy(() => import('./components/BulkImportModal'));
const AddProductDrawer = React.lazy(() => import('./components/products/AddProductDrawer'));
const BulkImportProductsModal = React.lazy(() => import('./components/products/BulkImportProductsModal'));
const AddTaskModal = React.lazy(() => import('./components/AddTaskModal'));
const PartnerQuickActionModals = React.lazy(() => import('./components/customer/PartnerQuickActionModals'));
const CommandPalette = React.lazy(() => import('./components/command/CommandPalette'));

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, loading, userStatus, userRole, workspaceAccess } = useAuth();
    if (!isSupabaseConfigured) {
        return (
            <div className="flex h-screen items-center justify-center bg-slate-50 p-6">
                <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
                    <h2 className="text-lg font-bold text-red-700">Configuration Error</h2>
                    <p className="mt-2 text-sm text-slate-600">
                        Supabase environment variables (<code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>) are missing.
                    </p>
                </div>
            </div>
        );
    }
    if (loading || (user && workspaceAccess === null)) {
        return <div className="flex h-screen items-center justify-center"><Spinner className="w-8 h-8" /></div>;
    }
    if (!user) return <Navigate to="/login" replace />;
    if (userRole === 'admin') return <>{children}</>;
    if (userStatus === 'pending' || userStatus === 'rejected') return <PendingApproval />;
    return <>{children}</>;
};

const AdminRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { userRole, loading } = useAuth();
    if (loading || userRole === null) {
        return <div className="flex h-full items-center justify-center p-12"><Spinner className="w-8 h-8" /></div>;
    }
    if (userRole !== 'admin') return <Navigate to="/dashboard" replace />;
    return <>{children}</>;
};

const ActivityMonitorRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, userRole, enterpriseRole, loading, workspaceAccess } = useAuth();
    if (loading) {
        return <div className="flex h-full items-center justify-center p-12"><Spinner className="w-8 h-8" /></div>;
    }
    const email = (user?.email || '').toLowerCase();
    const allowed =
        email === 'mirmehrajahmad31@gmail.com' ||
        userRole === 'admin' ||
        userRole === 'manager' ||
        enterpriseRole === 'super_admin' ||
        enterpriseRole === 'sales_manager';
    if (!allowed) {
        return <Navigate to={workspaceAccess === 'leads_acquisition' ? '/leads/dashboard' : '/dashboard'} replace />;
    }
    return <>{children}</>;
};

const PurchaseRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { loading, canAccessPurchase, workspaceAccess } = useAuth();
    const { hasPurchaseAccess } = useUserPermissions();
    const { addToast } = useToast();
    const warnedRef = React.useRef(false);

    const isPending = loading || (canAccessPurchase === null && workspaceAccess === null);
    const blocked = !isPending && !hasPurchaseAccess;

    React.useEffect(() => {
        if (blocked && !warnedRef.current) {
            warnedRef.current = true;
            addToast('Access Restricted: Purchase & Manufacturing Vault requires explicit authorization.', 'error');
        }
    }, [blocked, addToast]);

    if (isPending) {
        return <div className="flex h-full items-center justify-center p-12"><Spinner className="w-8 h-8" /></div>;
    }
    if (blocked) {
        return <Navigate to={workspaceAccess === 'leads_acquisition' ? '/leads/dashboard' : '/dashboard'} replace />;
    }
    return <>{children}</>;
};

const WorkspaceHomeRedirect: React.FC = () => {
    const { workspaceAccess, activeWorkspace } = useAuth();
    if (workspaceAccess === 'leads_acquisition') {
        return <Navigate to="/leads/dashboard" replace />;
    }
    if (workspaceAccess === 'partner_crm') {
        return <Navigate to="/dashboard" replace />;
    }
    if (activeWorkspace === 'leads_acquisition') {
        return <Navigate to="/leads/dashboard" replace />;
    }
    if (activeWorkspace === 'partner_crm') {
        return <Navigate to="/dashboard" replace />;
    }
    return <Navigate to="/workspace-selector" replace />;
};

const WorkspaceLauncherRoute: React.FC = () => {
    const { workspaceAccess } = useAuth();
    if (workspaceAccess === 'partner_crm') {
        return <Navigate to="/dashboard" replace />;
    }
    if (workspaceAccess === 'leads_acquisition') {
        return <Navigate to="/leads/dashboard" replace />;
    }
    return <WorkspaceSelector />;
};

const PartnerWorkspaceShell: React.FC = () => {
    const { workspaceAccess } = useAuth();
    const {
        isDetailModalOpen,
        isAddCustomerModalOpen,
        isBulkImportModalOpen,
        isAddProductModalOpen,
        isBulkImportProductsModalOpen,
        isAddTaskModalOpen,
        partnerQuickModal,
        openCommandPalette
    } = useApp();

    React.useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
                e.preventDefault();
                openCommandPalette();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [openCommandPalette]);

    // Strict Route-Level Firewall: block acquisition-only users from Partner CRM routes
    if (workspaceAccess === 'leads_acquisition') {
        return <Navigate to="/leads/dashboard" replace />;
    }

    return (
        <Layout>
            <Suspense fallback={<div className="flex h-full items-center justify-center"><Spinner className="w-8 h-8" /></div>}>
                <Routes>
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/analytics" element={<AnalyticsPage />} />
                    <Route path="/call-mode" element={<CallMode />} />
                    <Route path="/tasks" element={<TasksCommandCenterPage />} />
                    <Route path="/activity" element={<ActivityMonitorRoute><ActivityCommandCenterPage /></ActivityMonitorRoute>} />
                    <Route path="/proforma" element={<PartnerProformaPage key="proforma-partner_crm" workspaceMode="partner_crm" />} />
                    <Route path="/clients" element={<ClientsPage />} />
                    <Route path="/ledger" element={<PartyLedgerPage />} />
                    <Route path="/ledger/:clientId" element={<PartyLedgerPage />} />
                    <Route path="/marg-sync" element={<MargDailySyncPage />} />
                    <Route path="/purchase" element={<PurchaseRoute><PurchasePage /></PurchaseRoute>} />
                    <Route path="/purchase/vendors" element={<PurchaseRoute><PurchaseVendorsPage /></PurchaseRoute>} />
                    <Route path="/products" element={<ProductsPage />} />
                    <Route path="/reports" element={<ReportsPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/admin" element={<AdminRoute><AdminPanel /></AdminRoute>} />
                    <Route path="*" element={<Navigate to="/dashboard" replace />} />
                </Routes>
            </Suspense>

            {/* Partner CRM Modals & Overlays */}
            <Suspense fallback={null}>
                {isDetailModalOpen && <CustomerDetailDrawer />}
                {isAddCustomerModalOpen && <AddCustomerModal />}
                {isBulkImportModalOpen && <BulkImportModal />}
                {isAddProductModalOpen && <AddProductDrawer />}
                {isBulkImportProductsModalOpen && <BulkImportProductsModal />}
                {isAddTaskModalOpen && <AddTaskModal />}
                {partnerQuickModal && <PartnerQuickActionModals />}
                <CommandPalette />
            </Suspense>
        </Layout>
    );
};

const SuperAdminOwnerRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const email = (user?.email || '').trim().toLowerCase();
    if (email !== 'mirmehrajahmad31@gmail.com') {
        return <Navigate to="/leads/dashboard" replace />;
    }
    return <>{children}</>;
};

const AcquisitionWorkspaceShell: React.FC = () => {
    const { workspaceAccess } = useAuth();

    // Strict Route-Level Firewall: block partner-only users from Growth & Acquisition routes
    if (workspaceAccess === 'partner_crm') {
        return <Navigate to="/dashboard" replace />;
    }

    return (
        <AcquisitionLayout>
            <Suspense fallback={<div className="flex h-full items-center justify-center"><Spinner className="w-8 h-8" /></div>}>
                <Routes>
                    <Route path="/" element={<Navigate to="/leads/dashboard" replace />} />
                    <Route path="/dashboard" element={<AcquisitionDashboardPage />} />
                    <Route path="/call-mode" element={<AcquisitionCallModePage />} />
                    <Route path="/tasks" element={<TasksCommandCenterPage />} />
                    <Route path="/activity" element={<ActivityMonitorRoute><ActivityCommandCenterPage /></ActivityMonitorRoute>} />
                    <Route path="/intelligence" element={<SuperAdminOwnerRoute><SuperAdminLeadIntelligencePage /></SuperAdminOwnerRoute>} />
                    <Route path="/proforma" element={<PartnerProformaPage key="proforma-acquisition" workspaceMode="acquisition" />} />
                    <Route path="/pipeline" element={<LeadsHubPage />} />
                    <Route path="/sequences" element={<SmartSequencesPage />} />
                    <Route path="/analytics" element={<AcquisitionAnalyticsPage />} />
                    <Route path="/territory" element={<TerritoryRadarPage />} />
                    <Route path="/vault" element={<CollateralVaultPage />} />
                    <Route path="/samples" element={<SampleTrackerPage />} />
                    <Route path="/catalog" element={<PitchCatalogPage />} />
                    <Route path="*" element={<Navigate to="/leads/dashboard" replace />} />
                </Routes>
            </Suspense>
        </AcquisitionLayout>
    );
};

const App: React.FC = () => {
    return (
        <Router>
            <GlobalNotificationProvider>
                <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route
                        path="/share/collateral/:token"
                        element={
                            <Suspense fallback={<div className="flex h-screen items-center justify-center"><Spinner className="w-8 h-8" /></div>}>
                                <CollateralShareViewerPage />
                            </Suspense>
                        }
                    />
                    <Route
                        path="/workspace-selector"
                        element={
                            <ProtectedRoute>
                                <WorkspaceLauncherRoute />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/leads/*"
                        element={
                            <ProtectedRoute>
                                <AcquisitionWorkspaceShell />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/"
                        element={
                            <ProtectedRoute>
                                <WorkspaceHomeRedirect />
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/*"
                        element={
                            <ProtectedRoute>
                                <PartnerWorkspaceShell />
                            </ProtectedRoute>
                        }
                    />
                </Routes>
            </GlobalNotificationProvider>
        </Router>
    );
};

export default App;
