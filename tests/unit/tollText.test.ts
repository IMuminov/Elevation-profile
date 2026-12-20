import { describe, expect, it } from 'vitest';
import type { CandidateRow } from '../../src/tolls/rank';
import { tollText } from '../../src/tolls/compareView';

const row = (over: Partial<CandidateRow>): CandidateRow =>
  ({ tollKind: 'priced', tolls: 94.15, tollsMax: 94.15, unpriced: 0, estimated: 0, ...over }) as CandidateRow;

describe('tollText', () => {
  it('a verified total is plain', () => {
    expect(tollText(row({}))).toBe('$94');
  });
  it('a total with an estimated charge is marked ≈', () => {
    expect(tollText(row({ estimated: 1 }))).toBe('≈ $94');
    expect(tollText(row({ estimated: 1, tollKind: 'partial', unpriced: 1 }))).toBe('≈ $94 + 1 unpriced');
  });
  it('words are never marked', () => {
    expect(tollText(row({ estimated: 1, tollKind: 'free' }))).toBe('No tolls');
  });
});
