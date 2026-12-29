// Offers to add the app to the home screen on phones and tablets. Closing it hides it for two weeks.
const KEY = 'install-later', WAIT = 14 * 864e5
const ua = navigator.userAgent
const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
const phone = ios || /Android/.test(ua)
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
const later = () => { try { return Date.now() - (+localStorage.getItem(KEY) || 0) < WAIT } catch { return false } }
let offer = null, bar = null

function hide() { bar?.remove(); bar = null; document.body.classList.remove('has-install') }
function show() {
  if (!phone || installed() || later()) return
  if (!bar) {
    bar = document.createElement('aside')
    bar.className = 'install'
    bar.setAttribute('aria-label', 'Install the app')
    document.body.append(bar)
    document.body.classList.add('has-install')
  }
  // One line at first. The written steps, for browsers without an install button, open on request.
  const steps = ios ? ['Tap <b>Share</b> in your browser. It may be under •••.', 'Tap <b>Add to Home Screen</b>.'] : ['Open your browser’s <b>menu</b>.', 'Tap <b>Add to Home screen</b> or <b>Install</b>.']
  bar.innerHTML = `<div class="line"><img src="/icon-192.png" alt="" width="36" height="36"><p>Get the app</p>
    ${offer ? '<button class="go">Install</button>' : '<button class="how" aria-expanded="false" aria-controls="steps">Show how</button>'}<button class="no" aria-label="Not now"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    ${offer ? '' : `<ol id="steps" hidden>${steps.map(t => `<li>${t}</li>`).join('')}</ol>`}`
  const how = bar.querySelector('.how')
  if (how) how.onclick = () => { const list = bar.querySelector('ol'); list.hidden = !list.hidden; how.textContent = list.hidden ? 'Show how' : 'Hide'; how.setAttribute('aria-expanded', String(!list.hidden)) }
  bar.querySelector('.no').onclick = () => { try { localStorage.setItem(KEY, Date.now()) } catch {} hide() }
  const go = bar.querySelector('.go')
  if (go) go.onclick = async () => {
    const o = offer
    offer = null // the browser lets each offer be used once
    hide()
    await o.prompt()
    if ((await o.userChoice).outcome === 'dismissed') try { localStorage.setItem(KEY, Date.now()) } catch {}
  }
}

export function setupInstall() {
  if (!phone) return
  // Chrome and similar browsers hand over a real install button. Others need written steps.
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; show() })
  addEventListener('appinstalled', () => { offer = null; hide() })
  setTimeout(show, ios ? 1000 : 4000)
}
