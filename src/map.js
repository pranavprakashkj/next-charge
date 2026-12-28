import * as maplibre from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { matches } from './chargers.js'
import { labelSpots, viewRadius } from './geo.js'
import { isCar } from './plugs.js'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
maplibre.setWorkerUrl(workerUrl)

const empty = { type: 'FeatureCollection', features: [] }
const room = { top: 60, right: 12, bottom: 60, left: 12 } // space for the filters and labels over the map
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
// onSpot(card, { at, label, reach }): fills the card shown where an empty part of the map was tapped.
export function createMap(el, chargers, onPick, at, filters, onSpot) {
  let list = chargers.filter(c => matches(c, filters)), onTrip = false, onRoute = () => {}, using = JSON.stringify(filters)
  const around = () => { const quick = list.filter(isCar), r = viewRadius(at, quick.length ? quick : list) / 111, w = r / Math.cos(at.lat * Math.PI / 180); return [[at.lon - w, at.lat - r], [at.lon + w, at.lat + r]] }
  const dots = () => ({ type: 'FeatureCollection', features: list.map(c => ({ type: 'Feature', properties: { id: c.id, car: isCar(c) ? 1 : 0 }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })) })
  const map = new maplibre.Map({ container: el, style: 'https://tiles.openfreemap.org/styles/positron', bounds: around(), fitBoundsOptions: { padding: room }, attributionControl: { compact: true } })
  map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right')
  const start = document.createElement('div')
  start.className = 'start'; start.setAttribute('role', 'img'); start.setAttribute('aria-label', `Start: ${at.name}`)
  new maplibre.Marker({ element: start }).setLngLat([at.lon, at.lat]).addTo(map)
  let pins = [], tags = [], marks = [], zoom = 7, popup = null
  const TOWNS = ['label_city_capital', 'label_city', 'label_town', 'label_village', 'label_other']
  const spot = e => {
    const { x, y } = e.point, layers = TOWNS.filter(l => map.getLayer(l))
    const f = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers }).find(f => f.geometry.type === 'Point' && f.properties.name), n = f?.properties
    const label = f && { name: n['name:en'] ?? n.name_en ?? n['name:latin'] ?? n.name, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }
    const a = map.unproject([x, y]), b = map.unproject([x + 14, y]), card = document.createElement('div')
    popup?.remove()
    popup = new maplibre.Popup({ closeButton: false, maxWidth: '250px', offset: 12, className: 'spot' }).setLngLat(label ? [label.lon, label.lat] : a).setDOMContent(card)
    onSpot(card, { at: { lat: a.lat, lon: a.lng }, label, reach: Math.abs(b.lng - a.lng) * 111 * Math.cos(a.lat * Math.PI / 180) }, popup)
    popup.addTo(map)
  }
  const ready = new Promise(done => map.once('style.load', () => {
    map.addSource('others', { type: 'geojson', data: empty })
    map.addLayer({ id: 'others-edge', type: 'line', source: 'others', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 8 } })
    map.addLayer({ id: 'others', type: 'line', source: 'others', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#87998e', 'line-width': 4 } })
    map.addSource('route', { type: 'geojson', data: empty })
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 9 } })
    map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#14402a', 'line-width': 5 } })
    map.addSource('chargers', { type: 'geojson', data: dots() })
    map.addLayer({ id: 'chargers', type: 'circle', source: 'chargers', layout: { 'circle-sort-key': ['get', 'car'] }, paint: {
      // Chargers without CCS2 are smaller and paler, and sit underneath.
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['==', ['get', 'car'], 1], 1, 0.6], 5, ['case', ['==', ['get', 'car'], 1], 1.8, 1], 7, ['case', ['==', ['get', 'car'], 1], 3.5, 2.2], 11, ['case', ['==', ['get', 'car'], 1], 8, 6]], 'circle-color': ['case', ['==', ['get', 'car'], 1], '#2f9e64', '#93b8a2'],
      'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, 0, 7, 1.2] } })
    // Accept taps slightly off a dot, and open the closest one. Any wider and there are no free spots to tap in a city.
    map.on('click', e => {
      const { x, y } = e.point, off = f => { const p = map.project(f.geometry.coordinates); return Math.hypot(p.x - x, p.y - y) }
      const hit = map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: ['chargers'] }).sort((a, b) => off(a) - off(b))[0]
      if (hit && !(onTrip && off(hit) > 8)) return onPick(hit.properties.id)
      const other = map.queryRenderedFeatures([[x - 10, y - 10], [x + 10, y + 10]], { layers: ['others'] })[0]
      if (other) onRoute(other.properties.i)
      else if (hit) onPick(hit.properties.id)
      else spot(e)
    })
    map.on('mouseenter', 'chargers', () => { map.getCanvas().style.cursor = 'pointer' })
    map.on('mouseleave', 'chargers', () => { map.getCanvas().style.cursor = '' })
    done()
  }))
  const clear = () => { pins.forEach(p => p.remove()); pins = [] }
  const untag = () => { tags.forEach(t => t.remove()); tags = [] }
  return {
    resize: () => map.resize(),
    goTo: c => map.flyTo({ center: [c.lon, c.lat], zoom: 12 }),
    // move: may zoom out when few chargers are left in view.
    async filter(f, move = true) {
      const key = JSON.stringify(f)
      if (key === using) return
      using = key
      list = chargers.filter(c => matches(c, f))
      await ready
      map.getSource('chargers').setData(dots())
      const view = map.getBounds()
      if (move && !onTrip && list.filter(c => view.contains([c.lon, c.lat])).length < 5) map.fitBounds(around(), { padding: room, duration: still() ? 0 : 700 })
    },
    closeSpot: () => popup?.remove(),
    // One label for each route: [{ coords, text, note, on }]. on marks the chosen one. Tapping another calls pick(i).
    async times(list, pick) {
      await ready
      untag()
      if (!onTrip) return
      const spots = labelSpots(list.map(r => r.coords), marks, zoom)
      tags = list.map((r, i) => {
        const b = document.createElement('button')
        b.className = `eta${r.on ? ' on' : ''}`; b.setAttribute('aria-pressed', String(r.on)); b.setAttribute('aria-label', r.label)
        b.innerHTML = '<b></b><span></span>'
        b.firstChild.textContent = r.text; b.lastChild.textContent = r.note
        b.onclick = e => { e.stopPropagation(); if (!r.on) pick(i) }
        return new maplibre.Marker({ element: b, anchor: spots[i].anchor, offset: { bottom: [0, -8], top: [0, 8], left: [8, 0], right: [-8, 0] }[spots[i].anchor] }).setLngLat([spots[i].lon, spots[i].lat]).addTo(map)
      })
    },
    // Numbers the chargers in a list, and shows them with the place they are close to.
    async mark(list, onStop) {
      await ready
      clear()
      if (onTrip || !list.length) return
      // The closest goes on last, so it is on top.
      pins = list.map((c, i) => [c, i]).reverse().map(([c, i]) => {
        const b = document.createElement('button')
        b.className = 'pin small'; b.textContent = i + 1; b.setAttribute('aria-label', `${i + 1}: ${c.name}`)
        b.onclick = e => { e.stopPropagation(); onStop(c.id) }
        return new maplibre.Marker({ element: b }).setLngLat([c.lon, c.lat]).addTo(map)
      })
      const box = list.reduce((b, c) => b.extend([c.lon, c.lat]), new maplibre.LngLatBounds([at.lon, at.lat], [at.lon, at.lat]))
      map.fitBounds(box, { padding: { top: 76, right: 60, bottom: el.clientHeight > 400 ? 110 : 96, left: 40 }, maxZoom: 15, duration: still() ? 0 : 700 })
    },
    // stay: leave the view alone when a trip is cleared.
    // others: [{ i, coords }] are the routes not chosen, drawn in grey. Tapping one calls pick(i).
    async show(coords, stops, onStop, others = [], pick = () => {}, stay = false) {
      onRoute = pick
      const was = onTrip
      onTrip = !!coords
      // Before the wait, because the labels need these.
      const box = coords && [coords, ...others.map(o => o.coords)].flat().reduce((b, c) => b.extend(c), new maplibre.LngLatBounds(coords[0], coords[0]))
      const padding = { top: 84, right: 56, bottom: el.clientHeight > 400 ? 130 : 84, left: 48 }
      if (coords) {
        const [lon, lat] = coords.at(-1)
        marks = [...stops, at, { lon, lat, box: [-17, -42, 17, 2] }]
        zoom = map.cameraForBounds(box, { padding })?.zoom ?? zoom
      }
      await ready
      clear()
      if (!others.length) untag()
      // On a trip the other chargers step back, so the route stands out.
      map.setPaintProperty('chargers', 'circle-opacity', coords ? 0.4 : 1)
      map.setPaintProperty('chargers', 'circle-stroke-opacity', coords ? 0.4 : 1)
      map.getSource('route').setData(coords ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } : empty)
      map.getSource('others').setData({ type: 'FeatureCollection', features: others.map(o => ({ type: 'Feature', properties: { i: o.i }, geometry: { type: 'LineString', coordinates: o.coords } })) })
      if (!coords) { if (was && !stay) map.fitBounds(around(), { padding: room, duration: still() ? 0 : 700 }); return }
      pins = stops.map((s, i) => {
        const b = document.createElement('button')
        b.className = 'pin'; b.textContent = i + 1; b.setAttribute('aria-label', `Stop ${i + 1}: ${s.name}`)
        b.onclick = () => onStop(s.id)
        return new maplibre.Marker({ element: b }).setLngLat([s.lon, s.lat]).addTo(map)
      })
      const end = document.createElement('div')
      end.className = 'end'; end.setAttribute('role', 'img'); end.setAttribute('aria-label', 'Where you’re going')
      pins.unshift(new maplibre.Marker({ element: end, anchor: 'bottom' }).setLngLat(coords.at(-1)).addTo(map))
      map.fitBounds(box, { padding, duration: still() ? 0 : 700 })
    },
  }
}
