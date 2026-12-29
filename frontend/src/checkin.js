// The card that asks "Are you at this charger?" and "How did it go?".
import * as reports from './reports.js'
import * as visits from './visits.js'
import { locate } from './locate.js'
import { available } from './review.js'

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const PROBLEMS = [['broken', 'It isn’t working'], ['missing', 'I couldn’t find it'], ['busy', 'It’s busy'], ['blocked', 'Another vehicle is blocking it']]
let card = null, chargers = [], changed = () => {}, review = () => {}, looking = false

const close = () => { card?.remove(); card = null; document.body.classList.remove('has-ask') }
function show(html, actions) {
  if (!card) {
    card = document.createElement('aside')
    card.className = 'ask'
    card.setAttribute('role', 'region')
    card.setAttribute('aria-label', 'Charger check-in')
    document.body.append(card)
    document.body.classList.add('has-ask')
  }
  const hadFocus = card.contains(document.activeElement)
  card.innerHTML = `<div aria-live="polite">${html}</div>`
  card.querySelectorAll('[data-do]').forEach(b => { b.onclick = () => actions[b.dataset.do](b.dataset.v) })
  if (hadFocus) card.querySelector('button')?.focus()
}
const byId = id => chargers.find(c => c.id === id)
const button = (act, text, cls = '', v = '') => `<button data-do="${act}" data-v="${esc(v)}" class="${cls}">${text}</button>`

// The two answers and the follow-up reasons. Used by this card and by the charger sheet.
export function answers(box, onAnswer) {
  const first = () => {
    box.innerHTML = `<div class="two"><button data-s="worked">It worked</button><button data-s="problem">There was a problem</button></div>`
    box.querySelector('[data-s=worked]').onclick = () => onAnswer('worked', null)
    box.querySelector('[data-s=problem]').onclick = () => {
      box.innerHTML = `<p>What happened?</p><div class="two">${PROBLEMS.map(([k, t]) => `<button data-r="${k}">${t}</button>`).join('')}</div><button class="link back">Back</button>`
      box.querySelectorAll('[data-r]').forEach(b => { b.onclick = () => onAnswer(b.dataset.r === 'busy' || b.dataset.r === 'blocked' ? 'busy' : 'down', b.dataset.r) })
      box.querySelector('.back').onclick = () => { first(); box.querySelector('button').focus() }
      box.querySelector('button').focus()
    }
  }
  first()
}

function ask(c, title, exits) {
  show(`<b>${title}</b><div class="answers"></div><div class="acts">${exits.map(([k, t]) => button(k, t, 'link')).join('')}</div>`, {
    later: () => { visits.later(c.id); close() },
    never: () => { visits.quiet(c.id, 72); close() },
  })
  answers(card.querySelector('.answers'), async (status, reason) => {
    show('<p>Sending…</p>', {})
    const r = await reports.send(c, status, reason, { locate: false })
    changed()
    if (!card) return
    const more = r.shared && await available()
    if (!card) return
    show(`<p>${esc(r.message)}</p><div class="acts">${more ? button('more', 'Add a review', 'go') : ''}${button('close', 'Close', 'link')}</div>`, { close, more: () => { close(); review(c.id) } })
  })
}
const checkedIn = c => { visits.checkIn(c.id); ask(c, `You’re checked in at ${esc(c.name)}. How is it?`, [['later', 'Ask me later']]) }

function here(found) {
  const no = () => { found.forEach(f => visits.quiet(f.c.id, 72)); close() }
  if (found.length === 1) return show(`<b>Are you at ${esc(found[0].c.name)}?</b><p>Check in to tell other drivers how it is.</p><div class="acts">${button('yes', 'Yes, check in', 'go')}${button('no', 'No', 'link')}</div>`, { yes: () => checkedIn(found[0].c), no })
  show(`<b>Which charger are you at?</b><ul>${found.map((f, i) => `<li>${button('pick', `${esc(f.c.name)}<span>${esc(f.c.network || 'Network not listed')}, about ${Math.max(10, Math.round(f.away * 100) * 10)} m</span>`, 'row', i)}</li>`).join('')}</ul><div class="acts">${button('no', 'None of these', 'link')}</div>`,
    { pick: i => checkedIn(found[i].c), no })
}

// Runs when the app opens or comes back. Never triggers the location permission question by itself.
export async function prompt() {
  if (card || looking || !chargers.length || document.visibilityState !== 'visible') return
  looking = true
  try {
    let allowed = false
    try { allowed = (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted' } catch {}
    if (allowed) {
      try {
        const found = visits.around(chargers, (await reports.where()).coords), waiting = found.find(f => visits.isHere(f.c.id) && !visits.hushed(f.c.id))
        if (card) return
        if (waiting) return ask(waiting.c, `How is ${esc(waiting.c.name)}?`, [['later', 'Ask me later']])
        const fresh = found.filter(f => !visits.hushed(f.c.id))
        if (fresh.length && !found.some(f => visits.isHere(f.c.id))) return here(fresh)
      } catch {}
    }
    const c = byId(visits.pending())
    if (!c || card) return
    ask(c, visits.visit(c.id).checked ? `How was ${esc(c.name)}?` : `Did you charge at ${esc(c.name)}?`, visits.visit(c.id).checked ? [['later', 'Ask me later']] : [['later', 'Ask me later'], ['never', 'I didn’t go']])
  } finally { looking = false }
}

// The "I'm at a charger" button. Here the driver asked, so the phone may ask for permission.
export async function find() {
  show('<p>Looking for chargers around you…</p>', {})
  const say = t => show(`<p>${t}</p><div class="acts">${button('close', 'Close', 'link')}</div>`, { close })
  let pos
  try { pos = await locate({ good: 50, settle: 6000 }) } catch (e) { return say(e.code === 1 ? 'Location is blocked. Allow it for this site in your browser settings to check in.' : 'We couldn’t find where you are. Try again in the open, away from the building.') }
  if (!chargers.length) return say('The charger list hasn’t loaded yet. Check your connection and try again.')
  if (pos.coords.accuracy > 500) return say('Your phone only gave a rough location. Try again in the open, away from the building.')
  const found = visits.around(chargers, pos.coords)
  found.length ? here(found) : say(`We don’t have a charger listed within ${visits.NEAR_KM * 1000} m of you.`)
}

export function setup(list, onChange, onReview) {
  chargers = list; changed = onChange; review = onReview
  visits.tidy()
  const back = async () => { if (document.visibilityState === 'visible') { await reports.flush(); prompt() } }
  addEventListener('online', back)
  document.addEventListener('visibilitychange', back)
  back()
}
