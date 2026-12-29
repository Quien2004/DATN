import {
  minute,
  hr,
  clock,
  date,
  fmt,
  forecastAqi,
  nextTime,
  fresh,
  liveAqi,
  level,
  nameOf,
  outingName,
  bandNames,
  limited,
  distance,
  point,
} from "./shared.mjs";
import {
  forecastFor,
  selectForecast,
  forecastFacts,
  neighbors,
} from "./forecast.mjs";
import { rule, forecastLevel, adviceKey } from "./rules.mjs";
export function issueNote(batch, en) {
  if (!batch.issued) return "";
  return (
    (en ? " Issued at " : " Phát hành lúc ") +
    clock(batch.issued) +
    " " +
    date(batch.issued) +
    "." +
    (batch.age > 3 * hr && batch.age <= 6 * hr
      ? en
        ? " The forecast may have shifted. Check again before leaving."
        : " Dự báo có thể đã lệch. Hãy kiểm tra lại gần giờ đi."
      : "")
  );
}
export function reading(m, en) {
  if (m?.pm25 == null) return en ? "No PM2.5 reading." : "Chưa có số đo PM2.5.";
  return (
    (en ? "Last measurement at " : "Trạm đo lúc ") +
    clock(m.time) +
    " " +
    date(m.time) +
    " · PM2.5 " +
    fmt(m.pm25) +
    " µg/m³" +
    (m.pm10 != null ? ", PM10 " + fmt(m.pm10) + " µg/m³" : "") +
    "."
  );
}
export function unavailable(d, b, en) {
  const old = b.age > 6 * hr;
  return (
    (old
      ? en
        ? "Forecast over 6 hours old."
        : "Dự báo đã quá 6 giờ."
      : en
        ? "No upcoming forecast."
        : "Chưa có dự báo cho thời gian tới.") +
    issueNote(b, en) +
    " " +
    reading(d?.latest, en) +
    (en
      ? " Check again before leaving."
      : " Hãy mở lại ứng dụng gần giờ đi để kiểm tra.")
  );
}

