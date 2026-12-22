import type { WeatherSnapshot } from '../types';

const WEATHER_CACHE_KEY = 'neha_ai_weather_cache_v1';
const WEATHER_CITY_KEY = 'neha_ai_weather_city_v1';

export function loadCachedWeather(): WeatherSnapshot | null {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherSnapshot;
    if (typeof parsed?.temperatureC === 'number' && parsed?.city) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveCachedWeather(snap: WeatherSnapshot): void {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(snap));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedWeatherCity(): { name: string; lat: number; lon: number } | null {
  try {
    const raw = localStorage.getItem(WEATHER_CITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: string; lat?: number; lon?: number };
    if (parsed.name && typeof parsed.lat === 'number' && typeof parsed.lon === 'number') {
      return { name: parsed.name, lat: parsed.lat, lon: parsed.lon };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveWeatherCity(city: { name: string; lat: number; lon: number }): void {
  try {
    localStorage.setItem(WEATHER_CITY_KEY, JSON.stringify(city));
  } catch {
    // ignore storage errors
  }
}

export function describeWeatherCode(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code === 1) return 'Mainly Clear';
  if (code === 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Light Drizzle';
  if (code >= 56 && code <= 57) return 'Freezing Drizzle';
  if (code >= 61 && code <= 65) return 'Rainy';
  if (code >= 66 && code <= 67) return 'Freezing Rain';
  if (code >= 71 && code <= 77) return 'Snowfall';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 85 && code <= 86) return 'Snow Showers';
  if (code >= 95 && code <= 99) return 'Thunderstorm';
  return 'Fair';
}

export async function fetchWeatherByCoords(
  lat: number,
  lon: number,
  cityLabel?: string
): Promise<WeatherSnapshot> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}` +
    `&longitude=${encodeURIComponent(String(lon))}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m` +
    `&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Could not fetch weather right now.');
  }
  const data = (await res.json()) as {
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      weather_code?: number;
      is_day?: number;
    };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
    };
  };

  let resolvedCity = cityLabel || '';
  if (!resolvedCity) {
    try {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/reverse?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}&count=1`
      );
      if (geoRes.ok) {
        const geo = (await geoRes.json()) as {
          results?: Array<{ name?: string; admin1?: string }>;
        };
        const hit = geo.results?.[0];
        if (hit?.name) {
          resolvedCity = hit.admin1 ? `${hit.name}` : hit.name;
        }
      }
    } catch {
      // ignore reverse geocode failure
    }
  }

  const c = data.current ?? {};
  const code = typeof c.weather_code === 'number' ? c.weather_code : 0;
  const snap: WeatherSnapshot = {
    city: resolvedCity || 'Your Location',
    temperatureC: Math.round(c.temperature_2m ?? 0),
    feelsLikeC: Math.round(c.apparent_temperature ?? c.temperature_2m ?? 0),
    humidity: Math.round(c.relative_humidity_2m ?? 0),
    windKmh: Math.round(c.wind_speed_10m ?? 0),
    tempMaxC: Math.round(data.daily?.temperature_2m_max?.[0] ?? c.temperature_2m ?? 0),
    tempMinC: Math.round(data.daily?.temperature_2m_min?.[0] ?? c.temperature_2m ?? 0),
    condition: describeWeatherCode(code),
    code,
    isDay: (c.is_day ?? 1) === 1,
    updatedAt: Date.now(),
  };

  saveCachedWeather(snap);
  return snap;
}

export async function searchAndFetchWeather(cityQuery: string): Promise<WeatherSnapshot> {
  const cleaned = cityQuery.trim();
  if (!cleaned) {
    throw new Error('Please enter a city name.');
  }
  const geoRes = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleaned)}&count=1&language=en&format=json`
  );
  if (!geoRes.ok) {
    throw new Error('City lookup failed.');
  }
  const geo = (await geoRes.json()) as {
    results?: Array<{ name: string; latitude: number; longitude: number; country?: string }>;
  };
  const first = geo.results?.[0];
  if (!first) {
    throw new Error(`City "${cleaned}" not found.`);
  }
  saveWeatherCity({ name: first.name, lat: first.latitude, lon: first.longitude });
  return fetchWeatherByCoords(first.latitude, first.longitude, first.name);
}
