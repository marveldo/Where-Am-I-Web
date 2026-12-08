// Light or dark: follow the phone (auto), or always light / always dark. Saved on the phone.
// layout.tsx applies the saved choice before the first paint, so the screen never flashes.
export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'theme';
export const THEME_EVENT = 'wa-theme';

export function getTheme(): Theme {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; } catch { return 'auto'; }
}
export function setTheme(t: Theme) {
  try { if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* private mode */ }
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  window.dispatchEvent(new Event(THEME_EVENT));
}
// is the app showing dark right now?
export function isDark(): boolean {
  if (typeof window === 'undefined') return false;
  const t = getTheme();
  return t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
}
// call `fn` whenever light/dark changes (your choice here, or the phone's own setting while on auto)
export function onThemeChange(fn: () => void) {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  window.addEventListener(THEME_EVENT, fn); mq.addEventListener('change', fn);
  return () => { window.removeEventListener(THEME_EVENT, fn); mq.removeEventListener('change', fn); };
}
