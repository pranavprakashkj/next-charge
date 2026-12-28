// Cars and their real highway range on a full charge, from Autocar India's road tests (read December 2026).
// tested: the highway result, rounded down to 10 km.
// mixed: only a combined city and highway result was published, so we take a tenth off for the highway.
// Not listed: cars with no test we could find, and cars without CCS2 fast charging such as the MG Comet.
// avg: average charging power in kW, where a test measured it.
const tested = (make, name, battery, km, more) => ({ make, name, battery, range: Math.floor(km / 10) * 10, tested: true, ...more })
const mixed = (make, name, battery, km, more) => ({ ...tested(make, name, battery, km * 0.9, more), tested: false })
export const CARS = [
  tested('BYD', 'Sealion 7', 82.56, 344),
  mixed('Citroën', 'eC3', 29.2, 228),
  tested('Hyundai', 'Creta Electric 51.4 kWh', 51.4, 378, { avg: 42 }),
  tested('Kia', 'Carens Clavis EV 51.4 kWh', 51.4, 6.71 * 51.4, { avg: 42 }),
  { ...tested('Kia', 'EV6', 84, 5.18 * 84), tested: false }, // its highway result beat its city one, which is unusual, so we use the lower
  tested('Mahindra', 'BE 6 79 kWh', 79, 459),
  tested('Mahindra', 'XEV 9e 79 kWh', 79, 488),
  tested('Mahindra', 'XEV 9S 79 kWh', 79, 477),
  { ...tested('Maruti Suzuki', 'e Vitara 61 kWh', 61, 415), tested: false }, // the Toyota's result: the two are the same underneath
  tested('MG', 'Windsor 38 kWh', 38, 289),
  mixed('MG', 'Windsor Pro 52.9 kWh', 52.9, 377),
  mixed('MG', 'ZS EV', 50.3, 339),
  tested('Tata', 'Curvv EV 55 kWh', 55, 6.52 * 55),
  tested('Tata', 'Harrier EV 75 kWh', 75, 393),
  tested('Tata', 'Nexon EV 45 kWh', 45, 345),
  mixed('Tata', 'Punch EV 35 kWh', 35, 229),
  tested('Tata', 'Sierra EV 75 kWh', 75, 437),
  mixed('Tata', 'Tiago EV 24 kWh', 24, 187),
  mixed('Tata', 'Tigor EV', 26, 190),
  tested('Toyota', 'Urban Cruiser Ebella 61 kWh', 61, 415),
  tested('VinFast', 'VF 7', 70.8, 5.92 * 70.8),
].map(c => ({ ...c, id: `${c.make} ${c.name}`.toLowerCase().normalize('NFD').replace(/[^a-z0-9. ]/g, '').replace(/[ .]+/g, '-') }))
export const findCar = id => CARS.find(c => c.id === id) ?? null
export const MAKES = [...new Set(CARS.map(c => c.make))]
