import '@fontsource-variable/overpass'
import './style.css'
import { closest, loadChargers, matches, networkOf, networks } from './chargers.js'
import { CITIES, GETAWAYS, SPOTS, codeOf, find, loadSights, loadTowns, nearest } from './places.js'
import { km } from './geo.js'
import { locate } from './locate.js'
import { batteryFor, planTrip } from './planner.js'
import * as reports from './reports.js'
import * as checkin from './checkin.js'
import * as visits from './visits.js'
import { netNames, waysOut } from './options.js'
import { KINDS, around, kindName } from './amenities.js'
import { CARS, MAKES, findCar } from '../../shared/cars.js'
import { PLUGS, forTrip, isCar, plugName, plugText, tripPlugs } from './plugs.js'
import { spotAt } from './spot.js'
import { LEAST, lookup } from './lookup.js'
import * as review from './review.js'
import { dropdown } from './select.js'
import { mapsLinks } from './gmaps.js'
import { SETUP_MIN, totalHours } from './charging.js'
import { findRoutes } from './routes.js'
import { BROKEN } from './oops.js'
import { CAR, read, slug, write } from './url.js'
import { setupInstall } from './install.js'

const app = document.querySelector('#app')
let chargers = [], byId = new Map(), fetched = ''
const chargersReady = () => loadChargers().then(d => { if (!chargers.length) { chargers = d.list; fetched = d.fetched; byId = new Map(chargers.map(c => [c.id, c])) } })
const PLACES = [...CITIES, ...GETAWAYS]
let places = [...PLACES, ...SPOTS]
const townsReady = loadTowns().then(t => { places = t.all }).catch(e => console.error(e))
let sights = [] // famous places, for searching only
const sightsReady = townsReady.then(loadSights).then(s => { sights = s }).catch(e => console.error(e))
const search = (q, most) => find([...places, ...sights], q, most)
// Asks the live search after a short pause in typing. show(list) runs only if nothing new was typed since.
let asking = null, pause = 0
function searchMore(q, near, have, show) {
  clearTimeout(pause); asking?.abort()
  if (q.trim().length < LEAST) return
  pause = setTimeout(async () => {
    const mine = asking = new AbortController()
    try {
      const more = (await lookup(q, near, mine.signal)).filter(p => !have.some(h => km(h, p) < 1.5 && (h.name === p.name || h.kind === p.kind)))
      if (!mine.signal.aborted) show(more)
    } catch (e) { if (!mine.signal.aborted) { console.error(e); show([]) } }
  }, 450)
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch {} } }
const nearby = p => chargers.filter(c => isCar(c) && Math.abs(c.lat - p.lat) < 0.3 && km(c, p) <= 30).length
// flex: prefer matching chargers, but use others where a trip needs them.
const filters = { kw: 0, nets: [], extras: [], plugs: [], flex: false }
let useFilters = () => {}, goTo = () => {}, working = 0
const active = () => (filters.kw > 0) + (filters.nets.length > 0) + filters.extras.length + (filters.plugs.length > 0)
const filtered = () => active() > 0
const car = { ...CAR }
// trip is the chosen route. choices holds every route found for this journey, trip included.
let trip = null, choices = [], map = null, request = 0
// While a trip is planned or loading, the map leaves out chargers that couldn't be a stop because of their plug.
let forStops = false, nearText = () => {}, setView = () => {}
// Close by, a car driver mostly wants fast chargers. Slow ones show when asked for, or when the plug filter is used.
const nearFilters = () => (here.all || filters.plugs.length ? filters : { ...filters, plugs: ['c'], quick: true })
const redraw = () => { if (trip) render(); else if (here.near) nearText() }
const shown = () => (here.near ? nearFilters() : forStops ? tripFilters(filters) : filters)
function showFor(stops) { forStops = stops; map?.filter(shown(), false); nearText() }

/* ---------- The address ---------- */
// What the address describes. route is set only when the driver picks one, otherwise the quickest is used.
const here = { from: null, to: null, near: false, all: false, route: '', use: [], station: '' }
const known = name => PLACES.find(p => p.name === name)
const address = () => write({ ...here, filters, car }, known)
// step: true for a new screen, so the back button returns to the one before it.
function note(change, step = false) {
  if (('from' in change || 'to' in change) && !('use' in change)) here.use = [] // chosen for another trip
  Object.assign(here, change)
  const url = address()
  if (url === location.pathname + location.search) return
  try { history[step ? 'pushState' : 'replaceState'](null, '', url) } catch (e) { console.error(e) } // some browsers limit how often this may run
}
// Your own position stays in this tab only.
const tab = { get: () => { try { return JSON.parse(sessionStorage.getItem('ev-here')) } catch { return null } }, set: p => { try { sessionStorage.setItem('ev-here', JSON.stringify(p)) } catch {} } }
const CLOSE = '<button type="button" class="x" aria-label="Close"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'

/* ---------- 1. Choose where to start ---------- */
// dest: where they were going, kept for when they have picked a start.
let dest = null
function cityScreen(said = '', going = null) {
  map = null; trip = null; forStops = false; nearText = () => {}; request++; dest = going
  app.innerHTML = `<main class="cities">
    <header><p class="brand">Next Charge</p><h1>Where are you starting from?</h1>
    <p>Find EV fast chargers near you, or plan an electric car trip across India with charging stops worked out for you.</p></header>
    <label class="search"><span>Select a location</span><input id="q" type="search" autocomplete="off" placeholder="Town, sight or address"></label>
    <div class="here"><button id="close" class="primary">Find chargers near me</button><button id="here"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>Plan a trip from my location</button><button class="link at">I’m at a charger</button><p id="hereSaid" role="status">${said}</p></div>
    <div id="list" aria-live="polite"></div></main>`
  const q = app.querySelector('#q')
  q.oninput = () => cityList(q.value)
  app.querySelector('#here').onclick = () => startHere(false)
  app.querySelector('#close').onclick = () => startHere(true)
  app.querySelector('.at').onclick = checkin.find
  cityList('')
}
const count = p => { if (!chargers.length) return ''; const n = nearby(p); return n ? `${n} fast charger${n > 1 ? 's' : ''} listed` : 'None listed yet' }
const area = p => (p.kind !== undefined ? [p.kind, p.near && (p.kind ? `near ${p.near}` : p.near), p.state].filter(Boolean).join(', ').replace(', near', ' near') : p.district ? `${p.district}, ${p.state}` : p.state)
const remember = p => store.set('ev-city', JSON.stringify({ name: p.name, state: p.state, lat: p.lat, lon: p.lon }))
const startAt = p => { remember(p); begin(p) }
function begin(p, near = false) { note({ from: p, to: dest, near, all: false, route: '', station: '' }, true); planScreen(p, dest) }

