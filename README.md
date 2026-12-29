# Next Charge
Electric car trip planner for India. Pick a start city, choose a destination, get charging stops.

## Folders
- `frontend/`: everything the browser gets. The app is in `src/`, and `seo.js` builds the extra pages.
- `backend/`: the API on Cloudflare (`src/`), the database (`migrations/`) and its settings (`wrangler.jsonc`, `.dev.vars`).
- `shared/`: the few things both must agree on: charger list, car list and the rules for judging reports. Nothing secret goes here, because browsers can read it.
- `scripts/`: tools that refresh the data. They aren't part of the live app.

The frontend talks to the backend only through `/api/...`. A test fails if either side uses the other's files.

## Running it
- `npm install`, then `npm start` to run the app, reports and database locally at http://localhost:5178
- For live-reloading while editing: `npm run api` in one terminal and `npm run dev` in another
- `npm test` runs the planner tests
- `npm run data` refreshes chargers from both open sources (no keys needed). Run `npm run amenities` afterwards
- `npm run amenities` adds food, toilets, rest areas, hotels, malls and fuel stations near each charger, from OpenStreetMap (ODbL). The free map servers are often busy: pass a folder (`npm run amenities -- <folder>`) to keep what was fetched and carry on later. Chargers in areas not fetched are marked `?` and the app says they aren't checked yet
- `npm run places` refreshes the town list from GeoNames
- `node scripts/check-routes.mjs` plans major routes across India and shows any data gaps

Main cities, getaways and popular spots are in `frontend/src/places.js`; other towns come from GeoNames (CC BY 4.0, keep the credit). Planner rules are in `frontend/src/planner.js`.

## Shared reports
- `backend/src/index.js` is the API, `backend/migrations/` the database, `shared/summary.js` the rules for judging reports.
- `frontend/src/checkin.js` asks "Are you at this charger?" and "How did it go?". `frontend/src/visits.js` remembers check-ins, directions and trip stops, on the phone only.
- A check-in needs the phone to be within 300 m (up to 500 m with weak GPS). The position is checked on the phone and never sent. After checking in, drivers can answer for 3 days.
- Drivers who tapped Get directions or "I'm driving this trip now" can answer without a check-in. Those reports are marked as not confirmed and never remove a charger.
- Stored per report: charger, answer, reason, whether they checked in, time and a random device ID. Answers given without signal are sent later.
- Chargers within 500 m of the route are placed left or right of it. Left is the driver's side in India; ones across the road count as 3 km longer and are picked only if there is no similar stop.
- "Use this station" in a charger's details makes it a stop (`use=` in the address). It is kept whatever the filters say, as long as the car can reach it. If it is out of range, the driver can raise the battery there, and the button works once the range covers it (`batteryFor` in `frontend/src/planner.js`).
- "Arrive with at least" (`arrive=` in the address, `reserve` in the planner) is 15% unless changed, from 10 to 50. It applies to every charging stop and the destination.
- "Chargers nearby" (`view=nearby`) lists the closest chargers by straight-line distance. It shows CCS2 of 15 kW or more, or unknown power, unless "All, with slow ones" (`all=1`) or the plug filter is used.
- One checked-in problem makes the planner prefer other stops. Two since the last checked-in success remove the charger for a week. "Busy" and "blocked" show for 3 hours and don't count as broken.
- Prompts only appear when the app is open. A web app can't notice an arrival in the background.
- Limits: 10 reports a minute per connection, 20 a day per device. Quick reports have no accounts, so a determined person could still fake reports.

