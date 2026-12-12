// Settings → Account (log in or out of the load-board bot).
import { loadAuth, saveAuth } from '../loads/auth';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { toast } from '../ui/toast';

export function createAccountGroup(showMoney: () => void): { el: HTMLElement; refresh(): void } {
  const box = h('div', { class: 'ns-account' });
  const refresh = (): void => {
    const auth = loadAuth();
    box.replaceChildren(rowGroup([auth
      ? row({ title: 'Log out', subtitle: 'Of the load-board bot on this device', icon: 'x', onClick: () => { saveAuth(null); toast('Logged out.', { type: 'info' }); refresh(); } })
      : row({ title: 'Log in with Telegram', subtitle: 'On the Money page', icon: 'share', onClick: showMoney })], { heading: 'Account' }));
  };
  refresh();
  return { el: box, refresh };
}