// Finds the driver. say(text) shows progress or what went wrong. Gives back a place, or null.
// Not remembered for next time, because you may have moved by then.
async function findMe(say) {
  say('Finding where you are…')
  let pos
  try { pos = await locate() } catch (e) {
    say(e.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings, or choose a town instead.'
      : 'Your device didn’t share a location. Check that Location Services is on for this browser in your device settings, then try again.')
    return null
  }
  // Town names are only a label here, so don't wait long for them.
  await Promise.race([townsReady, new Promise(r => setTimeout(r, 2000))])
  const { latitude: lat, longitude: lon, accuracy } = pos.coords, at = { lat, lon }
  if (!nearest(places, at, 300)) { say('You seem to be outside India. That’s coming soon. You can still choose a town to plan from.'); return null }
  const town = nearest(places, at)
  return { ...at, name: 'Your location', mine: true, state: town?.state, near: town?.name, rough: accuracy > 2000 ? Math.round(accuracy / 1000) : 0 }
}
async function startHere(near) {
  const button = app.querySelector(near ? '#close' : '#here'), said = app.querySelector('#hereSaid')
  button.disabled = true
  const me = await findMe(t => { said.textContent = t })
  button.disabled = false
  if (!me || !button.isConnected) return // or they picked a town while waiting
  tab.set(me)
  begin(me, near)
}

const nothing = q => `<p class="none">We can’t find “${esc(q.trim())}”. Check the spelling or try the nearest bigger town. Places outside India are coming soon.</p>`
function cityList(q) {
  const list = app.querySelector('#list')
  if (!list) return
  let shown = PLACES
  if (!q.trim()) {
    const stones = from => `<ul class="stones">${from.map(c => `<li><button class="stone" data-i="${PLACES.indexOf(c)}"><span class="code" aria-hidden="true">${codeOf(c)}</span><b>${c.name}</b><span class="num">${chargers.length ? nearby(c) : '…'}</span><span class="unit">chargers</span></button></li>`).join('')}</ul>`
    list.innerHTML = `<p class="key">Car fast chargers listed within 30 km of each place.</p>${stones(CITIES.slice(0, 12))}<h2 class="group">Getaways</h2>${stones(GETAWAYS.slice(0, 12))}
      <p class="none">Going from somewhere else? Search above for any town in India.</p>`
  } else {
    const r = search(q, 12), rows = a => `<ul class="rows">${a.map(p => `<li><button data-i="${shown.indexOf(p)}"><b>${esc(p.name)}</b><span>${esc(area(p))}</span><span>${count(p)}</span></button></li>`).join('')}</ul>`
    const draw = (more, busy) => {
      shown = [...r.list, ...more]
      list.innerHTML = `${r.guess && r.list.length ? '<h2 class="group">Did you mean?</h2>' : ''}${r.list.length ? rows(r.list) : ''}${more.length ? `${r.list.length ? '<h2 class="group">More places</h2>' : ''}${rows(more)}` : busy ? '<p class="none">Searching more places…</p>' : r.list.length ? '' : nothing(q)}`
      list.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => startAt(shown[b.dataset.i]) })
    }
    draw([], q.trim().length >= LEAST)
    searchMore(q, null, r.list, more => { if (list.isConnected) draw(more, false) })
    return
  }
  list.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => startAt(shown[b.dataset.i]) })
}

