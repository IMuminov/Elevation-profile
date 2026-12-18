// Settings → Load-board bot: logged in (tap: log out, after a confirm) or not (tap: where to log in).
import { authHow, loadAuth } from '../loads/auth';
import { logOut } from '../sync/logout';
import { confirmAction } from '../ui/confirm';
import { row } from '../ui/listRow';
import { toast } from '../ui/toast';
import { setRowValue } from './truckGroup';

export function createAccountRow(showMoney: () => void): { el: HTMLElement; refresh(): void } {
  const el: HTMLElement = row({
    title: 'Load-board bot', icon: 'share', tint: 'sky', value: '',
    onClick: () => {
      const auth = loadAuth();
      if (!auth) { showMoney(); return; }
      confirmAction({
        title: 'Log out?', message: `This device stops reading and sending your loads and fill-ups (logged in ${authHow(auth)}). You can log in again at any time.`,
        confirmLabel: 'Log out', danger: true, opener: el,
        onConfirm: () => { void logOut().then((done) => { if (done) { toast('Logged out.', { type: 'info' }); refresh(); } }); },
      });
    },
  });
  el.dataset.setting = 'account';
  const refresh = (): void => {
    const on = loadAuth() !== null;
    setRowValue(el, on ? 'Logged in' : 'Log in');
    el.querySelector('.ns-row-value')?.setAttribute('data-tone', on ? 'ok' : 'muted');
  };
  refresh();
  return { el, refresh };
}
