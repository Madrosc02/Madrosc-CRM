// src/components/AddCustomerModal.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../contexts/AppContext';
import { useLeads } from '../contexts/LeadsContext';
import { useToast } from '../contexts/ToastContext';
import { CustomerFormData } from '../types';
import { indianStates, indianStatesAndDistricts } from '../data/indianStatesAndDistricts';
import { extractOwnerTag, recommendOwnerForTerritory } from '../lib/pacingAndRouting';
import { isValidGstin, upsertStructuredTag } from '../lib/partnerMetadata';
import { findMonopolyDistrictConflict } from '../lib/territoryIntelligence';
import Spinner from './ui/Spinner';

const DEFAULT_EXECUTIVES = ['Sneha M.', 'Arjun V.', 'Rajesh K.'];

const AddCustomerModal: React.FC = () => {
    const { closeAddCustomerModal, addCustomer, customers, addCustomerInitialData } = useApp();
    const { getDistrictAvailability } = useLeads();
    const { addToast } = useToast();
    const [formData, setFormData] = useState<CustomerFormData>({
        firmName: '',
        personName: '',
        email: '',
        contact: '',
        alternateContact: '',
        state: addCustomerInitialData?.state || '',
        district: addCustomerInitialData?.district || '',
        tier: 'Bronze',
        monopolyStatus: addCustomerInitialData?.monopolyStatus || 'Non-Monopoly',
    });
    const [monopolyDistrict, setMonopolyDistrict] = useState(
        addCustomerInitialData?.monopolyStatus === 'Monopoly' ? addCustomerInitialData?.district || '' : '',
    );
    const [gstin, setGstin] = useState('');
    const [dl20bNo, setDl20bNo] = useState('');
    const [dl20bExpiry, setDl20bExpiry] = useState('');
    const [dl21bNo, setDl21bNo] = useState('');
    const [dl21bExpiry, setDl21bExpiry] = useState('');
    const [creditLimit, setCreditLimit] = useState('300000');
    const [creditDays, setCreditDays] = useState('30');
    const [preferredTransport, setPreferredTransport] = useState('');
    const [ownerName, setOwnerName] = useState('');
    const [ownerManuallySet, setOwnerManuallySet] = useState(false);
    const [ownerError, setOwnerError] = useState('');
    const [districts, setDistricts] = useState<string[]>(() =>
        addCustomerInitialData?.state && indianStatesAndDistricts[addCustomerInitialData.state]
            ? indianStatesAndDistricts[addCustomerInitialData.state]
            : [],
    );
    const [errors, setErrors] = useState<Partial<Record<keyof CustomerFormData | 'gstin', string>>>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [territoryWarning, setTerritoryWarning] = useState<string>('');

    const availableOwners = useMemo(() => {
        const set = new Set<string>(DEFAULT_EXECUTIVES);
        customers.forEach((c) => {
            const o = extractOwnerTag(c.tags);
            if (o) set.add(o);
        });
        return Array.from(set).sort();
    }, [customers]);

    useEffect(() => {
        if (formData.state && indianStatesAndDistricts[formData.state]) {
            const list = indianStatesAndDistricts[formData.state];
            setDistricts(list);
            setFormData(prev => {
                const keepsPrefill = prev.district && list.some(d => d.toLowerCase() === prev.district.toLowerCase());
                return keepsPrefill ? prev : { ...prev, district: '' };
            });
            setMonopolyDistrict(prev => {
                const keepsPrefill = prev && list.some(d => d.toLowerCase() === prev.toLowerCase());
                return keepsPrefill ? prev : '';
            });
            if (!ownerManuallySet) {
                const suggested = recommendOwnerForTerritory(formData.state, customers, availableOwners);
                if (suggested) {
                    setOwnerName(suggested);
                    setOwnerError('');
                }
            }
        } else {
            setDistricts([]);
            setMonopolyDistrict('');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [formData.state]);

    // Keep Monopoly District synced with primary District unless explicitly overridden
    const effectiveMonopolyDistrict =
        formData.monopolyStatus === 'Monopoly'
            ? monopolyDistrict || formData.district
            : '';

    const selectedDistrictAvailability = useMemo(
        () => getDistrictAvailability(formData.state, effectiveMonopolyDistrict || formData.district),
        [getDistrictAvailability, formData.state, effectiveMonopolyDistrict, formData.district],
    );

    // Strict Validation Guard for monopoly territory conflicts (must match both state AND district)
    useEffect(() => {
        if (formData.monopolyStatus === 'Monopoly' && formData.state && effectiveMonopolyDistrict) {
            const conflict = findMonopolyDistrictConflict({
                customers,
                targetState: formData.state,
                targetDistrict: effectiveMonopolyDistrict,
                targetType: 'Monopoly',
            });
            if (conflict) {
                setTerritoryWarning(
                    `Blocked: ${conflict.conflictCustomer.firmName} already holds Monopoly rights in ${conflict.district}, ${conflict.state}. Select Non-Monopoly to assign a second partner.`,
                );
            } else {
                setTerritoryWarning('');
            }
        } else {
            setTerritoryWarning('');
        }
    }, [formData.monopolyStatus, formData.state, effectiveMonopolyDistrict, customers]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        if (name === 'district' && !monopolyDistrict) {
            setMonopolyDistrict(value);
        }
        if (errors[name as keyof CustomerFormData]) {
            setErrors(prev => ({ ...prev, [name]: undefined }));
        }
    };

    const validate = (): boolean => {
        const newErrors: Partial<Record<keyof CustomerFormData | 'gstin', string>> = {};
        if (!formData.firmName.trim()) newErrors.firmName = 'Firm name is required.';
        if (!formData.personName.trim()) newErrors.personName = 'Proprietor / contact name is required.';
        if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
            newErrors.email = 'Please enter a valid email address.';
        }
        if (!/^\d{10}$/.test(formData.contact)) newErrors.contact = 'Mobile must be a valid 10-digit number.';
        if (formData.alternateContact && !/^\d{10}$/.test(formData.alternateContact)) {
            newErrors.alternateContact = 'Alternate mobile must be a valid 10-digit number.';
        }
        if (!formData.state) newErrors.state = 'State is required.';
        if (!formData.district) newErrors.district = 'District is required.';
        const trimmedGstin = gstin.trim().toUpperCase();
        if (trimmedGstin && !isValidGstin(trimmedGstin)) {
            newErrors.gstin = 'GSTIN must be a valid 15-character GST number.';
        }
        const hasOwner = Boolean(ownerName.trim());
        setOwnerError(hasOwner ? '' : 'Assigned inside-sales executive is required.');
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0 && hasOwner;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!validate()) {
            addToast('Please correct the errors in the form.', 'error');
            return;
        }

        // Duplicate mobile / GSTIN check against existing partners
        const normalizedMobile = formData.contact.replace(/\D/g, '').slice(-10);
        const trimmedGstin = gstin.trim().toUpperCase();
        const dupMobile = customers.find(
            c => c.contact && c.contact.replace(/\D/g, '').slice(-10) === normalizedMobile,
        );
        if (dupMobile) {
            addToast(`Duplicate Mobile: ${dupMobile.firmName} already uses ${formData.contact}.`, 'error');
            return;
        }
        if (trimmedGstin) {
            const dupGstin = customers.find(
                c =>
                    (c.gstin || '').trim().toUpperCase() === trimmedGstin ||
                    (c.tags || []).some(t => t.toUpperCase() === `GSTIN:${trimmedGstin}`),
            );
            if (dupGstin) {
                addToast(`Duplicate GSTIN: ${dupGstin.firmName} already uses ${trimmedGstin}.`, 'error');
                return;
            }
        }

        if (territoryWarning) {
            addToast(territoryWarning, 'error');
            return;
        }

        setIsSubmitting(true);
        try {
            const trimmedOwner = ownerName.trim();
            const chosenDistrict = effectiveMonopolyDistrict || formData.district;
            let tags = upsertStructuredTag(formData.tags, 'Owner:', trimmedOwner);
            tags = upsertStructuredTag(tags, 'GSTIN:', trimmedGstin || null);
            tags = upsertStructuredTag(tags, 'DL20BNo:', dl20bNo.trim() || null);
            tags = upsertStructuredTag(tags, 'DL20B:', dl20bExpiry || null);
            tags = upsertStructuredTag(tags, 'DL21BNo:', dl21bNo.trim() || null);
            tags = upsertStructuredTag(tags, 'DL21B:', dl21bExpiry || null);
            tags = upsertStructuredTag(tags, 'DLExp:', dl20bExpiry || dl21bExpiry || null);
            const parsedCreditLimit = Math.round(Number(creditLimit) || 0);
            tags = upsertStructuredTag(
                tags,
                'CreditLimit:',
                parsedCreditLimit > 0 ? String(parsedCreditLimit) : null,
            );
            const parsedCreditDays = Math.round(Number(creditDays) || 0);
            tags = upsertStructuredTag(
                tags,
                'CreditDays:',
                parsedCreditDays > 0 ? String(parsedCreditDays) : null,
            );
            tags = upsertStructuredTag(tags, 'Transport:', preferredTransport.trim() || null);
            tags = upsertStructuredTag(tags, 'Agreement:', 'Signed');

            await addCustomer({
                ...formData,
                district: chosenDistrict,
                gstin: trimmedGstin || undefined,
                dl20bExpiry: dl20bExpiry || undefined,
                dl21bExpiry: dl21bExpiry || undefined,
                dlExpiryDate: dl20bExpiry || dl21bExpiry || undefined,
                agreementSigned: true,
                agreementStatus: 'Signed',
                tags,
            });
            addToast(`Franchise client added & assigned to ${trimmedOwner}!`, 'success');
            closeAddCustomerModal();
        } catch (error) {
            addToast('Failed to add franchise client. Please try again.', 'error');
            console.error(error);
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            onClick={closeAddCustomerModal}
        >
            <div
                className="card-base w-full max-w-2xl modal-content max-h-[92vh] overflow-y-auto"
                onClick={e => e.stopPropagation()}
            >
                <div className="p-5 border-b border-[var(--border-light)] dark:border-[var(--border-dark)] flex justify-between items-center sticky top-0 bg-white dark:bg-gray-800 z-10">
                    <div>
                        <h3 className="text-xl font-semibold">Add Franchise Client</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Onboard a PCD pharma partner with GSTIN, Drug License 20B/21B, Monopoly District &amp; Credit Limit
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={closeAddCustomerModal}
                        className="text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)] hover:text-red-500 cursor-pointer"
                    >
                        <i className="fas fa-times"></i>
                    </button>
                </div>
                <form onSubmit={handleSubmit} noValidate>
                    <div className="p-6 space-y-4">
                        {territoryWarning && (
                            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-700 rounded-lg text-rose-800 dark:text-rose-200 text-sm flex flex-wrap items-center justify-between gap-2">
                                <span>
                                    <i className="fas fa-ban mr-2"></i>
                                    {territoryWarning}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setFormData(prev => ({ ...prev, monopolyStatus: 'Non-Monopoly' }))}
                                    className="px-2.5 py-1 rounded bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                    Switch to Non-Monopoly
                                </button>
                            </div>
                        )}

                        {/* Firm Name & Proprietor */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    Firm / Business Name <span className="text-red-500">*</span>
                                </label>
                                <input type="text" name="firmName" value={formData.firmName} onChange={handleChange} className="input-style" required />
                                {errors.firmName && <p className="text-red-500 text-xs mt-1">{errors.firmName}</p>}
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    Proprietor / Contact Name <span className="text-red-500">*</span>
                                </label>
                                <input type="text" name="personName" value={formData.personName} onChange={handleChange} className="input-style" required />
                                {errors.personName && <p className="text-red-500 text-xs mt-1">{errors.personName}</p>}
                            </div>
                        </div>

                        {/* Contact Numbers & Email */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    Mobile (10-digit) <span className="text-red-500">*</span>
                                </label>
                                <input type="tel" name="contact" value={formData.contact} onChange={handleChange} className="input-style" maxLength={10} required />
                                {errors.contact && <p className="text-red-500 text-xs mt-1">{errors.contact}</p>}
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">Alternate Mobile</label>
                                <input type="tel" name="alternateContact" value={formData.alternateContact} onChange={handleChange} className="input-style" maxLength={10} />
                                {errors.alternateContact && <p className="text-red-500 text-xs mt-1">{errors.alternateContact}</p>}
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">Email (Optional)</label>
                                <input type="email" name="email" value={formData.email} onChange={handleChange} className="input-style" placeholder="orders@firm.in" />
                                {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email}</p>}
                            </div>
                        </div>

                        {/* State, District & Monopoly District */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    State / UT (36) <span className="text-red-500">*</span>
                                </label>
                                <select name="state" value={formData.state} onChange={handleChange} className="input-style" required>
                                    <option value="">Select State / UT</option>
                                    {indianStates.map(state => (
                                        <option key={state} value={state}>{state}</option>
                                    ))}
                                </select>
                                {errors.state && <p className="text-red-500 text-xs mt-1">{errors.state}</p>}
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    District <span className="text-red-500">*</span>
                                </label>
                                <select name="district" value={formData.district} onChange={handleChange} className="input-style" disabled={!formData.state} required>
                                    <option value="">Select District</option>
                                    {[...districts].sort().map(district => (
                                        <option key={district} value={district}>{district}</option>
                                    ))}
                                </select>
                                {errors.district && <p className="text-red-500 text-xs mt-1">{errors.district}</p>}
                            </div>
                        </div>

                        {/* Live Acquisition Hold / District Availability Banner */}
                        {selectedDistrictAvailability && formData.state && formData.district && (
                            <div
                                className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                                    selectedDistrictAvailability.availabilityStatus === 'Monopoly Reserved'
                                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                                        : selectedDistrictAvailability.availabilityStatus === 'Locked'
                                        ? 'bg-purple-50 dark:bg-purple-950/30 border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200'
                                        : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                                }`}
                            >
                                <span>
                                    {selectedDistrictAvailability.availabilityStatus === 'Monopoly Reserved' ? (
                                        <>
                                            <strong>
                                                Monopoly Reserved (Acquisition Hold - Expires in{' '}
                                                {Math.max(1, Math.ceil(selectedDistrictAvailability.hoursRemaining ?? 72))}h)
                                            </strong>{' '}
                                            · Held by {selectedDistrictAvailability.lockedByName} ({selectedDistrictAvailability.assignedTo})
                                        </>
                                    ) : selectedDistrictAvailability.availabilityStatus === 'Locked' ? (
                                        <>
                                            <strong>District Locked</strong> · {selectedDistrictAvailability.lockedByName} holds Monopoly
                                        </>
                                    ) : (
                                        <>
                                            <strong>{selectedDistrictAvailability.availabilityStatus}</strong> in {formData.district}, {formData.state}
                                        </>
                                    )}
                                </span>
                            </div>
                        )}

                        {/* Tier, Territory Status & Monopoly District */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-sm font-medium mb-1">Tier</label>
                                <select name="tier" value={formData.tier} onChange={handleChange} className="input-style">
                                    <option value="Platinum">Platinum</option>
                                    <option value="Gold">Gold</option>
                                    <option value="Silver">Silver</option>
                                    <option value="Bronze">Bronze</option>
                                    <option value="Dead">Dead</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">
                                    Territory Status <span className="text-red-500">*</span>
                                </label>
                                <select name="monopolyStatus" value={formData.monopolyStatus} onChange={handleChange} className="input-style" required>
                                    <option value="Non-Monopoly">Non-Monopoly</option>
                                    <option value="Monopoly">Monopoly</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">Monopoly District</label>
                                <select
                                    value={effectiveMonopolyDistrict}
                                    onChange={e => setMonopolyDistrict(e.target.value)}
                                    disabled={!formData.state || formData.monopolyStatus !== 'Monopoly'}
                                    className="input-style disabled:opacity-50"
                                >
                                    <option value="">
                                        {formData.monopolyStatus === 'Monopoly' ? 'Same as District' : 'N/A (Non-Monopoly)'}
                                    </option>
                                    {[...districts].sort().map(district => (
                                        <option key={district} value={district}>{district}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {/* PCD Compliance: GSTIN + Form 20B & 21B */}
                        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-3">
                            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Statutory Compliance (GSTIN &amp; Drug Licenses)
                            </p>
                            <div>
                                <label className="block text-xs font-medium mb-1">GSTIN (15-character)</label>
                                <input
                                    type="text"
                                    maxLength={15}
                                    value={gstin}
                                    onChange={e => {
                                        setGstin(e.target.value.toUpperCase());
                                        if (errors.gstin) setErrors(prev => ({ ...prev, gstin: undefined }));
                                    }}
                                    placeholder="27AABCU9603R1ZM"
                                    className="input-style uppercase font-mono text-sm"
                                />
                                {errors.gstin && <p className="text-red-500 text-xs mt-1">{errors.gstin}</p>}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium mb-1">Form 20B License #</label>
                                    <input
                                        type="text"
                                        value={dl20bNo}
                                        onChange={e => setDl20bNo(e.target.value)}
                                        placeholder="DL-20B-10421"
                                        className="input-style font-mono text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium mb-1">Form 20B Renewal Date</label>
                                    <input
                                        type="date"
                                        value={dl20bExpiry}
                                        onChange={e => setDl20bExpiry(e.target.value)}
                                        className="input-style text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium mb-1">Form 21B License #</label>
                                    <input
                                        type="text"
                                        value={dl21bNo}
                                        onChange={e => setDl21bNo(e.target.value)}
                                        placeholder="DL-21B-10422"
                                        className="input-style font-mono text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium mb-1">Form 21B Renewal Date</label>
                                    <input
                                        type="date"
                                        value={dl21bExpiry}
                                        onChange={e => setDl21bExpiry(e.target.value)}
                                        className="input-style text-sm"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Credit Limit, Credit Days, Transport & Assigned Executive */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-sm font-medium mb-1">Credit Limit (₹)</label>
                                <input
                                    type="number"
                                    min={0}
                                    step={10000}
                                    value={creditLimit}
                                    onChange={e => setCreditLimit(e.target.value)}
                                    className="input-style font-mono"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">Credit Days</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={180}
                                    value={creditDays}
                                    onChange={e => setCreditDays(e.target.value)}
                                    className="input-style font-mono"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium mb-1">Preferred Transport</label>
                                <input
                                    type="text"
                                    value={preferredTransport}
                                    onChange={e => setPreferredTransport(e.target.value)}
                                    placeholder="VRL / TCI Freight"
                                    className="input-style"
                                />
                            </div>
                        </div>

                        {/* Assigned Executive */}
                        <div>
                            <label className="block text-sm font-medium mb-1">
                                Assigned Executive <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="text"
                                list="add-customer-modal-owners"
                                value={ownerName}
                                onChange={(e) => {
                                    setOwnerName(e.target.value);
                                    setOwnerManuallySet(Boolean(e.target.value.trim()));
                                    if (ownerError) setOwnerError('');
                                }}
                                placeholder="Sneha M., Arjun V., Rajesh K., or custom name"
                                className="input-style"
                                required
                            />
                            <datalist id="add-customer-modal-owners">
                                {availableOwners.map((owner) => (
                                    <option key={owner} value={owner} />
                                ))}
                            </datalist>
                            {ownerError && <p className="text-red-500 text-xs mt-1">{ownerError}</p>}
                        </div>
                    </div>
                    <div className="p-5 border-t border-[var(--border-light)] dark:border-[var(--border-dark)] flex justify-end gap-3 sticky bottom-0 bg-white dark:bg-gray-800">
                        <button type="button" onClick={closeAddCustomerModal} className="btn-secondary cursor-pointer">
                            Cancel
                        </button>
                        <button type="submit" disabled={isSubmitting || Boolean(territoryWarning)} className="btn-primary flex items-center cursor-pointer">
                            {isSubmitting && <Spinner className="mr-2 h-4 w-4" />}
                            {isSubmitting ? 'Adding...' : 'Add Franchise Client'}
                        </button>
                    </div>
                </form>
            </div>
            <style>{`
                .input-style {
                  display: block; width: 100%; padding: 0.5rem 0.75rem; border-radius: 0.375rem;
                  background-color: var(--card-bg-light); border: 1px solid var(--border-light);
                  color: var(--text-primary-light);
                  transition: border-color 0.2s, box-shadow 0.2s;
                }
                .dark .input-style { background-color: var(--card-bg-dark); border-color: var(--border-dark); color: var(--text-primary-dark); }
                .input-style:focus { outline: none; border-color: var(--primary-light); box-shadow: 0 0 0 2px var(--primary-light, #0d6efd)30; }
                .dark .input-style:focus { border-color: var(--primary-dark); box-shadow: 0 0 0 2px var(--primary-dark, #2f81f7)30; }

                .btn-primary { padding: 0.5rem 1rem; font-weight: 500; color: white; background-color: var(--primary-light, #0d6efd); border-radius: 0.375rem; transition: background-color 0.2s; }
                .dark .btn-primary { background-color: var(--primary-dark, #2f81f7); }
                .btn-primary:hover { background-color: var(--primary-hover-light, #0b5ed7); }
                .dark .btn-primary:hover { background-color: var(--primary-hover-dark, #58a6ff); }
                .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }

                .btn-secondary { padding: 0.5rem 1rem; font-weight: 500; border: 1px solid var(--border-light); border-radius: 0.375rem; background-color: var(--card-bg-light); transition: background-color 0.2s, border-color 0.2s; }
                .dark .btn-secondary { border-color: var(--border-dark); background-color: var(--card-bg-dark); }
                .btn-secondary:hover { background-color: #f8f9fa; border-color: #ced4da; }
                .dark .btn-secondary:hover { background-color: #ffffff10; border-color: #484f58; }
            `}</style>
        </div>
    );
};

export default AddCustomerModal;
