import { occurrences } from "./outings.mjs";
import { outingData } from "./inbox.mjs";
import { clock, day, minute, nameOf, liveAqi } from "./assistant/shared.mjs";

export const liveKey = "@nhiptho/live-alerts";
export const outingKey = "@nhiptho/outing-alerts";
const prefix = "node01-activity-";

// Re-arm only after a full minute of fresh readings below the threshold.
export function liveEvent(previous, data, dust, now) {
  const reading = liveAqi(data, now);
  const spike =
    dust?.status === "alert" &&
    dust.spike === true &&
    Math.abs(now - Date.parse(dust.time)) <= 30000;
  const high = reading?.aqi > 100;
  const prior = previous && now - previous.last < 10 * minute ? previous : {};
  if (!reading && !spike) return { state: { ...prior, clear: null } };
  if (!high && !spike) {
    const clear = prior.clear ?? now;
    return { state: now - clear >= minute ? {} : { ...prior, clear } };
  }
  const state = {
    last: now,
    high: high || !!prior.high,
    spike: spike || !!prior.spike,
  };
  return {
    state,
    notify: (high && !prior.high) || (spike && !prior.spike),
    aqi: reading?.aqi,
    spike,
    high,
  };
}

export async function reconcileOutings(
  N,
  storage,
  profile,
  enabled,
  manual,
  now,
) {
  const key = outingKey + "/times";
  const previous = JSON.parse((await storage.getItem(key)) || "{}");
  const planned = new Map();
  const saved = {};
  if (enabled) {
    // Refill a bounded queue on startup and each new calendar day.
    const repeated = profile.outings
      .filter((o) => o.repeat)
      .flatMap((o) => occurrences(o, now + 2001, now + 28 * day))
      .sort((a, b) => a.target - b.target)
      .slice(0, 32);
    const manualTarget = repeated.find(
      (o) => o.id === manual?.outingId,
    )?.target;
    for (const item of [
      ...profile.outings.filter((o) => !o.repeat),
      ...repeated,
    ]) {
      if (item.target <= now + 2000) continue;
      const id = prefix + item.id + "-" + item.target;
      if (
        item.id === manual?.outingId &&
        (!item.repeat || item.target === manualTarget)
      ) {
        saved[id] = manual.time;
        continue;
      }
      if (previous[id] && previous[id] <= now) {
        saved[id] = previous[id];
        continue;
      }
      const time = Math.max(item.target - profile.lead * minute, now + 2000);
      const body =
        nameOf(item.activity, profile.en) + " · " + clock(item.target);
      planned.set(id, {
        time:
          previous[id] > now && previous[id] <= now + 2000
            ? previous[id]
            : time,
        body,
        item,
      });
    }
  }
  for (const pending of await N.getAllScheduledNotificationsAsync()) {
    const id = pending.identifier;
    if (!id.startsWith(prefix)) continue;
    const plan = planned.get(id);
    if (
      plan &&
      previous[id] === plan.time &&
      plan.body === pending.content.body &&
      pending.content.data?.uid &&
      pending.content.data?.en === !!profile.en &&
      pending.content.data?.duration === plan.item.duration
    ) {
      saved[id] = plan.time;
      planned.delete(id);
    } else await N.cancelScheduledNotificationAsync(id);
  }
  for (const [identifier, { time, body, item }] of planned) {
    await N.scheduleNotificationAsync({
      identifier,
      content: {
        title: profile.en ? "Upcoming activity" : "Sắp đến lịch của bạn",
        body,
        sound: "default",
        data: { en: !!profile.en, ...outingData(item, time) },
      },
      trigger: {
        type: N.SchedulableTriggerInputTypes.DATE,
        date: new Date(time),
        channelId: "air",
      },
    });
    saved[identifier] = time;
  }
  if (enabled) await storage.setItem(key, JSON.stringify(saved));
  else await storage.removeItem(key);
}
