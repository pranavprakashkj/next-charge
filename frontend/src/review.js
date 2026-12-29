// Written reviews in a charger's details. Reading is open to everyone. Writing and reporting ask people to sign in with Google.
import { CARS } from '../../shared/cars.js'
import { ago, where } from './reports.js'
import * as visits from './visits.js'

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const REASONS = [['spam', 'Spam or an advert'], ['abuse', 'Rude or hateful'], ['false', 'Not true'], ['private', 'Shares private details']], LONGEST = 500, FEW = 3
const when = at => (Date.now() - at < 30 * 864e5 ? ago(at) : new Date(at).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }))
const stars = n => `<span class="stars" role="img" aria-label="${n} out of 5 stars">${'★'.repeat(Math.round(n))}<i>${'★'.repeat(5 - Math.round(n))}</i></span>`
const carName = id => { const c = CARS.find(x => x.id === id); return c ? `${c.make} ${c.name}` : '' }

async function api(way, body) {
  const [method, path] = way.split(' ')
  let r
  try { r = await fetch(`/api/${path}`, { method, signal: AbortSignal.timeout(10000), ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }) } catch { throw new Error('You seem to be offline. Try again when you have signal.') }
  const d = await r.json().catch(() => ({}))
  if (r.status === 401 && me) me.user = null // the sign-in ran out
  if (!r.ok) throw new Error(d.error ?? 'Something went wrong. Try again shortly.')
  return d
}
let me = null // { on, client, user }
async function start() { me ??= await api('GET me'); return me }
export const available = async () => { try { return (await start()).on } catch { return false } }

// Google's code is only loaded when someone wants to sign in, so Google isn't told about everyone else.
let google = null
const loadGoogle = () => (google ??= new Promise((ok, no) => {
  // Google asks for this when testing on this computer, where there is no https.
  if (location.protocol === 'http:') document.head.insertAdjacentHTML('beforeend', '<meta name="referrer" content="no-referrer-when-downgrade">')
  const s = document.createElement('script')
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true
  s.onload = () => ok(window.google.accounts.id); s.onerror = () => { google = null; s.remove(); no(new Error('Google sign-in didn’t load. Check your connection and try again.')) }
  document.head.append(s)
}))

