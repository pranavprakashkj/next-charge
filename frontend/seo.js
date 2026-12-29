// Everything search engines and AI assistants read about the app. Edit the settings here, then deploy.
// The build uses this file to write the page's title, description and "about" section, plus robots.txt, sitemap.xml and llms.txt.
import { BROKEN, LOST } from './src/oops.js'
import { readFileSync } from 'node:fs'
import { networkOf, networks, unpack } from './src/chargers.js'
import { isCar } from './src/plugs.js'
import { km } from './src/geo.js'
import { CITIES } from './src/places.js'
import { buildPages, cityPath } from './seo-pages.js'

/* ---------- Settings ---------- */
export const SEO = {
  url: 'https://next-charge.ev-trip-planner.workers.dev', // change this when you get your own domain. No slash at the end.
  name: 'Next Charge',
  title: 'EV Charging Stations in India: Map and Trip Planner | Next Charge',
  description: 'Find EV fast charging stations near you and plan electric car trips across India, with charging stops chosen for your car’s range. Free, no sign-up.',
  contact: '', // an email address people can write to about privacy. It is shown publicly on the privacy page.
  // Codes from Google Search Console and Bing Webmaster Tools, if you verify with a meta tag.
  googleCode: '',
  bingCode: '',
}

/* ---------- Facts, counted from the charger list so they stay true ---------- */
const data = JSON.parse(readFileSync(new URL('../shared/chargers.json', import.meta.url), 'utf8'))
const everything = unpack(data), chargers = everything.filter(isCar), // pages count the CCS2 fast chargers
   n = x => x.toLocaleString('en-IN')
