import React from 'react';
import { Sidebar } from '../analytics/sidebar';
import { Header } from '../analytics/header';
import AIChatAssistant from '../ai/AIChatAssistant';
import { useApp } from '../../contexts/AppContext';
import { FlaskConical, RotateCcw, ArrowLeftRight } from 'lucide-react';

const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { isDemoMode, exitDemoMode, resetDemoData } = useApp();

    return (
        <div className="flex h-screen bg-background text-foreground font-sans overflow-hidden">
            <Sidebar />

            <div className="flex-1 flex flex-col overflow-hidden app-canvas">
                <Header />

                {isDemoMode && (
                    <div className="bg-amber-500/10 dark:bg-amber-500/15 border-b border-amber-500/30 px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                            <FlaskConical className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>
                                <strong>Demo Showcase Active:</strong> Exploring sample pharma data across all modules. Changes stay in this sandbox and never alter your live Supabase database.
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={resetDemoData}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white/80 dark:bg-slate-900/80 border border-amber-500/30 text-amber-800 dark:text-amber-200 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                                <RotateCcw className="w-3 h-3" />
                                Reset Sample Data
                            </button>
                            <button
                                onClick={exitDemoMode}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer"
                            >
                                <ArrowLeftRight className="w-3 h-3" />
                                Switch to Live Data
                            </button>
                        </div>
                    </div>
                )}

                <main className="flex-1 overflow-y-auto relative scroll-smooth p-5 sm:p-6 lg:p-7 custom-scrollbar">
                    <div className="max-w-[1680px] mx-auto w-full">
                        {children}
                    </div>
                </main>
            </div>

            <AIChatAssistant />
        </div>
    );
};

export default Layout;
