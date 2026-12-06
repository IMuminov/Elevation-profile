/** Inline SVG icons (no icon font). Each returns a fresh decorative element. */
const PATHS = {
  settings:
    'M12 8.5A3.5 3.5 0 1 0 12 15.5 3.5 3.5 0 0 0 12 8.5zm8.4 4.3-1.9-.3a6.9 6.9 0 0 0-.6-1.4l1.1-1.6-1.4-1.4-1.6 1.1a6.9 6.9 0 0 0-1.4-.6L14.3 6h-2l-.3 1.9a6.9 6.9 0 0 0-1.4.6L9 7.4 7.6 8.8l1.1 1.6c-.3.4-.5.9-.6 1.4l-1.9.3v2l1.9.3c.1.5.3 1 .6 1.4l-1.1 1.6 1.4 1.4 1.6-1.1c.4.3.9.5 1.4.6l.3 1.9h2l.3-1.9c.5-.1 1-.3 1.4-.6l1.6 1.1 1.4-1.4-1.1-1.6c.3-.4.5-.9.6-1.4l1.9-.3z',
  play: 'M8 5v14l11-7z',
  stop: 'M6 6h12v12H6z',
  truck: 'M3 6h11v9H3zm11 3h4l3 3v3h-7zM7 17.5a1.5 1.5 0 1 0 .01 0zm10 0a1.5 1.5 0 1 0 .01 0z',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): HTMLElement {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" focusable="false"><path d="${PATHS[name]}"/></svg>`;
  return span;
}