const total = `more than ${n(Math.floor((chargers.length - 1) / 100) * 100)}`
const date = new Date(`${data.fetched}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const cities = CITIES.slice(0, 12).map(c => {
  const near = chargers.filter(x => Math.abs(x.lat - c.lat) < 0.3 && km(x, c) <= 30)
  return { name: c.name, state: c.state, count: near.length, fast: near.filter(x => x.kw >= 60).length }
})
const size = new Map()
for (const c of chargers) size.set(networkOf(c), (size.get(networkOf(c)) ?? 0) + 1)
const biggest = networks(chargers).sort((a, b) => size.get(b) - size.get(a)).slice(0, 10).join(', ')

const ABOUT = `${SEO.name} is a free web app for electric car drivers in India. It lists ${total} car fast charging stations and plans trips with charging stops chosen for your car’s range and battery level.`
export const FAQ = [
  ['How do I find EV charging stations near me?', 'Select your town or use your current location. The map zooms in to the nearest car fast chargers, and you can filter them by charging speed, network and what is nearby, such as food or toilets.'],
  ['How do I plan a long electric car trip in India?', 'Choose where you start and where you’re going, then set your car’s real highway range and its battery level. You’ll see where to stop, how much battery you’ll arrive with, and a backup charger when one is within reach. If no listed charger is within reach, the app tells you.'],
  ['Which charging networks are included?', `Stations from many networks, including ${biggest}. You don’t need to pick one network, but you can filter by it.`],
  ['Which cars does it work for?', 'Electric cars that fast charge with a CCS2 plug, which most electric cars sold in India use. The map also shows Type 2, CHAdeMO, GB/T, Bharat AC, wall socket and scooter chargers, with a filter for each plug.'],
  ['Does it show whether a charger is working right now?', 'There is no live status from the charging networks. Drivers can check in at a station and report whether it worked, and recent reports are used when planning trips. Always check the network’s own app before you rely on a stop.'],
  ['Is it free, and do I need to install anything?', 'It’s free, and you don’t need to sign up to find chargers or plan trips. It runs in your browser, and you can add it to your phone’s home screen.'],
]

/* ---------- Output ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const page = `${SEO.url}/`, image = `${SEO.url}/share.png`
export const { cities: cityPages, trips: routePages, routes } = buildPages(chargers, esc, date)
const PAGES = [...cityPages, ...routePages].map(p => ({ ...p, title: `${p.title} | ${SEO.name}` }))
// What we keep about people. Change this whenever that changes.
const PRIVACY = { path: 'privacy/', crumb: 'Privacy', title: `Privacy | ${SEO.name}`, description: `What ${SEO.name} keeps about you, and how to delete it.`, body: `<h1>Privacy</h1>
    <p>You can find chargers and plan trips without an account.</p>
    <h2>Your location</h2>
    <p>Your phone checks whether you are at a charger. Only a yes or no is sent to us. If you plan a trip from where you are, the start is rounded to about 100 m and sent to the route service, without anything about who you are. The address of the page never holds your own location.</p>
    <h2>Quick reports</h2>
    <p>When you say whether a charger worked, we keep your answer, the time and a random ID for your browser. There is no name attached.</p>
    <h2>If you sign in to write reviews</h2>
    <p>Google confirms who you are. We keep a number from Google that identifies your account, the name you choose to show, your reviews, and any reviews you report. We don’t keep your email address, and we don’t see your Google password. Your name, review, and car if you add it, are public. A sign-in lasts up to 90 days and uses one cookie, which is only for keeping you signed in.</p>
    <h2>Deleting it</h2>
    <p>Open any charger, scroll to the reviews and choose “Delete my account”. That removes your account and reviews straight away. If an account was blocked for abuse, we keep only the number from Google, so it can’t simply sign up again.</p>
    <h2>Other services</h2>
    <p>The app runs on Cloudflare. Maps come from OpenFreeMap, routes from OSRM and place search from Photon. They receive the area, trip or words needed to answer. Google is contacted only when you choose to sign in or open Google Maps.</p>${SEO.contact ? `\n    <h2>Questions</h2>\n    <p>Write to <a href="mailto:${esc(SEO.contact)}">${esc(SEO.contact)}</a>.</p>` : ''}` }
const home = { path: '', title: SEO.title, description: SEO.description }
const head = (p = home) => {
  const here = page + p.path
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': p !== home ? [
    { '@type': 'WebPage', '@id': `${here}#page`, url: here, name: p.title, description: p.description, inLanguage: 'en-IN', dateModified: data.fetched, isPartOf: { '@id': `${page}#site` } },
    { '@type': 'BreadcrumbList', itemListElement: [[SEO.name, page], [p.crumb, here]].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) },
  ] : [
    { '@type': 'WebSite', '@id': `${page}#site`, url: page, name: SEO.name, inLanguage: 'en-IN' },
    { '@type': 'WebApplication', '@id': `${page}#app`, url: page, name: SEO.name, description: ABOUT, applicationCategory: 'TravelApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript', inLanguage: 'en-IN', image, isAccessibleForFree: true,
      areaServed: { '@type': 'Country', name: 'India' }, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
      featureList: ['Map of car fast charging stations in India', 'Electric car trip planner with charging stops', 'Filters for charging speed and network', 'Charger reports from drivers'] },
    { '@type': 'FAQPage', '@id': `${page}#faq`, mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ] }).replace(/</g, '\\u003c')
  const meta = (k, v, by = 'property') => `<meta ${by}="${k}" content="${esc(v)}">`
  return [`<title>${esc(p.title)}</title>`, meta('description', p.description, 'name'), `<link rel="canonical" href="${here}">`, meta('robots', 'index, follow, max-image-preview:large, max-snippet:-1', 'name'),
    SEO.googleCode && meta('google-site-verification', SEO.googleCode, 'name'), SEO.bingCode && meta('msvalidate.01', SEO.bingCode, 'name'),
    meta('og:type', 'website'), meta('og:site_name', SEO.name), meta('og:locale', 'en_IN'), meta('og:url', here), meta('og:title', p.title), meta('og:description', p.description),
    meta('og:image', image), meta('og:image:width', '1200'), meta('og:image:height', '630'), meta('og:image:alt', `${SEO.name}: EV fast chargers and trip planner for India`), meta('twitter:card', 'summary_large_image', 'name'),
    `<script type="application/ld+json">${json}</script>`].filter(Boolean).join('\n  ')
}
const links = (list, text) => `<ul class="links">${list.map(p => `<li><a href="/${p.path}">${esc(text(p))}</a></li>`).join('')}</ul>`
const directory = () => `<details><summary>EV charging by city</summary>${links(cityPages, p => p.name)}</details>
    <details><summary>Popular electric car trips</summary>${links(routePages, p => p.name)}</details>`