// Search box with a list under it. current() is the place chosen now, and skip() one to leave out.
// first: { text, run }, an extra choice at the top of the list before anything is typed.
function placePicker(input, list, { current, skip, near, first }, onPick) {
  let options = [], on = -1, asked = ''
  const close = () => { list.hidden = true; on = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant') }
  const pick = p => { close(); if (p === first) return first.run(); input.value = p.name; onPick(p) }
  const same = () => input.value === current()?.name // untouched, so offer the usual places instead of searching for it
  const mark = i => {
    on = i
    list.querySelectorAll('[role=option]').forEach((o, n) => { o.setAttribute('aria-selected', n === i); if (n === i) o.scrollIntoView({ block: 'nearest' }) })
    input.setAttribute('aria-activedescendant', `${list.id}-${i}`)
  }
  const open = (more = [], busy = !same() && input.value.trim().length >= LEAST) => {
    const q = same() ? '' : input.value, no = skip(), r = q.trim() ? search(q, 20) : { list: PLACES }, own = [...(first && !q.trim() ? [first] : []), ...r.list.filter(p => !(p.name === no?.name && p.lat === no?.lat))]
    options = [...own, ...more]
    asked = input.value
    list.innerHTML = `${r.guess && own.length ? '<li class="tip" role="presentation">Did you mean?</li>' : ''}${options.map((p, i) => `${i === own.length && i ? '<li class="tip" role="presentation">More places</li>' : ''}<li role="option" id="${list.id}-${i}" aria-selected="false">${p === first ? `<b class="mine">${esc(p.text)}</b>` : `<b>${esc(p.name)}</b><span>${esc(area(p))}</span>`}</li>`).join('')}${busy ? '<li class="tip" role="presentation">Searching more places…</li>' : options.length ? '' : `<li class="tip" role="presentation">${nothing(q)}</li>`}`
    list.querySelectorAll('[role=option]').forEach((o, i) => { o.onmousedown = e => e.preventDefault(); o.onclick = () => pick(options[i]) })
    on = -1
    list.hidden = !list.innerHTML
    input.setAttribute('aria-expanded', String(!list.hidden))
    // Adds the live results without losing the one marked with the arrow keys.
    if (busy) searchMore(q, near(), own, found => { if (list.hidden || asked !== input.value) return; const was = on, top = list.scrollTop; open(found, false); if (was >= 0) mark(was); list.scrollTop = top })
  }
  input.oninput = () => { onPick(null); open() }
  input.onfocus = () => { if (list.hidden) { input.select(); if (!input.dataset.picked) open() } }
  input.onclick = () => { if (list.hidden) open() }
  input.onblur = close
  input.onkeydown = e => {
    if (e.key === 'Escape') close()
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) { e.preventDefault(); if (list.hidden) open(); mark((on + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length) }
    else if (e.key === 'Enter' && !list.hidden && on >= 0) { e.preventDefault(); pick(options[on]) }
  }
  // Accept a fully typed name without a tap, if it is clear which place it means.
  return () => { const r = search(input.value, 3).list.filter(p => p.name.toLowerCase() === input.value.trim().toLowerCase()); if (r.length === 1) pick(r[0]) }
}

/* ---------- 2. Plan the trip ---------- */
async function planScreen(from, dest = null) {
  request++; trip = null; choices = []; map = null; forStops = false
  let to = null
  app.innerHTML = `<main class="plan">
    <section class="panel">
      <header class="bar"><p class="brand">Next Charge</p><button id="change" class="link">Change city</button></header>
      <div class="tabs" role="group" aria-label="What to show"><button type="button" id="tabTrip">Plan a trip</button><button type="button" id="tabNear">Chargers nearby</button></div>
      <h1 id="title"></h1>
      <button class="link at">I’m at a charger</button>
      <form id="form">
        <div class="pick"><label for="from" id="fromLabel">From</label>
          <div class="entry"><input id="from" type="search" role="combobox" aria-expanded="false" aria-controls="fromList" aria-autocomplete="list" autocomplete="off" placeholder="Town, sight or address">
            <button type="button" class="locate" id="locate" aria-label="Use my current location" title="Use my current location"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/><path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22"/><circle class="f" cx="12" cy="12" r="2.6"/></svg></button></div>
          <ul id="fromList" class="found" role="listbox" aria-label="Places to start from" hidden></ul>
          <p class="hint" id="fromSaid" role="status">${from.near ? `Near ${esc(from.near)}, ${esc(from.state)}. ` : ''}${from.rough ? `Your device could only place you within about ${from.rough} km. If the map looks wrong, choose a town instead.` : ''}</p></div>
        <div class="trip"><div class="pick"><label for="to">Going to</label>
          <input id="to" type="search" role="combobox" aria-expanded="false" aria-controls="toList" aria-autocomplete="list" autocomplete="off" placeholder="Town, sight or address">
          <ul id="toList" class="found" role="listbox" aria-label="Places" hidden></ul><p id="toError" class="alert" role="alert" hidden>Choose a place from the list, or tap the map.</p>
          <p class="hint">Or tap any spot on the map.</p></div>
        <div id="model"></div>
        <label>Highway range on a full charge<output id="rangeOut"></output><input id="range" type="range" min="120" max="600" step="10" value="${car.range}"></label>
        <p class="hint" id="rangeHint"></p>
        <label>Battery when you leave<output id="startOut"></output><input id="start" type="range" min="20" max="100" step="5" value="${car.start}"></label>
        <label>Arrive with at least<output id="leastOut"></output><input id="least" type="range" min="10" max="50" step="5" value="${car.reserve}"></label>
        <p class="hint" id="leastHint"></p>
        <button class="primary">Plan trip</button></div>
      </form>
      <div id="result" aria-live="polite"></div>
      <div id="closest" hidden></div>
      <p class="credit">Chargers from the <a href="https://ev.reclaim.city" target="_blank" rel="noopener">EV Charge India dataset</a>, including © OpenStreetMap contributors (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL</a>), and <a href="https://openchargemap.org" target="_blank" rel="noopener">Open Charge Map</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), merged<span id="asof"></span>. <a href="/chargers.json" download>Download our merged list</a> (ODbL). Towns from <a href="https://www.geonames.org" target="_blank" rel="noopener">GeoNames</a> (CC BY 4.0), sights from <a href="https://www.wikidata.org" target="_blank" rel="noopener">Wikidata</a>. Place search by <a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon</a>. Places near chargers from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL). Routes by OSRM. <a href="/privacy/">Privacy</a></p>
    </section>
    <section class="mapwrap" aria-label="Map of chargers"><div id="map"></div>
      <button id="menu" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>Filters<span id="count" hidden></span></button>
      <p class="legend" id="near" role="status">Loading chargers…</p></section>
    <dialog id="sheet"></dialog>
    <dialog id="filterBox" aria-labelledby="filterTitle"><form method="dialog">
      ${CLOSE}<h2 id="filterTitle">Filters</h2>
      <fieldset><legend>Charging speed</legend><div class="chips speeds">${[[0, 'Any'], [30, '30+ kW'], [60, '60+ kW'], [120, '120+ kW']].map(([v, t]) => `<label><input type="radio" name="kw" value="${v}"><span>${t}</span></label>`).join('')}</div></fieldset>
      <div id="network"></div>
      <div class="plugs" role="group" aria-labelledby="plugTitle"><div class="top"><b id="plugTitle">Plugs <span id="plugCount"></span></b><button type="button" class="link" id="allPlugs"></button></div>
        <div class="grid">${PLUGS.map(p => `<label><input type="checkbox" name="plug" value="${p.id}"><span>${p.art}<b>${p.name}</b><i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4 8-9"/></svg></i></span></label>`).join('')}</div>
        <p class="hint" id="plugHint"></p></div>
      <fieldset><legend>At or near the charger</legend><div class="chips">${KINDS.map(([k, t]) => `<label><input type="checkbox" name="extra" value="${k}"><span>${t}</span></label>`).join('')}</div>
        <p class="hint">Many places aren’t mapped yet, so these can hide good stops.</p></fieldset>
      <div class="acts"><button type="button" class="link" id="clear">Clear all</button><button class="primary" id="done">Show chargers</button></div></form></dialog></main>`
  const $ = s => app.querySelector(s)
  const labels = () => { car.range = +$('#range').value; car.start = +$('#start').value; $('#rangeOut').textContent = `${car.range} km`; $('#startOut').textContent = `${car.start}%`
    car.reserve = +$('#least').value; $('#leastOut').textContent = `${car.reserve}%`
    $('#leastHint').textContent = `At every charging stop and at your destination. ${car.reserve > CAR.reserve ? 'More to spare if a charger is busy or broken, but often more stops.' : car.reserve < CAR.reserve ? 'This leaves little to spare if a charger is busy or broken.' : 'Raise it for more to spare if a charger is busy or broken.'}`
    const m = car.model, own = m && car.range !== m.range
    $('#rangeHint').textContent = !m ? 'Use what your car really does on a highway, not the brochure figure.' : own ? `You set this. For this car we suggest ${m.range} km.` : `${m.tested ? 'Measured in a highway road test by Autocar India.' : 'Our estimate, based on Autocar India road tests.'} An older battery, speed or a full load means less, so adjust it if you know better.` }
  dropdown($('#model'), { label: 'Your car', value: car.model?.id ?? '', groups: [{ items: [{ value: '', text: 'Not listed, or skip' }] }, ...MAKES.map(m => ({ label: m, items: CARS.filter(c => c.make === m).map(c => ({ value: c.id, text: `${c.make} ${c.name}` })) }))],
    onChange: v => {
      car.model = findCar(v)
      store.set('ev-car', car.model?.id ?? null)
      if (car.model) $('#range').value = car.model.range
      labels(); note({}); if (trip) render()
    } })
  const everyNetwork = { items: [{ value: '', text: 'All networks' }] }
  const network = dropdown($('#network'), { label: 'Networks', many: true, value: [], groups: [everyNetwork], onChange: () => box.onchange() })
  labels()
  scrollTo(0, 0) // the map is at the top on phones
  // The closest chargers, numbered as on the map.
  let most = 10
  const drawNear = () => {
    const box = $('#closest'), all = closest(chargers.filter(c => matches(c, shown())), from), within = all.filter(c => c.away <= 50), list = (within.length ? within : all.slice(0, 3)).slice(0, most)
    const kind = filters.plugs.length ? '' : `<div class="tabs fast" role="group" aria-label="Which chargers"><button type="button" data-all="" aria-pressed="${!here.all}">Fast (CCS2)</button><button type="button" data-all="1" aria-pressed="${here.all}">All, with slow ones</button></div>`
    box.innerHTML = `${kind}${!list.length ? '<p class="alert">No chargers match your filters. Try removing some.</p>' : `${within.length ? '' : '<p class="alert">None within 50 km. These are the closest.</p>'}<ol class="nearest">${list.map((c, i) => {
      const [k, t] = trust(c), use = filters.plugs.length || here.all ? c : forTrip(c, ['c'])
      return `<li><span class="n" aria-hidden="true">${i + 1}</span><div><h3><button class="link" data-id="${esc(c.id)}">${esc(c.name)}</button></h3><p><b>${c.away < 0.95 ? `${Math.max(1, Math.round(c.away * 10)) * 100} m` : `${c.away < 10 ? c.away.toFixed(1) : Math.round(c.away)} km`} away</b></p><p>${plugText(use)}</p><p class="around">${esc(around(c)[0])}</p><p class="trust ${k}">${t}</p>${busy(c)}<a class="go" data-go="${esc(c.id)}" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}" target="_blank" rel="noopener">Get directions</a></div></li>` }).join('')}</ol>${within.length > most ? '<button type="button" class="second" id="more">Show more</button>' : ''}<p class="hint">Distances are in a straight line, so the drive is usually longer.</p>`}`
    box.querySelectorAll('[data-id]').forEach(b => { b.onclick = () => openCharger(b.dataset.id) })
    box.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => visits.headed(b.dataset.go, Date.now() + 30 * 6e4) })
    box.querySelectorAll('[data-all]').forEach(b => { b.onclick = () => { most = 10; note({ all: !!b.dataset.all }); map?.filter(shown(), false); nearText(); box.querySelector('.fast [aria-pressed=true]')?.focus() } })
    const more = box.querySelector('#more')
    if (more) more.onclick = () => { const was = most; most += 10; drawNear(); box.querySelectorAll('[data-id]')[was]?.focus() }
    map?.mark(list, openCharger)
  }
  const view = () => {
    $('#title').textContent = here.near ? 'Chargers nearby' : 'Plan your trip'
    $('#fromLabel').textContent = here.near ? 'Near' : 'From'
    $('#tabNear').setAttribute('aria-pressed', String(here.near)); $('#tabTrip').setAttribute('aria-pressed', String(!here.near))
    $('.trip').hidden = $('#result').hidden = here.near
    $('#closest').hidden = !here.near
    $('.plan').classList.toggle('near', here.near)
    map?.resize()
  }
  // Swaps between planning a trip and the closest chargers, keeping the place, the filters and where they were going.
  // plan: false when a trip is about to be loaded anyway.
  setView = (near, plan = true) => {
    if (near === here.near) return
    note({ near, station: '' }, true)
    view()
    trip = null; request++; $('#result').innerHTML = ''
    map?.closeSpot(); map?.show(null, [], undefined, [], undefined, near || !plan)
    showFor(false)
    if (!near && plan && to) load(from, to)
  }
  $('#tabNear').onclick = () => setView(true)
  $('#tabTrip').onclick = () => setView(false)
  view()
  nearText = () => {
    if (!chargers.length) return
    const found = chargers.filter(c => Math.abs(c.lat - from.lat) < 0.3 && km(c, from) <= 30 && matches(c, shown())), n = found.length, quick = found.filter(isCar).length
    $('#near').innerHTML = n && filters.plugs.length && !filters.plugs.includes('c') ? `${n} matching charger${n > 1 ? 's' : ''} within 30 km` : n ? `${[quick && `<span class="dot">${quick} CCS2 fast</span>`, n > quick && `<span class="dot slow">${n - quick} other</span>`].filter(Boolean).join(' and ')} within 30 km` : `No ${filtered() ? 'matching ' : forStops ? 'CCS2 ' : ''}chargers within 30 km`
    $('#done').textContent = `Show chargers (${n} nearby)`
    $('#count').hidden = !filtered()
    $('#count').textContent = active()
    $('#menu').setAttribute('aria-label', filtered() ? `Filters, ${active()} on` : 'Filters')
    $('#clear').hidden = !filtered()
    if (here.near) drawNear()
  }
  const box = $('#filterBox')
  const showFilters = () => { // sets the menu to match the filters in use
    box.querySelector(`[name=kw][value="${filters.kw}"]`).checked = true
    network.set(filters.nets)
    box.querySelectorAll('[name=extra]').forEach(i => { i.checked = filters.extras.includes(i.value) })
    box.querySelectorAll('[name=plug]').forEach(i => { i.checked = !filters.plugs.length || filters.plugs.includes(i.value) })
    plugsText()
  }
  const plugsText = () => {
    const on = [...box.querySelectorAll('[name=plug]:checked')].map(i => i.value), use = tripPlugs(on)
    $('#plugCount').textContent = `(${on.length} of ${PLUGS.length})`
    $('#allPlugs').textContent = on.length === PLUGS.length ? 'Clear' : 'Select all'
    $('#plugHint').textContent = !on.length ? 'None selected, so every plug is shown.' : `Trips only use and show ${use.map(plugName).join(', ')} chargers${use[0] === 'c' ? ', the fast plug most electric cars here use. Type 6 is for scooters' : ''}.`
  }
  const setFilters = f => { Object.assign(filters, { flex: false }, f); note({}); showFilters(); nearText(); map?.filter(shown(), !here.near); if (trip) render() }
  useFilters = f => { setFilters(f); toResult() }
  const readPlugs = () => { const on = [...box.querySelectorAll('[name=plug]:checked')].map(i => i.value); return on.length === PLUGS.length ? [] : on }
  const none = () => { box.querySelectorAll('[name=plug]').forEach(i => { i.checked = false }); plugsText() }
  $('#allPlugs').onclick = () => { const all = $('#allPlugs').textContent === 'Clear'; setFilters({ ...filters, plugs: [] }); if (all) none() }
  box.onchange = () => { const cleared = !box.querySelector('[name=plug]:checked'); readBox(); if (cleared) none() }
  const readBox = () => setFilters({ plugs: readPlugs(), kw: +box.querySelector('[name=kw]:checked').value, nets: network.value, extras: [...box.querySelectorAll('[name=extra]:checked')].map(i => i.value) })
  box.onclick = e => { if (e.target === box || e.target.closest('.x')) box.close() }
  $('#menu').onclick = () => { showFilters(); box.showModal() }
  $('#clear').onclick = () => { setFilters({ kw: 0, nets: [], extras: [], plugs: [] }); $('#done').focus() }
  $('.at').onclick = checkin.find
  $('#change').onclick = () => { store.set('ev-city', null); const going = to ?? here.to; note({ from: null, to: null, route: '', station: '' }, true); cityScreen('', going) }
  $('#range').oninput = $('#start').oninput = $('#least').oninput = () => { labels(); if (trip) render() }
  $('#range').onchange = $('#start').onchange = $('#least').onchange = () => note({})
  // A new start redraws the screen around it. Where they're going stays, and the trip is planned again.
  const startFrom = p => {
    if (p.mine) tab.set(p); else remember(p)
    if (!to) settle()
    note({ from: p, to, route: '', station: '' }, true)
    planScreen(p, to)
  }
  const said = $('#fromSaid'), nowFrom = $('#from')
  nowFrom.value = from.name
  const useMine = async () => {
    nowFrom.value = from.name
    const me = await findMe(t => { said.textContent = t })
    if (me && nowFrom.isConnected) startFrom(me)
  }
  // Takes the place of the clear button while the box is empty.
  const locator = $('#locate')
  locator.onmousedown = e => e.preventDefault() // keeps the box as it is until the tap lands
  locator.onclick = () => { nowFrom.blur(); useMine() }
  const settleFrom = placePicker(nowFrom, $('#fromList'), { current: () => from, skip: () => to, near: () => from, first: { text: 'Use my current location', run: useMine } }, p => { if (p && !(p.name === from.name && p.lat === from.lat)) startFrom(p) })
  // Leaving the box with a name typed in full counts as choosing it. Anything else goes back to the start in use.
  const left = () => setTimeout(() => {
    if (!nowFrom.isConnected || nowFrom.value === from.name || [nowFrom, locator].includes(document.activeElement)) return
    const typed = nowFrom.value.trim()
    settleFrom()
    if (!nowFrom.isConnected) return
    nowFrom.value = from.name
    if (typed) said.textContent = `Choose a place from the list to change the start. Still starting from ${from.mine ? 'your location' : from.name}.`
  })
  nowFrom.addEventListener('blur', left)
  locator.addEventListener('blur', left)
  const settle = placePicker($('#to'), $('#toList'), { current: () => to, skip: () => from, near: () => from }, p => {
    to = p
    $('#toError').hidden = true
    if (!p || p.name !== here.to?.name || p.lat !== here.to?.lat) note({ to: p, route: '' }, !!p)
    if (trip || !p) { trip = null; request++; $('#result').innerHTML = ''; map?.show(null, []); showFor(false) }
  })
  $('#form').onsubmit = e => {
    e.preventDefault()
    if (nowFrom.value !== from.name) { settleFrom(); if (!nowFrom.isConnected) return }
    if (here.near) return nowFrom.blur()
    if (!to) settle()
    if (to) { $('#to').blur(); load(from, to) } else { $('#toError').hidden = false; $('#to').focus() }
  }
  // A destination chosen on the map. The old route goes, but the view stays where it is until the new one is ready.
  goTo = p => {
    setView(false, false)
    to = p; $('#to').value = p.name; $('#toError').hidden = true
    note({ to: p, route: '', station: '' }, true)
    if (trip) map?.show(null, [], undefined, [], undefined, true)
    return load(from, p)
  }
  const onSpot = (card, tapped, popup) => {
    const p = spotAt(tapped.at, tapped.label, tapped.reach, places, sights), gone = p && km(p, from) < 0.3
    card.innerHTML = `${CLOSE}<b>${esc(p ? p.name : 'Outside India')}</b><p>${!p ? 'Trips outside India are coming soon.' : gone ? 'This is where you’re starting from.' : esc(p.state ?? '')}</p>${p && !gone ? '<button type="button" class="primary go">Go here</button>' : ''}`
    card.querySelector('.x').onclick = () => popup.remove()
    const b = card.querySelector('.go')
    if (b) b.onclick = async () => { b.disabled = true; b.textContent = 'Finding the route…'; await goTo(p); popup.remove() }
  }
  if (dest) { to = dest; $('#to').value = dest.name; if (!here.near) load(from, dest) }
  const el = $('#map')
  reports.refresh().then(() => { if (here.near && el.isConnected) nearText() })
  try {
    const [{ createMap }] = await Promise.all([import('./map.js'), chargersReady().catch(e => console.error(e))])
    if (!el.isConnected) return
    if (chargers.length) {
      network.fill([everyNetwork, { items: networks(chargers).map(n => ({ value: n, text: n })) }])
      showFilters()
      const real = filters.nets.filter(n => networks(chargers).includes(n))
      if (real.length < filters.nets.length) setFilters({ ...filters, nets: real }) // from an old or mistyped link
      nearText()
    } else $('#near').textContent = 'We couldn’t load the chargers. Check your connection and reload.'
    if (fetched) $('#asof').textContent = ` ${fetched}`
    map = createMap(el, chargers, openCharger, from, shown(), onSpot)
    redraw()
  } catch (e) { console.error(e); if (el.isConnected) el.innerHTML = '<p class="nomap">The map could not load here. Trip planning still works.</p>' }
}

