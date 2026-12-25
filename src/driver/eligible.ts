// Which trips the habits are learned from, and why the others are not.
import { DRIVER } from '../config';
import type { Trip } from '../work/types';
import { realTs } from './loadBand';

/** The note the work model puts on a trip whose times run into another's (src/work/model.ts). */
export const OVERLAP_NOTE = 'Times overlap another trip';

export type Eligibility = { ok: true; leftTs: number; arrivedTs: number } | { ok: false; reason: string };

export function eligibility(t: Pick<Trip, 'status' | 'pickup' | 'delivery' | 'miles' | 'notes'>, learnFromTs: number | null): Eligibility {
  const no = (reason: string): Eligibility => ({ ok: false, reason });
  if (t.status !== 'closed') return no('Not finished yet');
  const leftTs = realTs(t.pickup.depart), arrivedTs = realTs(t.delivery.arrive);
  if (leftTs === null || arrivedTs === null || arrivedTs <= leftTs) return no('No real time for leaving the shipper and reaching the receiver');
  if (t.notes.some((n) => n.text === OVERLAP_NOTE)) return no(OVERLAP_NOTE);
  if ((t.miles.coverage ?? 0) < DRIVER.minCoverage) return no('The recording covers too little of the drive');
  if (learnFromTs !== null && arrivedTs < learnFromTs) return no('Before the “Learn from” date');
  return { ok: true, leftTs, arrivedTs };
}
