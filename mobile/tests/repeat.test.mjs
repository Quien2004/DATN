import test from "node:test";
import assert from "node:assert/strict";
import { loadProfile, upcoming, saveOuting, occurrences } from "../outings.mjs";
import { monthExposure } from "../insights.mjs";
import { day, minute } from "../assistant/shared.mjs";

const monday = Date.parse("2026-12-28T00:00:00+07:00");
const draft = {
  activity: "Walk",
  duration: 30,
  time: "00:10",
  flex: true,
  repeat: [6, 0, 2, 2],
};
const saved = saveOuting([], draft, monday);
test("Monday-based Vietnam repeats survive reload, cross years and advance after completion", () => {
  const items = loadProfile(
    JSON.parse(JSON.stringify({ outings: saved })),
  ).outings;
  assert.deepEqual(items, saved);
  assert.deepEqual(items[0].repeat, [0, 2, 6]);
  assert.equal(upcoming(items, monday + 15 * minute)[0].state, "ongoing");
  assert.equal(
    upcoming(items, monday + 40 * minute)[0].target,
    monday + 2 * day + 10 * minute,
  );
  assert.deepEqual(
    occurrences(items[0], monday, monday + 8 * day).map((o) =>
      Math.floor((o.target - monday) / day),
    ),
    [0, 2, 6, 7],
  );
  assert.equal(
    saveOuting([], draft, monday + day)[0].target,
    monday + 2 * day + 10 * minute,
  );
});
test("check duplicate series and one-off dates, preserve past exposure when disabling repeat", () => {
  assert.equal(saveOuting(saved, { ...draft, repeat: [2] }, monday), null);
  assert.equal(
    saveOuting(
      saved,
      { ...draft, repeat: [], target: monday + 7 * day },
      monday,
    ),
    null,
  );
  assert.ok(saveOuting(saved, { ...draft, repeat: [1] }, monday));
  const edited = saveOuting(
    saved,
    { ...upcoming(saved, monday + day)[0], duration: 50, repeat: [] },
    monday + day,
  );
  assert.equal(edited[0].repeat, undefined);
  assert.deepEqual(
    monthExposure(edited, [], monday + 8 * day, monday, 8).map((o) => o.total),
    [30, 0, 50, 0, 0, 0, 0, 0],
  );
});
