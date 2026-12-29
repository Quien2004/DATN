import test from "node:test";
import assert from "node:assert/strict";
import {
  forecastMessage,
  outingData,
  readNotice,
  updateInbox,
  trackSchedules,
  destination,
} from "../inbox.mjs";
const forecast = {
  time: "2026-12-29T12:02:00+07:00",
  issued: "2026-12-29T10:05:00+07:00",
  band: 130,
};
const request = {
  identifier: "node01-forecast-1",
  content: forecastMessage(forecast, false),
};
const item = readNotice(request, 1);
test("original forecast survives refresh and read changes, deleted entries stay deleted", () => {
  const add = { type: "receive", item };
  let rows = updateInbox([], add);
  assert.equal(destination(item, []).snapshot.band, 130);
  assert.equal(destination(item, []).time, forecast.time);
  rows = updateInbox(rows, { id: item.id, read: true });
  rows = updateInbox(rows, add);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].read, true);
  rows = updateInbox(rows, { id: item.id, read: false });
  assert.equal(rows[0].read, false);
  rows = updateInbox(rows, { type: "delete", id: item.id });
  assert.deepEqual(updateInbox(rows, add), [
    { id: item.id, at: 1, deleted: true },
  ]);
});
test("do not open a different outing when the ID was reused or the time changed", () => {
  const plan = { id: 2, activity: "Đi chợ", target: 23456789, duration: 40 };
  const notice = { data: outingData(plan, 123) };
  assert.equal(destination(notice, [plan]).plan, 2);
  assert.equal(destination(notice, []).detail, notice);
  assert.equal(destination(notice, [{ ...plan, target: 999 }]).detail, notice);
  assert.equal(
    destination(notice, [{ ...plan, activity: "Đi bộ" }]).detail,
    notice,
  );
});
test("cancelling a scheduled notification keeps past notices and removes future ones", async () => {
  let rows = [];
  const N = trackSchedules(
    {
      scheduleNotificationAsync: (r) => r.identifier,
      cancelScheduledNotificationAsync: () => {},
    },
    (action) => (rows = updateInbox(rows, action)),
  );
  for (const offset of [60000, -60000]) {
    await N.scheduleNotificationAsync({
      ...request,
      trigger: { date: new Date(Date.now() + offset) },
    });
    assert.equal(rows.length, 1);
    await N.cancelScheduledNotificationAsync(request.identifier);
    assert.equal(rows.length, offset > 0 ? 0 : 1);
  }
});
test("unrelated app notification is ignored", () => {
  assert.equal(readNotice({ ...request, identifier: "other" }, 1), null);
});
