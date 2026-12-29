import { forecastMessage } from "./inbox.mjs";
import { forecastAqi, hr } from "./assistant/shared.mjs";
import { warnings } from "./insights.mjs";

export const forecastKey = "@nhiptho/forecast-alerts";
const prefix = "node01-forecast-";

export async function reconcileAlerts(N, Storage, data, enabled, en, now) {
  const planned = enabled ? warnings(data, now) : [];
  const pending = await N.getAllScheduledNotificationsAsync();
  const key = forecastKey + "/scheduled";
  const previous = JSON.parse((await Storage.getItem(key)) || "[]");
  const sent = previous.filter((item) => item.at <= now && item.target > now);
  const keep = new Set();
  for (const item of pending) {
    if (!item.identifier.startsWith(prefix)) continue;
    const target = Number(item.identifier.slice(prefix.length));
    const plan = planned.find(({ f }) => Date.parse(f.time) === target);
    const old = previous.find((s) => s.target === target);
    if (
      plan &&
      (!item.content || item.content.data?.uid) &&
      old?.aqi === forecastAqi(plan.f) &&
      old.en === en
    ) {
      keep.add(target);
      if (old.at > now) sent.push(old);
    } else await N.cancelScheduledNotificationAsync(item.identifier);
  }
  if (!enabled) return Storage.removeItem(key);
  await Storage.setItem(key, JSON.stringify(sent));
  for (const { f, at } of planned) {
    const target = Date.parse(f.time);
    if (
      keep.has(target) ||
      sent.some((s) => Math.abs(target - s.target) < hr / 2)
    )
      continue;

    await N.scheduleNotificationAsync({
      identifier: prefix + target,
      content: {
        sound: "default",
        ...forecastMessage(f, en),
      },
      trigger: {
        type: N.SchedulableTriggerInputTypes.DATE,
        date: new Date(Math.max(at, now + 2000)),
        channelId: "forecast",
      },
    });
    sent.push({ at, target, aqi: forecastAqi(f), en });
    await Storage.setItem(key, JSON.stringify(sent));
  }
}
