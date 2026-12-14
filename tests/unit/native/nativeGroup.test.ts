import { describe, expect, it } from 'vitest';
import { recorderSubtitle } from '../../../src/settings-page/nativeGroup';

describe('recorderSubtitle', () => {
  it('names the state', () => {
    expect(recorderSubtitle({ running: true, recording: true, pendingRows: 0 })).toBe('Recording');
    expect(recorderSubtitle({ running: true, recording: false, pendingRows: 0 })).toBe('Waiting');
    expect(recorderSubtitle({ running: false, recording: false, pendingRows: 0 })).toBe('Stopped');
  });
  it('adds rows not sent yet', () => {
    expect(recorderSubtitle({ running: true, recording: true, pendingRows: 1 })).toBe('Recording · 1 row not sent yet');
    expect(recorderSubtitle({ running: false, recording: false, pendingRows: 12345 })).toBe('Stopped · 12,345 rows not sent yet');
  });
});
