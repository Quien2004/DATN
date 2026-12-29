import test from "node:test";
import assert from "node:assert/strict";
import { clock, defaults, hr, minute, reply } from "../air.mjs";
import { answerAqi } from "../today.mjs";

const now = Date.parse("2026-12-29T00:51:00+07:00");
const iso = (t) => new Date(t).toISOString();
const origin = now - 49 * minute;
const latest = {
  time: iso(now - minute),
  temp: 23.5,
  hum: 63,
  pm25: 23.3,
  pm10: 40.7,
};
const station = {
  latest,
  forecasts: Array.from({ length: 24 }, (_, i) => ({
    time: iso(origin + (i + 1) * hr),
    issued: iso(origin + 3 * minute),
    origin: iso(origin),
    horizon: i + 1,
    pm: i + 11,
    band: 60 + i,
    native: true,
  })),
  quality: { 1: { samples: 40, p90: 2 }, 3: { samples: 50, p90: 4 } },
};
const ask = (q, c = defaults, data = station) => reply(q, data, c, now);
const visible = (answer) => answer.facts.brief ?? answer.text;

test("An activity follow-up inherits the search, not the previous winning hour", () => {
  const start = ask("Tôi nên đi đá banh lúc mấy h");
  const explanation = ask("Vì sao?", start.context);
  const revised = {
    ...station,
    forecasts: station.forecasts.map((f, i) =>
      i === 8 ? { ...f, band: 52, pm: 10 } : f,
    ),
  };
  for (const q of [
    "Vậy đi chợ thì sao",
    "Vậy còn đi chợ thì sao",
    "Còn đi chợ?",
  ]) {
    const market = ask(q, explanation.context, revised);
    assert.equal(market.facts.bestTime, revised.forecasts[8].time);
    assert.match(visible(market), /Đi chợ · 09:02.*\n.*ít bụi nhất/);
    assert.doesNotMatch(visible(market), /Đá bóng|giữa hiệp/);
  }
  const fixed = ask("Đi chợ lúc đó thì sao?", start.context, revised);
  assert.equal(fixed.context.target, start.context.target);
  assert.equal(fixed.facts.forecastKind, "exact");
  assert.equal(ask("Còn đi chợ lúc 10h?", start.context).context.time, "10:00");
  const afternoon = ask("Chiều nay nên đá banh lúc mấy giờ?");
  assert.equal(
    ask("Vậy đi chợ thì sao?", afternoon.context, revised).context.time,
    "12:02",
  );
  assert.equal(
    ask("Vậy còn đi chợ thì sao?", ask("16h đá banh").context).context.time,
    "16:00",
  );
});

test("Outdoor dust defaults to fresh observations and keeps laundry separate from exercise", () => {
  const prior = ask("Tôi nên đi đá banh lúc mấy h").context;
  for (const q of [
    "Ngoài trời bụi không",
    "Ngoài trời có nhiều bụi ko?",
    "Ngoài trời bụi không, tôi định phơi đồ",
  ]) {
    const a = ask(q, prior);
    assert.equal(a.facts.measurementTime, latest.time);
    assert.match(visible(a), /00:50.*PM2.5.*AQI/);
    assert.doesNotMatch(visible(a), /mấy giờ|Đá bóng|giữa hiệp/);
  }
  const q = "Ngoài trời bụi không, tôi định phơi đồ";
  assert.match(ask(q, prior).text, /phơi ngoài trời/);
  assert.match(
    ask(q, prior, { latest: { ...latest, pm25: 85 } }).text,
    /phơi trong nhà/,
  );
  assert.match(
    ask(q, prior, { latest: { ...latest, time: iso(now - 10 * minute) } }).text,
    /Chưa có số đo/,
  );
  assert.equal(
    ask("Ngoài trời bụi không lúc 10h?", prior).facts.forecastKind,
    "exact",
  );
});

test("Abbreviated time requests keep football context and then switch to the market", () => {
  const football = ask("Zậy mấy h tôi có thể đá banh");
  const again = ask("Tôi nên đá lúc mấy h", football.context);
  for (const answer of [
    football,
    again,
    ask("Tôi nên đá lúc mấy h"),
    ask("Mấy h đá?", again.context),
  ]) {
    assert.match(visible(answer), /^Đá bóng · \d\d:\d\d/);
    assert.ok(answer.facts.bestTime);
    assert.doesNotMatch(answer.text, /định đi lúc mấy giờ/);
  }
  const market = ask("Tôi nên đi chợ lúc mấy giờ", again.context);
  for (const answer of [
    market,
    ask("Còn 9h thì sao?", market.context),
    ask("h đi chợ đc k"),
    ask("z mấyh đi chợ dc"),
    ask("h nào đi chợ"),
    ask("đi chợ mấy g"),
  ]) {
    assert.match(visible(answer), /Đi chợ/);
    assert.doesNotMatch(visible(answer), /đi bộ|đá bóng|giữa hiệp/i);
    assert.match(visible(answer), /lối vào ít xe/);
  }
  assert.notEqual(
    ask("Tôi cho bé ra ngoài được không?").context.activity,
    "Đi chợ",
  );
  assert.notEqual(ask("Đi chơi lúc mấy h?").context.activity, "Đi chợ");
});

