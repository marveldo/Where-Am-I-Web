'use client';
// The guide: pick what you want to do, then a few short steps, each with a moving picture of the screen.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

type SceneKey = 'here' | 'sendspot' | 'start' | 'walk' | 'mark' | 'finish' | 'upload' | 'link' | 'saved' | 'tostart' | 'follow' | 'off';
interface Step { scene: SceneKey; title: string; text: string }
interface Topic { id: string; label: string; icon: string; steps: Step[]; cta: { href: string; label: string } }

const TOPICS: Topic[] = [
  {
    id: 'record', label: 'Record a route', icon: 'i-trail', cta: { href: '/record', label: 'Record my first trail' },
    steps: [
      { scene: 'start', title: 'Start at the beginning', text: 'Stand where the route starts, like the bus stop, and tap Record a trail.' },
      { scene: 'walk', title: 'Walk or drive normally', text: 'The blue line follows you. Turns are found by themselves.' },
      { scene: 'mark', title: 'Mark the confusing bits', text: 'Tap Mark this spot and add a note or photo: “blue gate after the mosque”.' },
      { scene: 'finish', title: 'Finish at the door', text: 'Tap Finish & save. It’s named from the address and date for you.' },
    ],
  },
  {
    id: 'share', label: 'Send it to someone', icon: 'i-share', cta: { href: '/trails', label: 'Go to my trails' },
    steps: [
      { scene: 'upload', title: 'It uploads by itself', text: 'When you finish, the trail uploads once. No signal? It waits and tries again.' },
      { scene: 'link', title: 'Send the link', text: 'Open the trail, tap Share link and pick WhatsApp or SMS.' },
      { scene: 'saved', title: 'Works offline for them', text: 'They tap the link and the trail is saved on their phone, ready without data.' },
    ],
  },
  {
    id: 'follow', label: 'Follow a route', icon: 'i-right', cta: { href: '/trails', label: 'Pick a trail to follow' },
    steps: [
      { scene: 'tostart', title: 'Head to the start', text: 'Open a trail and tap Follow this trail. A dashed line leads you to the S.' },
      { scene: 'follow', title: 'Turn by turn', text: 'Your phone buzzes before each turn. The part you’ve passed disappears.' },
      { scene: 'off', title: 'Off track? You’ll know', text: 'Step off the route and it warns you and points you back.' },
    ],
  },
  {
    id: 'here', label: 'Find where I am', icon: 'i-target', cta: { href: '/', label: 'Show where I am' },
    steps: [
      { scene: 'here', title: 'Open Here', text: 'Allow location. Your street and area show in a few seconds.' },
      { scene: 'sendspot', title: 'Send your spot', text: 'Tap Share to send your address and a map link to anyone.' },
    ],
  },
];

const FAQ: [string, string][] = [
  ['Does it work without data?', 'Recording, your trails, marks and turn-by-turn all work offline. Only the map background and the street names need internet.'],
  ['Why did recording pause?', 'Inside buildings GPS gets too rough, so recording waits until you’re back outside. In a narrow street tap “I’m outside, keep recording”.'],
  ['Can I record from a car?', 'Yes. It works out from your speed whether you’re walking or driving. Turn alerts come earlier when you’re driving.'],
  ['Who can see my trail?', 'Only people you send the link to. Stop sharing turns the link off; copies already opened stay on those phones.'],
  ['Can I use GPX files?', 'Yes. Import GPX opens files from apps like OsmAnd, Organic Maps and Strava, and Export GPX saves one.'],
  ['How do I install it as an app?', 'In Chrome tap Install, or ⋮ → Install app. On iPhone: Share → Add to Home Screen. It then opens full screen and works offline.'],
];

