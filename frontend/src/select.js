// The app's own dropdown, used instead of the browser's. Works with touch, mouse, keyboard and screen readers.
// box: an empty element. groups: [{ label, items: [{ value, text }] }]. Gives back { value, set(value), fill(groups) }.
// many: several can be chosen. value is then a list, the first item means "all", and the list stays open.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
let count = 0
export function dropdown(box, { label, groups, value = '', many = false, onChange = () => {} }) {
  const id = `pick${++count}`
  let items = [], on = -1, typed = '', timer = 0
  box.classList.add('select')
  box.classList.toggle('many', many)
  box.innerHTML = `<span class="label" id="${id}-label">${esc(label)}</span><button type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}" aria-labelledby="${id}-label ${id}-text"><span id="${id}-text"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"/></svg></button><div class="options" id="${id}" role="listbox"${many ? ' aria-multiselectable="true"' : ''} tabindex="-1" aria-labelledby="${id}-label" hidden></div>`
  const button = box.querySelector('button'), list = box.querySelector('.options'), rows = () => [...list.querySelectorAll('[role=option]')]
  const isOn = x => (!many ? x.value === value : x.value === '' ? !value.length : value.includes(x.value))
  const show = () => {
    const names = items.filter(x => (many ? value.includes(x.value) : x.value === value)).map(x => x.text)
    box.querySelector(`#${id}-text`).textContent = names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(', ') || (items[0]?.text ?? '')
    rows().forEach((r, i) => r.setAttribute('aria-selected', String(isOn(items[i]))))
  }
  const mark = i => {
    on = Math.max(0, Math.min(items.length - 1, i))
    rows().forEach((r, n) => r.classList.toggle('on', n === on))
    rows()[on]?.scrollIntoView({ block: 'nearest' })
    button.setAttribute('aria-activedescendant', `${id}-${on}`)
  }
  const outside = e => { if (!box.contains(e.target)) close() }
  const close = () => { list.hidden = true; button.setAttribute('aria-expanded', 'false'); button.removeAttribute('aria-activedescendant'); document.removeEventListener('pointerdown', outside, true) }
  const open = () => {
    button.focus() // Safari doesn't do this on a click, and the keys need it
    list.hidden = false
    button.setAttribute('aria-expanded', 'true')
    document.addEventListener('pointerdown', outside, true)
    mark(Math.max(0, items.findIndex(isOn)))
    // Bring the whole list into view where there is something to scroll, for example near the bottom of a menu.
    list.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }
  const choose = i => {
    if (many) {
      const v = items[i]?.value ?? ''
      value = v === '' ? [] : value.includes(v) ? value.filter(x => x !== v) : [...value, v]
      button.focus({ preventScroll: true }) // a tap on a phone moves the focus, which would close the list
      mark(i); show(); return onChange(value)
    }
    const next = items[i]?.value ?? ''; close(); if (next !== value) { value = next; show(); onChange(value) } }
  const fill = g => {
    items = g.flatMap(x => x.items)
    let i = 0
    list.innerHTML = g.map(x => { const inside = x.items.map(o => `<div role="option" id="${id}-${i++}">${esc(o.text)}</div>`).join(''); return x.label ? `<div role="group" aria-label="${esc(x.label)}"><p aria-hidden="true">${esc(x.label)}</p>${inside}</div>` : inside }).join('')
    rows().forEach((r, n) => { r.onclick = () => choose(n) })
    show()
  }
  list.onpointerdown = e => { if (e.pointerType === 'mouse') e.preventDefault() } // keeps focus on the button
  button.onclick = () => (list.hidden ? open() : close())
  button.onblur = () => setTimeout(() => { if (!box.contains(document.activeElement)) close() }, 150)
  button.onkeydown = e => {
    const shut = list.hidden, k = e.key
    if (k === 'Tab') return close()
    if (k === 'Escape') { if (!shut) { e.preventDefault(); e.stopPropagation(); close() } return }
    if (k === 'Enter' || k === ' ') { if (!shut && !(k === ' ' && typed)) { e.preventDefault(); choose(on) } else if (shut) { e.preventDefault(); open() } return }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8, Home: -1e9, End: 1e9 }[k]
    if (step) { e.preventDefault(); return shut ? open() : mark(on + step) }
    // Typing jumps to the first match, such as "nex" for Tata Nexon.
    if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (shut) open()
      typed += k.toLowerCase(); clearTimeout(timer); timer = setTimeout(() => { typed = '' }, 800)
      const i = items.findIndex(x => x.text.toLowerCase().split(' ').some((_, n, w) => w.slice(n).join(' ').startsWith(typed)))
      if (i >= 0) mark(i)
    }
  }
  fill(groups)
  return { get value() { return value }, set(v) { value = v; show() }, fill }
}
