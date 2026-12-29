import { km } from './geo.js'

const STATES = {'KA': 'Karnataka', 'TN': 'Tamil Nadu', 'KL': 'Kerala', 'AP': 'Andhra Pradesh', 'TG': 'Telangana', 'PY': 'Puducherry', 'GA': 'Goa', 'DL': 'Delhi', 'MH': 'Maharashtra', 'WB': 'West Bengal', 'GJ': 'Gujarat', 'RJ': 'Rajasthan', 'CH': 'Chandigarh', 'UP': 'Uttar Pradesh', 'MP': 'Madhya Pradesh', 'OD': 'Odisha', 'AS': 'Assam', 'BR': 'Bihar', 'JH': 'Jharkhand', 'UK': 'Uttarakhand', 'PB': 'Punjab', 'CG': 'Chhattisgarh', 'JK': 'Jammu and Kashmir', 'LA': 'Ladakh', 'HP': 'Himachal Pradesh', 'ML': 'Meghalaya', 'SK': 'Sikkim'}
const p = (name, st, lat, lon, also = '') => ({ name, state: STATES[st], lat, lon, also })
// Trips can start or end anywhere. The first 12 of each list are shown on the start screen.
// The codes on number plates, painted on the milestones.
export const codeOf = p => Object.keys(STATES).find(k => STATES[k] === p.state) ?? ''
export const CITIES = [
  p('Bengaluru', 'KA', 12.9716, 77.5946, 'bangalore'), p('Delhi', 'DL', 28.6315, 77.2167, 'new delhi ncr'), p('Mumbai', 'MH', 19.0728, 72.8826, 'bombay'),
  p('Chennai', 'TN', 13.0827, 80.2707, 'madras'), p('Hyderabad', 'TG', 17.385, 78.4867, 'secunderabad'), p('Pune', 'MH', 18.5195, 73.8553, 'poona'),
  p('Kolkata', 'WB', 22.5626, 88.363, 'calcutta'), p('Ahmedabad', 'GJ', 23.0257, 72.5872, 'amdavad'), p('Kochi', 'KL', 9.9816, 76.2999, 'cochin ernakulam'),
  p('Jaipur', 'RJ', 26.9196, 75.7878), p('Coimbatore', 'TN', 11.0168, 76.9558, 'kovai'), p('Chandigarh', 'CH', 30.7362, 76.7884),
  p('Mysuru', 'KA', 12.3052, 76.6552, 'mysore'), p('Mangaluru', 'KA', 12.8698, 74.843, 'mangalore'), p('Thiruvananthapuram', 'KL', 8.5241, 76.9366, 'trivandrum'),
  p('Madurai', 'TN', 9.9252, 78.1198), p('Vijayawada', 'AP', 16.5062, 80.648), p('Visakhapatnam', 'AP', 17.6868, 83.2185, 'vizag'),
  p('Tirupati', 'AP', 13.6288, 79.4192, 'tirumala'), p('Hubballi', 'KA', 15.3647, 75.124, 'hubli dharwad'), p('Salem', 'TN', 11.6643, 78.146),
  p('Tiruchirappalli', 'TN', 10.7905, 78.7047, 'trichy'), p('Kozhikode', 'KL', 11.2588, 75.7804, 'calicut'), p('Puducherry', 'PY', 11.9416, 79.8083, 'pondicherry pondy'),
  p('Panaji', 'GA', 15.4909, 73.8278, 'goa panjim'), p('Lucknow', 'UP', 26.8392, 80.9231), p('Indore', 'MP', 22.7179, 75.8333),
  p('Nagpur', 'MH', 21.1463, 79.0849), p('Surat', 'GJ', 21.1959, 72.8302), p('Vadodara', 'GJ', 22.2994, 73.2081, 'baroda'),
  p('Bhopal', 'MP', 23.2546, 77.4028), p('Bhubaneswar', 'OD', 20.2724, 85.8338), p('Guwahati', 'AS', 26.1844, 91.7458, 'gauhati'),
  p('Patna', 'BR', 25.594, 85.1356), p('Ranchi', 'JH', 23.3431, 85.3094), p('Dehradun', 'UK', 30.3244, 78.0339),
  p('Amritsar', 'PB', 31.6223, 74.8753), p('Kanpur', 'UP', 26.4652, 80.3497), p('Nashik', 'MH', 19.9972, 73.7909, 'nasik'),
  p('Raipur', 'CG', 21.2333, 81.6333), p('Jodhpur', 'RJ', 26.2684, 73.0059), p('Srinagar', 'JK', 34.0856, 74.8055),
]
// Smaller places people drive to.
export const GETAWAYS = [
  p('Ooty', 'TN', 11.4102, 76.695, 'udhagamandalam'), p('Manali', 'HP', 32.2574, 77.1748), p('Agra', 'UP', 27.1833, 78.0166, 'taj mahal'),
  p('Madikeri', 'KA', 12.4244, 75.7382, 'coorg kodagu mercara'), p('Udaipur', 'RJ', 24.5858, 73.7134), p('Munnar', 'KL', 10.0889, 77.0595),
  p('Lonavala', 'MH', 18.7527, 73.4057, 'lonavla khandala'), p('Shimla', 'HP', 31.1044, 77.1666, 'simla'), p('Hampi', 'KA', 15.335, 76.462, 'hosapete'),
  p('Rishikesh', 'UK', 30.1077, 78.2925), p('Varanasi', 'UP', 25.3166, 83.0104, 'banaras kashi benares'), p('Puri', 'OD', 19.7982, 85.8249),
  p('Kushalnagar', 'KA', 12.4586, 75.9614, 'kushalanagar coorg kodagu bylakuppe'), p('Kodaikanal', 'TN', 10.2381, 77.4892), p('Chikkamagaluru', 'KA', 13.3161, 75.772, 'chikmagalur'),
  p('Wayanad', 'KL', 11.6103, 76.0828, 'kalpetta'), p('Alappuzha', 'KL', 9.4981, 76.3388, 'alleppey'), p('Rameswaram', 'TN', 9.2876, 79.3129),
  p('Kanyakumari', 'TN', 8.0883, 77.5385), p('Gokarna', 'KA', 14.5479, 74.3188), p('Udupi', 'KA', 13.3409, 74.7421, 'manipal'),
  p('Mahabaleshwar', 'MH', 17.9232, 73.6585), p('Darjeeling', 'WB', 27.0333, 88.2666, 'darjiling'), p('Jaisalmer', 'RJ', 26.9176, 70.9038),
  p('Mussoorie', 'UK', 30.4549, 78.0706), p('Nainital', 'UK', 29.3974, 79.4468), p('Haridwar', 'UK', 29.9479, 78.1602),
  p('Mathura', 'UP', 27.5035, 77.6721), p('Ayodhya', 'UP', 26.799, 82.2047), p('Shirdi', 'MH', 19.7661, 74.4773),
  p('Mount Abu', 'RJ', 24.5936, 72.7175, 'abu'), p('Dwarka', 'GJ', 22.2394, 68.9677), p('Dharamshala', 'HP', 32.22, 76.3201, 'dharamsala mcleodganj'),
  p('Katra', 'JK', 32.9916, 74.9319, 'vaishno devi'), p('Leh', 'LA', 34.165, 77.584), p('Gangtok', 'SK', 27.3257, 88.6121),
  p('Shillong', 'ML', 25.5689, 91.8831),
]
// Popular spots the town list misses. Found by search, not shown up front.
export const SPOTS = [
  p('Thekkady', 'KL', 9.5805, 77.1811, 'periyar'),
  p('Kumily', 'KL', 9.6068, 77.1671),
  p('Vagamon', 'KL', 9.6886, 76.9069),
  p('Athirappilly', 'KL', 10.2881, 76.5585, 'athirapally'),
  p('Bekal', 'KL', 12.3957, 75.0372),
  p('Poovar', 'KL', 8.3187, 77.0707),
  p('Pampa', 'KL', 9.4161, 77.0677, 'pamba sabarimala'),
  p('Dharmasthala', 'KA', 12.952, 75.3813),
  p('Kukke Subrahmanya', 'KA', 12.6634, 75.6158, 'subramanya'),
  p('Murdeshwar', 'KA', 14.094, 74.486),
  p('Horanadu', 'KA', 13.2766, 75.3452),
  p('Bylakuppe', 'KA', 12.4293, 75.9953),
  p('Nandi Hills', 'KA', 13.3702, 77.6835, 'nandi betta'),
  p('Agumbe', 'KA', 13.5085, 75.0963),
  p('Jog Falls', 'KA', 14.2293, 74.8123),
  p('Bandipur', 'KA', 11.6675, 76.628, ''),
  p('Heggadadevanakote', 'KA', 12.0877, 76.3311, 'hd kote kabini'),
  p('Kudremukh', 'KA', 13.2191, 75.251, 'kudremukha'),
  p('Shravanabelagola', 'KA', 12.8581, 76.487, 'sravanabelagola'),
  p('Halebidu', 'KA', 13.213, 75.994, 'halebeedu'),
  p('Talakaveri', 'KA', 12.3852, 75.4953, 'talacauvery'),
  p('Pattadakal', 'KA', 15.9484, 75.816),
  p('Aihole', 'KA', 16.0268, 75.8835),
  p('Masinagudi', 'TN', 11.5683, 76.639),
  p('Yelagiri', 'TN', 12.5893, 78.6324),
  p('Dhanushkodi', 'TN', 9.1778, 79.4178),
  p('Tharangambadi', 'TN', 11.0299, 79.8522, 'tranquebar'),
  p('Auroville', 'TN', 12.0074, 79.8099),
  p('Lepakshi', 'AP', 13.8032, 77.6097),
  p('Mantralayam', 'AP', 15.9414, 77.4237),
  p('Araku Valley', 'AP', 18.3234, 82.8806, 'araku'),
  p('Srisailam', 'AP', 16.075, 78.8726),
  p('Gandikota', 'AP', 14.815, 78.287),
  p('Horsley Hills', 'AP', 13.6509, 78.3965),
  p('Lambasingi', 'AP', 17.8182, 82.4927),
  p('Palolem', 'GA', 15.0128, 74.0219),
  p('Anjuna', 'GA', 15.5851, 73.7416),
  p('Ramoji Film City', 'TG', 17.2521, 78.6798),
  p('BR Hills', 'KA', 11.994, 77.139, 'biligiriranga'),
  p('Kasol', 'HP', 32.0104, 77.3166),
  p('Kaza', 'HP', 32.2244, 78.0723, 'spiti'),
  p('Kufri', 'HP', 31.1007, 77.2634),
  p('Sonamarg', 'JK', 34.3024, 75.2966),
  p('Auli', 'UK', 30.5378, 79.5657),
  p('Badrinath', 'UK', 30.7423, 79.493),
  p('Jim Corbett National Park', 'UK', 29.3949, 79.1265, 'corbett'),
  p('Ranthambore', 'RJ', 26.0186, 76.456),
  p('Kevadia', 'GJ', 21.838, 73.7191, 'statue of unity ektanagar'),
  p('Dhordo', 'GJ', 23.7585, 69.5106, 'rann of kutch white rann'),
  p('Somnath', 'GJ', 20.8957, 70.408),
  p('Gir National Park', 'GJ', 21.168, 70.597, 'sasan gir'),
  p('Lavasa', 'MH', 18.4046, 73.5042),
  p('Tarkarli', 'MH', 16.0068, 73.4918),
  p('Ganpatipule', 'MH', 17.1467, 73.2698),
  p('Mandarmani', 'WB', 21.6648, 87.7053),
  p('Shantiniketan', 'WB', 23.6827, 87.688),
  p('Kaziranga National Park', 'AS', 26.578, 93.41, 'kohora'),
  p('Dawki', 'ML', 25.1856, 92.0216),
  p('Bir Billing', 'HP', 32.044, 76.723, 'bir paragliding'),
]

