// Settings → Fuel model → Model calibration: the existing calibration card on its own screen. It reads the saved rows
// from the calibration store, so it needs no recorded day to be picked.
import type { TruckProfile } from '../truck/physics/profile';
import { h } from '../ui/dom';
import { infoRow } from '../ui/infoSheet';
import { confirmAction } from '../ui/confirm';
import { toast } from '../ui/toast';
import { CALIB_NOTE, renderCalibration } from '../trip/calibSection';
import { viewFor } from '../trip/calibLink';
import type { CalibStore } from '../trip/calibStore';

/** The calibration card plus "How this is worked out"; it redraws when the saved calibration changes. */
export function calibrationScreen(calib: CalibStore, prior: () => TruckProfile): HTMLElement {
  const box = h('div', { class: 'fp-calib-screen' });
  const paint = (): void => {
    const p = prior();
    box.replaceChildren(
      renderCalibration(viewFor(calib, p), p, {
        setEnabled: (on) => calib.setEnabled(on),
        forget: (ev?: Event) => {
          confirmAction({
            title: 'Forget the saved calibration?', message: 'The fill-up intervals saved on this device are removed, and the fuel estimates go back to the standard truck. They come back only by opening the recorded days again.',
            confirmLabel: 'Forget', danger: true, opener: ev?.currentTarget instanceof HTMLElement ? ev.currentTarget : null,
            onConfirm: () => { calib.clear(); toast('The saved calibration was forgotten.', { type: 'info' }); },
          });
        },
      }, { forgetArmed: false, matchedLoads: null, hasSaved: Object.keys(calib.get().rows).length > 0, compact: true }),
      infoRow([CALIB_NOTE]),
    );
  };
  const unsub = calib.subscribe(() => { if (box.isConnected) paint(); else unsub(); });
  paint();
  return box;
}
