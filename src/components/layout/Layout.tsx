import React from 'react';
import { Sidebar } from '../analytics/sidebar';
import { Header } from '../analytics/header';
import AIChatAssistant from '../ai/AIChatAssistant';

const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    return (
        <div className="flex h-screen bg-background text-foreground font-sans overflow-hidden">
            <Sidebar />

            <div className="flex-1 flex flex-col overflow-hidden app-canvas">
                <Header />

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
