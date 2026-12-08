// MapLibre draws the map with a background worker script. Serve it from our own site (so it's cached
// for offline use with everything else), copied from the installed package so the versions always match.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('node_modules/maplibre-gl/package.json', 'utf8'));
mkdirSync('public', { recursive: true });
copyFileSync('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', 'public/maplibre-gl-worker.mjs');
console.log(`copied maplibre-gl-worker.mjs (v${pkg.version}) to public/`);