test("Vietnam clock, station timestamp and forecast issue are separate", () => {
  for (const q of [
    "Mấy giờ rồi?",
    "Bây giờ là mấy giờ",
    "Giờ",
    "Bây giờ đang là mấy giờ?",
  ])
    assert.match(ask(q, defaults, null).text, /00:51 29\/12/);
  const a = ask("Số liệu đo ở đâu lúc mấy giờ", ask("18h đi bộ").context);
  assert.match(a.text, /Thanh Khê, Đà Nẵng.*\n.*00:50 29\/12.*00:51/);
  assert.equal(a.facts.points.length, 0);
  assert.match(ask("Số liệu đo lúc nào?", defaults, null).text, /Chưa có/);
});

test("Report each requested sensor in one message, even with a missing field", () => {
  for (const q of [
    "Nhiệt độ độ ẩm hiện tại",
    "Nhiệt độ, độ ẩm hiện tại",
    "Độ ẩm và nhiệt độ",
  ]) {
    const a = ask(q);
    assert.match(a.text, /00:50.*\nNhiệt độ · 23,5 °C\nĐộ ẩm · 63,0%/);
    assert.deepEqual(a.facts.measurement, {
      time: latest.time,
      temp: 23.5,
      hum: 63,
    });
  }
  const a = ask("Nhiệt độ, độ ẩm, PM 2.5 và PM 10", defaults, {
    latest: { ...latest, hum: null, temp: 0 },
  });
  assert.match(
    a.text,
    /0,0 °C\nĐộ ẩm · chưa có số đo\nPM2.5 · 23,3.*\nPM10 · 40,7/,
  );
  assert.match(ask("Nhiệt độ và độ ẩm 3 tiếng nữa").text, /chỉ dự báo AQI/);
});

test("Particle definitions and comparisons work offline and do not show readings", () => {
  for (const q of ["Pm 2.5 là gì", "PM2,5 là gì?", "PM25 nghĩa là gì"]) {
    const a = ask(q, defaults, null);
    assert.match(a.text, /^PM2.5.*2,5.*phổi/);
    assert.doesNotMatch(a.text, /AQI/);
  }
  assert.match(ask("PM 10 là gì?").text, /^PM10.*10 µm/);
  for (const q of ["Thế pm2.5 khác gì pm10", "So sánh PM 10 và PM 2,5"]) {
    const a = ask(q);
    assert.match(a.text, /PM10 bao gồm cả PM2.5.*2,5 µm.*10 µm/);
    assert.doesNotMatch(a.text, /40,7|hai giờ/);
  }
});

test("Relative hours, evening and same time tomorrow ignore a previous choice", () => {
  for (const q of ["3 tiếng nữa không khí ra sao", "3 giờ nữa", "3h nữa"]) {
    const a = ask(q, ask("18h đi bộ").context);
    assert.equal(a.facts.requestedTime, iso(now + 3 * hr));
    assert.deepEqual(
      a.facts.points.map((f) => clock(f.time)),
      ["03:02", "04:02"],
    );
    assert.match(visible(a), /03:51/);
  }
  const b = ask(
    "Tối có nên đi bộ không",
    ask("3 tiếng nữa không khí ra sao").context,
  );
  assert.match(visible(b), /18:02 29\/12/);
  const c = ask("Giờ này ngày mai thế nào", b.context);
  assert.equal(c.facts.requestedTime, iso(now + 24 * hr));
  assert.match(c.text, /00:51 30\/12.*00:02 30\/12/);
  assert.equal(ask("Tôi có nên đi bộ không").facts.asked, "time");
});

test("Immediate plans, short replies and window questions stay on topic", () => {
  assert.match(visible(ask("Kk hnay sao")), /trung bình/);
  const a = ask("Giờ chạy bộ được không");
  assert.match(visible(a), /Chạy bộ/);
  assert.equal(a.facts.forecastKind, null);
  for (const q of ["Giờ", "Bây giờ"])
    assert.match(visible(ask(q, ask("Chạy bộ được không").context)), /Chạy bộ/);
  const b = ask("Mở cửa sổ lúc này được không", a.context);
  assert.match(visible(b), /cửa sổ/);
  assert.doesNotMatch(visible(b), /chạy bộ|nhịp nhẹ/i);
});

