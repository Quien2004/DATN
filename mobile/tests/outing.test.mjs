import test from "node:test";
import assert from "node:assert/strict";
import { defaults, hr, minute, reply, clock } from "../air.mjs";
import { answerAqi, outingPreview, todayView } from "../today.mjs";
import { resetContext } from "../assistant/state.mjs";
import {
  calendarMonth,
  loadProfile,
  newOuting,
  outingQuestion,
  saveOuting,
  scheduleGroups,
  upcoming,
} from "../outings.mjs";

const now = Date.parse("2026-12-28T02:05:00+07:00");
const iso = (n) => new Date(n).toISOString();
const origin = now - 4 * minute;
const forecasts = Array.from({ length: 24 }, (_, i) => {
  const time = iso(origin + (i + 1) * hr);
  const band =
    {
      "03:01": 15,
      "14:01": 40,
      "15:01": 85,
      "16:01": 47,
      "17:01": 48,
      "22:01": 20,
    }[clock(time)] ?? 65;
  return {
    time,
    origin: iso(origin),
    issued: iso(now),
    horizon: i + 1,
    pm: band / 5,
    band,
  };
});
const data = {
  forecasts,
  latest: { time: iso(now - minute), pm25: 12 },
  hourly: { time: iso(now - hr), aqi: 55 },
};
const ask = (q, ctx = defaults, snapshot = data) =>
  reply(q, snapshot, ctx, now);

test("Migrate the old activity once without restoring a deleted plan or changing chat defaults", () => {
  const old = {
    activity: "Đón con",
    time: "17:00",
    duration: 25,
    flex: false,
    saved: true,
  };
  const p = loadProfile(old, now);
  assert.deepEqual(p.outings, [
    {
      id: 1,
      activity: "Đón con",
      time: "17:00",
      duration: 25,
      flex: false,
      target: Date.parse("2026-12-28T17:00:00+07:00"),
    },
  ]);
  assert.equal(p.saved, true);
  assert.equal(p.activity, "");
  assert.deepEqual(loadProfile(p), p);
  assert.deepEqual(loadProfile({ ...old, outings: [] }).outings, []);
  assert.equal(resetContext(p).hasTime, false);
  assert.equal(resetContext(p).outings, undefined);
});

test("Different activities can share a time, and one activity can have multiple departures", () => {
  const save = (items, draft) => saveOuting(items, draft, now);
  const first = save([], { ...newOuting(), activity: "  Tưới   cây " });
  const second = save(first, { ...newOuting(), activity: "Đi bộ" });
  const third = save(second, {
    ...newOuting(),
    activity: "Tưới cây",
    time: "07:15",
  });
  assert.deepEqual(
    third.map((o) => o.activity),
    ["Tưới cây", "Đi bộ", "Tưới cây"],
  );
  assert.equal(save(third, { ...newOuting(), activity: "tưới cây" }), null);
  assert.equal(save(third, { ...third[0], time: "07:15" }), null);
  const edited = save(third, {
    ...third[1],
    time: "08:45",
    duration: 35,
    flex: false,
  });
  assert.equal(edited[1].id, third[1].id);
  assert.equal(edited[1].time, "08:45");
  assert.equal(edited[1].duration, 35);
  assert.equal(edited[1].flex, false);
  assert.equal(edited[0], third[0]);
  assert.equal(edited[2], third[2]);
  const remaining = edited.filter((o) => o.id !== third[0].id);
  assert.deepEqual(
    loadProfile(JSON.parse(JSON.stringify({ outings: remaining }))).outings,
    remaining,
  );
  assert.equal(first.length, 1);
});

test("Schedule tabs follow Vietnam dates and lock the original departure", () => {
  const at = Date.parse("2026-12-29T00:10:00+07:00");
  const entries = [-90, -25, 0, 45, 1440].map((delta, i) => ({
    id: i + 1,
    activity: "Đi bộ",
    duration: 40,
    target: at + delta * minute,
    time: clock(at + delta * minute),
  }));
  const tabs = scheduleGroups(upcoming(entries, at), at);
  assert.deepEqual(
    tabs.today.map((x) => x.id),
    [2, 3, 4],
  );
  assert.deepEqual(
    tabs.all.map((x) => x.id),
    [4, 5],
  );
  assert.deepEqual(
    tabs.past.map((x) => x.id),
    [1],
  );
  for (const item of entries.slice(0, 3))
    assert.equal(saveOuting(entries, { ...item, time: "12:00" }, at), null);
  assert.ok(saveOuting(entries, { ...entries[3], time: "12:00" }, at));
});

