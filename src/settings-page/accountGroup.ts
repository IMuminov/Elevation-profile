// Settings → Appearance (night mode) and Account (log in or out of the load-board bot).
import { loadAuth, saveAuth } from '../loads/auth';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { toast } from '../ui/toast';
import { resolveTheme, setTheme } from '../util/theme';

export function createAppearanceGroup(): HTMLElement {
  const isDark = (): boolean => (document.documentElement.dataset.theme ?? resolveTheme()) === 'dark';
  const r = row({ title: 'Night mode', subtitle: 'Darker colours for the cab', icon: 'moon', toggle: { checked: isDark(), onChange: (on) => setTheme(on ? 'dark' : 'light') } });
  // the theme can also change elsewhere (a test, the system): keep the switch honest
  window.addEventListener('ep:theme', () => r.setAttribute('aria-checked', String(isDark())));
  return rowGroup([r], { heading: 'Appearance' });
}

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
