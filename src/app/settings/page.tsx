'use client';
// Settings: light/dark, voice directions, installing the app.
import { useEffect, useState } from 'react';
import { useInstall } from '@/components/install';
import { useUI } from '@/components/ui';
import { getTheme, setTheme, type Theme } from '@/lib/theme';
import { say, setVoiceOn, voiceOn, voiceSupported } from '@/lib/voice';

const THEMES: { t: Theme; label: string; icon: string }[] = [
  { t: 'auto', label: 'Auto', icon: 'i-phone' },
  { t: 'light', label: 'Light', icon: 'i-sun' },
  { t: 'dark', label: 'Dark', icon: 'i-moon' },
];

export default function Settings() {
  const { toast } = useUI();
  const app = useInstall();
  // read after the page has loaded: the saved choices live on the phone
  const [theme, setThemeState] = useState<Theme>('auto');
  const [talk, setTalk] = useState(true);
  const [canTalk, setCanTalk] = useState(true);
  useEffect(() => { queueMicrotask(() => { setThemeState(getTheme()); setTalk(voiceOn()); setCanTalk(voiceSupported()); }); }, []);

  return (
    <section className="page"><div className="wrap settings">
      <h1>Settings</h1>

      <h2>Appearance</h2>
      <div className="seg" role="radiogroup" aria-label="Appearance">
        {THEMES.map(x => (
          <button key={x.t} role="radio" aria-checked={theme === x.t} className={theme === x.t ? 'on' : ''} onClick={() => { setTheme(x.t); setThemeState(x.t); }}>
            <svg><use href={'#' + x.icon} /></svg>{x.label}
          </button>
        ))}
      </div>
      <p className="hint">{theme === 'auto' ? 'Follows your phone: dark when your phone is in dark mode.' : theme === 'dark' ? 'Always dark, easier on the eyes at night.' : 'Always light, easiest to read in sunshine.'}</p>

      <h2>Voice directions</h2>
      <div className="setrow">
        <div><b>Speak the turns</b><small>{canTalk ? '“In 40 metres, turn right.” Spoken while you follow a trail.' : 'This browser can’t speak. Try Chrome.'}</small></div>
        <button className={'switch' + (talk ? ' on' : '')} role="switch" aria-checked={talk} aria-label="Speak the turns" disabled={!canTalk}
          onClick={() => { const on = !talk; setVoiceOn(on); setTalk(on); toast(on ? 'Voice directions on' : 'Voice directions off'); }}><i /></button>
      </div>
      {canTalk && talk && <button className="pill" style={{ marginTop: 10 }} onClick={() => say('In 40 metres, turn right. Look for the blue gate after the mosque.', true)}><svg><use href="#i-sound" /></svg>Test voice</button>}

      <h2>App</h2>
      <div className="setrow">
        <div><b>{app.installed ? 'Installed' : 'Install Where Am I'}</b><small>{app.installed ? 'It opens from your home screen and works offline.' : 'Opens from your home screen like any app, and works offline.'}</small></div>
        {!app.installed && <button className="primary pill" onClick={app.install}><svg><use href="#i-import" /></svg>Install</button>}
      </div>

      <h2>About</h2>
      <p className="hint">Map data © OpenStreetMap contributors. Map tiles by OpenFreeMap and OpenMapTiles. Addresses from OpenStreetMap Nominatim.</p>
    </div></section>
  );
}
