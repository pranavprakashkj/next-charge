# Next Charge
Electric car trip planner for India. Pick a start city, choose a destination, get charging stops.

- `npm install`, then `npm start` to run the app, reports and database locally at http://localhost:5178
- For live-reloading while editing: `npm run api` in one terminal and `npm run dev` in another
- `npm test` runs the planner tests
- `npm run data` refreshes chargers from both open sources (no keys needed). Run `npm run amenities` afterwards
- `npm run amenities` adds food, toilets, rest areas, hotels, malls and fuel stations near each charger, from OpenStreetMap (ODbL). The free map servers are often busy: pass a folder (`npm run amenities -- <folder>`) to keep what was fetched and carry on later. Chargers in areas not fetched are marked `?` and the app says they aren't checked yet
- `npm run places` refreshes the town list from GeoNames
- `node scripts/check-routes.mjs` plans major routes across India and shows any data gaps

Main cities, getaways and popular spots are in `src/places.js`; other towns come from GeoNames (CC BY 4.0, keep the credit). Planner rules are in `src/planner.js`.

## Shared reports
- `worker/index.js` is the API, `migrations/` the database, `src/summary.js` the rules for judging reports.
- `src/checkin.js` asks "Are you at this charger?" and "How did it go?". `src/visits.js` remembers check-ins, directions and trip stops, on the phone only.
- A check-in needs the phone to be within 300 m (up to 500 m with weak GPS). The position is checked on the phone and never sent. After checking in, drivers can answer for 3 days.
- Drivers who tapped Get directions or "I'm driving this trip now" can answer without a check-in. Those reports are marked as not confirmed and never remove a charger.
- Stored per report: charger, answer, reason, whether they checked in, time and a random device ID. Answers given without signal are sent later.
- Chargers within 500 m of the route are placed left or right of it. Left is the driver's side in India; ones across the road count as 3 km longer and are picked only if there is no similar stop.
- "Use this station" in a charger's details makes it a stop (`use=` in the address). It is kept whatever the filters say, as long as the car can reach it. If it is out of range, the driver can raise the battery there, and the button works once the range covers it (`batteryFor` in `src/planner.js`).
- "Chargers nearby" (`view=nearby`) lists the closest chargers by straight-line distance. It shows CCS2 of 15 kW or more, or unknown power, unless "All, with slow ones" (`all=1`) or the plug filter is used.
- One checked-in problem makes the planner prefer other stops. Two since the last checked-in success remove the charger for a week. "Busy" and "blocked" show for 3 hours and don't count as broken.
- Prompts only appear when the app is open. A web app can't notice an arrival in the background.
- Limits: 10 reports a minute per connection, 20 a day per device. There are no accounts, so a determined person could still fake reports.

## Search engines and AI assistants
- `seo.js` holds the title, description, questions and site address. The build uses it for the page's tags and "about" section, and writes `robots.txt`, `sitemap.xml` and `llms.txt`.
- When the address changes, update `url` there. Paste Google or Bing verification codes there too.
- `seo-pages.js` builds a page for each main city and each popular route. After refreshing chargers with `npm run data`, run `npm run routes` too, so the trip pages match. Add or remove routes in `scripts/import-routes.mjs`.

## Going online (Cloudflare)
1. Create a free account at https://dash.cloudflare.com/sign-up
2. `npx wrangler login`
3. `npm run deploy` (updates the database, publishes and prints the web address)

Routes and live search can come from Geoapify (`worker/geoapify.js`). Put `GEOAPIFY_KEY=...` and `GEOAPIFY=on` in `.dev.vars` to try it here. For the live app, run `npx wrangler secret put GEOAPIFY_KEY`, then set `GEOAPIFY` to `on` in `wrangler.jsonc` and add the "Powered by Geoapify" credit its free plan requires. Until then, and whenever it fails, the free OSRM and Photon servers are used, which allow light use only.

## Charger data and licences
`public/chargers.json` lists chargers with a known plug (letters in `src/plugs.js`). City counts and trips use CCS2 unless the driver picks other plugs. It merges:
- **EV Charge India** (ev.reclaim.city), ODbL. Mostly gathered from operator and carmaker locators (MG eHUB, Kia/Numocity, ChargeZone and others). Its publisher offers it under ODbL, but those companies may not have agreed. **Get legal advice or direct operator agreements before a commercial launch.**
- **Open Charge Map**, CC BY 4.0. Entries marked as coming from Google are dropped, because Google's terms don't allow reuse.

ODbL asks for visible credit and for the merged list to stay open, which is why the app links to the file. To drop the first source, pass an empty list for it in `scripts/import-chargers.mjs`.

How a route is chosen: `src/routes.js` asks for the fastest route and alternatives, then tries major cities on the way that no route passes, and keeps up to three. The app starts with the lowest total time, counting charging. Charging times (`src/charging.js`) are estimates from the car's range.

The address holds the whole trip (`src/url.js`): start, destination, route, filters, range, battery and open station. The driver's own position is only ever written as `here`.

`src/cars.js` holds the cars and their highway ranges, from Autocar India's road tests. Add a car there; mark it `mixed` if only a combined figure exists.

Tapping an empty part of the map offers "Go here". The spot is named from the lists in the app (`src/spot.js`), without asking any server.

Search covers towns (`npm run places`), famous places from Wikidata (`npm run sights`) and, underneath, a live search through `worker/places.js`. The live search uses the free Photon server (photon.komoot.io, OpenStreetMap data), which allows light use only: replace it or run our own before promoting the app widely.
