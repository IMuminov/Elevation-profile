// The login code the bot gives (/app): 8 digits, typed as "1234 5678". Pure helpers.
import { LOADS } from '../config';

/** Digits only, at most CODE_DIGITS. */
export const cleanCode = (input: string): string => input.replace(/\D/g, '').slice(0, LOADS.codeDigits);

/** "12345678" → "1234 5678" (a partial code is grouped as far as it goes). */
export function formatCode(input: string): string {
  const d = cleanCode(input);
  return d.length > 4 ? `${d.slice(0, 4)} ${d.slice(4)}` : d;
}

export const isCompleteCode = (input: string): boolean => cleanCode(input).length === LOADS.codeDigits;

/** The name the bot lists this device under (/devices). */
export function deviceName(userAgent: string, isNative: boolean): string {
  if (isNative) return 'Phone app';
  if (/iPad/i.test(userAgent)) return 'iPad';
  if (/iPhone/i.test(userAgent)) return 'iPhone';
  if (/Android/i.test(userAgent)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(userAgent)) return /Mobile/i.test(userAgent) ? 'iPad' : 'Mac'; // an iPad can say "Macintosh"
  return 'Browser';
}
