import {
  minute,
  day,
  hr,
  defaults,
  clock,
  aqiHourLabel,
  date,
  fmt,
  forecastAqi,
  nextTime,
  hourly,
  liveAqi,
  level,
  activities,
  nameOf,
  outingName,
  bandNames,
  distance,
  limited,
  vicinity,
  point,
} from "./shared.mjs";
import { parseMessage } from "./parser.mjs";
import { knowledgeAnswer, particleAnswer } from "./knowledge.mjs";
import { rankPlans, rankWindows } from "../insights.mjs";
import { dustTrend, explainPoint } from "./followup.mjs";
import { asksClock, asksParticles, intent } from "./intent.mjs";
import { resetContext, updatePlan } from "./state.mjs";
import {
  outlook,
  forecastFor,
  near,
  selectForecast,
  forecastFacts,
} from "./forecast.mjs";
import { rule } from "./rules.mjs";
import {
  distinct,
  suggestions,
  issueNote,
  reading,
  unavailable,
  missing,
  recommendation,
} from "./response.mjs";

export function reply(
  message,
  d,
  context = defaults,
  now = Date.now(),
  capabilities = {},
) {
  const parsed = parseMessage(message, context);
  // A recommended hour is a result, not a time the user chose. Re-run the
  // previous search for a new activity, unless the user anchors it to a time.
  const prior =
    context.timeSearch?.day === date(now) ? context.timeSearch : null;
  const continuingSearch =
    prior &&
    parsed.act &&
    parsed.sameTime &&
    !parsed.found.length &&
    !parsed.offset &&
    !parsed.instant &&
    !/\b(gio do|luc do|cung gio|gio ay|luc ay|khung gio do|same time|at that time)\b/.test(
      parsed.q,
    );
  if (continuingSearch) {
    parsed.findTime = true;
    if (
      prior.scope &&
      !/\b(mai|nay|today|tomorrow|tonight|afternoon)\b/.test(parsed.q)
    )
      parsed.q += " " + prior.scope;
  }
  const { q, found, act, instant, child, alone, duration, offset, findTime } =
    parsed;
  const en =
    (context.profile || context).en ||
    /\b(cycle|cycling|outdoor|forecast|weather|afternoon|tonight|can i|is it|how much|what time|running|today|park|best time)\b/.test(
      q,
    );
  const t = (v, e) => (en ? e : v);

  let p = {
    ...context,
    profile: context.profile || context,
    en,
    nearby: [],
    awaiting: null,
  };
  const kind = intent(message, context);
  const facts = { intent: kind, forecastKind: null, verdict: null, points: [] };
  const say = (text, c = p, usesReading = false) => {
    if (findTime && act && !["urgent", "medical", "reset"].includes(kind)) {
      const scope = q.match(
        /\b((?:sang|chieu|toi) (?:mai|nay)|hom nay|ngay mai|mai|tomorrow (?:morning|afternoon|evening)|this morning|today|tonight|afternoon|tomorrow)\b/,
      )?.[0];
      c = {
        ...c,
        timeSearch: { scope: scope || "", activity: act, day: date(now) },
      };
    } else if (!facts.followup) {
      c = { ...c, timeSearch: null };
    }
    if (
      usesReading &&
      d?.latest?.time &&
      now - Date.parse(d.latest.time) > 15 * minute
    ) {
      const warning =
        t("Số đo chưa cập nhật từ ", "Measurement not updated since ") +
        clock(d.latest.time) +
        " " +
        date(d.latest.time) +
        ".";
      const split = text.endsWith("?") ? text.lastIndexOf(". ") + 1 : 0;
      text =
        split > 0
          ? text.slice(0, split) + " " + warning + text.slice(split)
          : text + " " + warning;
    }
    if (kind !== "info") text = distinct(text, context.lastAnswer, en);

    if (usesReading && d?.latest) {
      facts.measurementTime = d.latest.time;
      facts.measurementStale = now - Date.parse(d.latest.time) > 15 * minute;
    }
    if (kind === "plan" || kind === "companion" || kind === "tomorrow") {
      facts.activity = c.activity || null;
      facts.durationMinutes = c.durationKnown ? c.duration : null;
      facts.durationBound = c.durationBound ?? null;
      facts.child = !!c.child;
    }
    if (facts.asked) c = { ...c, awaiting: facts.asked };
    const next = { ...c, lastAnswer: text };
    const chips = suggestions(next, kind, en, now, !!capabilities.reminders);
    if (
      next.focus &&
      !facts.asked &&
      !["medical", "urgent", "reset", "remind", "info"].includes(kind)
    ) {
      if (facts.followup !== "range")
        chips.unshift(t("Sai số thế nào?", "How accurate?"));
      if (facts.followup !== "why") chips.unshift(t("Vì sao?", "Why?"));
    }
    return { text, context: next, kind, chips, facts };
  };
  if (kind === "reset")
    return say(
      t(
        "Đã bắt đầu lại. Bạn muốn hỏi gì?",
        "Conversation reset. What would you like to ask?",
      ),
      resetContext(context),
    );
  if (kind === "remind")
    return say(
      t("Bạn muốn mình nhắc lúc mấy giờ?", "What time should I remind you?"),
      { ...p, waitingForReminder: true },
    );
  if (kind === "medical")
    return say(
      t(
        "Mình không thể chẩn đoán hay chỉ định thuốc. Hãy liên hệ nhân viên y tế để được đánh giá.",
        "I cannot diagnose or prescribe. Please consult a clinician.",
      ),
    );
  if (kind === "urgent")
    return say(
      t(
        "Hãy dừng vận động và tìm trợ giúp y tế khẩn cấp ngay. Đừng chờ số đo.",
        "Stop activity and seek emergency medical help now.",
      ),
    );
  const stamp = clock(now) + " " + date(now);
  if (parsed.dustNow && (!act || act === "Phơi đồ") && !parsed.audience) {
    const current = liveAqi(d, now);
    facts.measurement = d?.latest ?? null;
    const next = {
      ...resetContext(context),
      en,
      activity: act || "",
      immediate: true,
      hasTime: false,
    };
    if (!current)
      return say(
        t(
          "Chưa có số đo bụi mới để đánh giá ngoài trời lúc này.",
          "No recent particle reading to assess outdoor air right now.",
        ),
        next,
        true,
      );
    const i = level(current.aqi);
    const report =
      clock(current.time) +
      " · PM2.5 " +
      fmt(d.latest.pm25) +
      " µg/m³ · AQI " +
      current.aqi +
      t(" (ước tính)", " (estimated)") +
      " · " +
      bandNames[+en][i] +
      ".";
    const advice = capabilities.dustAlert
      ? t(" Trạm đang cảnh báo bụi tăng. ", " The station has a dust alert. ")
      : "";
    return say(
      report +
        advice +
        (act
          ? "\n" + rule(capabilities.dustAlert ? Math.max(2, i) : i, next)
          : ""),
      next,
      true,
    );
  }
  const neutral = { ...p, focus: null, pendingExplanation: null };
  if (asksClock(q) || (/^gio[?!. ]*$/.test(q) && context.awaiting !== "time"))
    return say(
      t("Bây giờ là ", "It is ") +
        stamp +
        t(" (giờ Việt Nam).", " (Vietnam time)."),
      { ...neutral, awaiting: context.awaiting },
    );
  if (asksParticles(q)) return say(particleAnswer(q, en), neutral);
  if (
    /so lieu|so do|du lieu|tram do|do o dau|do luc|do khi|cap nhat luc|lan do|cam bien|do vao/.test(
      q,
    ) &&
    /o dau|may gio|luc nao|khi nao|thoi gian|dia diem|vi tri|tram nao/.test(
      q,
    ) &&
    !/du bao|it bui|chon gio|nen di/.test(q)
  ) {
    const time = d?.latest?.time;
    facts.measurement = d?.latest ?? null;
    return say(
      "node01 · Thanh Khê, Đà Nẵng.\n" +
        (time
          ? t("Lần đo gần nhất lúc ", "Last measured at ") +
            clock(time) +
            " " +
            date(time) +
            "."
          : t("Chưa có số đo.", "No measurement available.")) +
        t(" Bây giờ là ", " Current time is ") +
        stamp +
        ".",
      neutral,
      true,
    );
  }
  if (
    /mo cua so|dong cua so|thong gio|open (the )?windows?/.test(q) &&
    !found.length &&
    !offset &&
    !/du bao|ngay mai/.test(q)
  ) {
    const current = liveAqi(d, now);
    facts.measurement = d?.latest ?? null;
    return say(
      (current
        ? t("Ngoài trời quanh trạm lúc ", "Outside near the station at ") +
          clock(current.time) +
          " · AQI " +
          current.aqi +
          ". "
        : t("Chưa có số đo ngoài trời mới. ", "No fresh outdoor reading. ")) +
        t(
          "Trạm không đo trong nhà. ",
          "The station does not measure indoor air. ",
        ) +
        (current?.aqi > 100 || capabilities.dustAlert
          ? t(
              "Nếu ngoài nhà cũng nhiều bụi, nên đóng cửa sổ và chờ lúc ít bụi hơn để thông gió.",
              "If it is dusty outside your home, close windows until outdoor air improves.",
            )
          : t(
              "Nếu bên ngoài sạch hơn trong nhà và không có khói bụi gần cửa, bạn có thể mở cửa sổ để thông gió.",
              "Open windows for ventilation if outside air is cleaner and there is no nearby smoke or dust.",
            )),
      neutral,
      true,
    );
  }
  const trend =
    q.match(/\b(\d+)\s*(?:h|gio|tieng|hours?)\s*(?:qua|vua qua|gan day)\b/) ||
    q.match(/(?:past|last) (\d+) hours?/);
  if (trend && /nhiet do|do am|pm ?10|humidity|temperature/.test(q))
    return say(
      t(
        "Mình chỉ có lịch sử PM2.5 trong 24 giờ qua. Bạn muốn xem số đo hiện tại không?",
        "I only have 24 hours of PM2.5 history. Would you like the latest readings?",
      ),
      { ...p, focus: null },
    );
  if (
    (trend || /xu huong|tang hay giam|trend/.test(q)) &&
    !/du bao|sap toi|forecast/.test(q) &&
    !/nhiet do|do am|pm10/.test(q)
  ) {
    facts.trendHours = Number(trend?.[1] ?? 3);
    return say(
      dustTrend(d, now, facts.trendHours, en),
      { ...p, focus: null },
      true,
    );
  }
  const ahead =
    !/\btối|\btôi/i.test(message) &&
    (q.match(
      /\b(\d+)\s*(?:h|tieng|gio)\s+(?:toi|tiep theo)\b(?!\s*(?:nay|mai))/,
    ) ||
      q.match(/next (\d+) hours?/));
  if (ahead && found.length < 2 && !act && !/nhiet do|do am|pm10/.test(q)) {
    const count = Number(ahead[1]);
    if (count < 1 || count > 24)
      return say(t("Hãy chọn từ 1 đến 24 giờ tới.", "Choose 1 to 24 hours."));
    const b = forecastFor(d, now);
    const points = b.slots.filter(
      (f) => Date.parse(f.time) <= now + count * hr,
    );
    if (!points.length)
      return say(
        t("Chưa có dự báo trong khoảng này.", "No forecast in this period."),
        { ...p, focus: null },
      );
    const shown =
      points.length <= 6
        ? points
        : [
            points.reduce((a, b) => (forecastAqi(a) <= forecastAqi(b) ? a : b)),
            points.reduce((a, b) => (forecastAqi(a) >= forecastAqi(b) ? a : b)),
          ];
    const lines = shown.map(
      (f, i) =>
        (points.length <= 6
          ? ""
          : i
            ? t("Cao nhất · ", "Highest · ")
            : t("Thấp nhất · ", "Lowest · ")) + point(f, en),
    );
    if (points.length < count)
      lines.push(
        t("Có dữ liệu cho ", "Data for ") +
          points.length +
          "/" +
          count +
          t(" giờ.", " hours."),
      );
    Object.assign(
      facts,
      forecastFacts(d, b, { kind: "overview", items: points }),
    );
    return say(
      lines.join("\n") + "\n" + issueNote(b, en).trim(),
      { ...p, focus: null },
      true,
    );
  }
  if (
    !found.length &&
    !act &&
    context.focus?.alternative &&
    /chon gio nao|nen chon|chot gio|which one/.test(q)
  ) {
    const { f, alternative } = context.focus;
    if (Date.parse(f.time) <= now || now - Date.parse(f.issued) > 2 * hr)
      return say(
        t(
          "So sánh cũ đã hết hạn. Bạn muốn so sánh lại hai giờ nào?",
          "This comparison is out of date. Which hours should I compare?",
        ),
        { ...p, focus: null },
      );
    const delta = forecastAqi(alternative) - forecastAqi(f);
    if (!delta)
      return say(
        t(
          "Hai giờ có cùng AQI dự báo. Bạn có thể chọn giờ thuận tiện hơn.",
          "Both hours have equal AQI. Pick the more convenient time.",
        ),
      );
    return say(
      t("Trong hai mốc, mình chọn ", "Of the two, I'd choose ") +
        point(f, en) +
        t(", thấp hơn ", ", lower by ") +
        delta +
        t(" điểm so với ", " points than ") +
        clock(alternative.time) +
        ".",
      {
        ...p,
        target: Date.parse(f.time),
        time: clock(f.time),
        hasTime: true,
        immediate: false,
      },
      true,
    );
  }
  const rangeQuestion =
    /sai so|co chac|dang tin|tin cay|chinh xac|how accurate|how sure/.test(q);
  const why =
    /^(?:tai sao|vi sao|sao vay|giai thich(?: them)?|ly do|why|explain)(?: the| vay| gio do| lai chon gio do)?[?!. ]*$/.test(
      q,
    );
  if (!found.length && (rangeQuestion || why)) {
    if (rangeQuestion && !context.focus && /du bao|forecast/.test(q)) {
      const f = outlook(d, now).slots[0];
      if (f) {
        facts.followup = "range";
        return say(
          t("Với mốc dự báo gần nhất ", "For the next forecast ") +
            explainPoint({ f }, d, now, en, true),
          { ...p, focus: { f } },
        );
      }
    }
    if (!context.focus)
      return say(
        t(
          "Bạn muốn mình giải thích dự báo lúc mấy giờ?",
          "Which forecast time should I explain?",
        ),
        {
          ...p,
          awaiting: "time",
          pendingExplanation: rangeQuestion ? "range" : "why",
        },
      );
    facts.followup = rangeQuestion ? "range" : "why";
    return say(explainPoint(context.focus, d, now, en, rangeQuestion));
  }
  if (
    /^(nowcast|aqi gio|hourly aqi)( (hien tai|moi nhat|bay gio|bao nhieu|la bao nhieu|now))*[?!. ]*$/.test(
      q,
    )
  ) {
    const row = hourly(d, now);
    facts.hourly = row;
    return say(
      row
        ? "NowCast · " + aqiHourLabel(row.time, now) + " · AQI " + row.aqi
        : t("Chưa có NowCast mới.", "No recent NowCast."),
    );
  }
  const answer =
    !found.length &&
    !findTime &&
    !/gio nao|khi nao|toi nay|sang mai|chieu mai|toi mai|sap toi/.test(q) &&
    knowledgeAnswer(message, d, now, en);
  if (answer) return say(answer, { ...p, focus: null });
  if (/xin chao|^chao|^hi\b|hello|ban lam duoc gi/.test(q))
    return say(
      t(
        "Bạn có thể hỏi bụi hiện tại, so sánh hai giờ, hoặc kể mình nghe kế hoạch ngoài trời.",
        "Ask about current dust, compare two hours or tell me your outdoor plans.",
      ),
    );
  if (/khau trang|mask/.test(q)) {
    const current = liveAqi(d, now);
    facts.measurement = d?.latest ?? null;
    return say(
      (current
        ? clock(current.time) +
          " · AQI " +
          current.aqi +
          " · " +
          bandNames[+en][level(current.aqi)] +
          ". "
        : t("Chưa có số đo mới tại trạm. ", "No fresh station reading. ")) +
        (current && current.aqi <= 100 && !capabilities.dustAlert
          ? t(
              "Nếu bạn nhạy cảm với bụi hoặc đi qua nơi nhiều khói bụi, có thể cân nhắc khẩu trang lọc bụi mịn vừa khít.",
              "If sensitive or passing through smoke or dust, consider a well-fitting particle respirator.",
            )
          : t(
              "Khi bụi cao, hạn chế thời gian ngoài trời. Nếu cần ra ngoài, cân nhắc khẩu trang lọc bụi mịn vừa khít.",
              "In high particle pollution, spend less time outdoors and consider a well-fitting particle respirator if you must go out.",
            )),
      neutral,
      true,
    );
  }
  if (/cam on|thank/.test(q))
    return say(t("Rất vui được giúp bạn.", "You're welcome."));
  if (
    /cach tram|o noi khac|o truong|xa tram|where is|distance|how far|tram o dau/.test(
      q,
    )
  )
    return say("node01 · Thanh Khê. " + vicinity(p) + ".");

  if (/nowcast (la gi|nghia la gi)|what is nowcast/.test(q))
    return say(
      t(
        "NowCast là trung bình có trọng số của nồng độ bụi trong tối đa 12 giờ gần nhất, dùng để tính AQI giờ.",
        "NowCast uses a weighted average of up to 12 recent hourly particle readings.",
      ),
    );
  if (/aqi (la gi|nghia la gi)|what is aqi/.test(q))
    return say(
      t(
        "AQI là chỉ số chất lượng không khí. Chỉ số càng cao thì mức ô nhiễm càng lớn. Trạm ước tính AQI tức thời từ PM2.5, còn AQI giờ lấy chỉ số cao hơn giữa PM2.5 và PM10.",
        "AQI is an air quality index. This station reports an hourly particle index based on PM2.5 and PM10.",
      ),
    );
  if (
    kind === "compare" &&
    found.length === 1 &&
    context.hasTime &&
    context.time !== found[0]
  )
    found.unshift(context.time);
  if (kind === "compare" && found.length < 2)
    return say(
      t("Bạn muốn so sánh hai giờ nào?", "Which two times should I compare?"),
    );
  if (/tiet \d/.test(q) && !found.length)
    return say(
      t(
        "Tiết học bắt đầu và kết thúc lúc mấy giờ?",
        "When does the lesson start and end?",
      ),
      { ...p, group: "school", activity: activities[7] },
    );

  p = updatePlan(context, parsed, en);
  p.focus = null;
  p.pendingExplanation = null;
  const tomorrowPeriod =
    /sang mai|chieu mai|toi mai|tomorrow (morning|afternoon|evening)/.test(q);
  const continueTomorrow =
    context.tomorrowDate === date(now + day) &&
    /^(con |the |vay |what about |how about )/.test(q) &&
    !/hom nay|today|nay/.test(q);
  if (tomorrowPeriod) {
    p.tomorrowDate = date(now + day);
    p.awaitingTomorrow = false;
  }
  // Natural-language delays run from the question time. Only "+3h"
  // explicitly refers to a model horizon measured from its issue origin.
  const tomorrowNow =
    /(?:gio|luc|thoi diem) nay (?:ngay )?mai|same time tomorrow/.test(q);
  const elapsed = offset && !offset[0].startsWith("+");
  const relativeTarget = tomorrowNow
    ? now + day
    : elapsed
      ? now + Number(offset[1]) * hr
      : null;
  // A new air-quality question should not reuse an outing in the response,
  // in the follow-up suggestions or when a forecast time is tapped.
  const airOnly =
    !act &&
    !parsed.audience &&
    !alone &&
    !duration &&
    !/ra ngoai|nen di|di duoc|di khong/.test(q) &&
    (relativeTarget != null || /khong khi|air quality|aqi|muc bui/.test(q));
  if (airOnly) {
    p.activity = "";
    p.park = p.stroll = p.child = p.durationKnown = false;
    p.group = p.profile.group;
    p.sensitive = p.profile.sensitive;
    p.condition = null;
    p.awaitingShift = false;
  }
  if (elapsed && !(Number(offset[1]) >= 1 && Number(offset[1]) <= 24))
    return say(
      t("Hãy chọn từ 1 đến 24 giờ nữa.", "Choose 1 to 24 hours from now."),
    );
  if (relativeTarget != null) {
    found[0] = clock(relativeTarget);
  } else if (offset) {
    const selected = outlook(d, now).timeline[Number(offset[1]) - 1];
    if (!selected) {
      facts.forecastKind = "none";
      facts.measurement = d?.latest ?? null;
      return say(
        t("Chưa có dự báo cho kỳ hạn này. ", "No forecast for that horizon. ") +
          reading(d?.latest, en) +
          t(" Hãy kiểm tra lại gần giờ đi.", " Check again later."),
        p,
        true,
      );
    }
    if (Date.parse(selected.time) <= now)
      return say(
        t(
          "Mốc này đã qua. Hãy chọn giờ sau.",
          "This time has passed. Choose a later hour.",
        ),
      );

    found[0] = clock(selected.time);
  }
  if (
    found.length &&
    /hom nay|today/.test(q) &&
    date(nextTime(found[0], now)) !== date(now)
  )
    return say(
      t(
        "Giờ này hôm nay đã qua. Bạn muốn xem ngày mai không?",
        "That time has passed today. Do you mean tomorrow?",
      ),
    );
  if (found.length) {
    p.time = found[0];
    p.immediate = false;
    p.hasTime = true;
    p.target = nextTime(p.time, now);
    if (
      (/mai|tomorrow/.test(q) || continueTomorrow) &&
      date(p.target) === date(now)
    )
      p.target += day;
    if (relativeTarget != null) p.target = relativeTarget;
    else if (offset)
      p.target = Date.parse(
        outlook(d, now).timeline[Number(offset[1]) - 1].time,
      );
  } else if (
    instant &&
    (act ||
      (!airOnly && context.awaiting === "time") ||
      /ra ngoai|on khong/.test(q))
  ) {
    p.immediate = true;
    p.hasTime = false;
    p.awaitingTomorrow = false;
    p.tomorrowDate = null;
    delete p.target;
    delete p.time;
  }
  if (
    !found.length &&
    !findTime &&
    !tomorrowPeriod &&
    /\bmai\b|tomorrow/.test(q) &&
    !/gio nao|it bui|cao nhat|thap nhat|best time|highest|lowest/.test(q)
  ) {
    if (!p.hasTime)
      return say(
        t("Ngày mai bạn muốn xem lúc mấy giờ?", "What time tomorrow?"),
        { ...p, awaitingTomorrow: true },
      );
    p.target = nextTime(p.time, now);
    if (date(p.target) === date(now)) p.target += day;
    p.tomorrowDate = date(p.target);
    p.immediate = false;
  }
  if (
    found.length &&
    context.awaitingTomorrow &&
    !/hom nay|today/.test(q) &&
    date(p.target) === date(now)
  )
    p.target += day;
  if (found.length) {
    p.awaitingTomorrow = false;
    p.tomorrowDate = date(p.target) === date(now) ? null : date(p.target);
  }
  if (p.target && p.target < now && !instant && !found.length) {
    p.hasTime = false;
    delete p.target;
  }
  const m = d?.latest,
    a = liveAqi(d, now);
  let secondTarget = found.length > 1 ? nextTime(found[1], now) : null;
  if (
    secondTarget &&
    (/mai|tomorrow/.test(q) || continueTomorrow) &&
    date(secondTarget) === date(now)
  )
    secondTarget += day;
  const batch = offset
    ? forecastFor({ forecasts: outlook(d, now).slots }, now)
    : forecastFor(
        d,
        now,
        found.length > 1
          ? [p.target, secondTarget]
          : p.target
            ? [p.target]
            : [],
      );
  const { slots } = batch;
  const focusOn = (f, alternative) => {
    // The chat snapshot may omit SHAP. Never borrow effects from a different issue.
    const native = d?.forecasts?.find(
      (row) =>
        row.time === f.time && row.issued === f.issued && row.pm === f.pm,
    );
    p.focus = { f: native || f, alternative };
  };

  const report = (text, items = [], type = "comparison") => {
    Object.assign(
      facts,
      forecastFacts(d, batch, { kind: type, items }, p.target),
    );
    return say(text + issueNote(batch, en), p, true);
  };
  const noForecast = () => {
    facts.measurement = m ?? null;
    Object.assign(
      facts,
      forecastFacts(d, batch, selectForecast(batch, p.target), p.target),
    );
    return say(unavailable(d, batch, en), p, true);
  };
  const answerPlan = (current = false, numberOnly = false) => {
    const waitingTime =
      context.awaiting === "duration" &&
      duration != null &&
      !act &&
      !found.length &&
      !instant &&
      context.activity === p.activity;
    const text = recommendation(
      d,
      p,
      now,
      batch,
      current,
      numberOnly,
      facts,
      waitingTime ? context.focus?.f : null,
    );
    if (facts.forecastKind === "exact") focusOn(near(slots, p.target));
    if (["nearest", "bracket"].includes(facts.forecastKind))
      p.nearby = facts.points.map((f) => clock(f.time));
    if (["none", "stale"].includes(facts.forecastKind))
      facts.measurement = m ?? null;
    return say(text, p, true);
  };
  if (
    found.length === 1 &&
    (rangeQuestion ||
      /vi sao|tai sao|giai thich|why|explain/.test(q) ||
      context.pendingExplanation)
  ) {
    const f = near(slots, p.target);
    if (!f) return answerPlan(false, true);
    focusOn(f);
    facts.followup =
      rangeQuestion || context.pendingExplanation === "range" ? "range" : "why";
    return say(explainPoint(p.focus, d, now, en, facts.followup === "range"));
  }
  if (/mua khong|troi mua|co mua|toc do gio|ap suat|rain|wind speed/.test(q))
    return say(
      t(
        "Trạm chỉ đo bụi, nhiệt độ và độ ẩm. Mình không có số liệu gió, mưa hay áp suất.",
        "This node only measures particles, temperature and humidity. No wind, rain or pressure data.",
      ),
    );
  if (
    (found.length ||
      /du bao|ngay mai|tomorrow|forecast|gio toi|tieng toi/.test(q)) &&
    /nhiet do|do am|pm10|temperature|humidity/.test(q)
  )
    return say(
      t(
        "Trạm chỉ dự báo AQI dựa trên PM2.5. Bạn có thể hỏi số đo hiện tại của chỉ số này.",
        "Only PM2.5-based AQI is forecast. Other metrics are available as measurements.",
      ),
    );
  if (
    !found.length &&
    (/nhiet do|nong khong|temperature|do am|humidity|pm10/.test(q) ||
      (/pm2/.test(q) &&
        !/du bao|forecast|sap toi|ngay mai|gio nao|khi nao|cao nhat|thap nhat|anh huong|tac hai/.test(
          q,
        )))
  ) {
    const fields = [
      [
        /nhiet do|nong khong|temperature/,
        "temp",
        t("Nhiệt độ", "Temperature"),
        " °C",
      ],
      [/do am|humidity/, "hum", t("Độ ẩm", "Humidity"), "%"],
      [/pm2/, "pm25", "PM2.5", " µg/m³"],
      [/pm10/, "pm10", "PM10", " µg/m³"],
    ];
    facts.measurement = { time: m?.time ?? null };
    const lines = [];
    if (m?.time)
      lines.push(
        t("Trạm đo lúc ", "Last measured at ") +
          clock(m.time) +
          " " +
          date(m.time),
      );
    for (const [pattern, key, title, unit] of fields) {
      if (!pattern.test(q)) continue;
      const value = m?.[key];
      facts.measurement[key] = value ?? null;
      lines.push(
        title +
          " · " +
          (Number.isFinite(value)
            ? fmt(value) + unit
            : t("chưa có số đo", "not available")),
      );
    }
    if (/aqi/.test(q))
      lines.push(
        "AQI · " + (a?.aqi ?? t("chưa có số đo mới", "no fresh reading")),
      );
    return say(lines.join("\n"), p, true);
  }
  if (
    instant &&
    !found.length &&
    !act &&
    context.awaiting === "time" &&
    context.activity &&
    /^(?:bay gio|ngay bay gio|hien tai|gio|luc nay|now)[?!. ]*$/.test(q)
  )
    return answerPlan(true);
  const ranking =
    findTime ||
    /gio nao|khi nao|it bui|thap nhat|cao nhat|best time|highest|lowest/.test(
      q,
    );
  if (
    parsed.audience &&
    act !== "Đón con" &&
    !alone &&
    !ranking &&
    found.length < 2 &&
    !/du bao sap toi|toi nay|sang nay|chieu nay|sang mai|chieu mai|toi mai/.test(
      q,
    )
  ) {
    const followPlan = parsed.sameTime && p.hasTime && !instant;
    if (!act && !parsed.sameTime && !found.length) {
      p.activity = "";
      p.durationKnown = false;
    }
    if (!found.length && !followPlan && !/mai|tomorrow/.test(q)) {
      p.immediate = true;
      p.hasTime = false;
      delete p.target;
    }
    return answerPlan(!found.length && p.immediate);
  }
  if (relativeTarget != null && slots.length && !near(slots, relativeTarget)) {
    const selection = selectForecast(batch, relativeTarget);
    const last = slots[slots.length - 1];
    const when = clock(relativeTarget) + " " + date(relativeTarget);
    if (relativeTarget > Date.parse(last.time)) {
      Object.assign(
        facts,
        forecastFacts(d, batch, { kind: "none", items: [] }, relativeTarget),
      );
      return say(
        t("Chưa có dự báo cho ", "No forecast yet for ") +
          when +
          t(". Mốc cuối hiện có là ", ". Last forecast available at ") +
          clock(last.time) +
          " " +
          date(last.time) +
          ".",
        p,
      );
    }
    if (selection.kind === "bracket") {
      Object.assign(facts, forecastFacts(d, batch, selection, relativeTarget));
      p.nearby = selection.items.map((f) => clock(f.time));
      return say(
        when +
          t(" nằm giữa hai mốc dự báo.", " falls between forecasts.") +
          "\n" +
          selection.items
            .map(
              (f) =>
                point(f, en) + " · " + bandNames[+en][level(forecastAqi(f))],
            )
            .join("\n") +
          issueNote(batch, en),
        p,
      );
    }
  }
  if (
    !found.length &&
    !ranking &&
    /aqi/.test(q) &&
    !/mai|tomorrow|du bao|sap toi|forecast|so sanh|toi nay|sang nay|chieu nay/.test(
      q,
    )
  ) {
    facts.measurement = m ?? null;
    return say(
      a
        ? t("AQI ước tính từ PM2.5 · ", "Estimated PM2.5 AQI · ") +
            clock(a.time) +
            " · " +
            a.aqi +
            " · " +
            bandNames[+en][level(a.aqi)] +
            "."
        : t(
            "Chưa có số đo PM2.5 mới để ước tính AQI.",
            "No recent PM2.5 reading to estimate AQI.",
          ),
      p,
      true,
    );
  }
  if (
    !act &&
    !child &&
    !found.length &&
    !ranking &&
    !/ra ngoai|on khong|nen di|mai|tomorrow|du bao|forecast|toi nay|sang nay|chieu nay/.test(
      q,
    ) &&
    (instant || /so do|khong khi|bao nhieu|pm2|air quality/.test(q))
  ) {
    facts.measurement = m ?? null;
    if (a && !/pm2|pm10|so do|bao nhieu/.test(q) && level(a.aqi) >= 0) {
      const i = level(a.aqi);
      facts.currentAqi = a;
      facts.brief =
        t("Không khí quanh trạm ở mức ", "Air quality near the station is ") +
        bandNames[+en][i].toLowerCase() +
        ".";
    }
    const summary =
      a && !/pm2/.test(q)
        ? t(" AQI ước tính ", " Estimated AQI ") +
          a.aqi +
          " · " +
          bandNames[+en][level(a.aqi)] +
          " (" +
          clock(a.time) +
          ")."
        : "";
    return say(reading(m, en) + summary, p, true);
  }
  const worst =
    (p.awaitingShift && found.length >= 2) ||
    /cao nhat|te nhat|nang nhat|nhieu bui|worst|highest/.test(q);
  const period = /chieu nay|chieu mai|afternoon/.test(q)
    ? [12, 18]
    : /toi nay|toi mai|tonight|tomorrow evening/.test(q)
      ? [18, 24]
      : /sang nay|sang mai|this morning|tomorrow morning/.test(q)
        ? [5, 12]
        : null;
  if (
    worst ||
    found.length >= 2 ||
    (period && !found.length) ||
    findTime ||
    /it bui|thap nhat|lowest/.test(q)
  ) {
    let choices =
      /\bmai\b|tomorrow/.test(q) && !found.length
        ? slots.filter((f) => date(f.time) === date(now + day))
        : /hom nay|today/.test(q) && !found.length
          ? slots.filter((f) => date(f.time) === date(now))
          : slots;
    const range =
      p.awaitingShift ||
      p.group === "school" ||
      /den |toi luc|tu |shift|trong ca|lop hoc|tiet |from |until /.test(q);
    if (
      worst &&
      !found.length &&
      !period &&
      /trong ca|shift/.test(q) &&
      !p.hasTime
    )
      return say(
        t(
          "Ca làm của bạn bắt đầu và kết thúc lúc mấy giờ?",
          "When does your shift start and end?",
        ),
        { ...p, awaitingShift: true },
      );
    if (!slots.length) return noForecast();
    if (
      !worst &&
      range &&
      found.length === 2 &&
      p.activity &&
      p.durationKnown &&
      p.flex &&
      !["work", "school"].includes(p.group) &&
      !["Đón con", "Đi làm"].includes(p.activity)
    ) {
      const plans = rankPlans(d, now, found[0], found[1], p.duration);
      const best = plans.find(
        (plan) =>
          !/mai|tomorrow/.test(q) || date(plan.time) === date(now + day),
      );
      if (!best)
        return say(
          t(
            "Chưa có đủ mốc liên tiếp cho toàn bộ hoạt động trong khung giờ đó. Bạn có thể mở rộng khung giờ không?",
            "No continuous forecast covers the whole activity. Can you widen the window?",
          ),
          p,
          true,
        );
      p.target = best.time;
      p.time = clock(best.time);
      const window = outlook(d, now).slots.filter(
        (f) =>
          Date.parse(f.time) >= best.time && Date.parse(f.time) <= best.last,
      );
      focusOn(window.find((f) => forecastAqi(f) === best.peak));
      const issue = {
        issued: window[0].issued,
        age: now - Date.parse(window[0].issued),
      };
      Object.assign(
        facts,
        forecastFacts(d, issue, { kind: "window", items: window }, best.time),
      );
      facts.bestTime = window[0].time;
      facts.peak = best.peak;
      return say(
        nameOf(p.activity, en) +
          " · " +
          p.time +
          "–" +
          clock(best.finish) +
          " · " +
          date(best.time) +
          "\n" +
          t(
            "AQI cao nhất trong các mốc xét là ",
            "Peak AQI across forecast points is ",
          ) +
          best.peak +
          t(", tính đến mốc ", ", including the point at ") +
          clock(best.last) +
          ". " +
          rule(level(best.peak), p) +
          issueNote(issue, en),
        p,
        true,
      );
    }
    if (found.length >= 2) {
      p.awaitingShift = false;
      let end = range ? nextTime(found[1], p.target) : secondTarget;
      if (!range && /mai|tomorrow/.test(q) && date(end) === date(now))
        end += day;
      if (
        range &&
        p.target - now > 12 * hr &&
        end - day > now &&
        p.target - day <= now
      ) {
        p.target -= day;
        end -= day;
      }
      choices = range
        ? slots.filter(
            (f) => Date.parse(f.time) >= p.target && Date.parse(f.time) <= end,
          )
        : [near(slots, p.target), near(slots, end)].filter(Boolean);
      if (!range && (choices.length < 2 || choices[0] === choices[1]))
        return report(
          t("Không đủ dự báo để so sánh. ", "Cannot compare. ") +
            [p.target, end]
              .map((target) => {
                const f = near(slots, target);
                return f ? point(f, en) : missing(slots, target, en);
              })
              .join(" "),
          [
            ...new Set(
              [p.target, end].flatMap(
                (target) => selectForecast(batch, target).items,
              ),
            ),
          ],
          "incomplete",
        );
    } else if (period)
      choices = slots.filter(
        (f) =>
          date(f.time) === date(tomorrowPeriod ? now + day : now) &&
          +clock(f.time).slice(0, 2) >= period[0] &&
          +clock(f.time).slice(0, 2) < period[1],
      );
    else if (p.group === "work" && p.hasTime)
      choices = slots.filter(
        (f) =>
          Date.parse(f.time) >= nextTime(p.time, now) &&
          Date.parse(f.time) <= nextTime(p.time, now) + p.duration * minute,
      );
    // Keep ordinary park suggestions out of overnight hours. An explicit
    // evening, time or range always takes precedence over this default.
    const parkDay =
      findTime && parsed.park && !period && !/ban dem|khuya|night/.test(q);
    if (parkDay)
      choices = choices.filter((f) => {
        const hour = +clock(f.time).slice(0, 2);
        return hour >= 5 && hour < 21;
      });
    if (!choices.length && (period || parkDay)) {
      const last = slots[slots.length - 1];
      const end = clock(last.time) + " " + date(last.time);
      return say(
        t(
          (parkDay
            ? "Chưa có dự báo đi công viên trong khoảng 5h–21h. "
            : "Chưa có dự báo cho khung giờ này. ") +
            "Hiện chỉ có dự báo đến " +
            end +
            ".",
          "No forecast for this window yet. Forecasts run through " + end + ".",
        ),
      );
    }
    if (!choices.length)
      return report(
        t("Chưa có mốc trong khung giờ này. ", "No point in this window. ") +
          (p.group === "school"
            ? t("Chuẩn bị bài tập trong nhà.", "Prepare an indoor alternative.")
            : ""),
      );
    if (findTime && act && !worst) {
      if (batch.age > 2 * hr)
        return say(
          t(
            "Dự báo đã cũ. Hãy kiểm tra lại trước khi chọn giờ.",
            "The forecast is old. Check again before choosing a time.",
          ),
        );
      const start = Date.parse(choices[0].time);
      const end = Date.parse(choices[choices.length - 1].time);
      const windows = p.durationKnown
        ? rankWindows(choices, p.duration, start, end)
        : choices
            .map((f) => ({ time: Date.parse(f.time), peak: forecastAqi(f) }))
            .sort((a, b) => a.peak - b.peak);
      const pick = windows[0];
      if (!pick)
        return say(
          t(
            "Chưa đủ dự báo liên tiếp cho cả chuyến đi. Bạn có thể chọn khoảng giờ rộng hơn không?",
            "There is no continuous forecast for this outing. Can you widen the time range?",
          ),
        );
      const f = choices.find((row) => Date.parse(row.time) === pick.time);
      p.time = clock(f.time);
      p.target = pick.time;
      p.hasTime = true;
      p.immediate = false;
      p.tomorrowDate = date(f.time) === date(now) ? null : date(f.time);
      focusOn(f);
      const tied = windows.filter((w) => w.peak === pick.peak);
      const when =
        p.time +
        (pick.finish ? "–" + clock(pick.finish) : "") +
        " " +
        date(f.time);
      const activity = outingName(p);
      const grade = bandNames[+en][level(pick.peak)].toLowerCase();
      const scope = parkDay
        ? t(" trong khung 5h–21h", " between 5 am and 9 pm")
        : "";
      const description =
        windows.length === 1
          ? t("Chỉ có một lựa chọn đủ dữ liệu", "Only one option is available")
          : tied.length === windows.length
            ? t(
                "Các giờ có cùng mức bụi dự báo",
                "All forecast times have the same AQI",
              )
            : tied.length > 1
              ? t(
                  "Đây là một trong các giờ ít bụi nhất",
                  "This is one of the least dusty times",
                )
              : t(
                  "Đây là giờ dự kiến ít bụi nhất",
                  "This is the least dusty forecast",
                );
      const text =
        activity +
        " · " +
        when +
        "\n" +
        description +
        scope +
        ". " +
        (pick.finish
          ? t("Mức xấu nhất dự kiến là ", "Worst forecast level is ")
          : t(
              "Không khí quanh trạm dự kiến ở mức ",
              "Air quality near the station is ",
            )) +
        grade +
        "." +
        (p.activity === "Phơi đồ" ||
        p.activity === "Đi chợ" ||
        p.activity === "Đá bóng" ||
        pick.peak > 100 ||
        distance(p) > 5 ||
        parsed.audience ||
        ["senior", "child", "sensitive"].includes(p.group)
          ? " " + rule(level(pick.peak), p)
          : "");
      facts.bestTime = tied.length === 1 ? f.time : null;
      facts.tiedTimes =
        tied.length > 1 ? tied.map((w) => new Date(w.time).toISOString()) : [];
      facts.brief = text;
      facts.peak = pick.peak;
      const count =
        windows.length > 1
          ? t("Đã so sánh ", "Compared ") +
            windows.length +
            t(" lựa chọn. ", " options. ")
          : "";
      return report(
        text + " " + count + point(f, en) + ".",
        choices,
        pick.finish ? "window" : "comparison",
      );
    }
    const best = choices
      .slice()
      .sort((a, b) =>
        worst
          ? forecastAqi(b) - forecastAqi(a)
          : forecastAqi(a) - forecastAqi(b),
      )[0];
    const bestAqi = forecastAqi(best);
    focusOn(
      best,
      !worst && choices.length === 2 ? choices.find((f) => f !== best) : null,
    );
    const text =
      choices.length === 2 &&
      forecastAqi(choices[0]) === forecastAqi(choices[1])
        ? t("Hai mốc có cùng AQI. ", "Both points have the same AQI. ")
        : choices.length === 1
          ? t("Chỉ có một mốc: ", "Only one point: ")
          : worst
            ? t("AQI cao nhất trong các mốc có sẵn: ", "Highest available: ")
            : t("AQI thấp nhất trong các mốc có sẵn: ", "Lowest available: ");
    const ties = choices.filter((f) => forecastAqi(f) === bestAqi);
    facts[worst ? "worstTime" : "bestTime"] =
      ties.length === 1 ? best.time : null;
    facts.tiedTimes = ties.length > 1 ? ties.map((f) => f.time) : [];
    if (act && !worst && bestAqi != null) {
      facts.verdict = rule(level(bestAqi), p);
    }
    if (
      batch.age <= 3 * hr &&
      choices.length > 1 &&
      ties.length === 1 &&
      !act &&
      !/aqi|pm2|pm10/.test(q)
    ) {
      const when = clock(best.time) + " " + date(best.time);
      const description = worst
        ? t("nhiều bụi nhất", "the dustiest")
        : t("ít bụi nhất", "the least dusty");
      const grade = bandNames[+en][level(bestAqi)].toLowerCase();
      facts.brief = t(
        "Trong các giờ đang xem, " +
          when +
          " dự kiến " +
          description +
          ". Không khí ở mức " +
          grade +
          ".",
        "Of these hours, " +
          when +
          " looks " +
          description +
          ". Air quality is forecast to be " +
          grade +
          ".",
      );
    }
    return report(
      text +
        point(best, en) +
        ". " +
        (choices.length === 2
          ? t("Mốc còn lại: ", "Other point: ") +
            point(
              choices.find((x) => x !== best),
              en,
            ) +
            ". "
          : "") +
        (act && !worst && bestAqi != null
          ? rule(level(bestAqi), p) + " "
          : "") +
        (limited(p) ? vicinity(p) + "." : ""),
      choices,
    );
  }
  if (
    /du bao|sap toi|so sanh|forecast/.test(q) &&
    !found.length &&
    !act &&
    !/mai|tomorrow/.test(q)
  )
    return slots.length
      ? report(
          slots
            .slice(0, 3)
            .map((f) => point(f, en))
            .join("; ") + ".",
          slots.slice(0, 3),
          "overview",
        )
      : noForecast();
  if (
    found.length &&
    !act &&
    (airOnly ||
      /bao nhieu|du bao|muc bui|aqi|forecast/.test(q) ||
      relativeTarget != null ||
      (offset && !p.activity))
  )
    return answerPlan(false, true);
  if (
    /anh huong|tac hai|vi sao|tai sao|risk|why/.test(q) &&
    !act &&
    !found.length
  )
    return say(
      t(
        "Bụi mịn có thể gây ho hoặc hụt hơi, nhất là khi gắng sức. Không thể dự đoán triệu chứng cá nhân chỉ từ một trạm.",
        "Particles may trigger coughing or breathlessness during exertion. Station measurements cannot predict your individual symptoms.",
      ),
    );
  if (
    !act &&
    !child &&
    !alone &&
    duration == null &&
    !found.length &&
    !/\bmai\b|tomorrow|ra ngoai|on khong|di choi|the nao|co nen|the con|bi hen|benh tim|nhay cam|cao tuoi|bat buoc|khong doi|nua tieng|toi khoe|outdoor/.test(
      q,
    )
  )
    return say(
      t(
        "Bạn muốn xem số đo hiện tại hay dự báo cho giờ nào?",
        "Would you like current readings or a forecast for a specific time?",
      ),
      context,
    );
  if (!p.activity && !found.length && !p.hasTime)
    return say(
      t("Bạn định làm gì ngoài trời?", "What activity are you planning?"),
    );
  if (!p.hasTime && !p.immediate) {
    facts.asked = "time";
    return say(t("Bạn định đi lúc mấy giờ?", "What time are you going?"));
  }
  return answerPlan(
    p.immediate,
    !p.activity && !/ra ngoai|going outside/.test(q),
  );
}