export function GuideTour() {
  const [topic, setTopic] = useState(0);
  const [step, setStep] = useState(0);
  const t = TOPICS[topic], s = t.steps[step], last = step === t.steps.length - 1;
  const touch = useRef<number | null>(null);
  const go = (n: number) => setStep(Math.max(0, Math.min(t.steps.length - 1, n)));
  // with "reduce motion" on, show each picture as a still (its finished state) instead of a loop
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    scene.current?.querySelectorAll('svg').forEach(svg => { svg.pauseAnimations(); svg.setCurrentTime(2.6); });
  }, [topic, step]);

  return (
    <>
      <div className="gtopics" role="tablist" aria-label="What do you want to do?">
        {TOPICS.map((x, i) => (
          <button key={x.id} role="tab" aria-selected={i === topic} className={i === topic ? 'on' : ''} onClick={() => { setTopic(i); setStep(0); }}>
            <svg><use href={'#' + x.icon} /></svg>{x.label}
          </button>
        ))}
      </div>

      <div className="gcard" aria-live="polite"
        onTouchStart={e => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={e => {
          if (touch.current == null) return;
          const dx = e.changedTouches[0].clientX - touch.current; touch.current = null;
          if (Math.abs(dx) > 40) go(step + (dx < 0 ? 1 : -1));
        }}>
        <div className="gscene" ref={scene}><Scene key={t.id + step} k={s.scene} /></div>
        <div className="gbody">
          <small>Step {step + 1} of {t.steps.length}</small>
          <h2>{s.title}</h2>
          <p>{s.text}</p>
        </div>
        <div className="gnav">
          <button onClick={() => go(step - 1)} disabled={step === 0} aria-label="Previous step"><svg style={{ transform: 'scaleX(-1)' }}><use href="#i-chev" /></svg></button>
          <div className="gdots">
            {t.steps.map((_, i) => <button key={i} className={i === step ? 'on' : ''} aria-label={`Step ${i + 1}`} onClick={() => go(i)} />)}
          </div>
          {last
            ? <Link className="btn primary" href={t.cta.href}>{t.cta.label}</Link>
            : <button className="primary" onClick={() => go(step + 1)}>Next<svg><use href="#i-chev" /></svg></button>}
        </div>
      </div>

      <h2 className="gfaqh">Good to know</h2>
      <div className="gfaq">
        {FAQ.map(([q, a]) => <details key={q}><summary>{q}<svg><use href="#i-chev" /></svg></summary><p>{a}</p></details>)}
      </div>
    </>
  );
}

// ---- the moving pictures (300×190, drawn like the app's screens) ----
const BLUE = '#0a5cff', AMBER = '#ffb400', RED = '#e6261f', GREEN = '#0f9d58';
const Map = ({ children }: { children?: React.ReactNode }) => (
  <svg viewBox="0 0 300 190" role="img" aria-hidden="true">
    <rect width="300" height="190" rx="18" fill="var(--gmap)" />
    <g stroke="var(--groad)" strokeLinecap="round">
      <path d="M-10 140 L310 125" strokeWidth="12" /><path d="M70 -10 L85 200" strokeWidth="10" />
      <path d="M-10 55 L310 70" strokeWidth="8" /><path d="M225 -10 L215 200" strokeWidth="8" />
    </g>
    <rect x="105" y="80" width="90" height="36" rx="4" fill="var(--gblock)" />
    <rect x="240" y="82" width="70" height="34" rx="4" fill="var(--gblock)" />
    {children}
  </svg>
);
const Me = ({ x, y }: { x: number; y: number }) => (
  <g><circle cx={x} cy={y} r="13" fill={BLUE} opacity=".18" /><circle cx={x} cy={y} r="7" fill={BLUE} stroke="#fff" strokeWidth="3" /></g>
);
const L_PATH = 'M80 175 L78 62 L220 68';

