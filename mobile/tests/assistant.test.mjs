import test from "node:test";
import assert from "node:assert/strict";
import {
  reply,
  defaults,
  clock,
  parseMessage,
  selectForecast,
  forecastFor,
  forecastAqi,
} from "../air.mjs";
const now = Date.parse("2026-12-26T14:00:00+07:00");
const iso = (m) => new Date(now + m * 60000).toISOString();
const row = (h, pm = 4.2, age = 118) => ({
  issued: iso(-age),
  time: iso((h - 14) * 60 + 1),
  pm,
});
const data = {
  latest: { time: iso(-3), pm25: 8, hum: 72 },
  forecasts: [row(16), row(18), row(19, 15), row(20, 10), row(21)],
};
const ask = (q, c = defaults, d = data) => reply(q, d, c, now);
test("Durations are parsed separately from times and offsets", () => {
  for (const [value, minutes] of [
    ["1,5 tiếng", 90],
    ["1.5 tiếng", 90],
    ["nửa giờ", 30],
    ["hai tiếng", 120],
    ["40 phút", 40],
  ]) {
    const parsed = parseMessage("6 giờ chiều chạy bộ " + value);
    assert.equal(parsed.duration, minutes);
    assert.deepEqual(parsed.found, ["18:00"]);
  }
  assert.equal(parseMessage("2 tiếng nữa").duration, null);
  const a = ask("6 giờ chiều chạy bộ 1,5 tiếng");
  assert.equal(a.facts.durationMinutes, 90);
  assert.match(a.text, /90 phút/);
  assert.equal(a.facts.forecastKind, "exact");
  assert.equal(a.facts.ageMinutes, 118);
  assert.equal(a.facts.points[0].level, 0);
  assert.ok(a.facts.verdict);
});
test("Changing the plan clears duration, keeps children sensitive at 15 minutes", () => {
  const a = ask("18h chạy bộ 40 phút", { ...defaults, group: "healthy" });
  const b = ask("Đón con thì sao?", a.context);
  assert.equal(b.facts.durationMinutes, null);
  assert.equal(b.facts.adviceKey, "sensitive");
  assert.equal(b.context.awaiting, "duration");
  assert.ok(b.chips.includes("Dưới 15 phút"));
  assert.equal(ask("Dưới 15 phút", b.context).facts.adviceKey, "short");
  assert.equal(ask("15 phút", b.context).facts.adviceKey, "sensitive");
  assert.equal(ask("1 tiếng", b.context).facts.durationMinutes, 60);
  assert.equal(ask("Độ ẩm?", b.context).facts.measurement.hum, 72);
});
test("Only compare selected points from a single issue; no blended forecast", () => {
  const a = ask("19:30 đi bộ?");
  assert.equal(a.facts.forecastKind, "bracket");
  assert.deepEqual(
    a.facts.points.map((f) => f.pm),
    [15, 10],
  );
  assert.equal(a.facts.verdict, null);
  assert.match(a.text, /Giảm 9 điểm AQI/);
  assert.deepEqual(a.chips.slice(0, 2), ["19:01", "20:01"]);
  const b = ask("So sánh 21h và 18h", defaults, {
    ...data,
    chatForecasts: [row(18, 70, 30)],
  });
  assert.deepEqual(
    b.facts.points.map((f) => clock(f.time)),
    ["21:01", "18:01"],
  );
  assert.equal(b.facts.issued, iso(-118));
  assert.equal(b.facts.bestTime, null);
  assert.deepEqual(b.facts.tiedTimes.map(clock), ["21:01", "18:01"]);
  const c = ask("So sánh 19h và 18h");
  assert.equal(clock(c.facts.bestTime), "18:01");
});
test("Day, distance, issuance and gap limits", () => {
  const b = ask("Ngày mai lúc 18h chạy bộ?");
  assert.equal(b.facts.forecastKind, "none");
  assert.deepEqual(b.facts.points, []);
  assert.doesNotMatch(b.text, /khoảng 10,0/);
  assert.equal(b.facts.measurement.pm25, 8);
  const batch = forecastFor({ forecasts: [row(15), row(25)] }, now);
  assert.equal(selectForecast(batch, now + 6 * 3600000).kind, "nearest");
  assert.equal(selectForecast(batch, now + 6 * 3600000).items.length, 1);
  const stale = ask("18h chạy bộ?", defaults, {
    ...data,
    forecasts: [row(18, 10, 361)],
  });
  assert.equal(stale.facts.forecastKind, "stale");
  assert.equal(stale.facts.verdict, null);
  assert.deepEqual(stale.facts.points, []);
});
test("Reset and repeated emergency messages do not revive a plan", () => {
  const a = ask("18h chạy bộ 40 phút", { ...defaults, distance: "1" });
  const b = ask("Bắt đầu lại", a.context, null);
  assert.equal(b.context.distance, "1");
  assert.equal(b.context.hasTime, false);
  assert.equal(b.context.target, undefined);
  assert.doesNotMatch(ask("19h thì sao?", b.context).text, /chạy bộ/i);
  let c = a.context;
  for (let i = 0; i < 3; i++) {
    const x = ask("Mình bị khó thở nặng", c, null);
    assert.match(x.text, /khẩn cấp|cấp cứu/);
    assert.deepEqual(x.chips, []);
    assert.equal(x.facts.verdict, null);
    c = x.context;
  }
});

test("AQI forecasts respect the server index, EPA boundaries and missing data", () => {
  assert.equal(forecastAqi({ pm: 15, band: 0 }), 0);
  assert.equal(forecastAqi(null), null);
  assert.equal(forecastAqi({ pm: -1 }), null);
  for (const [pm, aqi] of [[0, 0], [9.09, 50], [9.1, 51], [35.4, 100],
    [35.5, 101], [55.5, 151], [125.5, 201], [225.5, 301], [400, 500]]) {
    assert.equal(forecastAqi({ pm }), aqi);
  }
  const overview = ask("Dự báo AQI sắp tới");
  assert.equal(overview.facts.forecastKind, "overview");
  assert.match(overview.text, /AQI 23/);
  assert.doesNotMatch(overview.text, /µg/);
  const answer = ask("Dự báo 19:30 bao nhiêu?").text;
  assert.match(answer, /AQI 62.*AQI 53/);
  assert.doesNotMatch(answer, /µg/);
});