## Reviews and Google sign-in
- Off until `GOOGLE_CLIENT_ID` is filled in: in `backend/wrangler.jsonc` for the live app, in `backend/.dev.vars` for this computer. It is public, not a secret. Quick reports never need an account.
- Get one at https://console.cloud.google.com: OAuth client ID, type "Web application". Under "Authorised JavaScript origins" add the live address, `http://localhost` and `http://localhost:5178`. No redirect address or client secret is needed.
- `backend/src/accounts.js` checks Google's signed note and keeps sessions (90 days, stored as a hash). We store Google's account number and the chosen name, never the email address.
- `backend/src/reviews.js` holds the rules: one review per person per charger, 10 chargers a day, 500 characters, no links, phone numbers or email addresses. Three reports from different people hide a review until a moderator looks at it.
- "Checked in here" comes from the phone, like quick reports, so a determined person could fake it.
- To become a moderator, sign in once, find your row with `npx wrangler d1 execute next-charge --remote -c backend/wrangler.jsonc --command "SELECT id, name, created FROM users"`, then run the same command with `UPDATE users SET admin = 1 WHERE id = '...'`. "Reviews to check" then shows under the reviews of any charger. Don't pick the row by name alone, because names can be anything.
- `/privacy/` is written in `frontend/seo.js`. Keep it true when something changes, and fill in `contact` there.

## Search engines and AI assistants
- `frontend/seo.js` holds the title, description, questions and site address. The build uses it for the page's tags and "about" section, and writes `robots.txt`, `sitemap.xml` and `llms.txt`.
- When the address changes, update `url` there. Paste Google or Bing verification codes there too.
- `frontend/seo-pages.js` builds a page for each main city and each popular route. After refreshing chargers with `npm run data`, run `npm run routes` too, so the trip pages match. Add or remove routes in `scripts/import-routes.mjs`.

## Going online (Cloudflare)
1. Create a free account at https://dash.cloudflare.com/sign-up
2. `npx wrangler login`
3. `npm run deploy` (updates the database, publishes and prints the web address)

Routes and live search can come from Geoapify (`backend/src/geoapify.js`). Put `GEOAPIFY_KEY=...` and `GEOAPIFY=on` in `backend/.dev.vars` to try it here. For the live app, run `npx wrangler secret put GEOAPIFY_KEY -c backend/wrangler.jsonc`, then set `GEOAPIFY` to `on` in `backend/wrangler.jsonc` and add the "Powered by Geoapify" credit its free plan requires. Until then, and whenever it fails, the free OSRM and Photon servers are used, which allow light use only.

## Charger data and licences
`shared/chargers.json` lists chargers with a known plug (letters in `frontend/src/plugs.js`). City counts and trips use CCS2 unless the driver picks other plugs. It merges:
- **EV Charge India** (ev.reclaim.city), ODbL. Mostly gathered from operator and carmaker locators (MG eHUB, Kia/Numocity, ChargeZone and others). Its publisher offers it under ODbL, but those companies may not have agreed. **Get legal advice or direct operator agreements before a commercial launch.**
- **Open Charge Map**, CC BY 4.0. Entries marked as coming from Google are dropped, because Google's terms don't allow reuse.

ODbL asks for visible credit and for the merged list to stay open, which is why the app links to the file. To drop the first source, pass an empty list for it in `scripts/import-chargers.mjs`.

How a route is chosen: `frontend/src/routes.js` asks for the fastest route and alternatives, then tries major cities on the way that no route passes, and keeps up to three. The app starts with the lowest total time, counting charging. Charging times (`frontend/src/charging.js`) are estimates from the car's range.

The address holds the whole trip (`frontend/src/url.js`): start, destination, route, filters, range, battery and open station. The driver's own position is only ever written as `here`.

`shared/cars.js` holds the cars and their highway ranges, from Autocar India's road tests. Add a car there; mark it `mixed` if only a combined figure exists.

Tapping an empty part of the map offers "Go here". The spot is named from the lists in the app (`frontend/src/spot.js`), without asking any server.

Search covers towns (`npm run places`), famous places from Wikidata (`npm run sights`) and, underneath, a live search through `backend/src/places.js`. The live search uses the free Photon server (photon.komoot.io, OpenStreetMap data), which allows light use only: replace it or run our own before promoting the app widely.