test("Empty names, invalid times, and invalid durations cannot be saved", () => {
  for (const changes of [
    { activity: "  " },
    { time: "24:00" },
    { time: "17:60" },
    { duration: 0 },
    { duration: 721 },
  ]) {
    assert.equal(
      saveOuting([], { ...newOuting(), activity: "Tưới cây", ...changes }),
      null,
    );
  }
});

test("Legacy departures stay on the migration day, past activities sort last", () => {
  const outings = loadProfile(
    {
      outings: ["01:00", "17:00", "07:30", "00:15"].map((time) => ({
        ...newOuting(),
        time,
        activity: "Đi bộ",
      })),
    },
    now,
  ).outings;
  const schedule = upcoming(outings, now);
  assert.deepEqual(
    schedule.map((o) => o.time),
    ["07:30", "17:00", "01:00", "00:15"],
  );
  assert.deepEqual(
    upcoming(outings, Date.parse("2026-12-29T00:02:00+07:00")).map(
      (o) => o.time,
    ),
    ["17:00", "07:30", "01:00", "00:15"],
  );
  assert.equal(outings[0].time, "01:00");
  assert.equal(outingPreview({ data, now }, schedule[2]).status, "Đã qua");
  assert.ok(upcoming(outings, now + 24 * hr).every((o) => o.state === "past"));
});

test("A 23:45 walk remains in progress across midnight, then ends exactly at 00:25", () => {
  const target = Date.parse("2026-12-28T23:45:00+07:00");
  const saved = saveOuting(
    [],
    { ...newOuting(), activity: "Đi bộ", time: "23:45", duration: 40 },
    now,
  );
  const restored = loadProfile(
    JSON.parse(JSON.stringify({ outings: saved })),
    target + hr,
  ).outings;
  assert.equal(restored[0].target, target);
  for (const [minutes, state] of [
    [-1, "upcoming"],
    [0, "ongoing"],
    [39, "ongoing"],
    [40, "past"],
    [1440, "past"],
  ]) {
    const [item] = upcoming(restored, target + minutes * minute);
    assert.equal(item.state, state);
    assert.equal(item.target, target);
  }
  const preview = outingPreview({ now: target + hr, data }, restored[0]);
  assert.match(preview.title, /28\/12/);
  assert.equal(preview.status, "Đã qua");
  assert.equal(preview.aqiLabel, undefined);
});

test("Explicit tomorrow can share a clock time with today and can be removed separately", () => {
  const plan = { ...newOuting(), activity: "Đi bộ", time: "17:00" };
  const today = saveOuting([], plan, now);
  const both = saveOuting(today, { ...plan, target: now + 24 * hr }, now);
  assert.equal(both[1].target - both[0].target, 24 * hr);
  const { text } = outingQuestion(both[1], false, now);
  assert.match(text, /ngày mai/);
  assert.equal(reply(text, data, defaults, now).context.target, both[1].target);
  assert.equal(
    saveOuting(both, { ...both[0], target: both[1].target }, now),
    null,
  );
  assert.deepEqual(
    loadProfile({ outings: both.slice(0, 1) }, now).outings,
    today,
  );
});

test("Vietnamese calendar crosses a year boundary and handles leap days", () => {
  const jan = calendarMonth(now, 1);
  assert.equal(jan.year, 2027);
  assert.equal(jan.month, 1);
  assert.equal(jan.blanks, 4);
  assert.equal(iso(jan.first), "2026-12-31T17:00:00.000Z");
  assert.equal(calendarMonth(jan.first, 1).days, 28);
  const feb = calendarMonth(jan.first, 13);
  assert.equal(feb.days, 29);
  const [plan] = saveOuting(
    [],
    {
      ...newOuting(),
      activity: "Đi bộ",
      time: "23:59",
      target: feb.first + 28 * 24 * hr,
    },
    now,
  );
  assert.equal(plan.target, Date.parse("2028-02-29T23:59:00+07:00"));
  const preview = outingPreview({ now, data }, plan);
  assert.match(preview.title, /29\/02\/2028/);
  assert.equal(preview.outsideForecast, true);
  assert.equal(preview.aqiLabel, undefined);
  assert.doesNotMatch(outingQuestion(plan, false, now).text, /ngày mai/);
});

