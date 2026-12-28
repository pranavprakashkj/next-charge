// Finds the driver as reliably as the device allows. A quick network or Wi-Fi position comes first and GPS
// sharpens it. Temporary errors, common indoors and on laptops, don't end the search.
// good: metres that need no improving. Rejects with a code: 1 blocked, 2 or 3 no position found.
export function locate({ good = 100, geo = globalThis.navigator?.geolocation, settle = 4000, giveUp = 20000 } = {}) {
  return new Promise((ok, no) => {
    if (!geo) return no({ code: 2 })
    const watches = [], timers = [], failed = new Set()
    let best = null, error = { code: 3 }, over = false, precise = false
    const after = (ms, f) => timers.push(setTimeout(f, ms))
    const end = () => {
      if (over) return
      over = true
      timers.forEach(clearTimeout)
      watches.forEach(w => geo.clearWatch(w))
      best ? ok(best) : no(error)
    }
    const watch = high => {
      const id = geo.watchPosition(pos => {
        if (over) return
        if (!best) after(settle, end)
        if (!best || pos.coords.accuracy <= best.coords.accuracy) best = pos
        if (best.coords.accuracy <= good) end()
        else sharpen()
      }, e => {
        if (over) return
        error = e
        if (e.code === 1) return end()
        failed.add(high)
        sharpen()
        if (failed.size === 2) after(settle * 2, end)
      }, { enableHighAccuracy: high, maximumAge: high ? 0 : 60000, timeout: giveUp })
      over ? geo.clearWatch(id) : watches.push(id)
    }
    const sharpen = () => { if (!precise && !over) { precise = true; watch(true) } }
    after(giveUp, end)
    after(2500, sharpen)
    watch(false)
  })
}