function Scene({ k }: { k: SceneKey }) {
  switch (k) {
    case 'here': return (
      <Map>
        <circle cx="150" cy="80" r="30" fill="none" stroke={BLUE} strokeWidth="2" className="g-ping" />
        <path d="M150 104s22-20 22-38a22 22 0 1 0-44 0c0 18 22 38 22 38z" fill={BLUE} className="g-drop" />
        <circle cx="150" cy="66" r="8" fill="#fff" className="g-drop" />
        <g className="g-up"><rect x="40" y="128" width="220" height="48" rx="12" fill="var(--card)" />
          <rect x="54" y="139" width="120" height="10" rx="5" fill="var(--ink)" opacity=".85" /><rect x="54" y="156" width="170" height="8" rx="4" fill="var(--muted)" opacity=".5" /></g>
      </Map>
    );
    case 'sendspot': return (
      <svg viewBox="0 0 300 190" aria-hidden="true">
        <rect width="300" height="190" rx="18" fill="var(--soft)" />
        <g className="g-tap"><rect x="22" y="70" width="86" height="50" rx="14" fill={BLUE} /><text x="65" y="101" textAnchor="middle" fontSize="15" fontWeight="700" fill="#fff">Share</text></g>
        <path d="M118 95 H150" stroke="var(--muted)" strokeWidth="3" strokeDasharray="4 5" className="g-dash" />
        <g className="g-pop"><rect x="160" y="40" width="120" height="110" rx="16" fill="#dcf8c6" />
          <rect x="172" y="52" width="96" height="52" rx="8" fill="#cfe0ff" /><path d="M220 92s10-9 10-17a10 10 0 1 0-20 0c0 8 10 17 10 17z" fill={RED} />
          <rect x="172" y="112" width="80" height="8" rx="4" fill="#2b5a2b" opacity=".6" /><rect x="172" y="126" width="60" height="8" rx="4" fill="#2b5a2b" opacity=".4" /></g>
      </svg>
    );
    case 'start': return (
      <Map>
        <g><rect x="62" y="122" width="8" height="40" fill="var(--muted)" /><rect x="50" y="108" width="34" height="20" rx="4" fill={GREEN} /><text x="67" y="122" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">BUS</text></g>
        <Me x={80} y={172} />
        <g className="g-tap"><rect x="120" y="140" width="160" height="38" rx="12" fill={BLUE} />
          <text x="200" y="164" textAnchor="middle" fontSize="14" fontWeight="700" fill="#fff">Record a trail</text></g>
      </Map>
    );
    case 'walk': return (
      <Map>
        <path d={L_PATH} fill="none" stroke={BLUE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="260" strokeDashoffset="260">
          <animate attributeName="stroke-dashoffset" values="260;0;0" keyTimes="0;.8;1" dur="3.5s" repeatCount="indefinite" />
        </path>
        <g><circle r="13" fill={BLUE} opacity=".18" /><circle r="7" fill={BLUE} stroke="#fff" strokeWidth="3" />
          <animateMotion path={L_PATH} keyPoints="0;1;1" keyTimes="0;.8;1" calcMode="linear" dur="3.5s" repeatCount="indefinite" /></g>
        <g className="g-late"><circle cx="78" cy="62" r="12" fill="#fff" stroke={BLUE} strokeWidth="3" /><text x="78" y="67" textAnchor="middle" fontSize="13" fontWeight="800" fill={BLUE}>1</text></g>
      </Map>
    );
    case 'mark': return (
      <Map>
        <path d="M80 175 L78 90" fill="none" stroke={BLUE} strokeWidth="6" strokeLinecap="round" />
        <Me x={78} y={90} />
        <g className="g-drop2"><path d="M78 80 V48 h22 l-5 8 5 8 H78" fill={AMBER} stroke="#7a5600" strokeWidth="2" strokeLinejoin="round" /></g>
        <g className="g-pop"><rect x="125" y="22" width="155" height="96" rx="14" fill="var(--card)" />
          <rect x="137" y="34" width="56" height="44" rx="8" fill="#9cb3c9" /><path d="M137 70 l16-14 12 10 10-7 18 13 v6 h-56z" fill="#6d879f" />
          <rect x="201" y="38" width="66" height="8" rx="4" fill="var(--ink)" opacity=".8" /><rect x="201" y="52" width="58" height="7" rx="3.5" fill="var(--muted)" opacity=".5" />
          <rect x="201" y="64" width="44" height="7" rx="3.5" fill="var(--muted)" opacity=".5" />
          <text x="137" y="102" fontSize="12" fontWeight="600" fill="var(--muted)">Blue gate after the mosque</text></g>
        <g className="g-tap"><rect x="125" y="140" width="155" height="38" rx="12" fill={AMBER} /><text x="202" y="164" textAnchor="middle" fontSize="14" fontWeight="700" fill="#111">Mark this spot</text></g>
      </Map>
    );
    case 'finish': return (
      <Map>
        <path d={L_PATH} fill="none" stroke={BLUE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <g className="g-up"><rect x="20" y="70" width="260" height="110" rx="18" fill="var(--card)" />
          <text x="38" y="98" fontSize="15" fontWeight="800" fill="var(--ink)">Name this trail</text>
          <rect x="38" y="108" width="224" height="30" rx="8" fill="var(--soft)" stroke="var(--line)" />
          <text x="48" y="128" fontSize="12" fill="var(--ink)" className="g-type">To Ojota Bus Stop · 7 Dec</text>
          <rect x="172" y="146" width="90" height="26" rx="8" fill={BLUE} /><text x="217" y="164" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">Save trail</text></g>
      </Map>
    );
    case 'upload': return (
      <svg viewBox="0 0 300 190" aria-hidden="true">
        <rect width="300" height="190" rx="18" fill="var(--soft)" />
        <rect x="40" y="45" width="60" height="105" rx="12" fill="var(--card)" stroke="var(--line)" strokeWidth="2" />
        <path d="M52 120 L58 80 L88 82" fill="none" stroke={BLUE} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <circle r="5" fill={BLUE}><animateMotion path="M100 95 C140 60, 170 60, 205 80" dur="1.6s" repeatCount="indefinite" /></circle>
        <path d="M230 120a24 24 0 1 0-6-47 32 32 0 0 0-58 18 18 18 0 0 0 4 36z" fill="var(--card)" stroke={BLUE} strokeWidth="3" transform="translate(30 -5)" />
        <path d="M218 98 l9 9 17-17" fill="none" stroke={GREEN} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="g-late" />
      </svg>
    );
    case 'link': return (
      <svg viewBox="0 0 300 190" aria-hidden="true">
        <rect width="300" height="190" rx="18" fill="var(--soft)" />
        <g className="g-tap"><rect x="20" y="72" width="110" height="46" rx="14" fill="var(--card)" stroke="var(--line)" strokeWidth="2" />
          <text x="75" y="100" textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--ink)">Share link</text></g>
        <g className="g-pop"><rect x="150" y="34" width="132" height="122" rx="16" fill="#dcf8c6" />
          <rect x="162" y="46" width="108" height="56" rx="8" fill="#eef1f5" />
          <path d="M178 92 L178 60 L254 62" fill="none" stroke={BLUE} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="162" y="110" width="96" height="8" rx="4" fill="#2b5a2b" opacity=".7" /><rect x="162" y="124" width="70" height="8" rx="4" fill={BLUE} opacity=".7" />
          <rect x="162" y="138" width="50" height="6" rx="3" fill="#2b5a2b" opacity=".35" /></g>
      </svg>
    );
    case 'saved': return (
      <svg viewBox="0 0 300 190" aria-hidden="true">
        <rect width="300" height="190" rx="18" fill="var(--soft)" />
        <rect x="100" y="18" width="100" height="160" rx="16" fill="var(--card)" stroke="var(--line)" strokeWidth="2" />
        <rect x="110" y="30" width="80" height="80" rx="8" fill="var(--gmap)" />
        <path d="M124 98 L122 44 L178 48" fill="none" stroke={BLUE} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="110" y="120" width="60" height="8" rx="4" fill="var(--ink)" opacity=".8" /><rect x="110" y="134" width="44" height="7" rx="3.5" fill="var(--muted)" opacity=".5" />
        <g className="g-pop"><circle cx="200" cy="40" r="20" fill={GREEN} /><path d="M191 40 l6 6 12-12" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>
        <g className="g-late"><path d="M40 70 a40 40 0 0 1 40 0" fill="none" stroke="var(--muted)" strokeWidth="4" strokeLinecap="round" /><path d="M50 80 a24 24 0 0 1 20 0" fill="none" stroke="var(--muted)" strokeWidth="4" strokeLinecap="round" /><path d="M30 95 L90 55" stroke={RED} strokeWidth="4" strokeLinecap="round" /></g>
      </svg>
    );
    case 'tostart': return (
      <Map>
        <path d={L_PATH} fill="none" stroke={BLUE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M180 170 L84 172" stroke={BLUE} strokeWidth="3" strokeDasharray="6 6" className="g-dash" />
        <g><circle cx="80" cy="172" r="11" fill={GREEN} /><text x="80" y="176.5" textAnchor="middle" fontSize="12" fontWeight="800" fill="#fff">S</text></g>
        <g><circle r="13" fill={BLUE} opacity=".18" /><circle r="7" fill={BLUE} stroke="#fff" strokeWidth="3" />
          <animateMotion path="M190 170 L96 172" keyPoints="0;1;1" keyTimes="0;.75;1" calcMode="linear" dur="3s" repeatCount="indefinite" /></g>
      </Map>
    );
    case 'follow': return (
      <Map>
        <path d={L_PATH} fill="none" stroke={BLUE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="260" strokeDashoffset="0">
          <animate attributeName="stroke-dashoffset" values="0;-90;-90" keyTimes="0;.7;1" dur="3.5s" repeatCount="indefinite" />
        </path>
        <circle cx="78" cy="62" r="11" fill="#fff" stroke={BLUE} strokeWidth="3" /><text x="78" y="67" textAnchor="middle" fontSize="12" fontWeight="800" fill={BLUE}>1</text>
        <g><circle r="13" fill={BLUE} opacity=".18" /><circle r="7" fill={BLUE} stroke="#fff" strokeWidth="3" />
          <animateMotion path="M80 175 L79 85" keyPoints="0;1;1" keyTimes="0;.7;1" calcMode="linear" dur="3.5s" repeatCount="indefinite" /></g>
        <g><rect x="128" y="120" width="156" height="58" rx="14" fill="var(--card)" />
          <rect x="138" y="130" width="38" height="38" rx="10" fill={BLUE} /><path d="M149 160 v-10 a5 5 0 0 1 5-5 h11 m-5-5 5 5-5 5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <text x="186" y="148" fontSize="17" fontWeight="800" fill="var(--ink)">In 30 m</text><text x="186" y="166" fontSize="12" fontWeight="700" fill="var(--ink)">Turn right</text></g>
        <g className="g-buzz"><path d="M266 34 l6 6 m-2 -12 l8 8 m-24 -6 l6 6" stroke={AMBER} strokeWidth="3" strokeLinecap="round" /></g>
      </Map>
    );
    case 'off': return (
      <Map>
        <path d={L_PATH} fill="none" stroke={BLUE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M150 105 L130 66" stroke={BLUE} strokeWidth="3" strokeDasharray="6 6" className="g-late" />
        <g><circle r="13" fill={RED} opacity=".18" /><circle r="7" fill={BLUE} stroke="#fff" strokeWidth="3" />
          <animateMotion path="M140 66 L150 105" keyPoints="0;1;1" keyTimes="0;.5;1" calcMode="linear" dur="3s" repeatCount="indefinite" /></g>
        <g className="g-late"><rect x="20" y="130" width="260" height="46" rx="12" fill={RED} />
          <text x="150" y="150" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">You’re off the trail, about 40 m away</text>
          <text x="150" y="167" textAnchor="middle" fontSize="12" fontWeight="600" fill="#fff" opacity=".9">Head back towards the blue line</text></g>
      </Map>
    );
  }
}