test("01:50 distinguishes a short trip from a trip covering 02:02, while 18:00 matches 18:02", () => {
  const now = Date.parse("2026-12-29T01:49:37+07:00");
  const origin = Date.parse("2026-12-29T01:02:00+07:00");
  const station = {
    now,
    data: {
      latest: { time: iso(now), pm25: 21 },
      forecasts: [1, 17].map((horizon) => ({
        horizon,
        origin: iso(origin),
        issued: iso(origin + 3 * minute),
        time: iso(origin + horizon * hr),
        pm: 16,
        band: horizon === 1 ? 64 : 58,
      })),
    },
  };
  const plan = { activity: "Tập thể dục", time: "01:50", duration: 10 };
  const short = outingPreview(station, plan);
  assert.match(short.status, /Hiện tại · AQI/);
  assert.match(short.summary, /Dự báo 02:02 · AQI 64/);
  assert.match(short.tip, /sau khi hoạt động kết thúc/);
  const longer = outingPreview(station, { ...plan, duration: 30 });
  assert.match(longer.aqiLabel, /→ 64/);
  const evening = outingPreview(station, { ...plan, time: "18:00" });
  assert.equal(evening.aqiLabel, "AQI 58");
  assert.match(evening.summary, /18:02/);
});

test("A walk across midnight shows the live AQI and the first in-walk forecast", () => {
  const now = Date.parse("2026-12-28T23:40:20+07:00");
  const origin = Date.parse("2026-12-28T23:02:00+07:00");
  const latest = { time: iso(now), pm25: 21.5 };
  const forecasts = [
    {
      origin: iso(origin),
      issued: iso(origin + 3 * minute),
      time: iso(origin + hr),
      horizon: 1,
      pm: 12.8,
      band: 58,
    },
  ];
  const station = { now, data: { latest, forecasts } };
  const plan = { ...defaults, activity: "Đi bộ", time: "23:45", duration: 40 };
  const preview = outingPreview(station, plan);
  assert.equal(preview.aqiLabel, "AQI 74 → 58");
  assert.equal(preview.status, "Trung bình");
  assert.match(
    preview.summary,
    /Hiện tại · AQI 74.*\nDự báo 00:02 ngày mai · AQI 58/,
  );
  assert.match(
    outingPreview(station, { ...plan, en: true }).summary,
    /00:02 tomorrow/,
  );
  assert.equal(
    outingPreview(station, { ...plan, duration: 15 }).aqiLabel,
    undefined,
  );
  assert.equal(
    outingPreview({ ...station, dust: { status: "alert" } }, plan).status,
    "Cảnh báo bụi",
  );
  assert.equal(
    outingPreview({ now, data: { forecasts } }, plan).aqiLabel,
    undefined,
  );
  assert.equal(
    outingPreview({ ...station, error: true }, plan).aqiLabel,
    undefined,
  );
});

test("Each activity uses its own forecast; a half hour uses only consecutive points", () => {
  const station = { data, now };
  const view = todayView(station, defaults);
  const preview = (time, source = view) =>
    outingPreview(station, { ...defaults, activity: "Tưới cây", time }, source);
  assert.equal(preview("14:00").status, "Tốt");
  assert.equal(preview("15:00").status, "Trung bình");
  assert.equal(preview("14:30").status, "Tốt → Trung bình");
  assert.equal(preview("14:00").aqiLabel, "AQI 40");
  assert.equal(preview("14:30").aqiLabel, "AQI 40 → 85");
  assert.match(preview("14:30").summary, /14:01 · AQI 40.*\n15:01 · AQI 85/);
  assert.equal(preview("14:30", { ...view, alert: true }).aqiLabel, undefined);
  assert.equal(
    preview("14:30", {
      ...view,
      hours: view.hours.filter((f) => clock(f.time) !== "15:01"),
    }).status,
    "Chưa có dự báo",
  );
  assert.equal(
    preview("14:30", { ...view, alert: true }).status,
    "Cảnh báo bụi",
  );
});

