import test from "node:test";
import assert from "node:assert/strict";
import push from "../dustPush.cjs";

test("one notification per event, rearm only after a minute of normal readings", async () => {
  let time = 0, count = 0;
  const monitor = push.createMonitor(async () => { count++; }, () => time);
  const check = (status) => monitor({ status });
  await check("alert");
  time += 60000;
  await check("alert");
  await check("normal");
  time += 50000;
  await check("unavailable");
  time += 60000;
  await check("alert");
  assert.equal(count, 1);
  await check("normal");
  time += 60000;
  await check("normal");
  await check("alert");
  assert.equal(count, 2);
});

test("retry after a rejected send without flooding", async () => {
  let time = 0, count = 0;
  const monitor = push.createMonitor(async () => {
    if (++count === 1) throw Error("offline");
  }, () => time);
  await assert.rejects(monitor({ status: "alert" }));
  await monitor({ status: "alert" });
  assert.equal(count, 1);
  time += 30000;
  await monitor({ status: "alert" });
  assert.equal(count, 2);
});
