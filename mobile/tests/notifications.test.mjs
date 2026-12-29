import test from "node:test";
import assert from "node:assert/strict";
import { liveEvent, reconcileOutings } from "../notifications.mjs";
import { loadProfile } from "../outings.mjs";
import { warnings } from "../insights.mjs";
import { minute, hr } from "../air.mjs";
const now = Date.parse("2026-12-29T09:00:00+07:00");
const stamp = (time) => new Date(time).toISOString();
const sample = (pm25, t = now) => ({ latest: { time: stamp(t), pm25 } });
test("discard hidden legacy distance", () =>
  assert.equal(loadProfile({ distance: "12" }).distance, ""));
test("live alerts require fresh data and AQI strictly above 100 or a confirmed spike", () => {
  const atLimit = liveEvent(null, sample(35.4), null, now);
  assert.ok(!atLimit.notify);
  const high = liveEvent(null, sample(35.5), null, now);
  assert.equal(high.aqi, 101);
  assert.ok(high.notify);
  assert.ok(!liveEvent(high.state, sample(61), null, now + 10000).notify);
  assert.ok(!liveEvent(null, sample(50, now - 3 * minute), null, now).notify);
  const spike = { status: "alert", spike: true, time: stamp(now) };
  const event = liveEvent(null, sample(18), spike, now);
  assert.ok(event.notify);
  assert.ok(!liveEvent(event.state, sample(18), spike, now + 10000).notify);
  assert.ok(!liveEvent(null, sample(18), spike, now + 31000).notify);
  const cooling = liveEvent(high.state, sample(10), null, now + 10000);
  const normal = liveEvent(
    cooling.state,
    sample(10, now + 70000),
    null,
    now + 70000,
  );
  assert.ok(
    liveEvent(normal.state, sample(50, now + 80000), null, now + 80000).notify,
  );
});
test("warn even if less than one hour remains", () => {
  const d = {
    ...sample(10),
    forecasts: [
      {
        pm: 50,
        band: 101,
        horizon: 1,
        origin: stamp(now - 50 * minute),
        issued: stamp(now - 49 * minute),
        time: stamp(now + 10 * minute),
      },
    ],
  };
  assert.equal(warnings(d, now)[0].at, now);
  d.forecasts[0].band = 100;
  assert.deepEqual(warnings(d, now), []);
});
function fake() {
  const store = new Map(),
    pending = new Map([["manual", { identifier: "manual" }]]);
  const N = {
    SchedulableTriggerInputTypes: { DATE: "date" },
    getAllScheduledNotificationsAsync: () => [...pending.values()],
    cancelScheduledNotificationAsync: (key) => pending.delete(key),
    scheduleNotificationAsync: (n) => pending.set(n.identifier, n),
  };
  const S = {
    getItem: (k) => store.get(k),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  const sync = (outings, lead = 30, enabled = true, manual = null, t = now) =>
    reconcileOutings(N, S, { lead, outings }, enabled, manual, t);
  return { sync, pending };
}
const plan = (id, h) => ({ id, target: now + hr * h, activity: "Đi chợ" });
test("multiple plans, edits, lead time, deletion and opt out leave manual reminders alone", async () => {
  const { sync, pending } = fake();
  await sync([plan(1, 1), plan(2, 2), plan(3, -1)]);
  assert.equal(pending.size, 3);
  assert.equal(+[...pending.values()][1].trigger.date, now + 30 * minute);
  await sync([plan(2, 4)], 15);
  assert.equal(pending.size, 2);
  assert.equal(
    +[...pending.values()][1].trigger.date,
    now + 4 * hr - 15 * minute,
  );
  await sync([plan(2, 4)], 15, false);
  assert.deepEqual([...pending.keys()], ["manual"]);
});
test("late reminder once, no duplicate with a linked manual reminder", async () => {
  const { sync, pending } = fake();
  const plans = [plan(1, 0.1), plan(2, 2)];
  const manual = { outingId: 2, time: now + hr };
  await sync(plans, 30, true, manual);
  assert.equal(pending.size, 2);
  const n = [...pending.values()][1];
  assert.equal(+n.trigger.date, now + 2000);
  pending.delete(n.identifier);
  await sync(plans, 30, true, manual, now + minute);
  assert.equal(pending.size, 1);
});

test("weekly notifications are dated, deduplicated and cancelled as a series", async () => {
  const { sync, pending } = fake();
  const series = { ...plan(1, 1), repeat: [1, 3] };
  await sync([series]);
  await sync([series]);
  const times = [...pending.values()]
    .slice(1)
    .map((n) => n.content.data.target);
  assert.equal(times.length, 8);
  assert.equal(times[1] - times[0], 48 * hr);
  await sync([]);
  assert.deepEqual([...pending.keys()], ["manual"]);
});
