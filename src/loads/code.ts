// The login code the bot gives (/app): 12 digits, typed as "1234 5678 9012" (an older bot: 8). Pure helpers.
import { LOADS } from '../config';

/** Digits only, at most CODE_DIGITS. */
export const cleanCode = (input: string): string => input.replace(/\D/g, '').slice(0, LOADS.codeDigits);

/** "123456789012" → "1234 5678 9012" (a partial code is grouped as far as it goes). */
export const formatCode = (input: string): string => cleanCode(input).match(/.{1,4}/g)?.join(' ') ?? '';

/** 12 digits, or 8 (an older bot's code). */
export const isCompleteCode = (input: string): boolean => {
  const n = cleanCode(input).length;
  return n === LOADS.codeDigits || n === LOADS.oldCodeDigits;
};

/** The name the bot lists this device under (/devices). */
export function deviceName(userAgent: string, isNative: boolean): string {
  if (isNative) return 'Phone app';
  if (/iPad/i.test(userAgent)) return 'iPad';
  if (/iPhone/i.test(userAgent)) return 'iPhone';
  if (/Android/i.test(userAgent)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(userAgent)) return /Mobile/i.test(userAgent) ? 'iPad' : 'Mac'; // an iPad can say "Macintosh"
  return 'Browser';
}
