import { forecastAqi, day, minute } from "./air.mjs";
const hour = 60 * minute;
export function chartRows(start, now, history, hours) {
  const slots = new Map();
  // API selects the same target minute and AQI as the dashboard.
  for (const [time, pm, band, predicted] of history || []) {
    if (
      !(time >= start && time < start + day && time + minute <= now) ||
      !Number.isFinite(pm) ||
      pm < 0 ||
      !Number.isInteger(band)
    )
      continue;
    const slot = start + Math.floor((time - start) / hour) * hour;
    slots.set(slot, { time, pm, band, predicted, measured: true });
  }
  for (const f of hours) {
    const t = +new Date(f.time);
    if (!(t >= start && t < start + day && t > now) || forecastAqi(f) == null)
      continue;
    const slot = start + Math.floor((t - start) / hour) * hour;
    if (!slots.has(slot)) slots.set(slot, f);
  }
  return [...slots.values()].sort(
    (a, b) => new Date(a.time) - new Date(b.time),
  );
}