const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const keys = new WeakMap()
const key = p => { if (!keys.has(p)) keys.set(p, { name: norm(p.name), also: norm(p.also ?? ''), all: ` ${norm([p.name, p.also, p.near, p.state].join(' '))}` }); return keys.get(p) }

// How many letters differ between a typed word and the start of a name. Stops counting above `max`.
function typos(q, name, max) {
  let row = Array.from({ length: name.length + 1 }, (_, i) => i)
  for (let i = 1; i <= q.length; i++) {
    const next = [i]
    for (let j = 1; j <= name.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (q[i - 1] === name[j - 1] ? 0 : 1))
    if (Math.min(...next) > max) return max + 1
    row = next
  }
  return row[name.length]
}

// Best matches first. `places` should already be in order of importance. guess: true means nothing matched exactly.
export function find(places, query, limit = Infinity) {
  const q = norm(query)
  if (!q) return { list: places.slice(0, limit), guess: false }
  const words = q.split(' ')
  // Our own places (no district) win on their everyday names too, so "goa" and "baroda" beat small towns with similar names.
  const rank = p => { const k = key(p), known = ` ${k.also} `.includes(` ${q} `); return k.name === q || (known && p.district === undefined) ? 0 : known ? 1 : k.name.startsWith(q) ? 1 : ` ${k.also}`.includes(` ${q}`) ? 2 : ` ${k.name}`.includes(` ${q}`) ? 3 : k.name.includes(q) && q.length > 3 ? 4 : words.length > 1 && words.every(w => k.all.includes(` ${w}`)) ? 5 : 9 } // 5: "abbey falls madikeri"
  const best = list => list.sort((a, b) => a[0] - b[0]).slice(0, limit).map(x => x[1])
  const hits = places.map(p => [rank(p), p]).filter(x => x[0] < 9)
  if (hits.length || q.length < 5) return { list: best(hits), guess: false }
  const max = q.length > 7 ? 2 : 1
  return { list: best(places.map(p => [typos(q, key(p).name, max), p]).filter(x => x[0] <= max)).slice(0, 5), guess: true }
}

// Towns load separately so the first screen appears straight away.
let towns
export const loadTowns = () => (towns ??= import('./data/places.json', { with: { type: 'json' } }).then(({ default: d }) => ({
  all: [...CITIES, ...GETAWAYS, ...SPOTS, ...d.places.map(([name, state, lat, lon, district, also]) => ({ name, state, lat, lon, district, also }))],
})).catch(e => { towns = null; throw e }))

// Famous places load after the towns. They are only for searching: town names still come from the lists above.
let sights
export const loadSights = () => (sights ??= import('./data/sights.json', { with: { type: 'json' } })
  .then(({ default: d }) => d.sights.map(([name, kind, lat, lon, near, state, also]) => ({ name, kind, lat, lon, near, state, also, district: '' }))).catch(e => { sights = null; throw e }))

// The closest known town, or null when the position is too far from all of them to be in India.
export function nearest(places, pos, limitKm = 50) {
  let best = null, away = limitKm
  for (const p of places) { const d = km(p, pos); if (d <= away) { best = p; away = d } }
  return best
}
