// Rough charging time. Battery size and speed come from the chosen car where we know them, otherwise typical values.
const KWH_PER_KM = 0.16  // usual highway use for electric cars sold in India
const LOSS = 1.1         // some energy is lost as heat while charging
const PACE = 1.1         // average kW a car takes up to 80%, per kWh of battery
export const ASSUMED_KW = 30 // when a charger's power isn't recorded
export const SETUP_MIN = 10  // parking, starting the app and plugging in

// car: { range, model }, where model is an entry from cars.js or missing.
export function chargeMinutes({ range, model }, from, to, kw) {
  const battery = model?.battery ?? range * KWH_PER_KM, power = Math.min((kw || ASSUMED_KW) * 0.9, model?.avg ?? battery * PACE)
  return Math.max(0, battery * (to - from) / 100 * LOSS / power * 60)
}
// Whole trip in hours: driving, detours at 40 km/h, and every stop.
export const totalHours = (trip, plan) => trip.hours + plan.stops.reduce((h, s) => h + s.off * 2 / 40 + (s.minutes + SETUP_MIN) / 60, 0)