// Towns big enough to steer or name a route by, most important first.
const mainTowns = () => { const names = new Set(); return [...CITIES, ...places.filter(p => p.district !== undefined).slice(0, 300), ...GETAWAYS].filter(p => !names.has(p.name) && names.add(p.name)) }
const quickest = (list, plans) => list.map((t, i) => [plans[i].ok ? 0 : 1, totalHours(t, plans[i]), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0][2]
const toResult = () => {
  const title = app.querySelector('#result h2')
  if (!title) return
  title.tabIndex = -1
  title.focus({ preventScroll: true })
  app.querySelector('#result').scrollIntoView({ block: 'start' })
}

// Remembered while the app is open, so going back doesn't ask the route service again.
const asked = new Map()
async function routesFor(from, to) {
  const key = [from.lat, from.lon, to.lat, to.lon].join()
  if (!asked.has(key)) {
    // Routes are named after towns, so the town list comes first.
    asked.set(key, Promise.race([townsReady, new Promise(r => setTimeout(r, 4000))]).then(() => findRoutes(from, to, CITIES, mainTowns())))
    asked.get(key).catch(() => asked.delete(key))
    if (asked.size > 5) asked.delete(asked.keys().next().value)
  }
  return asked.get(key)
}

async function load(from, to) {
  const mine = ++request, box = app.querySelector('#result')
  trip = null
  showFor(true)
  box.innerHTML = '<p class="wait">Finding the route…</p>'
  try {
    const others = Promise.all([reports.refresh(), chargersReady()])
    others.catch(() => {})
    const found = await routesFor(from, to)
    await others
    if (mine !== request) return
    choices = found.map(r => ({ from, to, ...r }))
    // Start with the quickest route that can be charged all the way, counting time at chargers.
    const pool = poolFor(filters), spares = sparesFor(filters), plans = choices.map(t => planTrip(t, pool, car, spares))
    trip = choices.find(t => slug(t.name) === here.route) ?? choices[quickest(choices, plans)]
    render(plans)
    if (here.station && app.querySelector('#sheet').open && !app.querySelector('#sheet form')) openCharger(here.station) // opened by a link before the trip was ready
    app.querySelector('#result').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  } catch (e) {
    console.error(e)
    if (mine === request) box.innerHTML = '<p class="alert">We couldn’t plan this trip. Check your connection, then press Plan trip again.</p>'
    if (mine === request) { showFor(false); box.scrollIntoView({ block: 'nearest' }) }
  }
}

const time = h => { const m = Math.round(h * 60 / 5) * 5; return [m >= 60 && `${Math.floor(m / 60)} h`, (m % 60 || !m) && `${m % 60} min`].filter(Boolean).join(' ') }
const fives = h => Math.round(h * 12) / 12 // so rounded times still add up
function trust(c) {
  const { mine, shared } = reports.about(c.id)
  // Your own report leads only when nobody has said anything newer.
  if (mine && !(shared && shared.at > mine.at + 6e4)) {
    const others = shared?.status === 'down' && mine.status === 'down' ? shared.down - 1 : 0
    return mine.status === 'worked' ? ['good', `You reported it worked, ${reports.ago(mine.at)}`]
      : ['bad', `You reported a problem, ${reports.ago(mine.at)}${others > 0 ? `. ${others} other driver${others > 1 ? 's' : ''} did too` : ''}`]
  }
  if (shared && !shared.checked) return ['none', `${shared.status === 'worked' ? 'A driver says it worked' : shared.reason === 'missing' ? 'A driver says they couldn’t find it' : 'A driver says there was a problem'}, ${reports.ago(shared.at)} (unconfirmed)`]
  if (shared) return shared.status === 'worked' ? ['good', `Worked for a driver who checked in here, ${reports.ago(shared.at)}`]
    : ['bad', `${shared.down > 1 ? `${shared.down} drivers who checked in` : 'A driver who checked in'} ${shared.reason === 'missing' ? 'couldn’t find it' : 'reported a problem'}, ${shared.down > 1 ? 'latest ' : ''}${reports.ago(shared.at)}`]
  return ['none', 'No recent reports']
}
const busy = c => { const at = reports.about(c.id).busy; return at ? `<p>Busy or blocked ${reports.ago(at)}</p>` : '' }
const stone = (n, unit = 'km') => `<div class="km" aria-hidden="true"><b>${n}</b><span>${unit}</span></div>`

// The chargers a plan may use. With flex, the ones outside the filters are kept but marked.
// The plug always has to be one the driver chose.
const tripFilters = f => ({ ...f, plugs: tripPlugs(f.plugs) })
const narrows = f => f.kw > 0 || f.nets.length > 0 || f.extras.length > 0 || tripPlugs(f.plugs)[0] !== 'c' // can these filters cause a gap?
// Stations the driver chose are kept whatever the filters or reports say.
const poolFor = (f, use = here.use) => chargers.map(c => (f.flex || use.includes(c.id) || matches(c, tripFilters(f)) ? forTrip(c, tripPlugs(f.plugs)) : null)).filter(Boolean)
  .map(c => { const v = reports.about(c.id).verdict; return { ...c, pinned: use.includes(c.id), other: (f.flex || use.includes(c.id)) && !matches(c, tripFilters(f)), avoid: v === 'avoid' && !use.includes(c.id), doubt: v === 'doubt', worked: v === 'good' } }).filter(c => !c.avoid)
const sparesFor = f => (narrows(f) && !f.flex ? poolFor({ ...f, flex: true }) : undefined) // in trouble, any charger that fits will do
const chosen = f => `${[f.nets.length && esc(netNames(f.nets)), f.kw && `${f.kw} kW or faster`, tripPlugs(f.plugs)[0] !== 'c' && tripPlugs(f.plugs).map(plugName).join(' or ')].filter(Boolean).join(', ')} chargers${f.extras.length ? ` with ${f.extras.map(k => kindName(k).toLowerCase()).join(', ')} listed nearby` : ''}`.trim()

// Fills in the ways out of a gap: another route, or a filter change. Runs just after the plan shows, so the sliders stay smooth.
// Moves a slider for the driver, as if they had done it.
const setSlider = (id, value) => { const s = app.querySelector(id); s.value = value; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')) }
function offerWaysOut(box, mapLink, ours) {
  clearTimeout(working)
  working = setTimeout(() => {
    if (!box.isConnected || !trip) return
    const pool = poolFor(filters), ways = choices.map((t, i) => ({ t, i })).filter(x => x.t !== trip).map(x => ({ ...x, p: planTrip(x.t, pool, car) })).filter(x => x.p.ok)
      .map(x => ({ label: x.t.name.startsWith('Via') ? `Go v${x.t.name.slice(1)} instead` : 'Take the other route instead', note: stopsText(x.p), go: () => { pick(x.i); toResult() } }))
    // The smallest cut in what they want left at stops that gets them through.
    for (let least = car.reserve - 5; least >= 10; least -= 5) {
      const p = planTrip(trip, pool, { ...car, reserve: least })
      if (!p.ok) continue
      ways.push({ label: `Arrive with at least ${least}%`, note: `${stopsText(p)}${least < CAR.reserve ? '. Little to spare if a charger is busy or broken' : ''}`, go: () => { setSlider('#least', least); toResult() } })
      break
    }
    if (ours) {
      const count = new Map()
      for (const c of chargers) if (matches(c, { ...tripFilters(filters), nets: [] })) count.set(networkOf(c), (count.get(networkOf(c)) ?? 0) + 1)
      const nets = networks(chargers).sort((x, y) => (count.get(y) ?? 0) - (count.get(x) ?? 0))
      ways.push(...(waysOut(f => planTrip(trip, poolFor(f), car), filters, nets) ?? []).map(o => ({ label: o.label, note: `${o.stops ? `${o.stops} stop${o.stops > 1 ? 's' : ''}` : 'No stops needed'}${o.f.flex ? `, ${o.other} outside your filters` : ''}`, go: () => useFilters(o.f) })))
    }
    if (!ways.length) { box.innerHTML = `${ours ? '<p>Changing the filters won’t complete this trip either, because no listed charger covers this stretch.</p>' : ''}${mapLink}`; return }
    box.innerHTML = `<p><b>These changes complete the trip:</b></p>${ways.map((o, i) => `<button data-way="${i}"><b>${esc(o.label)}</b><span>${o.note}</span></button>`).join('')}`
    box.querySelectorAll('[data-way]').forEach(b => { b.onclick = () => ways[b.dataset.way].go() })
  }, 150)
}

const stopsText = p => (p.stops.length ? `${p.stops.length} stop${p.stops.length > 1 ? 's' : ''}` : 'No stops needed')
function pick(i) { const driving = trip.driving; trip = choices[i]; trip.driving = driving; note({ route: slug(trip.name) }, true); render() }
// One card for each route. The other routes are planned a moment later, so the sliders stay smooth.
let cards = '', drawing = 0
function drawRoutes(box, mine, plans) {
  clearTimeout(drawing)
  if (choices.length < 2) { cards = ''; return }
  const draw = () => {
    if (!box.isConnected || !trip) return
    const pool = poolFor(filters), all = plans ?? choices.map(t => (t === trip ? mine : planTrip(t, pool, car))), best = quickest(choices, all), focused = box.contains(document.activeElement)
    cards = choices.map((t, i) => { const p = all[i]; return `<button data-route="${i}" aria-pressed="${t === trip}"><b>${esc(t.name)}</b>${i === best && p.ok ? '<i>Quickest</i>' : ''}<span>${p.ok ? `<strong>${time(totalHours(t, p))}</strong> with charging, ${stopsText(p).toLowerCase()}` : '<em>Has a gap without chargers</em>'}</span><span>${Math.round(t.km)} km, ${time(t.hours)} driving</span></button>` }).join('')
    box.innerHTML = cards
    wire()
    map?.times(choices.map((t, i) => { const p = all[i], text = p.ok ? time(totalHours(t, p)) : 'Charger gap'; return { coords: t.coords, on: t === trip, text, note: i === best && p.ok ? 'Quickest' : '', label: `${t.name}: ${p.ok ? `${text} with charging` : 'has a gap without chargers'}` } }), pick)
    if (focused) box.querySelector('[aria-pressed=true]')?.focus()
  }
  const wire = () => box.querySelectorAll('[data-route]').forEach(b => { b.onclick = () => { if (choices[b.dataset.route] === trip) return; pick(+b.dataset.route); app.querySelector(`[data-route="${b.dataset.route}"]`)?.focus() } })
  if (plans) return draw()
  box.innerHTML = cards
  box.querySelectorAll('[data-route]').forEach(b => b.setAttribute('aria-pressed', choices[b.dataset.route] === trip))
  wire()
  drawing = setTimeout(draw, 200)
}

function render(plans) {
  const p = plans?.[choices.indexOf(trip)] ?? planTrip(trip, poolFor(filters), car, sparesFor(filters)), g = p.gap, n = p.stops.length, ours = g && narrows(filters) && !filters.flex
  const mid = g && trip.coords[Math.min(trip.coords.length - 1, Math.round(trip.coords.length * (g.from + Math.min(g.reach, g.to - g.from) * 0.8) / trip.km))]
  const mapLink = g ? `<p><a href="https://www.google.com/maps/search/EV+charging+station/@${mid[1].toFixed(4)},${mid[0].toFixed(4)},11z" target="_blank" rel="noopener">Look for chargers there on Google Maps</a></p>` : ''
  app.querySelector('#result').innerHTML = `
    <h2>${p.ok ? (n ? `${n} charging stop${n > 1 ? 's' : ''} to ${esc(trip.to.name)}` : `${esc(trip.to.name)} without charging`) : `We can’t plan all of this trip yet`}</h2>
    ${choices.length > 1 ? '<div class="routes" role="group" aria-label="Routes"></div>' : ''}
    <p class="sum">${Math.round(trip.km)} km. ${n && p.ok ? `About ${time(totalHours(trip, p))} in all: ${time(trip.hours)} of driving and ${time(fives(totalHours(trip, p)) - fives(trip.hours))} for charging stops.` : `About ${time(trip.hours)} of driving.`}${p.ok ? ` You arrive with about ${p.arrive}%.` : ''}${filtered() ? (filters.flex ? ` Using ${chosen(filters)} where possible.` : ` Using only ${chosen(filters)}.`) : ''}</p>
    <ol class="road">
      <li>${stone(0)}<div><h3>${esc(trip.from.name)}${trip.from.near ? `, near ${esc(trip.from.near)}` : ''}</h3><p>Leave with ${car.start}%</p></div></li>
      ${p.stops.map((s, i) => { const [k, t] = trust(s); return `<li class="stop">${stone(Math.round(s.at))}<div><h3><button class="link" data-id="${s.id}">${i + 1}. ${esc(s.name)}</button></h3>${s.pinned ? `<p class="mineStop">You chose this station. <button class="link" data-drop="${s.id}">Undo</button></p>` : ''}
        <p>Arrive with ${s.arrive}%, <b>charge for about ${time(s.minutes / 60)}</b> to reach ${s.leave}%</p><p>${plugText(s)}${s.off >= 1 ? `, about ${Math.round(s.off)} km off the route` : ''}</p>${s.side ? `<p>${s.side === 'near' ? 'On your side of the road' : 'Across the road, so you may need a U-turn'}</p>` : ''}${s.other ? `<p class="outside">Outside your filters${filters.nets.length && !filters.nets.includes(networkOf(s)) && s.network ? `: ${esc(networkOf(s))}` : ''}</p>` : ''}${around(s).map(x => `<p class="around">${esc(x)}</p>`).join('')}<p class="trust ${k}">${t}</p>${busy(s)}
        <p class="backup">${s.backup ? `Backup, about ${Math.max(1, Math.round(s.backup.away))} km away: <button class="link" data-id="${s.backup.id}">${esc(s.backup.name)}</button>${s.backup.other && !s.other ? '<span>Outside your filters</span>' : ''}` : 'No backup within reach'}</p></div></li>` }).join('')}
      ${g ? `<li class="gap">${stone('?')}<div><h3>${ours ? 'No charger matching your filters in reach' : car.reserve > CAR.reserve ? `No charger you can reach with ${car.reserve}% left` : 'No known car charger in reach'}</h3><p>From km ${g.from}, you can drive about ${g.reach} km before dropping below ${car.reserve}%. ${ours ? 'No charger that matches lets you continue from there.' : car.reserve > CAR.reserve ? 'No listed charger is close enough to keep that much.' : 'Our data has no usable charger for you to continue from there. One may exist that isn’t listed.'}</p>
        <div class="ways" aria-live="polite"><p>Checking other options…</p></div></div></li>` : ''}
      <li>${stone(Math.round(trip.km))}<div><h3>${esc(trip.to.name)}</h3>${p.ok ? `<p>Arrive with about ${p.arrive}%</p>` : ''}</div></li>
    </ol>
    ${n ? '<p class="note"><b>Call or check the network’s app before you rely on a stop.</b> Listings come from open community data and live status isn’t available. Hills, rain and speed also cut range.</p><p class="note">Charging times are estimates for ' + (car.model ? `the ${esc(car.model.name)}` : 'a typical car with this range') + ', plus '+ SETUP_MIN +' minutes a stop to park and plug in. The heat, a nearly full battery or a shared charger can make them longer. Driving times don’t include traffic.</p>' : p.ok ? '<p class="note">Hills, rain and speed cut range, so keep an eye on your battery.</p>' : ''}`
  if (n && p.ok) {
    // Roughly when they'd finish at each stop, so we know when to ask how it went.
    const save = () => { let spent = 0; visits.drive(p.stops.map(s => { spent += (s.minutes + SETUP_MIN) / 60; return { id: s.id, due: trip.driving + (trip.hours * s.at / trip.km + spent) * 36e5 } }), trip.driving) }
    const box = document.createElement('div')
    box.className = 'drive'
    const links = mapsLinks(p.stops, trip.to), open = (i, text) => `<a class="go" href="${esc(links[i])}" target="_blank" rel="noopener">${text}</a>`
    const told = () => { box.innerHTML = `<p role="status">Have a good trip. Next time you open the app, we’ll ask how the stops you’ve passed went.</p>${links.length > 1 ? `<p class="hint">Google Maps takes 9 stops at a time, so open the next part when you finish one.</p>${links.map((_, i) => open(i, `Part ${i + 1} in Google Maps`)).join('')}` : open(0, 'Open Google Maps again')}` }
    if (trip.driving) { save(); told() } else {
      box.innerHTML = `${open(0, 'I’m driving this trip now')}<p class="hint">Opens Google Maps with ${links.length > 1 ? 'the first part of your trip' : n > 1 ? `all ${n} charging stops` : 'your charging stop'}. We’ll ask how each stop went, to help the next driver.</p>`
      box.querySelector('a').onclick = () => { trip.driving = Date.now(); save(); setTimeout(told) } // after the link has opened
    }
    app.querySelector('.road').after(box)
  }
  if (g) offerWaysOut(app.querySelector('.ways'), mapLink, ours)
  if (choices.length > 1) drawRoutes(app.querySelector('.routes'), p, plans)
  if (reports.isOnline() === false) app.querySelector('.sum').insertAdjacentHTML('afterend', '<p class="alert">We couldn’t load other drivers’ reports, so this plan doesn’t include them.</p>')
  const missed = here.use.filter(id => byId.has(id) && !p.stops.some(s => s.id === id))
  if (missed.length) app.querySelector('.sum').insertAdjacentHTML('afterend', missed.map(id => `<p class="alert">${esc(byId.get(id).name)} doesn’t fit this trip any more, so we left it out. <button class="link" data-drop="${esc(id)}">Remove it</button></p>`).join(''))
  app.querySelectorAll('#result [data-drop]').forEach(b => { b.onclick = () => { useStation(b.dataset.drop, false); toResult() } })
  app.querySelectorAll('#result [data-id]').forEach(b => { b.onclick = () => openCharger(b.dataset.id) })
  map?.show(trip.coords, p.stops, openCharger, choices.map((t, i) => ({ i, coords: t.coords })).filter(o => choices[o.i] !== trip), pick)
}

/* ---------- 3. One charger ---------- */
// Tries a station as a stop. It takes the place of an earlier choice in the same area.
// Gives back the new list of choices, what battery it needs, and works(battery). See batteryFor in planner.js.
function trying(id) {
  const c = byId.get(id), use = [...here.use.filter(x => x !== id && !(byId.has(x) && km(byId.get(x), c) < 15)), id]
  const pool = poolFor(filters, use), rest = poolFor(filters, use.filter(x => x !== id))
  return { use, ...batteryFor(id, trip, pool, rest, car) }
}
function useStation(id, on = true) {
  note({ use: on ? trying(id).use : here.use.filter(x => x !== id), station: '' }, true)
  render()
}
function reviewCharger(id) {
  const c = byId.get(id)
  if (!app.querySelector('#sheet')) { // the start screen has no charger details, so open the map there first
    const home = store.get('ev-city')
    begin({ name: c.name.slice(0, 60), lat: c.lat, lon: c.lon }, true)
    if (home) store.set('ev-city', home) // this isn't where they start their trips
  }
  openCharger(id, true)
}
function openCharger(id, write = false) {
  if (!byId.has(id)) return note({ station: '' })
  const c = byId.get(id), d = app.querySelector('#sheet'), [k, t] = trust(c)
  // On a trip, any charger the car can reach can be chosen as a stop. If it is out of range, they can change the battery here.
  const stops = trip ? planTrip(trip, poolFor(filters), car).stops : [], now = stops.some(s => s.id === id), chosenNow = now && here.use.includes(id)
  let choose = '', test = null, need = 0
  if (chosenNow) choose = '<button type="button" class="primary use">Stop using this station</button>'
  else if (now) choose = '<p class="hint fit">This is already a stop on your trip.</p>'
  else if (trip && !forTrip(c, tripPlugs(filters.plugs))) choose = '<p class="hint fit">This can’t be a stop, because it doesn’t have a plug your trip uses.</p>'
  else if (trip) {
    test = trying(id)
    need = test.need
    choose = !need ? `<p class="hint fit">This can’t be a stop on this trip. It’s too far from the route, or out of range even with a full battery${car.reserve > CAR.reserve ? `, if you want to arrive with at least ${car.reserve}%` : ''}.</p>`
      : `${need > car.start ? `<div class="range"><p class="fit" id="reach" role="status"></p><label>Battery when you leave<output id="tryOut"></output><input id="try" type="range" min="20" max="100" step="5" value="${car.start}"></label></div>` : ''}<button type="button" class="primary use">Use this station</button>`
  }
  d.innerHTML = `${CLOSE}<h2>${esc(c.name)}</h2>
    <p>${plugText(c)}</p>${around(c).map(x => `<p>${esc(x)}</p>`).join('')}${c.network ? `<p>Network: ${esc(c.network)}</p>` : ''}${c.address ? `<p>${esc(c.address)}</p>` : ''}${c.cost ? `<p>Listed price: ${esc(c.cost)}</p>` : ''}${c.updated ? `<p>Listing updated ${c.updated}</p>` : ''}<p class="trust ${k}">${t}</p>${busy(c)}
    ${choose}<a class="${choose.includes('<button') ? 'second' : 'primary'} way" href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}" target="_blank" rel="noopener">Get directions</a>${here.from && !(here.to?.lat === c.lat && here.to?.lon === c.lon) ? '<button type="button" class="second to">Plan a trip to here</button>' : ''}
    <h3>Been here? Tell us how it went</h3><div class="answers"></div>
    <p class="hint" id="said" role="status">We check that you’re at the station. Your location is checked on your phone and never sent. We share your answer and the time, with a random ID instead of your name.</p>
    <section id="reviews" hidden></section>`
  const written = review.mount(d.querySelector('#reviews'), c, { car: car.model?.id, open: write === true })
  const box = d.querySelector('.answers'), said = d.querySelector('#said')
  d.querySelector('.way').onclick = () => visits.headed(c.id, Date.now() + 30 * 6e4)
  const pin = d.querySelector('.use'), slide = d.querySelector('#try')
  if (slide) {
    const check = () => {
      const fits = +slide.value >= need && test.works(+slide.value), line = d.querySelector('#reach')
      d.querySelector('#tryOut').textContent = `${slide.value}%`
      line.textContent = fits ? `In range with ${slide.value}%.` : `Out of range with ${slide.value}%. You’d need to leave with at least ${need}%.`
      line.classList.toggle('no', !fits)
      pin.disabled = !fits
    }
    slide.oninput = check
    check()
  }
  if (pin) pin.onclick = () => {
    const main = app.querySelector('#start')
    if (slide && +slide.value !== car.start) { main.value = slide.value; main.dispatchEvent(new Event('input')); main.dispatchEvent(new Event('change')) }
    useStation(id, !chosenNow)
    d.close(); map?.closeSpot(); toResult()
  }
  const plan = d.querySelector('.to')
  if (plan) plan.onclick = () => { d.close(); map?.closeSpot(); goTo({ name: c.name.slice(0, 60), lat: c.lat, lon: c.lon }) }
  checkin.answers(box, async (status, reason) => {
    box.innerHTML = ''
    said.textContent = 'Checking that you’re at the charger…'
    const r = await reports.send(c, status, reason)
    redraw()
    if (!said.isConnected) return
    said.textContent = r.message
    said.classList.toggle('sent', r.shared)
    const [k2, t2] = trust(c), line = d.querySelector('.trust')
    line.className = `trust ${k2}`; line.textContent = t2
    const more = r.shared && await written
    if (more && said.isConnected && !d.querySelector('#reviews').hidden) { const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = 'Add a written review'; b.onclick = () => { b.remove(); more.write() }; box.replaceChildren(b) }
  })
  d.onclick = e => { if (e.target === d || e.target.closest('.x')) { note({ station: '' }); d.close() } }
  d.onclose = () => { if (here.station) note({ station: '' }) }
  note({ station: id })
  d.scrollTop = 0
  if (!d.open) d.showModal()
}

function savedStart() {
  const v = store.get('ev-city')
  try { const p = JSON.parse(v); if (p?.name && Number.isFinite(p.lat) && Number.isFinite(p.lon)) return p } catch {}
  return PLACES.find(c => c.name === v) // saved by an earlier version
}
setupInstall()
// Shows whatever the address describes. Runs at the start and on back and forward.
async function openAddress(back) {
  const at = read(location.search, known), mine = ++request
  Object.assign(filters, at.filters); Object.assign(car, at.car)
  if (!location.search && !back) { const m = findCar(store.get('ev-car')); if (m) Object.assign(car, { model: m, range: m.range }) } // the car they chose last time
  if (at.from?.unknown || at.to?.unknown) { // a town typed into the address by hand
    await sightsReady
    if (mine !== request) return
    for (const k of ['from', 'to']) if (at[k]?.unknown) at[k] = [...places, ...sights].find(p => p.name.toLowerCase() === at[k].name.toLowerCase()) ?? null
  }
  let from = at.from
  const lost = from?.mine && !(from = tab.get()) // a link shared by someone who started from their own location
  const to = at.to?.mine ? null : at.to
  if (!from && !location.search && !back) from = savedStart() // going back shows the start screen itself
  Object.assign(here, { from: from ?? null, to: from ? to : null, near: at.near, all: at.all, route: at.route, use: at.use, station: at.station })
  if (!from) return cityScreen(lost ? `This trip${to ? ` to ${esc(to.name)}` : ''} started from a driver’s own location. Select where you’re starting from.` : '', to)
  note({})
  planScreen(from, to && to.name === from.name && to.lat === from.lat ? null : to)
  if (at.station) chargersReady().then(() => { if (here.station === at.station) openCharger(at.station) }).catch(() => {})
}
const show = back => openAddress(back).catch(e => { console.error(e); app.innerHTML = `<main>${BROKEN}</main>`; document.body.classList.add('stuck') })
addEventListener('popstate', show)
show()
const relist = () => { const q = app.querySelector('#q'); if (q) cityList(q.value) }
sightsReady.then(relist)
chargersReady().then(() => { relist(); checkin.setup(chargers, redraw, id => reviewCharger(id)) }).catch(e => console.error(e))
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(console.error)
