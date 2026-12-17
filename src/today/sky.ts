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

/** The line icon after the temperature (a 24-unit box, stroked): one per sky. */
export const SKY_ICON: Record<Sky, string> = {
  clear: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4',
  night: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  cloudy: 'M7 17a4.5 4.5 0 0 1 .7-8.9A6 6 0 0 1 19 9.8 3.7 3.7 0 0 1 18.2 17z',
  fog: 'M7 14a4.5 4.5 0 0 1 .7-8.9A6 6 0 0 1 19 6.8 3.7 3.7 0 0 1 18.2 14zM5 18h14M8 21.5h8',
  rain: 'M7 15a4.5 4.5 0 0 1 .7-8.9A6 6 0 0 1 19 7.8 3.7 3.7 0 0 1 18.2 15zM9 18l-1 3M13 18l-1 3M17 18l-1 3',
  snow: 'M7 15a4.5 4.5 0 0 1 .7-8.9A6 6 0 0 1 19 7.8 3.7 3.7 0 0 1 18.2 15zM8 19h.01M12 18h.01M16 19h.01M10 21.5h.01M14 21.5h.01',
  storm: 'M7 15a4.5 4.5 0 0 1 .7-8.9A6 6 0 0 1 19 7.8 3.7 3.7 0 0 1 18.2 15zM13 16l-3 4h4l-2 3',
};

export interface Drop { x1: number; y1: number; x2: number; y2: number; w: number }

/** What falls in the card (a 171 × 150 box): snow as round dots, rain as short slanted lines; nothing in a dry sky. */
export function dropsOf(sky: Sky, n = 44): Drop[] {
  const rain = sky === 'rain' || sky === 'storm';
  if (!rain && sky !== 'snow') return [];
  return Array.from({ length: n }, (_, i) => {
    const x = (i * 97 + 13) % 171, y = 8 + ((i * 53) % 130);
    return { x1: x, y1: y, x2: rain ? x - 5 : x + 0.01, y2: rain ? y + 13 : y, w: rain ? 1.6 : 3 + (i % 3) };
  });
}