// box: where it goes. car: the id of the car they chose, if any.
export async function mount(box, charger, { car, open = false } = {}) {
  let data = null, all = false
  const alive = () => box.isConnected
  const fail = (at, e) => { const p = at.querySelector('.alert') ?? at.appendChild(document.createElement('p')); p.className = 'alert'; p.setAttribute('role', 'alert'); p.textContent = e.message }
  const load = async () => { data = await api(`GET reviews?charger=${encodeURIComponent(charger.id)}`) }
  const refresh = async () => { await load(); if (alive()) draw() }

  // Shows the Google button in place, then carries on with what they wanted to do.
  async function signIn(at, why, then) {
    at.innerHTML = `<p>${why}</p><div class="google"><p class="hint">Loading Google sign-in…</p></div><p class="hint">We keep the name you choose and a number from Google that identifies your account. We don’t keep your email address. <a href="/privacy/" target="_blank">Privacy</a></p>`
    try {
      const id = await loadGoogle(), spot = at.querySelector('.google')
      if (!spot?.isConnected) return
      id.initialize({ client_id: me.client, callback: async ({ credential }) => {
        try { me.user = (await api('POST login', { credential })).user; await load(); if (alive()) then() } catch (e) { if (alive()) fail(at, e) }
      } })
      spot.innerHTML = ''
      id.renderButton(spot, { theme: 'outline', size: 'large', text: 'continue_with', width: Math.min(320, at.clientWidth || 300) })
    } catch (e) { if (alive()) { at.querySelector('.google')?.replaceChildren(); fail(at, e) } }
  }

  function write() {
    const mine = data.reviews.find(r => r.mine), at = box.querySelector('.write')
    if (!me.user) return signIn(at, 'Sign in to write a review.', () => { draw(); write() })
    const drove = mine?.car || car || ''
    at.innerHTML = `<form class="review"><fieldset><legend>How was it?</legend><div class="rate">${[5, 4, 3, 2, 1].map(n => `<input type="radio" name="stars" id="star${n}" value="${n}" ${mine?.stars === n ? 'checked' : ''}><label for="star${n}"><span class="sr">${n} star${n > 1 ? 's' : ''}</span><span aria-hidden="true">★</span></label>`).join('')}</div></fieldset>
      <label>What should other drivers know?<textarea name="text" rows="4" maxlength="${LONGEST}" placeholder="Did every gun work? How fast was it? Was it easy to find?">${esc(mine?.text ?? '')}</textarea></label>
      <label>Name to show<input name="name" type="text" maxlength="30" autocomplete="off" value="${esc(me.user.name)}"></label>
      ${drove ? `<label class="tick"><input type="checkbox" name="car" checked> Show my car: ${esc(carName(drove))}</label>` : ''}
      <button class="primary">${mine ? 'Save changes' : 'Post review'}</button><button type="button" class="link stop">Cancel</button></form>`
    const form = at.firstChild
    form.querySelector('.stop').onclick = () => draw()
    form.onsubmit = async e => {
      e.preventDefault()
      const f = form.elements, n = +f.stars.value
      if (!n) return fail(form, new Error('Choose how many stars to give.'))
      const go = form.querySelector('.primary')
      go.disabled = true; go.textContent = 'Posting…'
      let near = !!visits.visit(charger.id)?.checked
      // Only a yes or no leaves the phone, never where it is. Permission is not asked for here.
      if (!near) try { if ((await navigator.permissions.query({ name: 'geolocation' })).state === 'granted') near = visits.isNear(charger, (await where()).coords) } catch {}
      try {
        await api('POST reviews', { charger: charger.id, stars: n, text: f.text.value, name: f.name.value, car: f.car?.checked ? drove : '', checked: near })
        if (f.name.value.trim()) me.user.name = f.name.value.trim()
        await load()
        if (alive()) { draw(); say('Thanks. Your review is up.') }
      } catch (err) { if (!alive()) return; if (!me.user) return write(); go.disabled = false; go.textContent = mine ? 'Save changes' : 'Post review'; fail(form, err) }
    }
    form.elements.stars[0].closest('fieldset').scrollIntoView({ block: 'center' })
    ;(form.querySelector('[name=stars]:checked') ?? form.querySelector('#star5')).focus({ preventScroll: true })
  }
  const say = t => { box.querySelector('.told').textContent = t }

  function report(r, li) {
    const at = li.querySelector('.under')
    if (!me.user) return signIn(at, 'Sign in to report this review.', () => { draw(); const again = box.querySelector(`[data-review="${r.id}"]`); if (again) report(r, again) })
    at.innerHTML = `<p>What’s wrong with it?</p><div class="two">${REASONS.map(([k, t]) => `<button type="button" data-why="${k}">${t}</button>`).join('')}</div><button type="button" class="link stop">Cancel</button>`
    at.querySelector('.stop').onclick = () => draw()
    at.querySelectorAll('[data-why]').forEach(b => { b.onclick = async () => { try { await api('POST flags', { review: r.id, reason: b.dataset.why }); at.innerHTML = '<p class="hint">Thanks. We’ll look at it.</p>' } catch (e) { fail(at, e) } } })
    at.querySelector('button').focus()
  }
  // Asks once more in place before anything is deleted.
  function sure(at, text, yes, act) {
    at.innerHTML = `<p>${text}</p><div class="two"><button type="button" class="yes">${yes}</button><button type="button" class="stop">Keep it</button></div>`
    at.querySelector('.stop').onclick = () => draw()
    at.querySelector('.yes').onclick = async () => { try { await act(); await refresh() } catch (e) { fail(at, e) } }
    at.querySelector('.stop').focus()
  }

  async function moderate() {
    const at = box.querySelector('.write')
    try {
      const { reviews } = await api('GET moderate')
      at.innerHTML = `<h4>Reviews to check</h4>${reviews.length ? '' : '<p>Nothing to check.</p>'}<ul class="reviews">${reviews.map(r => `<li data-id="${r.id}"><p>${stars(r.stars)} <b>${esc(r.name)}</b>${r.blocked ? ' (blocked)' : ''}</p><p class="said">${esc(r.text)}</p><p class="hint">${r.state === 'hidden' ? 'Hidden' : 'Showing'}. Reported ${r.flags} time${r.flags === 1 ? '' : 's'}${r.reasons ? `: ${esc(r.reasons.split(',').map(k => REASONS.find(x => x[0] === k)?.[1] ?? k).join(', '))}` : ''}</p>
        <div class="two"><button type="button" data-do="cleared">${r.state === 'hidden' ? 'Show again' : 'It’s fine'}</button><button type="button" data-do="hidden">Hide</button>${r.blocked ? '<button type="button" data-do="unblock">Unblock person</button>' : '<button type="button" data-do="block">Hide and block person</button>'}</div></li>`).join('')}</ul><button type="button" class="link stop">Close</button>`
      at.querySelector('.stop').onclick = () => refresh()
      at.querySelectorAll('[data-do]').forEach(b => { b.onclick = async () => {
        const li = b.closest('li'), was = reviews.find(r => r.id === li.dataset.id), act = b.dataset.do
        try { await api('POST moderate', { review: was.id, state: act === 'cleared' ? 'cleared' : act === 'unblock' && was.state !== 'hidden' ? 'cleared' : 'hidden', ...(act === 'block' && { block: true }), ...(act === 'unblock' && { block: false }) }); moderate() } catch (e) { fail(li, e) }
      } })
    } catch (e) { fail(at, e) }
  }

  function draw() {
    const mine = data.reviews.find(r => r.mine), list = all ? data.reviews : data.reviews.slice(0, FEW)
    box.innerHTML = `<h3>Reviews</h3>
      ${data.tries ? `<p><b>Worked for ${data.worked} of the last ${data.tries} driver${data.tries > 1 ? 's' : ''}</b> who reported</p>` : ''}
      ${data.count ? `<p class="score">${stars(data.stars)} <b>${data.stars}</b> from ${data.count} review${data.count > 1 ? 's' : ''}</p>` : '<p>No reviews yet. Yours would help the next driver.</p>'}
      <p class="told" role="status"></p><div class="write">${mine ? '' : '<button type="button" class="second begin">Write a review</button>'}</div>
      <ul class="reviews">${list.map(r => `<li data-review="${r.id}"><p>${stars(r.stars)} <b>${esc(r.name)}</b></p><p class="hint">${[when(r.at), r.car && carName(r.car), r.checked && 'checked in here'].filter(Boolean).map(esc).join(', ')}</p>${r.text ? `<p class="said">${esc(r.text)}</p>` : ''}
        <div class="under">${r.mine ? `${r.hidden ? '<p class="alert">Hidden after reports from other drivers. Only you can see it.</p>' : '<button type="button" class="link" data-act="edit">Edit</button>'}<button type="button" class="link" data-act="delete">Delete</button>` : '<button type="button" class="link" data-act="report">Report</button>'}</div></li>`).join('')}</ul>
      ${data.reviews.length > list.length ? `<button type="button" class="second more">Show all ${data.reviews.length}</button>` : ''}
      ${me.user ? `<div class="me"><p class="hint">Signed in as ${esc(me.user.name)}</p><div>${me.user.admin ? '<button type="button" class="link" data-me="check">Reviews to check</button>' : ''}<button type="button" class="link" data-me="out">Sign out</button><button type="button" class="link" data-me="erase">Delete my account</button></div></div>` : ''}`
    const on = (s, f) => { const b = box.querySelector(s); if (b) b.onclick = f }
    on('.begin', write); on('.more', () => { all = true; draw() }); on('[data-me=check]', moderate)
    on('[data-me=out]', async () => { try { await api('POST logout', {}); me.user = null; await refresh() } catch (e) { fail(box.querySelector('.me'), e) } })
    on('[data-me=erase]', () => sure(box.querySelector('.me'), 'This deletes your account and all your reviews, everywhere. It can’t be undone.', 'Delete everything', async () => { await api('DELETE me'); me.user = null }))
    box.querySelectorAll('[data-act]').forEach(b => {
      const li = b.closest('li'), r = data.reviews.find(x => x.id === li.dataset.review)
      b.onclick = () => (b.dataset.act === 'edit' ? write() : b.dataset.act === 'report' ? report(r, li) : sure(li.querySelector('.under'), 'Delete your review?', 'Delete', () => api(`DELETE reviews?id=${r.id}`)))
    })
  }
  try {
    if (!(await start()).on || !alive()) return
    await load()
    if (!alive()) return
    box.hidden = false
    draw()
    if (open) write()
  } catch (e) { if (me?.on && alive()) { box.hidden = false; box.innerHTML = '<h3>Reviews</h3><p class="hint">We couldn’t load the reviews. Close this and open it again to retry.</p>' } }
  return { write: () => { if (data && me?.on) { draw(); write() } } }
}
