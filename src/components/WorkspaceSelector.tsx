import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  FlaskConical,
  LogOut,
  Moon,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useApp } from '../contexts/AppContext';

export const WorkspaceSelector: React.FC = () => {
  const navigate = useNavigate();
  const { user, userDisplayName, selectWorkspace, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { isDemoMode, toggleDemoMode } = useApp();
  const isOwnerSuperAdmin = user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com';

  const handleLaunch = (ws: 'partner_crm' | 'leads_acquisition') => {
    selectWorkspace(ws);
    navigate(ws === 'partner_crm' ? '/dashboard' : '/leads/dashboard', { replace: true });
  };

  return (
    <div className="min-h-dvh app-canvas flex flex-col justify-between px-4 py-8 sm:px-8">
      {/* Top Bar */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
            <Building2 className="size-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-foreground">Madrosc Enterprise Suite</p>
            <p className="text-xs text-muted-foreground">
              Signed in as <span className="font-semibold text-foreground">{userDisplayName || user?.email}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isOwnerSuperAdmin && (
            <button
              type="button"
              onClick={toggleDemoMode}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                isDemoMode
                  ? 'border-warning-border bg-warning-soft text-warning'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              <FlaskConical className="size-3.5" />
              {isDemoMode ? 'Demo Sandbox Active' : 'Demo Mode'}
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
          >
            {theme === 'light' ? <Moon className="size-3.5" /> : <Sun className="size-3.5 text-amber-400" />}
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>

          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive-soft cursor-pointer"
          >
            <LogOut className="size-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Launcher Cards */}
      <main className="mx-auto my-10 w-full max-w-5xl space-y-8">
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-info-soft px-3.5 py-1 text-xs font-semibold text-primary">
            <ShieldCheck className="size-3.5" />
            Select Workspace
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Choose Your Operating Workspace
          </h1>
          <p className="mx-auto max-w-2xl text-sm text-muted-foreground">
            Your Super Admin credentials grant access to both isolated Madrosc Pharma platforms. Switch seamlessly at any time from the top header bar.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: Madrosc Partner CRM */}
          <button
            type="button"
            onClick={() => handleLaunch('partner_crm')}
            className="card-base group relative overflow-hidden p-7 text-left transition-all duration-200 hover:-translate-y-1 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer"
          >
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0F4C81] to-[#2563EB]" />
            <div className="flex items-start justify-between gap-4">
              <div className="flex size-12 items-center justify-center rounded-xl bg-info-soft text-primary ring-1 ring-primary/20">
                <Users className="size-6" />
              </div>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-300">
                Workspace 1 · Phase 1
              </span>
            </div>

            <h2 className="mt-5 text-xl font-bold tracking-tight text-foreground group-hover:text-primary transition-colors">
              Madrosc Partner CRM
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              Active Franchisees, Call Mode, Billing, Inventory &amp; Compliance Reports.
            </p>

            <div className="mt-5 flex flex-wrap gap-2 text-[11px] font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1">
                <PhoneCall className="size-3 text-primary" /> Call Mode
              </span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-1">Billing &amp; Credit</span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-1">360° Partners</span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-1">Governance &amp; GST</span>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-border pt-4 text-sm font-semibold text-primary">
              <span>Enter Partner CRM</span>
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
            </div>
          </button>

          {/* Card 2: Madrosc Growth & Acquisition */}
          <button
            type="button"
            onClick={() => handleLaunch('leads_acquisition')}
            className="card-base group relative overflow-hidden p-7 text-left transition-all duration-200 hover:-translate-y-1 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
          >
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-600 to-teal-500" />
            <div className="flex items-start justify-between gap-4">
              <div className="flex size-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-500/25">
                <Target className="size-6" />
              </div>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                Workspace 2 · Phase 2
              </span>
            </div>

            <h2 className="mt-5 text-xl font-bold tracking-tight text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
              Madrosc Growth &amp; Acquisition
            </h2>
            <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
              New Leads, Follow-Up Dialer, Monopoly Soft-Locks &amp; Partner Onboarding.
            </p>

            <div className="mt-5 flex flex-wrap gap-2 text-[11px] font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1">
                <Sparkles className="size-3 text-emerald-600 dark:text-emerald-400" /> 7-Stage Pipeline
              </span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-1">Focus Dialer</span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-1">72h Monopoly Lock</span>
              <span className="rounded-md border border-border bg-muted/60 px-2 py-1">Sample Kits</span>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-border pt-4 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              <span>Enter Growth &amp; Acquisition</span>
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
            </div>
          </button>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-muted-foreground">
        Madrosc Pharma • Role-Isolated Multi-Workspace Platform
      </footer>
    </div>
  );
};

export default WorkspaceSelector;