test("An air forecast and its current follow-up never inherit running advice", () => {
  const at = Date.parse("2026-12-29T01:13:00+07:00");
  const data = { ...station, latest: { ...latest, time: iso(at) } };
  const run = reply("16 giờ chạy bộ", data, defaults, at);
  const accuracy = reply(
    "Dự báo này chính xác bao nhiêu",
    data,
    run.context,
    at,
  );
  for (const q of [
    "3 giờ nữa không khí như nào",
    "3 giờ nữa",
    "3 tiếng nữa không khí ra sao",
  ]) {
    const forecast = reply(q, data, accuracy.context, at);
    assert.equal(forecast.facts.requestedTime, iso(at + 3 * hr));
    assert.match(visible(forecast), /04:13.*\n04:02.*\n05:02/);
    assert.equal(forecast.context.activity, "");
    const current = reply("Thế còn bây giờ", data, forecast.context, at);
    assert.equal(answerAqi(current, false).label, "01:13");
    for (const a of [
      forecast,
      current,
      reply("Thế còn bây giờ", data, run.context, at),
    ]) {
      assert.doesNotMatch(
        visible(a) + a.text,
        /chạy bộ|đi bộ|nhịp nhẹ|đổi giờ/i,
      );
    }
  }
  const exact = ask("3 giờ nữa không khí thế nào", run.context, {
    ...data,
    forecasts: [
      {
        origin: iso(now),
        issued: iso(now),
        time: iso(now + 3 * hr),
        horizon: 3,
        pm: 18,
        band: 68,
      },
    ],
  });
  assert.equal(exact.facts.forecastKind, "exact");
  assert.doesNotMatch(visible(exact), /chạy bộ|đi bộ/i);
});

test("Giờ đi dạo switches from a scheduled park visit to a walk right now", () => {
  const park = ask("Đi công viên cùng bé được không?");
  const later = ask("16 giờ", park.context);
  const run = ask("Thế chạy bộ", later.context);
  assert.match(visible(run), /16:02.*\nChạy bộ/);
  for (const q of [
    "Giờ đi dạo thì có được không",
    "Giờ đi dạo được không",
    "Thế giờ đi dạo được không?",
    "Giờ, đi dạo được không?",
  ]) {
    const walk = ask(q, run.context);
    assert.equal(walk.context.immediate, true);
    assert.equal(walk.context.target, undefined);
    assert.equal(walk.facts.measurement.time, latest.time);
    assert.match(visible(walk), /00:50.*[Đđ]i dạo/);
    assert.doesNotMatch(walk.text, /mấy giờ|16:02|chạy bộ|cùng bé/i);
  }
  assert.equal(
    ask("Giờ nào đi dạo ít bụi nhất?", run.context).context.immediate,
    false,
  );
});

test("Accuracy uses the selected forecast or identifies the nearest one", () => {
  const q = "Dự báo này chính xác bao nhiêu";
  assert.match(ask(q).text, /01:02.*\n.*40 lần/);
  assert.match(ask(q, ask("AQI 3h").context).text, /03:02.*\n.*50 lần/);
});

test("Group advice follows the latest audience and the measurement's AQI", () => {
  const a = ask("Trẻ em có nên ra ngoài không?");
  assert.match(visible(a), /trẻ em/);
  const b = ask("Còn người già thì sao?", a.context);
  assert.match(visible(b), /Người cao tuổi/);
  assert.doesNotMatch(visible(b), /trẻ em|cùng bé/);
  const c = ask("Tôi bị hen có nên chạy bộ không?", b.context);
  assert.match(visible(c), /kế hoạch kiểm soát hen/);
  assert.doesNotMatch(visible(c), /cao tuổi/);
  const high = { latest: { ...latest, pm25: 180 } };
  assert.match(
    visible(ask("Người có bệnh tim nên làm gì?", defaults, high)),
    /Tránh vận động ngoài trời.*bệnh tim/,
  );
  assert.match(
    visible(ask("Người cao tuổi đi bộ lúc 6 giờ sáng được không?")),
    /06:02.*\n.*cao tuổi/,
  );
  assert.equal(ask("Trẻ em khó thở nặng").kind, "urgent");
  assert.equal(ask("Bị hen uống thuốc gì?").kind, "medical");
  assert.equal(
    ask("Người già đi bộ được không?", defaults, null).facts.verdict,
    null,
  );
});
