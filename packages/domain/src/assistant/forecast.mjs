import { minute, hr } from "./shared.mjs";
import { forecastLevel } from "./rules.mjs";
export const slotAt = (now, h) => Math.floor(now / hr) * hr + h * hr;
export const staleForecast = (d, now) =>
  !d?.forecasts?.length ||
  now - Math.max(...d.forecasts.map((f) => Date.parse(f.issued))) > 2 * hr;
export function outlook(d, now) {
  const all = (d?.forecasts || [])
    .filter((f) => Number.isFinite(f.pm) && Date.parse(f.issued) <= now)
    .sort((a, b) => Date.parse(b.issued) - Date.parse(a.issued));
  // Horizon is relative to this one origin, never to the time of opening the app.
  const batch = all.filter(
    (f) =>
      f.issued === all[0].issued &&
      f.origin === all[0].origin &&
      Date.parse(f.time) === Date.parse(f.origin) + f.horizon * hr,
  );
  const timeline = Array.from(
    { length: 24 },
    (_, i) => batch.find((f) => f.horizon === i + 1) || null,
  );
  const slots = timeline.filter((f) => f && Date.parse(f.time) > now);
  const points = staleForecast(d, now)
    ? []
    : slots.filter((f) => [1, 3, 6, 12, 24].includes(f.horizon));
  return { points, slots, timeline };
}
// The display window moves with the device clock. Preserve model horizons for
// scoring and only use points in (now + (n-1) hours, now + n hours].
export function next24Hours(data, now) {
  const { slots } = outlook(data, now);
  const hours = Array.from({ length: 24 }, (_, index) => ({
    start: now + index * hr,
    end: now + (index + 1) * hr,
    forecast: null,
  }));
  for (const f of slots) {
    const index = Math.ceil((Date.parse(f.time) - now) / hr) - 1;
    if (index >= 0 && index < hours.length) hours[index].forecast = f;
  }
  return hours;
}

export function confidence(d, f, now, en) {
  if (staleForecast(d, now)) return en ? "Old forecast" : "Dự báo cũ";
  if (!f.native) return en ? "Previous version" : "Bản trước";
  const q = d.quality?.[f.horizon];
  if (!q || q.samples < 30)
    return f.horizon === 24
      ? en
        ? "Trend only"
        : "Xu hướng"
      : en
        ? "Not yet rated"
        : "Chưa đủ đối chiếu";
  // Descriptive comparison across horizons of the same model, not probability.
  const metrics = Object.values(d.quality).filter((v) => v.samples >= 30);
  if (metrics.length < 24) return en ? "Under review" : "Đang đối chiếu";
  const rank = metrics.filter((v) => v.mae < q.mae).length;
  return (
    en
      ? ["Lower error", "Mid error", "Higher error"]
      : ["Sai số thấp hơn", "Sai số vừa", "Sai số cao hơn"]
  )[Math.floor(rank / 8)];
}
export const near = (slots, t) =>
  slots
    .filter((f) => Math.abs(Date.parse(f.time) - t) <= 5 * minute)
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.time) - t) - Math.abs(Date.parse(b.time) - t),
    )[0];
// Ignore chatForecasts in saved snapshots from older versions. The station
// publishes the same complete run to the dashboard, home screen and chat.
export function forecastFor(d, now, targets = []) {
  const batches = new Map();
  for (const f of d?.forecasts || []) {
    const issued = Date.parse(f.issued),
      time = Date.parse(f.time);
    if (!(issued <= now && time > now && Number.isFinite(f.pm) && f.pm >= 0))
      continue;
    const key = f.issued + "|" + f.origin;
    if (!batches.has(key)) batches.set(key, new Map());
    batches.get(key).set(time, f);
  }
  const ordered = [...batches.values()]
    .map((b) =>
      [...b.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time)),
    )
    .sort((a, b) => Date.parse(b[0].issued) - Date.parse(a[0].issued));
  const usable = ordered.filter((b) => now - Date.parse(b[0].issued) <= 6 * hr);
  const slots =
    usable.find((b) => targets.every((t) => near(b, t))) ||
    usable.find((b) =>
      targets.every((t) => selectForecast({ slots: b }, t).kind === "bracket"),
    ) ||
    usable.find((b) => targets.every((t) => neighbors(b, t).length)) ||
    usable[0] ||
    [];
  const issued = slots[0]?.issued || ordered[0]?.[0].issued;
  return { slots, issued, age: now - Date.parse(issued) };
}
export function neighbors(slots, target) {
  const byDistance = slots
    .filter((f) => Math.abs(Date.parse(f.time) - target) <= 6 * hr)
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.time) - target) -
        Math.abs(Date.parse(b.time) - target),
    );
  const left = byDistance.find((f) => Date.parse(f.time) < target),
    right = byDistance.find((f) => Date.parse(f.time) > target);

  if (left && right) {
    return Date.parse(right.time) - Date.parse(left.time) <= 8 * hr
      ? [left, right]
      : byDistance.slice(0, 1);
  }
  return byDistance
    .slice(0, 2)
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

export function selectForecast(batch, target) {
  if (!batch.slots.length)
    return { kind: batch.age > 6 * hr ? "stale" : "none", items: [] };
  const exact = near(batch.slots, target);
  if (exact) return { kind: "exact", items: [exact] };
  const items = neighbors(batch.slots, target);
  const bracket =
    items.length === 2 &&
    Date.parse(items[0].time) < target &&
    Date.parse(items[1].time) > target;
  return {
    kind: bracket ? "bracket" : items.length ? "nearest" : "none",
    items,
  };
}

export function forecastFacts(d, batch, selection, target) {
  return {
    forecastKind: selection.kind,
    requestedTime: target != null ? new Date(target).toISOString() : null,
    issued: batch.issued ?? null,
    ageMinutes: Number.isFinite(batch.age)
      ? Math.floor(batch.age / minute)
      : null,
    points: selection.items.map((f) => ({
      time: f.time,
      pm: f.pm,
      level: forecastLevel(f),
      horizon: f.horizon ?? null,
      quality: d?.quality?.[f.horizon] ?? null,
    })),
  };
}