// Pages are plain HTML, so they open fast and every search engine and AI assistant can read them.
const html = (p, css) => `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#2a7a52">
  ${head(p)}
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  ${css.map(f => `<link rel="stylesheet" href="/${f}">`).join('\n  ')}
</head>
<body>
  <main class="page">
    <header><a class="brand" href="/">${esc(SEO.name)}</a></header>
    ${p.body}
    <footer>
      ${directory()}
      <p class="credit">Chargers from the <a href="https://ev.reclaim.city">EV Charge India dataset</a>, including © OpenStreetMap contributors (<a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>), and <a href="https://openchargemap.org">Open Charge Map</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). <a href="/chargers.json" download>Download our merged list</a> (ODbL). Routes by OSRM, © OpenStreetMap contributors. <a href="/privacy/">Privacy</a></p>
    </footer>
  </main>
</body>
</html>
`
const lost = css => `<!doctype html>
<html lang="en-IN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#2a7a52">
  <title>Page not found | ${esc(SEO.name)}</title>
  <meta name="robots" content="noindex">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  ${css.map(f => `<link rel="stylesheet" href="/${f}">`).join('\n  ')}
</head>
<body><main>${LOST}</main></body>
</html>
`
// If the app's own files don't load, for example just after an update, try once more, then say so.
const trouble = () => `<script>addEventListener('error', function (e) {
    if (!e.target || e.target.tagName !== 'SCRIPT') return
    var last = 0; try { last = +sessionStorage.getItem('ev-retry') || 0; sessionStorage.setItem('ev-retry', Date.now()) } catch (x) { last = Date.now() }
    if (Date.now() - last > 60000) return setTimeout(function () { location.reload() }, 3000)
    document.getElementById('app').innerHTML = ${JSON.stringify(BROKEN).replace(/</g, '\\u003c')}
    document.body.classList.add('stuck')
  }, true)</script>`
const about = () => `<section class="about" aria-labelledby="about">
    <h2 id="about">EV charging stations and trip planning for India</h2>
    <p>${esc(ABOUT)}</p>
    <h3>Fast chargers in major cities</h3>
    <table><thead><tr><th scope="col">City</th><th scope="col">Within 30 km</th><th scope="col">60 kW or faster</th></tr></thead>
    <tbody>${cities.map(c => `<tr><th scope="row"><a href="/${cityPath(c.name)}">${esc(c.name)}</a></th><td>${n(c.count)}</td><td>${n(c.fast)}</td></tr>`).join('')}</tbody></table>
    <p class="hint">Counted from open charger listings on ${date}.</p>
    ${directory()}
    <h3>Common questions</h3>
    ${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n    ')}
  </section>`

const files = () => ({
  'robots.txt': `# Search engines and AI assistants are welcome to read this site and use it in their answers.
User-agent: *
Content-Signal: search=yes, ai-input=yes
Allow: /
Disallow: /api/
Disallow: /*?from=

Sitemap: ${SEO.url}/sitemap.xml
`,
  'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[home, ...PAGES, PRIVACY].map(p => `  <url><loc>${page}${p.path}</loc><lastmod>${data.fetched}</lastmod></url>`).join('\n')}
</urlset>
`,
  'llms.txt': `# ${SEO.name}

> ${ABOUT}

- App: ${page}
- Area covered: all of India
- Plug types: CCS2 car fast chargers (the numbers here count these). The map also has ${n(everything.length - chargers.length)} places with other plugs: Type 2, CHAdeMO, GB/T, Bharat AC, wall sockets, Type 6 and Type 1.
- Networks include: ${biggest}
- Charger list last refreshed: ${date}

## Fast chargers within 30 km of major cities

${cities.map(c => `- ${c.name}${c.state === c.name ? "" : `, ${c.state}`}: ${n(c.count)} stations, ${n(c.fast)} of them 60 kW or faster`).join('\n')}

## City pages

${cityPages.map(p => `- [EV charging in ${p.name}](${page}${p.path}): ${p.description}`).join('\n')}

## Trip pages

${routePages.map(p => `- [${p.name} by electric car](${page}${p.path}): ${p.description}`).join('\n')}

## Common questions

${FAQ.map(([q, a]) => `### ${q}\n\n${a}`).join('\n\n')}

## Data

- [Merged charger list](${SEO.url}/chargers.json): JSON, Open Database License (ODbL) 1.0. Sources: EV Charge India dataset (including OpenStreetMap contributors) and Open Charge Map contributors (CC BY 4.0).
`,
})

export const seo = () => ({
  name: 'seo',
  transformIndexHtml: { order: 'pre', handler: html => html.replace('<!--seo-head-->', () => head()).replace('<!--trouble-->', () => trouble()).replace('<!--seo-about-->', () => about()) },
  generateBundle(_, bundle = {}) {
    const css = Object.keys(bundle).filter(f => /^assets\/index-.*\.css$/.test(f))
    this.emitFile({ type: 'asset', fileName: '404.html', source: lost(css) })
    for (const p of [...PAGES, PRIVACY]) this.emitFile({ type: 'asset', fileName: `${p.path}index.html`, source: html(p, css) })
    for (const [fileName, source] of Object.entries(files())) this.emitFile({ type: 'asset', fileName, source })
  },
})
