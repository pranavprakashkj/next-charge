// What is around a charger. Built from OpenStreetMap and from the station's own name and network.
// Kept in the data as one letter each, in c.near, with ? where the area hasn't been checked. c.eat is the closest food: [name, metres].
export const KINDS = [['r', 'Food'], ['t', 'Toilets'], ['s', 'Rest area'], ['h', 'Hotel'], ['m', 'Mall'], ['f', 'Fuel station']]
export const kindName = k => KINDS.find(x => x[0] === k)[1]
export const has = (c, k) => (c.near ?? '').includes(k)
const list = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0])

// Plain sentences for a stop. Never says a place has nothing, only that nothing is listed.
export function around(c) {
  const out = [], others = [['t', 'toilets'], ['s', 'a rest area'], ['h', 'a hotel'], ['m', 'a mall']].filter(([k]) => has(c, k)).map(x => x[1])
  if (has(c, 'r')) out.push(`Food: ${c.eat?.[0] || 'a place to eat'}${c.eat ? `, about ${Math.max(20, Math.round(c.eat[1] / 10) * 10)} m away` : ''}`)
  if (others.length) out.push(`${has(c, 'r') ? 'Also here or close by' : 'Here or close by'}: ${list(others)}`)
  if (has(c, '?') || c.near == null) return [...out, ...(has(c, 'f') ? ['At a fuel station'] : []), 'Not checked yet for food and toilets nearby']
  if (has(c, 'f')) out.push(out.length ? 'At a fuel station' : 'Fuel station. No food or toilets listed nearby')
  return out.length ? out : ['No food or rest stop listed nearby']
}
