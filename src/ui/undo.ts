// "Saved · Undo" after a change to the bot (owner, 2026-12-18: every save and delete can be taken back for a few
// seconds). The change is held on the device for UNDO.ms before it is sent, so Undo simply drops it.
import { UNDO } from '../config';
import type { Outbox } from '../sync/outbox';
import type { ChangeKind } from '../sync/types';
import { toast } from './toast';

export type UndoOutbox = Pick<Outbox, 'add' | 'undoable' | 'discard'>;

export interface UndoSave {
  kind: ChangeKind;
  path: string;
  body: unknown;
  /** The toast, e.g. "Fill-up saved". */
  message: string;
  /** After Undo, e.g. "Fill-up not saved". */
  undone: string;
  /** Runs after Undo dropped the change (e.g. reopen the form). */
  onUndo?(): void;
}

/** Undo for a change already added: drops it while it still waits; says so when it was already sent. */
export async function undoChange(outbox: Pick<Outbox, 'undoable' | 'discard'>, id: string): Promise<boolean> {
  if (!outbox.undoable(id)) return false;
  await outbox.discard(id);
  return true;
}

/** Adds the change with an Undo window and shows "message · Undo" for as long as the window lasts. Answers its id. */
export async function saveWithUndo(outbox: UndoOutbox, s: UndoSave, ms: number = UNDO.ms): Promise<string> {
  const id = await outbox.add(s.kind, s.path, s.body, { holdMs: ms });
  toast(s.message, {
    type: 'success', timeoutMs: ms,
    action: {
      label: 'Undo',
      onClick: () => {
        void undoChange(outbox, id).then((done) => {
          if (done) { toast(s.undone, { type: 'info' }); s.onUndo?.(); }
          else toast('Too late to undo: it was already sent.', { type: 'error' });
        });
      },
    },
  });
  return id;
}

/** Undo for a change kept only on this device (a cost, a mileage reading): `restore` puts it back as it was. */
export function localUndo(message: string, undone: string, restore: () => void, ms: number = UNDO.ms): void {
  toast(message, { type: 'success', timeoutMs: ms, action: { label: 'Undo', onClick: () => { restore(); toast(undone, { type: 'info' }); } } });
}
