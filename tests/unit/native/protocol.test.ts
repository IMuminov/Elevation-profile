import { describe, expect, it } from 'vitest';
import { decodeMessage, encodeRequest } from '../../../src/native/protocol';

describe('native protocol', () => {
  it('encodes a request with and without params', () => {
    expect(JSON.parse(encodeRequest(3, 'app.info'))).toEqual({ id: 3, method: 'app.info' });
    expect(JSON.parse(encodeRequest(4, 'screen.keepAwake', { on: true }))).toEqual({ id: 4, method: 'screen.keepAwake', params: { on: true } });
  });
  it('decodes a good reply', () => {
    expect(decodeMessage('{"id":7,"ok":true,"result":{"a":1}}')).toEqual({ kind: 'reply', id: 7, ok: true, result: { a: 1 } });
  });
  it('decodes an error reply', () => {
    expect(decodeMessage('{"id":7,"ok":false,"error":{"code":"bad_params","message":"Nope."}}')).toEqual({
      kind: 'reply', id: 7, ok: false, error: { code: 'bad_params', message: 'Nope.' },
    });
  });
  it('decodes an event', () => {
    expect(decodeMessage('{"event":"share.text","data":{"text":"x"}}')).toEqual({ kind: 'event', name: 'share.text', data: { text: 'x' } });
  });
  it('returns null for garbage', () => {
    for (const bad of [42, null, undefined, {}, 'not json', '[1]', '{}', '{"id":"1","ok":true}', '{"id":0,"ok":true}', '{"id":1}', '{"id":1,"ok":false}', '{"event":""}']) {
      expect(decodeMessage(bad)).toBeNull();
    }
  });
});
