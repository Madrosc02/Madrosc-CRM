export interface WeatherData {
    temperature: number;
    description: string;
    iconCode: number;
}

const getWeatherDescription = (code: number): string => {
    if (code === 0) return 'Clear sky';
    if (code >= 1 && code <= 3) return 'Partly cloudy';
    if (code >= 45 && code <= 48) return 'Foggy';
    if (code >= 51 && code <= 55) return 'Drizzle';
    if (code >= 61 && code <= 65) return 'Rain';
    if (code >= 71 && code <= 77) return 'Snow';
    if (code >= 80 && code <= 82) return 'Rain showers';
    if (code >= 95 && code <= 99) return 'Thunderstorm';
    return 'Cloudy';
};

// Strictly India-locked Open-Meteo weather lookup.
export const fetchWeatherForDistrict = async (district: string): Promise<WeatherData | null> => {
    if (!district) return null;
    try {
        const geoResponse = await fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
                district,
            )}&count=5&language=en&format=json&countryCode=IN`,
        );
        const geoData = await geoResponse.json();
        const indiaMatch = (geoData?.results || []).find(
            (r: any) => String(r?.country_code || '').toUpperCase() === 'IN',
        );
        if (!indiaMatch) return null;

        const { latitude, longitude } = indiaMatch;
        const weatherResponse = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`,
        );
        const weatherData = await weatherResponse.json();

        if (weatherData?.current) {
            return {
                temperature: Math.round(Number(weatherData.current.temperature_2m)),
                description: getWeatherDescription(Number(weatherData.current.weather_code)),
                iconCode: Number(weatherData.current.weather_code),
            };
        }
        return null;
    } catch (error) {
        console.error('Failed to fetch weather:', error);
        return null;
    }
};
