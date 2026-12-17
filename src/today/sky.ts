// The weather card on Today is tinted like the sky it reports (design "Calm with a terrain line", owner 2026-12-17).
// Pure: a WMO weather code and day/night → one of a few skies, each a CSS look in src/styles/today.css.

export type Sky = 'clear' | 'night' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm';

/** WMO code (Open-Meteo) → sky. Unknown codes read as cloudy. */
export function skyOf(code: number | null, isDay: boolean): Sky {
  if (code === null) return 'cloudy';
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code <= 1) return isDay ? 'clear' : 'night';
  return 'cloudy';
}
