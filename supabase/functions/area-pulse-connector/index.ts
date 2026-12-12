// Supabase Edge Function: area-pulse-connector
// Fetches Open-Meteo current + 5-day weather forecast and NewsData.io regional headlines,
// geocodes via indian_location_coords / Open-Meteo fallback, and caches in location_pulse_cache for 3 hours.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface PulseRequest {
  customerId?: string
  city?: string
  district?: string
  state?: string
  pincode?: string
  latitude?: number | null
  longitude?: number | null
  forceRefresh?: boolean
}

function getWeatherCondition(code: number): string {
  if (code === 0) return 'Clear Sky'
  if (code >= 1 && code <= 3) return 'Partly Cloudy'
  if (code >= 45 && code <= 48) return 'Foggy'
  if (code >= 51 && code <= 55) return 'Drizzle'
  if (code >= 61 && code <= 67) return 'Rain'
  if (code >= 71 && code <= 77) return 'Snow'
  if (code >= 80 && code <= 82) return 'Showers'
  if (code >= 95 && code <= 99) return 'Thunderstorm'
  return 'Clear'
}

function buildSeasonalTip(areaLabel: string, weather: any): string {
  const temp = typeof weather?.temperature === 'number' ? weather.temperature : null
  const cond = String(weather?.condition || '').toLowerCase()
  const rainLikely =
    /rain|drizzle|shower|thunder/.test(cond) ||
    (Array.isArray(weather?.forecast5d) && weather.forecast5d.some((d: any) => d.precipProb >= 45))

  if (rainLikely) {
    return `${areaLabel}: Wet spell expected — pitch antibiotics (MADRO-CEF), antipyretics, ORS & anti-fungal creams.`
  }
  if (temp !== null && temp >= 34) {
    return `${areaLabel}: High heat (${Math.round(temp)}°C) — push ORS electrolytes, PPIs (PANMAD-DSR) & prickly-heat derma SKUs.`
  }
  if (temp !== null && temp <= 17) {
    return `${areaLabel}: Cool/foggy spell (${Math.round(temp)}°C) — stock cough syrups, anti-allergics & winter cardio refills.`
  }
  const month = new Date().getUTCMonth()
  if (month >= 5 && month <= 8) {
    return `${areaLabel}: Monsoon demand window — prioritize pediatric anti-infectives, GI probiotics & dermatology stock.`
  }
  if (month >= 10 || month <= 1) {
    return `${areaLabel}: Winter peak — lead with respiratory, cough/cold syrups & chronic cardiac/diabetic refills.`
  }
  return `${areaLabel}: Steady seasonal demand — reinforce chronic cardio/diabetic (CARDIOMAD-AM) & PPI schemes.`
}

function buildFallbackNews(areaLabel: string, stateLabel: string) {
  const cleanArea = areaLabel || stateLabel || 'Regional'
  const cleanState = stateLabel || cleanArea
  return [
    {
      id: 'fb-1',
      title: `${cleanArea} chemists report uptick in chronic cardiac & gastro refill demand ahead of month-end`,
      source: 'Pharma Pulse Desk',
      time: 'Today',
      url: `https://news.google.com/search?q=${encodeURIComponent(`${cleanArea} pharma healthcare`)}`,
    },
    {
      id: 'fb-2',
      title: `${cleanState} drug control drive emphasizes timely Form 20B/21B wholesale license renewals`,
      source: 'Regulatory Watch',
      time: '1d ago',
      url: `https://news.google.com/search?q=${encodeURIComponent(`${cleanState} pharmacy healthcare`)}`,
    },
    {
      id: 'fb-3',
      title: `Clinic OPD footfall across ${cleanArea} boosts cefixime & PPI prescriber volume`,
      source: 'Channel Brief',
      time: '2d ago',
      url: `https://news.google.com/search?q=${encodeURIComponent(`${cleanArea} hospitals clinics`)}`,
    },
  ]
}

