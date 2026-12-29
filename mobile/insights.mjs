import { occurrences } from "./outings.mjs";
import {
  hr,
  minute,
  day,
  nextTime,
  timeOnDay,
  validTime,
  fresh,
  forecastAqi,
} from "./assistant/shared.mjs";
import { outlook, staleForecast } from "./assistant/forecast.mjs";

export function rangeFor(data, f) {
  const q = data?.quality?.[f?.horizon];
  if (
    !f?.native ||
    !(q?.samples >= 30) ||
    !Number.isFinite(q.p90) ||
    q.p90 < 0 ||
    !Number.isFinite(f.pm)
  )
    return null;
  return { low: Math.max(0, f.pm - q.p90), high: f.pm + q.p90, n: q.samples };
}

export function upcoming(data, now) {
  if (!fresh(data, now) || staleForecast(data, now)) return [];
  return outlook(data, now).slots.filter((f) => forecastAqi(f) > 100);
}

// One advance warning per continuous episode, at most three hours before its start.
export function warnings(data, now) {
  return upcoming(data, now)
    .filter(
      (f, i, all) =>
        (!i || Date.parse(f.time) - Date.parse(all[i - 1].time) > hr) &&
        Date.parse(f.time) > now,
    )
    .map((f) => ({ f, at: Math.max(now, Date.parse(f.time) - 3 * hr) }));
}

// Compare every forecast-aligned start, including the point bracketing the end.
// Neither missing intermediate points nor unobserved ends are interpolated.
export function rankPlans(data, now, from, until, duration, target) {
  if (
    !fresh(data, now) ||
    staleForecast(data, now) ||
    !validTime(from) ||
    !validTime(until) ||
    !(duration > 0 && duration <= 720)
  )
    return [];
  // If already inside the requested window, use its remaining hours.
  const end = nextTime(
    until,
    (target == null ? now : timeOnDay(from, target)) + 1,
  );
  const start = Math.max(now, nextTime(from, end - day));
  return rankWindows(outlook(data, now).slots, duration, start, end);
}

export function rankWindows(points, duration, start, end) {
  const plans = [];
  for (let i = 0; i < points.length; i++) {
    const time = Date.parse(points[i].time);
    const finish = time + duration * minute;
    if (time < start || finish > end) continue;
    const count = Math.ceil(duration / 60) + 1;
    const window = points.slice(i, i + count);
    if (
      window.length !== count ||
      window.some(
        (f, j) =>
          Date.parse(f.time) !== time + j * hr || forecastAqi(f) == null,
      )
    )
      continue;
    const peak = Math.max(...window.map(forecastAqi));
    const mean = window.reduce((sum, f) => sum + f.pm, 0) / count;
    plans.push({
      time,
      finish,
      peak,
      mean,
      last: time + (count - 1) * hr,
      readings: window.map((f) => ({
        time: Date.parse(f.time),
        aqi: forecastAqi(f),
      })),
    });
  }
  return plans.sort(
    (a, b) => a.peak - b.peak || a.mean - b.mean || a.time - b.time,
  );
}

// Compare like-for-like, using the same 5-minute tolerance as the outing preview.
export function planComparison(data, now, plan, best) {
  const original = rankWindows(
    outlook(data, now).slots,
    plan.duration,
    plan.target - 5 * minute,
    plan.target + 5 * minute + plan.duration * minute,
  )[0];
  return {
    original,
    improvement: original && best ? original.peak - best.peak : null,
  };
}

// A completed plan is only a proxy for time outdoors. Count overlapping
// minutes once, even when a manual entry also covers them.
export function exposureSummary(outings, entries, history, now) {
  const end = Math.floor(now / minute) * minute,
    start = end - day;
  const completed = outings
    .map((o) => ({ start: o.target, end: o.target + o.duration * minute }))
    .filter((o) => o.end <= end)
    .sort((a, b) => a.start - b.start);
  let pastMinutes = 0,
    through = -Infinity;
  for (const row of completed) {
    pastMinutes += Math.max(0, row.end - Math.max(row.start, through)) / minute;
    through = Math.max(through, row.end);
  }
  const planned = new Set(),
    logged = new Set();
  function add(rows, set) {
    for (const row of rows) {
      for (
        let t = Math.max(start, row.start);
        t < Math.min(end, row.end);
        t += minute
      )
        set.add(t);
    }
  }
  add(completed, planned);
  add(entries || [], logged);
  const combined = new Set([...planned, ...logged]);
  const samples = new Map(
    (history || []).filter(
      ([time, pm]) => combined.has(time) && Number.isFinite(pm) && pm >= 0,
    ),
  );
  const sum = [...samples.values()].reduce((a, b) => a + b, 0);
  return {
    planned: planned.size,
    pastMinutes,
    logged: logged.size,
    total: combined.size,
    measured: samples.size,
    mean: samples.size ? sum / samples.size : null,
    integral: samples.size ? sum / 60 : null,
  };
}

export function exposure(history, end, duration) {
  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 720 ||
    !Number.isFinite(end)
  )
    return null;
  const start = end - duration * minute;
  const samples = new Map(
    (history || []).filter(
      ([t, pm]) => t >= start && t < end && Number.isFinite(pm) && pm >= 0,
    ),
  );
  const n = samples.size;
  if (!n) return null;
  const sum = [...samples.values()].reduce((a, b) => a + b, 0);
  return { start, end, n, duration, mean: sum / n, integral: sum / 60 };
}

// Split merged intervals at Vietnam midnight. Missing sensor samples do not
// erase time recorded in the diary or estimated from completed outings.
export function monthExposure(outings, entries, now, first, days) {
  const result = Array.from({ length: days }, (_, i) => ({
    start: first + i * day,
    total: 0,
    intervals: [],
  }));
  const limit = Math.min(first + days * day, Math.floor(now / minute) * minute);
  const rows = outings
    .flatMap((item) =>
      [...(item.history || []), item].flatMap((period) =>
        occurrences(
          period,
          first - day,
          Math.min(period.until ?? limit, limit),
        ),
      ),
    )
    .map((o) => ({ start: o.target, end: o.target + o.duration * minute }))
    .concat(entries || [])
    .filter(
      (r) =>
        r.end <= now && r.end > first && r.start < limit && r.start < r.end,
    )
    .sort((a, b) => a.start - b.start);
  for (const row of rows) {
    let start = Math.max(first, row.start);
    while (start < Math.min(row.end, limit)) {
      const item = result[Math.floor((start - first) / day)];
      const end = Math.min(item.start + day, row.end, limit);
      const last = item.intervals.at(-1);
      if (last && start <= last.end) {
        item.total += Math.max(0, end - last.end) / minute;
        last.end = Math.max(last.end, end);
      } else {
        item.intervals.push({ start, end });
        item.total += (end - start) / minute;
      }
      start = end;
    }
  }
  return result;
}

export function exposureShade(minutes) {
  return minutes >= 120
    ? 4
    : minutes >= 60
      ? 3
      : minutes >= 30
        ? 2
        : minutes > 0
          ? 1
          : 0;
}
