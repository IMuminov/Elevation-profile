// The bundled state outlines (public/states/), fetched once while driving needs them, then kept for the session.
import { STATE_LINES } from '../config';
import { fetchJson } from '../util/http';
import { parseStateShapes, type StateShape } from './stateLines';

export type StateShapesLoader = () => Promise<StateShape[]>;

export function createStateShapesLoader(
  get: (url: string) => Promise<unknown> = (url) => fetchJson<unknown>(url, { timeoutMs: STATE_LINES.fetchTimeoutMs }),
  url: string = STATE_LINES.url,
): StateShapesLoader {
  let p: Promise<StateShape[]> | null = null;
  return () => {
    p ??= get(new URL(url, document.baseURI).href).then((json) => {
      const shapes = parseStateShapes(json);
      if (!shapes) throw new Error('State outlines: unexpected file');
      return shapes;
    }).catch((e: unknown) => {
      p = null; // try again with the next route
      throw e;
    });
    return p;
  };
}
