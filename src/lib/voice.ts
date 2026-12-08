// Spoken directions, using the phone's own text-to-speech (no server, works offline once the phone
// has a voice installed). Prefers a Nigerian English voice, then British, then any English.
// Browsers only let a page speak after you've tapped something on it; "Start trail" counts (see unlock()).

const KEY = 'voice';
let voice: SpeechSynthesisVoice | null = null;

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);
export const voiceSupported = () => !!synth();

export function voiceOn(): boolean {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setVoiceOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
  if (!on) synth()?.cancel();
}

function pickVoice() {
  const s = synth();
  if (!s) return;
  const all = s.getVoices();
  const find = (re: RegExp) => all.find(v => re.test(v.lang.replace('_', '-')));
  voice = find(/^en-NG/i) || find(/^en-GB/i) || find(/^en-(US|AU|IE|ZA|IN)/i) || find(/^en/i) || null;
}
if (typeof window !== 'undefined' && synth()) {
  pickVoice();
  synth()!.addEventListener?.('voiceschanged', pickVoice);
}

// Call from a tap (e.g. "Start trail"), so the browser lets this page talk from then on.
export function unlockVoice() {
  const s = synth();
  if (!s || !voiceOn()) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  s.speak(u);
}

// urgent: cut off whatever is being said (a turn happening now beats an earlier sentence)
export function say(text: string, urgent = false) {
  const s = synth();
  if (!s || !voiceOn() || !text) return;
  if (urgent) s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-GB';
  u.rate = 1; u.pitch = 1;
  s.speak(u);
}

// Distances as people say them: "40 metres", "250 metres", "1.2 kilometres"
export function spokenDist(m: number): string {
  if (m < 15) return 'a few metres';
  if (m < 100) return `${Math.round(m / 10) * 10} metres`;
  if (m < 1000) return `${Math.round(m / 50) * 50} metres`;
  const km = Math.round(m / 100) / 10;
  return `${km} kilometre${km === 1 ? '' : 's'}`;
}
