// The app's install file (PWA manifest), served at /manifest.webmanifest.
// It's a route rather than Next.js's manifest.ts so the page can link to it itself, with
// crossOrigin="use-credentials" (see layout.tsx): browsers fetch the manifest without cookies by
// default, and tunnels like ngrok's free plan then answer with their warning page instead of this
// file, so the browser silently decides the app can't be installed.
export const dynamic = 'force-static';

const manifest = {
  name: 'Where Am I',
  short_name: 'Where Am I',
  description: 'Shows your location, and records routes others can follow.',
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#0a5cff',
  theme_color: '#0a5cff',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

export function GET() {
  return new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/manifest+json' } });
}
