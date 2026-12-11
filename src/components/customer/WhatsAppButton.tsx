import React, { useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { formatActivityRemark } from '../../lib/activityTelemetry';
import { buildWhatsAppUrl } from '../../utils';

interface WhatsAppButtonProps {
    phoneNumber: string;
    customerName: string;
    customerId?: string;
    ownerName?: string | null;
    className?: string;
}

const TEMPLATES = [
    { label: 'Quote / Rate Card', isQuote: true, text: 'Hello [Name], sharing our updated rate card and scheme slab for your upcoming monthly indent. Please confirm quantities.' },
    { label: 'Order Update', isQuote: false, text: 'Hello [Name], your order has been dispatched. You will receive the LR number shortly.' },
    { label: 'Payment Reminder', isQuote: false, text: 'Hello [Name], this is a gentle reminder regarding the outstanding balance of your account. Please clear it at your earliest convenience.' },
    { label: 'Visit Follow-up', isQuote: false, text: 'Hello [Name], thank you for your time today. Let me know if you need any more samples or information.' },
    { label: 'General Greeting', isQuote: false, text: 'Hello [Name], hope you are doing well.' }
];

const WhatsAppButton: React.FC<WhatsAppButtonProps> = ({
    phoneNumber,
    customerName,
    customerId,
    ownerName,
    className = '',
}) => {
    const { addRemark } = useApp();
    const [showTemplates, setShowTemplates] = useState(false);

    const handleClick = (templateText?: string, label?: string, isQuote?: boolean) => {
        const text = templateText ? templateText.replace('[Name]', customerName) : '';
        const url = buildWhatsAppUrl(phoneNumber, text);
        if (!url) return;
        if (customerId) {
            void addRemark(
                customerId,
                formatActivityRemark({
                    channel: 'WhatsApp',
                    outcome: isQuote ? 'QuoteSent' : 'Sent',
                    execName: ownerName,
                    body: label ? `Sent WhatsApp (${label})` : `Opened WhatsApp chat`,
                }),
            ).catch(() => {});
        }
        window.open(url, '_blank', 'noopener,noreferrer');
        setShowTemplates(false);
    };

    return (
        <div className="relative inline-block text-left">
            <button
                onClick={() => setShowTemplates(!showTemplates)}
                className={`btn-secondary flex items-center gap-2 text-green-600 border-green-200 hover:bg-green-50 dark:hover:bg-green-900/20 ${className}`}
                title="Chat on WhatsApp"
            >
                <i className="fab fa-whatsapp text-lg"></i>
                <span className="hidden sm:inline">WhatsApp</span>
            </button>

            {showTemplates && (
                <div className="absolute right-0 mt-2 w-56 rounded-md shadow-lg bg-white dark:bg-gray-800 ring-1 ring-black ring-opacity-5 z-50 focus:outline-none animate-fade-in">
                    <div className="py-1" role="menu" aria-orientation="vertical">
                        <div className="px-4 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                            Select Template
                        </div>
                        {TEMPLATES.map((template) => (
                            <button
                                key={template.label}
                                onClick={() => handleClick(template.text, template.label, template.isQuote)}
                                className="block w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                                role="menuitem"
                            >
                                {template.label}
                            </button>
                        ))}
                        <div className="border-t border-gray-100 dark:border-gray-700 my-1"></div>
                        <button
                            onClick={() => handleClick()}
                            className="block w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                            role="menuitem"
                        >
                            Open Chat (No Template)
                        </button>
                    </div>
                </div>
            )}

            {/* Overlay to close dropdown when clicking outside */}
            {showTemplates && (
                <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowTemplates(false)}
                ></div>
            )}
        </div>
    );
};

export default WhatsAppButton;
