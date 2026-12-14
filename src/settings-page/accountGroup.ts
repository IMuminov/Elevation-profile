// Settings → Account (log in or out of the load-board bot).
import { authHow, loadAuth } from '../loads/auth';
import { logOut } from '../sync/logout';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { toast } from '../ui/toast';

export function createAccountGroup(showMoney: () => void): { el: HTMLElement; refresh(): void } {
  const box = h('div', { class: 'ns-account' });
  const refresh = (): void => {
    const auth = loadAuth();
    box.replaceChildren(rowGroup([auth
      ? row({ title: 'Log out', subtitle: `Of the load-board bot on this device (logged in ${authHow(auth)})`, icon: 'x', onClick: () => { void logOut().then((done) => { if (done) { toast('Logged out.', { type: 'info' }); refresh(); } }); } })
      : row({ title: 'Log in with Telegram', subtitle: 'On the Weeks page (a code from the bot works too)', icon: 'share', onClick: showMoney })], { heading: 'Account' }));
  };
  refresh();
  return { el: box, refresh };
}