test("A custom activity name cannot change the time, issue a command, or replace the next question", () => {
  const plan = {
    ...newOuting(),
    activity: "Nhắc 20:00 tưới cây",
    time: "17:00",
    duration: 25,
  };
  const { text, display } = outingQuestion(plan, false);
  assert.match(display, /Nhắc 20:00 tưới cây/);
  assert.doesNotMatch(text, /Nhắc|20:00/);
  const result = ask(text, {
    ...resetContext(defaults),
    activity: plan.activity,
  });
  assert.equal(result.context.time, "17:00");
  assert.equal(result.facts.activity, plan.activity);
  assert.equal(result.facts.durationMinutes, 25);
  const other = ask("Ngày mai đi công viên lúc mấy giờ?", result.context);
  assert.notEqual(other.context.activity, plan.activity);
  const english = outingQuestion({ ...plan, activity: "Đón con" }, true);
  assert.match(english.text, /School pickup/);
});

test("A pickup, a duration reply and a new park visit use separate plans", () => {
  const a = ask("5 giờ chiều đón con");
  assert.equal(a.context.time, "17:00");
  assert.equal(a.facts.asked, "duration");
  const b = ask("30 phút", a.context);
  assert.equal(b.context.target, a.context.target);
  assert.match(b.facts.brief, /30 phút.*đón con/);
  assert.doesNotMatch(b.facts.brief, /17:01|bao lâu/);
  for (const q of [
    "Thời gian thích hợp đi công viên",
    "Mấy giờ nên đi công viên?",
    "Đi công viên lúc nào?",
    "Gợi ý khung giờ đi công viên",
  ]) {
    const c = ask(q, b.context);
    assert.equal(c.context.time, "14:01");
    assert.equal(c.context.child, false);
    assert.equal(c.facts.durationMinutes, null);
    assert.equal(c.facts.bestTime, c.context.focus.f.time);
    assert.match(c.facts.brief, /Đi công viên.*14:01/);
    assert.doesNotMatch(c.text, /17:01|đón con|30 phút/);
    assert.match(ask("Còn 16h?", c.context).facts.brief, /công viên/i);
  }
});
test("A new outing without a time asks for one, an explicit hypothetical keeps it", () => {
  const a = ask("17h đón con");
  assert.equal(ask("Tôi muốn đi bộ", a.context).facts.asked, "time");
  assert.equal(
    ask("Nếu đi bộ thì sao?", a.context).context.target,
    a.context.target,
  );
  const b = ask("22h đi công viên có thích hợp không?", a.context);
  assert.equal(b.context.time, "22:00");
  assert.equal(b.facts.forecastKind, "exact");
  assert.equal(ask("Tối nay đi công viên lúc nào?").context.time, "22:01");
  assert.equal(
    ask("Ngày mai nên đi công viên lúc mấy giờ?").facts.bestTime,
    undefined,
  );
});
test("Time search with a duration compares adjacent points and rejects gaps", () => {
  const r = ask("Thời gian thích hợp đi công viên 30 phút");
  assert.equal(r.facts.forecastKind, "window");
  assert.equal(r.context.time, "16:01");
  assert.equal(r.facts.peak, 48);
  assert.deepEqual(answerAqi(r, false), { label: "Cao nhất", value: 48 });
  const gap = ask("Đi công viên 30 phút lúc nào?", defaults, {
    ...data,
    forecasts: forecasts.filter((f) => f.horizon % 2),
  });
  assert.equal(gap.facts.bestTime, undefined);
  assert.match(gap.text, /Chưa đủ/);
});
test("A new forecast between turns is shown even for a short reply", () => {
  const a = ask("17h đón con");
  const b = ask("30 phút", a.context, {
    ...data,
    forecasts: forecasts.map((f) => ({ ...f, band: 68 })),
  });
  assert.match(b.facts.brief, /17:01.*trung bình/);
  assert.match(b.facts.brief, /30 phút/);
});
test("The plan keeps its date without changing current conditions", () => {
  const station = { data, now };
  const p = { ...defaults, activity: "Đón con", time: "17:00", duration: 30 };
  const preview = outingPreview(station, p);
  assert.match(preview.title, /Đón con.*17:00 hôm nay/);
  assert.match(preview.summary, /tốt/);
  assert.equal(todayView(station, p).tip, todayView(station, defaults).tip);
  assert.equal(outingPreview(station, defaults), null);
  assert.match(
    outingPreview(station, { ...p, time: "01:00", target: now + 24 * hr })
      .title,
    /ngày mai/,
  );
  assert.match(
    outingPreview({ ...station, error: true }, p).summary,
    /Chưa có/,
  );
  assert.match(
    outingPreview({ ...station, dust: { status: "alert" } }, p).summary,
    /cảnh báo/,
  );
});
