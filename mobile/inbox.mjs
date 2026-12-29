import { nextOccurrence } from "./outings.mjs";
import { clock, date, forecastAqi } from "./air.mjs";
export const inboxKey = "@nhiptho/inbox-v1";
export function forecastMessage(f, en) {
  const band = forecastAqi(f);
  return {
    title: en ? "Forecast AQI above 100" : "Dự báo AQI vượt 100",
    body: clock(f.time) + " · " + date(f.time) + " · AQI " + band,
    data: {
      kind: "forecast",
      uid: "forecast-" + Date.parse(f.time),
      time: f.time,
      issued: f.issued,
      band,
    },
  };
}
export function outingData(item, at) {
  return {
    kind: "outing",
    uid: item.id ? "outing-" + item.id + "-" + item.target : "manual-" + at,
    outingId: item.id ?? 0,
    target: item.target ?? at,
    activity: item.activity || "",
    duration: item.duration || 0,
  };
}
export function readNotice(request, at) {
  const { title, body, data } = request.content;
  if (
    !request.identifier?.startsWith("node01-") ||
    !data?.uid ||
    !["forecast", "live", "outing"].includes(data.kind)
  )
    return null;
  if (
    data.kind === "forecast" &&
    (!Number.isFinite(Date.parse(data.time)) ||
      !Number.isFinite(Date.parse(data.issued)) ||
      !Number.isInteger(data.band))
  )
    return null;
  return {
    id: data.uid,
    identifier: request.identifier,
    at,
    title,
    body,
    data,
    read: false,
  };
}
export function updateInbox(rows, action) {
  if (action.type === "cancel")
    return rows.filter(
      (row) => row.identifier !== action.identifier || row.at <= action.now,
    );
  if (action.type === "clear")
    return rows
      .filter((row) => row.at > action.now)
      .concat(
        rows
          .filter((row) => row.at <= action.now)
          .map(({ id, at }) => ({ id, at, deleted: true })),
      );
  if (action.type === "receive") {
    if (!action.item || rows.some((x) => x.id === action.item.id)) return rows;
    return [action.item, ...rows].sort((a, b) => b.at - a.at).slice(0, 200);
  }
  return rows.map((x) =>
    x.id !== action.id
      ? x
      : action.type === "delete"
        ? { id: x.id, at: x.at, deleted: true }
        : { ...x, read: action.read },
  );
}
export function destination(item, outings) {
  const d = item.data;
  if (d.kind === "forecast")
    return { snapshot: d, time: d.time, fromInbox: true };
  if (
    d.kind === "outing" &&
    outings.some(
      (o) =>
        o.id === d.outingId &&
        nextOccurrence(o, Date.now() - o.duration * 60000 + 1).target === d.target &&
        o.activity === d.activity,
    )
  )
    return { plan: d.outingId, fromInbox: true };
  return { detail: item, fromInbox: true };
}

// Keep scheduled notices on this phone even if dismissed while the app is closed.
// Only record accepted requests. Cancellations remove future entries only.
export function trackSchedules(N, dispatch) {
  return {
    SchedulableTriggerInputTypes: N.SchedulableTriggerInputTypes,
    getAllScheduledNotificationsAsync: () =>
      N.getAllScheduledNotificationsAsync(),
    async scheduleNotificationAsync(request) {
      const at = +request.trigger.date;
      const id = await N.scheduleNotificationAsync(request);
      if (id) dispatch({ type: "receive", item: readNotice(request, at) });
      return id;
    },
    async cancelScheduledNotificationAsync(identifier) {
      await N.cancelScheduledNotificationAsync(identifier);
      dispatch({ type: "cancel", identifier, now: Date.now() });
    },
  };
}
