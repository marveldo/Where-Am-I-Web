# Where Am I: web app (Next.js PWA)

Shows exactly where you are, and records your own walking route to places maps get wrong, so
someone else can follow it turn by turn. Installable on phones (PWA) and works offline.
Talks to the Drogon API in `where-am-i-server`.

## Run it

```bash
cp .env.example .env.local      # set API_URL to the Drogon API
npm install
npm run dev                     # http://localhost:3000
npm run build && npm start      # production (the service worker only runs here)
```

Phones only ever talk to this site: they call `/api/v1/...` here, and Next.js forwards each call to
`API_URL` (see `next.config.ts`). So the API doesn't need to be reachable from phones, and there's no
CORS to set up. `API_URL` is used both when the app is built (the forwarding) and while it runs (link
previews), so set it in your host's environment settings (Netlify or Vercel), which covers both, and
restart `npm run dev` after changing it.

Testing on a phone through ngrok: tunnel only the Next.js port. The API can stay on `127.0.0.1`.

GPS needs `https://` (or `localhost`). To try it on a phone during development, deploy a preview or use
`next dev --experimental-https`.

## How trails get to the server

Nothing is sent while you walk. The recording stays on the phone and is saved every few points, so
nothing is lost if the app closes.

1. **Finish & save**: the trail is saved on the phone, marked for upload, and sent once:
   `POST /trails`, then for each photo a signature and a direct upload to Cloudinary, then one
   `PUT /trails/{id}` to attach the photos.
2. No signal? It stays marked and uploads by itself when the phone is back online or the app is next opened.
3. After that the server only hears from this phone when you change something: rename (one `PUT`),
   stop sharing or delete (one `DELETE`).

Imported GPX files stay on the phone until you tap **Share link**.

Opening a shared link (`/t/<id>`) saves the trail, photos included, on the phone, so it can be
followed offline. The link page is rendered on the server so WhatsApp and SMS previews show the
trail's name, distance and turns.

## Layout

```
src/app/
  page.tsx              home: the map, where you are (address), your trails, Record
  trails/               all your trails, Import GPX
  trail/                one trail (?id=): map, steps, follow, share, export, rename, delete
  record/               recording
  follow/               turn-by-turn (?id=, &back=1 to go back the other way)
  guide/                how to use it
  t/[id]/               a shared link: link preview + saving it on the phone
  manifest.ts           PWA manifest
src/lib/
  geo.ts                distances, turn detection, GPS smoothing, route following
  db.ts                 storage on the phone (IndexedDB)
  gpx.ts                GPX export and import
  api.ts                the Drogon API
  sync.ts               uploads, sharing, receiving
  map.ts                the map (MapLibre): style, colours, route lines, pins, your dot
public/sw.js            service worker: offline screens, map tiles, photos
scripts/                copies MapLibre's worker into public/ before every dev/build
```

## The map

MapLibre GL JS draws vector tiles on the phone: smooth zoom, real rotation, tilt for sat-nav, a
dark map at night. The tiles come from [OpenFreeMap](https://openfreemap.org) (OpenStreetMap data,
free, no key, no usage limits). Our colours are laid over its Positron (day) and Dark (night) styles
in `src/lib/map.ts`.

The tile host is one setting. To move (another host, or your own Nigeria-only PMTiles file on cheap
storage), set `NEXT_PUBLIC_MAP_STYLE` and `NEXT_PUBLIC_MAP_STYLE_DARK` to the new style URLs and add
the host's name to `MAP_HOSTS` in `public/sw.js` (so its tiles are kept for offline use).

Offline with nothing saved yet, the map shows a plain background with your route and pins on it, and
fills in by itself when you're back online. Phones without WebGL 2 (roughly 7+ years old) get every
screen without the map.

Screens other than `/t/[id]` are static pages (the trail id is in `?id=`), so the service worker can
keep each one and the app opens offline.

## Fixed from the old app

- **Import GPX failing with an IDBDatabase error.** Mobile browsers close the storage connection
  while the app is in the background (e.g. while the file picker is open). The old app kept using the
  closed connection. Storage now reopens it and tries again.
- GPX files that use prefixed tags (`<gpx:trkpt>`) said "No route found".
- A GPX with no name of its own was named after its first waypoint.
- Importing the same file twice made duplicates. Now it opens the one you already have.
- Blank lines before the XML header broke the import.
- Export dropped non-English letters from the file name, and GPS accuracy.
