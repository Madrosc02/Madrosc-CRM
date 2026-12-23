import { locationService } from './locationService';

export interface NewsItem {
    id: string;
    headline: string;
    timeAgo: string;
    type: 'health' | 'logistics' | 'business';
    url?: string;
    source?: string;
}

// Fetches strictly live, fresh headlines via /api/territory-intel (zero fabricated news).
export const fetchLocalNews = async (district: string, state: string): Promise<NewsItem[]> => {
    if (!district && !state) return [];
    const pulse = await locationService.getAreaPulse('', district, state);
    const items =
        pulse.newsBuckets.localState.length > 0
            ? pulse.newsBuckets.localState
            : pulse.newsBuckets.pharmaHealth;
    return items.slice(0, 4).map((item) => ({
        id: item.id,
        headline: item.title,
        timeAgo: item.relativeTime || item.time,
        type: item.scopeBadge === 'Pharma & Health' ? 'health' : 'business',
        url: item.url,
        source: item.source,
    }));
};
