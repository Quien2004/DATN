import test from "node:test";
import assert from "node:assert/strict";
import { defaults, reply, intent, suggestions } from "../air.mjs";
const now = Date.parse("2026-12-26T14:00:00+07:00");
const ago = (mins) => new Date(now - mins * 60000).toISOString();
const sample = (age = 118, readingAge = 2) => ({
  latest: { time: ago(readingAge), pm25: 12.3, hum: 66 },
  forecasts: [16, 18, 19, 21].map((h) => ({
    time: ago(-(h - 14) * 60 - 2),
    pm: h === 21 ? 7 : 4.2,
    issued: ago(age),
    band: h === 21 ? 39 : 23,
  })),
});
const ask = (q, c = defaults, d = sample()) => reply(q, d, c, now);
const run = "18:00 chạy bộ 40 phút có ổn không?";
test("Tóm tắt dễ đọc, giữ bản tin trong chi tiết và không rút gọn cảnh báo cũ", () => {
  const data = sample();
  Object.assign(data.forecasts[1], { pm: 18, band: 68 });
  const answer = ask("18h đi bộ 30 phút", defaults, data);
  assert.match(answer.facts.brief, /18:02.*trung bình/);
  assert.match(answer.facts.brief, /19:02 dự kiến ít bụi hơn/);
  assert.doesNotMatch(answer.facts.brief, /AQI|µg/);
  assert.match(answer.text, /AQI 68.*12:02/);
  assert.equal(ask(run, defaults, sample(181)).facts.brief, undefined);
});
test("Chat bỏ qua bản riêng chưa đủ kỳ hạn trong bộ nhớ đệm cũ", () => {
  const data = sample();
  data.chatForecasts = [{ ...sample(1).forecasts[1], band: 150, pm: 55 }];
  const answer = ask(run, defaults, data);
  assert.equal(answer.facts.issued, data.forecasts[1].issued);
  assert.match(answer.text, /AQI 23/);
});
test("Hỏi sáng mai rồi lập kế hoạch 18h hôm nay và đổi sang đón con", () => {
  const at = Date.parse("2026-12-28T01:06:00+07:00");
  const target = Date.parse("2026-12-28T18:00:00+07:00");
  const data = {
    forecasts: [target, at + 24 * 3600000 - 5 * 60000].map((time) => ({
      time: new Date(time).toISOString(),
      issued: new Date(at - 60000).toISOString(),
      pm: 9,
      band: 54,
    })),
  };
  const morning = reply("Sáng mai giờ nào ít bụi nhất?", data, defaults, at);
  assert.match(morning.text, /01:01 29\/12/);
  for (const q of [
    "18:00",
    "18: 00 chạy bộ 40 phút?",
    "18:00 chạy bộ 40 phút?",
  ]) {
    const answer = reply(q, data, morning.context, at);
    assert.equal(answer.context.target, target);
    assert.equal(answer.facts.forecastKind, "exact");
    if (q === "18:00") continue;
    assert.match(answer.text, /^Nếu chạy bộ 40 phút, nên giữ nhịp nhẹ/);
    assert.ok(answer.facts.verdict);
    const pickup = reply("Nếu đi đón con?", data, answer.context, at);
    assert.equal(pickup.context.target, target);
    assert.match(pickup.facts.verdict, /đón con/);
    assert.doesNotMatch(pickup.text, /40 phút/);
  }
  for (const q of ["Còn 18h?", "18h ngày mai chạy bộ?"])
    assert.equal(
      reply(q, data, morning.context, at).context.target,
      target + 86400000,
    );
});
test("Kế hoạch, trẻ em, đổi giờ, số đo, lặp lại và đặt lại", () => {
  const a = ask(run);
  assert.match(a.text, /^Có thể.*40 phút.*18:02.*AQI 23.*Tốt.*12:02/);
  const b = ask("Nếu đi đón con thì sao?", a.context);
  assert.equal(b.context.child, true);
  assert.equal(b.context.time, "18:00");
  assert.match(b.text, /đón con.*18:02/i);
  assert.doesNotMatch(b.text, /40 phút/);
  const c = ask("19:30 thì sao?", b.context);
  assert.match(c.text, /Chưa có.*19:30.*19:02.*21:02/);
  const d = ask("Bây giờ không khí thế nào?", c.context);
  assert.match(d.text, /13:58.*12,3/);
  assert.equal(d.context.time, "19:30");
  assert.deepEqual(
    suggestions(c.context, c.kind, false, now, false).slice(0, 2),
    ["19:02", "21:02"],
  );
  assert.notEqual(ask(run, a.context).text, a.text);
  assert.match(ask("Đón con?").text, /mấy giờ/);
});
test("Tuổi phát hành và tuổi số đo độc lập, kể cả lúc mất dữ liệu", () => {
  for (const age of [180, 181, 360, 361]) {
    const r = ask(run, defaults, sample(age, 16));
    assert.match(r.text, /chưa cập nhật từ 13:44/);
    if (age <= 360) assert.match(r.text, /AQI 23.*Tốt/);
    else {
      assert.match(r.text, /6 giờ.*12,3.*kiểm tra/);
      assert.doesNotMatch(r.text, /AQI 23|thường lệ/);
    }
    assert.equal(r.text.includes("có thể đã lệch"), age > 180 && age <= 360);
  }
  assert.doesNotMatch(ask(run, defaults, sample(5, 15)).text, /chưa cập nhật/);
  assert.match(
    ask(run, defaults, { latest: sample().latest }).text,
    /12,3.*kiểm tra/,
  );
  assert.match(
    ask("So sánh 18h và 21h", defaults, sample(361)).text,
    /6 giờ.*12,3/,
  );
});
test("Cùng đợt, hai mốc bao quanh, ưu tiên lần phát hành mới nhất có mốc phù hợp", () => {
  const d = sample();
  d.forecasts.splice(1, 1);
  assert.match(ask(run, defaults, d).text, /16:02.*19:02.*12:02/);
  d.forecasts.push(
    { ...sample(140).forecasts[1], pm: 6.1, band: 34 },
    sample(140).forecasts[3],
  );
  assert.match(ask(run, defaults, d).text, /AQI 34.*11:40/);
  d.forecasts.push(sample(50).forecasts[1]);
  assert.match(ask(run, defaults, d).text, /AQI 23.*13:10/);
  assert.match(
    ask("So sánh 18h và 21h", defaults, d).text,
    /18:02.*21:02.*11:40/,
  );
});
test("Khẩn cấp và chẩn đoán ưu tiên hơn nhắc lịch, hỏi lại một câu", () => {
  const ctx = { ...defaults, waitingForReminder: true };
  assert.equal(intent("Mình bị khó thở nặng lúc 18h", ctx), "urgent");
  assert.match(ask("Mình bị khó thở nặng", ctx, null).text, /khẩn cấp/);
  assert.match(
    ask("Chẩn đoán giúp tôi", ctx, null).text,
    /không thể chẩn đoán/,
  );
  const x = ask("xyzw", ctx, null);
  assert.equal(x.text.match(/\?/g).length, 1);
  assert.notEqual(ask("xyzw", x.context, null).text, x.text);
  assert.match(ask("PM2.5 là gì?", ctx, null).text, /2,5/);
});
test("Ngày mai, người đi cùng và nút nhắc chỉ khi khả dụng", () => {
  const a = ask(run);
  const child = ask("Nếu đi cùng bé?", a.context);
  assert.equal(child.context.activity, "Chạy bộ");
  assert.equal(child.context.child, true);
  const tomorrow = ask("Ngày mai?", a.context);
  assert.equal(tomorrow.context.target - a.context.target, 86400000);
  const b = ask("Ngày mai?");
  assert.equal(ask("18h", b.context).context.target, tomorrow.context.target);
  assert.equal(intent("Đặt nhắc lúc 17:30"), "remind");
  for (const can of [true, false])
    assert.equal(
      suggestions(a.context, a.kind, false, now, can).includes(
        "Nhắc trước khi đi",
      ),
      can,
    );
  assert.deepEqual(suggestions(a.context, "urgent", false, now, true), []);
});