export function missing(slots, target, en) {
  const { kind, items } = selectForecast({ slots }, target);
  const when = clock(target) + " " + date(target);
  const head =
    (en ? "No forecast close to " : "Chưa có dự báo sát ") + when + ". ";
  if (!items.length) return head;
  const details = items
    .map(
      (f) =>
        point(f, en) +
        " (" +
        (en ? "estimated " : "ước tính ") +
        bandNames[+en][forecastLevel(f)] +
        ")",
    )
    .join("; ");
  let trend = "";
  if (kind === "bracket") {
    const delta = forecastAqi(items[1]) - forecastAqi(items[0]);
    trend =
      delta === 0
        ? en
          ? " Both readings are equal."
          : " Hai mốc bằng nhau."
        : (delta > 0
            ? en
              ? " Increase of "
              : " Tăng "
            : en
              ? " Decrease of "
              : " Giảm ") +
          Math.abs(delta) +
          (en ? " AQI points" : " điểm AQI") +
          (en ? " between these points." : " giữa hai mốc.");
  }
  return head + details + "." + trend;
}
export function recommendation(
  d,
  p,
  now,
  b,
  current = false,
  numberOnly = false,
  facts = {},
  previousPoint = null,
) {
  const en = p.en,
    t = (vi, enText) => (en ? enText : vi);
  const target = current ? now : (p.target ?? nextTime(p.time, now));

  const selection = current ? null : selectForecast(b, target);
  if (selection) Object.assign(facts, forecastFacts(d, b, selection, target));
  else facts.measurement = d?.latest ?? null;
  if (current && !fresh(d, now))
    return (
      t("Chưa có số đo mới. ", "No recent measurement. ") +
      reading(d?.latest, en) +
      t(" Kiểm tra lại trước khi đi.", " Check again before leaving.")
    );
  if (!current && !b.slots.length) {
    const plan =
      (!numberOnly && p.activity ? nameOf(p.activity, en) + " · " : "") +
      clock(target) +
      " " +
      date(target);
    return (
      plan +
      t(" — chưa thể kết luận. ", " — cannot assess yet. ") +
      unavailable(d, b, en)
    );
  }

  if (selection?.kind === "none") {
    const last = b.slots[b.slots.length - 1];
    return (
      missing(b.slots, target, en) +
      t("Dự báo hiện có đến ", "Forecasts run through ") +
      clock(last.time) +
      " " +
      date(last.time) +
      t(". Hãy kiểm tra lại gần giờ đi.", ". Please check again later.")
    );
  }
  const f = selection?.kind === "exact" ? selection.items[0] : null;
  if (!current && !f)
    return (
      missing(b.slots, target, en) +
      issueNote(b, en) +
      t(" Bạn muốn xem mốc nào?", " Which point would you like?")
    );
  const a = current ? liveAqi(d, now)?.aqi : f.band;

  const i = current ? (a == null ? -1 : level(a)) : forecastLevel(f);
  facts.level = i >= 0 ? i : null;
  const desc = current
    ? reading(d.latest, en) +
      (a != null
        ? t(" AQI ước tính ", " Estimated AQI ") +
          a +
          " · " +
          bandNames[+en][i] +
          "."
        : "")
    : t("Dự báo ", "Forecast ") +
      point(f, en) +
      " · " +
      bandNames[+en][i] +
      ".";
  const note = current
    ? ""
    : b.issued && b.age <= 3 * hr && date(b.issued) === date(f.time)
      ? t(" Bản tin ", " Issued ") + clock(b.issued) + "."
      : issueNote(b, en);
  if (numberOnly) return desc + note;
  const child = p.child || p.activity === "Đón con" || p.group === "child";
  const short =
    p.durationKnown !== false &&
    ((p.duration < 15 && p.durationBound !== "over") ||
      (p.duration === 15 && p.durationBound === "under"));
  const fixed =
    !p.flex || p.group === "work" || ["Đón con", "Đi làm"].includes(p.activity);
  const pickup = p.activity === "Đón con";
  const plan = p.activity
    ? outingName(p) +
      (p.durationKnown === false
        ? ""
        : (pickup ? t(", chờ ", ", waiting ") : " ") +
          (p.durationBound === "under"
            ? t("dưới ", "under ")
            : p.durationBound === "over"
              ? t("hơn ", "over ")
              : "") +
          p.duration +
          t(" phút", " min")) +
      (child && p.withChild !== false && p.activity !== "Đón con"
        ? t(" cùng bé", " with a child")
        : "")
    : "";
  const tip = rule(i, { ...p, child }, short);
  facts.adviceKey = adviceKey({ ...p, child }, short);
  if (i >= 0 && facts.adviceKey !== "stationOnly") facts.verdict = tip;
  let conclusion = tip + " " + (plan ? plan + ". " : "");
  if (
    plan &&
    !en &&
    i === 0 &&
    distance(p) <= 5 &&
    tip.startsWith("Có thể hoạt động")
  )
    conclusion = tip.replace(/hoạt động|đi/, plan.toLowerCase()) + " ";
  if (
    pickup &&
    i === 0 &&
    distance(p) <= 5 &&
    p.durationKnown &&
    !p.durationBound
  )
    conclusion = t(
      "Nếu cần chờ " + p.duration + " phút, bạn có thể đón con như dự định. ",
      "You can plan for a " + p.duration + "-minute wait at pickup. ",
    );
  if (i === 1 && !short && distance(p) <= 5) {
    if (pickup && !p.durationBound) conclusion = tip + " ";
    if (!en && p.activity === "Chạy bộ")
      conclusion =
        "Nếu " +
        plan.toLowerCase() +
        ", " +
        tip[0].toLowerCase() +
        tip.slice(1) +
        " ";
  }
  let next = "";
  let alternative;
  if (distance(p) <= 5 && i >= 0) {
    if (child && fixed && i >= 2 && i <= 3)
      next = t(
        " Nếu phải đi, hẹn con chờ trong nhà.",
        " If essential, arrange indoor pickup.",
      );
    else if (child && p.activity === "Đón con" && !p.durationKnown && i >= 0) {
      facts.asked = "duration";
      next = t(
        " Bạn sẽ chờ ngoài trời bao lâu?",
        " How long will you wait outside?",
      );
    } else if (!current && !fixed && i > 0) {
      const other = b.slots.find(
        (x) =>
          Date.parse(x.time) > target + 30 * minute &&
          Date.parse(x.time) <= target + 4 * hr &&
          date(x.time) === date(target) &&
          x.pm + 3 < f.pm &&
          forecastAqi(x) < forecastAqi(f),
      );
      if (other) {
        alternative =
          t(" Nếu đổi giờ được, ", " If flexible, ") +
          clock(other.time) +
          t(" dự kiến ít bụi hơn.", " is expected to be less dusty.");
        next =
          t(" Có thể dời sang ", " Consider ") +
          clock(other.time) +
          t(" (dự báo AQI ", " (forecast AQI ") +
          forecastAqi(other) +
          ").";
      }
    }
  }

  // Keep the action and the answer to a follow-up in the short version too.
  let briefTip = tip;
  if (plan && i === 0 && (!en || pickup)) briefTip = conclusion.trim();
  else if (pickup && i === 1 && !short && !p.durationBound) briefTip = tip;
  else if (plan) briefTip = plan + " · " + tip;
  if (current && facts.verdict && !(p.sensitive && i >= 2)) {
    facts.brief =
      clock(d.latest.time) +
      t(
        " · Không khí quanh trạm ở mức ",
        " · Air quality near the station is ",
      ) +
      bandNames[+en][i].toLowerCase() +
      ". " +
      briefTip +
      next;
  }
  if (f && b.age <= 3 * hr && facts.verdict && !(p.sensitive && i >= 2)) {
    const unchanged =
      previousPoint?.time === f.time &&
      previousPoint.issued === f.issued &&
      forecastAqi(previousPoint) === forecastAqi(f);
    const forecast =
      clock(f.time) +
      " " +
      date(f.time) +
      t(" · Dự báo quanh trạm ở mức ", " · Forecast near the station is ") +
      bandNames[+en][i].toLowerCase() +
      ".\n";
    facts.brief =
      (unchanged ? "" : forecast) + briefTip + (alternative ?? next);
    if (pickup && facts.asked === "duration" && i <= 1) {
      facts.brief =
        t("Đón con lúc ", "Pickup at ") +
        clock(target) +
        " · " +
        date(target) +
        "\n" +
        t("Không khí dự kiến ở mức ", "Air quality is forecast to be ") +
        bandNames[+en][i].toLowerCase() +
        "." +
        next;
    }
  }
  return (
    conclusion +
    desc +
    note +
    (limited(p) ? t(" Chỉ áp dụng quanh trạm.", " Station area only.") : "") +
    (p.sensitive && i >= 2
      ? t(
          " Lưu ý nếu ho hoặc hụt hơi.",
          " Watch for coughing or breathlessness.",
        )
      : "") +
    next
  );
}
export function advice(d, p, now, immediate = false) {
  return recommendation(
    d,
    p,
    now,
    forecastFor(d, now, [p.target ?? nextTime(p.time, now)]),
    immediate,
  );
}
export function distinct(text, last, en) {
  if (text !== last) return text;
  if (text.startsWith("Bạn muốn xem số đo"))
    return "Bạn muốn kiểm tra không khí lúc mấy giờ?";
  if (text.startsWith("Hãy dừng vận động"))
    return "Hãy gọi cấp cứu tại nơi bạn ở ngay. Dừng vận động và đừng chờ số đo.";
  if (text.startsWith("Trạm đo lúc "))
    return text.replace("Trạm đo lúc ", "Số đo gần nhất lúc ");
  if (text.includes("Phát hành lúc "))
    return text.replace("Phát hành lúc ", "Bản dự báo được phát hành lúc ");
  if (text.includes("?"))
    return (en ? "To clarify, " : "Mình hỏi lại một chút. ") + text;
  return (
    text +
    (en
      ? " This is still the latest answer."
      : " Kết quả vẫn như lần hỏi trước.")
  );
}