async function fetchWeatherOpenMeteo(lat: number, lon: number, resolvedPlace: string) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=5&timezone=auto`
  const res = await fetch(url)
  if (!res.ok) return null
  const data = await res.json()
  if (!data.current) return null

  const daily = data.daily || {}
  const dates: string[] = Array.isArray(daily.time) ? daily.time : []
  const forecast5d = dates.slice(0, 5).map((iso, idx) => {
    const parsed = new Date(`${iso}T00:00:00Z`)
    const dayLabel = Number.isNaN(parsed.getTime())
      ? iso
      : parsed.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    return {
      date: iso,
      dayLabel,
      condition: getWeatherCondition(Number(daily.weather_code?.[idx] ?? 0)),
      tempMax: Math.round(Number(daily.temperature_2m_max?.[idx] ?? data.current.temperature_2m)),
      tempMin: Math.round(Number(daily.temperature_2m_min?.[idx] ?? data.current.temperature_2m - 6)),
      precipProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
    }
  })

  return {
    temperature: Math.round(Number(data.current.temperature_2m)),
    condition: getWeatherCondition(Number(data.current.weather_code)),
    isDay: data.current.is_day === 1,
    humidity:
      data.current.relative_humidity_2m !== undefined
        ? Math.round(Number(data.current.relative_humidity_2m))
        : undefined,
    forecast5d,
    resolvedPlace,
  }
}

async function fetchNewsDataIo(areaLabel: string, stateLabel: string) {
  const apiKey = Deno.env.get('NEWSDATA_API_KEY')
  if (apiKey) {
    const query = `${areaLabel} ${stateLabel}`.trim()
    const url = `https://newsdata.io/api/1/latest?apikey=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(query)}&country=in&language=en&category=health,business`
    try {
      const res = await fetch(url)
      if (res.ok) {
        const json = await res.json()
        if (Array.isArray(json.results) && json.results.length > 0) {
          const items = json.results.slice(0, 3).map((item: any, idx: number) => ({
            id: `nd-${idx}-${item.article_id || idx}`,
            title: String(item.title || '').trim(),
            source: item.source_name || item.source_id || 'NewsData.io',
            time: item.pubDate
              ? new Date(item.pubDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
              : 'Recent',
            url: item.link || '#',
          }))
          return { items, isLive: true }
        }
      }
    } catch {
      // Fall through to RSS
    }
  }

  // Secondary free Google News RSS parse
  try {
    const q = encodeURIComponent(`${areaLabel} health OR pharma OR hospital`)
    const rssRes = await fetch(`https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`)
    if (rssRes.ok) {
      const xml = await rssRes.text()
      const matches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 3)
      if (matches.length > 0) {
        const items = matches.map((m, idx) => {
          const block = m[1]
          const titleRaw = /<title><!\[CDATA\[(.*?)\]\]><\/title>|<title>(.*?)<\/title>/i.exec(block)
          const linkRaw = /<link>(.*?)<\/link>/i.exec(block)
          const srcRaw = /<source[^>]*>(.*?)<\/source>/i.exec(block)
          const pubRaw = /<pubDate>(.*?)<\/pubDate>/i.exec(block)
          const title = (titleRaw?.[1] || titleRaw?.[2] || '').replace(/\s*-\s*[^-]+$/, '').trim()
          return {
            id: `rss-${idx}`,
            title,
            source: srcRaw?.[1]?.trim() || 'Regional News',
            time: pubRaw?.[1]
              ? new Date(pubRaw[1]).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
              : 'Recent',
            url: linkRaw?.[1]?.trim() || '#',
          }
        }).filter((it) => Boolean(it.title))
        if (items.length > 0) return { items, isLive: true }
      }
    }
  } catch {
    // Fall through
  }

  return { items: buildFallbackNews(areaLabel, stateLabel), isLive: false }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const authHeader = req.headers.get('Authorization')

    if (!supabaseUrl || !supabaseAnonKey || !authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing Supabase authorization context' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: userData, error: userErr } = await supabase.auth.getUser()
    if (userErr || !userData?.user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized caller' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const body = (await req.json()) as PulseRequest
    const city = (body.city || '').trim()
    const district = (body.district || '').trim()
    const state = (body.state || '').trim()
    const pincode = (body.pincode || '').trim()

    const areaLabel =
      [city, district, state].find((v) => v && !/^unknown$/i.test(v)) || 'India'

    const cacheKey = [
      city.toLowerCase(),
      district.toLowerCase(),
      state.toLowerCase(),
      pincode.toLowerCase(),
    ].join('|')

    // 1. Check 3-hour cache
    if (!body.forceRefresh && cacheKey !== '|||') {
      const { data: cached } = await supabase
        .from('location_pulse_cache')
        .select('*')
        .eq('cache_key', cacheKey)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle()

      if (cached) {
        return new Response(
          JSON.stringify({
            cacheHit: true,
            cachedAt: cached.cached_at,
            expiresAt: cached.expires_at,
            weather: cached.weather_json,
            news: cached.news_json || [],
            seasonalTip: cached.seasonal_tip,
            isFallbackWeather: cached.weather_json === null,
            isLiveNews: Boolean(cached.is_live_news),
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
    }

    // 2. Resolve coordinates (supplied -> SQL lookup table -> Open-Meteo Geocoding -> India fallback)
    let lat = typeof body.latitude === 'number' && Number.isFinite(body.latitude) ? body.latitude : null
    let lon = typeof body.longitude === 'number' && Number.isFinite(body.longitude) ? body.longitude : null
    let resolvedPlace = areaLabel

    if (lat === null || lon === null) {
      for (const candidate of [city, district, state].filter((v) => v && !/^unknown$/i.test(v))) {
        const { data: coordRow } = await supabase
          .from('indian_location_coords')
          .select('location_name, latitude, longitude')
          .ilike('location_name', candidate)
          .limit(1)
          .maybeSingle()
        if (coordRow) {
          lat = Number(coordRow.latitude)
          lon = Number(coordRow.longitude)
          resolvedPlace = coordRow.location_name
          break
        }
      }
    }

    if (lat === null || lon === null) {
      for (const candidate of [city, district, state].filter((v) => v && !/^unknown$/i.test(v))) {
        try {
          const geoRes = await fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(candidate)}&count=3&language=en&format=json`,
          )
          if (geoRes.ok) {
            const geoData = await geoRes.json()
            if (Array.isArray(geoData.results) && geoData.results.length > 0) {
              const india = geoData.results.find((r: any) => r.country_code === 'IN') || geoData.results[0]
              lat = Number(india.latitude)
              lon = Number(india.longitude)
              resolvedPlace = india.name || candidate
              break
            }
          }
        } catch {
          // Try next candidate
        }
      }
    }

    if (lat === null || lon === null) {
      lat = 22.9734
      lon = 78.6569
    }

    // Backfill coordinates onto customer row if customerId provided
    if (body.customerId) {
      await supabase
        .from('customers')
        .update({ latitude: lat, longitude: lon, geocoded_at: new Date().toISOString() })
        .eq('id', body.customerId)
    }

    const [weather, newsRes] = await Promise.all([
      fetchWeatherOpenMeteo(lat, lon, resolvedPlace),
      fetchNewsDataIo(areaLabel, state),
    ])

    const seasonalTip = buildSeasonalTip(areaLabel, weather)
    const nowIso = new Date().toISOString()
    const expiresIso = new Date(Date.now() + 3 * 3600 * 1000).toISOString()

    // 3. Persist into 3-hour cache table
    await supabase.from('location_pulse_cache').upsert({
      cache_key: cacheKey || 'india|||',
      city: city || null,
      district: district || null,
      state: state || null,
      pincode: pincode || null,
      latitude: lat,
      longitude: lon,
      weather_json: weather,
      news_json: newsRes.items,
      seasonal_tip: seasonalTip,
      is_live_news: newsRes.isLive,
      cached_at: nowIso,
      expires_at: expiresIso,
    })

    return new Response(
      JSON.stringify({
        cacheHit: false,
        cachedAt: nowIso,
        expiresAt: expiresIso,
        weather,
        news: newsRes.items,
        seasonalTip,
        isFallbackWeather: weather === null,
        isLiveNews: newsRes.isLive,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal pulse connector error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  }
})