export function suggestions(ctx, kind, en, now, canRemind) {
  const t = (v, e) => (en ? e : v);
  const current = t("Không khí bây giờ?", "Air quality now?");
  const forecast = t("Dự báo sắp tới", "Forecast");
  const run = t("18:00 chạy bộ 40 phút?", "Running at 18:00?");
  const term = t("AQI là gì?", "What is AQI?");
  if (!ctx || kind === "reset") return [current, forecast, run];
  if (kind === "urgent" || kind === "medical") return [];
  if (ctx.awaiting === "time") return ["08:00", "18:00", "21:00"];
  if (ctx.awaiting === "duration" && kind !== "current")
    return en
      ? ["Under 15 minutes", "30 minutes", "1 hour"]
      : ["Dưới 15 phút", "30 phút", "1 tiếng"];
  if (ctx.waitingForReminder) return [];
  if (kind === "current") return [forecast, term, t("Độ ẩm?", "Humidity?")];
  if (kind === "info") return [current, run];
  if (kind === "remind") return [current, forecast];
  if (ctx.nearby?.length) return [...ctx.nearby, current];
  if (ctx.awaitingTomorrow) return ["08:00", "12:00", "18:00"];
  if (!ctx.hasTime || !ctx.target || ctx.immediate) return [run, term, current];
  const options = [];
  if (canRemind && ctx.target - ctx.lead * minute > now)
    options.push(t("Nhắc trước khi đi", "Remind me before leaving"));
  if (kind !== "compare") {
    const other = clock(ctx.target + 3 * hr);
    options.push(
      t("So sánh ", "Compare ") + ctx.time + t(" và ", " and ") + other,
    );
  }
  options.push(
    ctx.child
      ? t("Nếu đi một mình?", "What if I go alone?")
      : t("Nếu đi đón con?", "What about school pickup?"),
    current,
  );
  return options;
}
