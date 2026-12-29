import {
  clock,
  date,
  fullDate,
  liveAqi,
  liveSample,
  level,
  staleForecast,
  next24Hours,
  forecastAqi,
  forecastLevel,
  bandNames,
  rule,
  nameOf,
  selectForecast,
  hr,
  minute,
  timeOnDay,
  day,
  validTime,
} from "./air.mjs";
import { outingState, outingStatus } from "./outings.mjs";

// The station and forecast are both in Vietnam time, even when the phone isn't.
export function hourLabel(time, en) {
  const [h, m] = clock(time).split(":").map(Number);
  if (m > 5) return clock(time);
  return en ? (h % 12 || 12) + (h < 12 ? " am" : " pm") : h + "h";
}

export function nightAt(time) {
  const h = Number(clock(time).slice(0, 2));
  return h < 6 || h >= 18;
}

export function dayLabel(time, now, en) {
  const start = timeOnDay("00:00", now);
  const timestamp = +new Date(time);
  if (timestamp < start || timestamp >= start + 2 * day) return fullDate(time);
  if (timestamp < start + day) return en ? "Today" : "Hôm nay";
  return en ? "Tomorrow" : "Ngày mai";
}

export function hourQuestion(f, now, profile) {
  const en = !!profile.en;
  const when = clock(f.time) + " " + dayLabel(f.time, now, en).toLowerCase();
  const activity = profile.activity
    ? nameOf(profile.activity, en)
    : en
      ? "going outside"
      : "Ra ngoài";
  return en
    ? "Is " + activity.toLowerCase() + " at " + when + " OK?"
    : activity + " lúc " + when + " có ổn không?";
}

// Attach the AQI to the forecast actually used for this answer. A multi-hour
// recommendation is ranked by its peak, which may differ from the first hour.
export function answerAqi({ facts, context }, en) {
  if (!facts.brief) return null;
  if (facts.currentAqi)
    return { label: clock(facts.currentAqi.time), value: facts.currentAqi.aqi };
  if (facts.forecastKind === "window" && Number.isFinite(facts.peak))
    return { label: en ? "Peak" : "Cao nhất", value: facts.peak };
  const f = context.focus?.f;
  if (!f || !["exact", "comparison"].includes(facts.forecastKind)) return null;
  const value = forecastAqi(f);
  return value == null ? null : { label: clock(f.time), value };
}

export function todayView({ data, now, error, dust }, profile) {
  const en = !!profile.en;
  const t = (vi, english) => (en ? english : vi);
  const alert = dust?.status === "alert";
  const sample = !error || dust?.latest ? liveSample(data, now) : null;
  const current = sample && liveAqi(data, now);
  const index =
    Number.isFinite(current?.aqi) && current.aqi >= 0 ? level(current.aqi) : -1;
  const status = alert
    ? dust.spike
      ? t("Bụi tăng nhanh", "Dust spike")
      : t("Bụi cao", "High dust")
    : index < 0
      ? t("Chưa rõ", "Unavailable")
      : bandNames[+en][index];
  const tip = alert
    ? t(
        "Cảnh báo dựa trên nhiều mẫu đo liên tiếp.",
        "This alert uses several consecutive readings.",
      )
    : error && !sample
      ? t("Mất kết nối với trạm.", "Station offline.")
      : index < 0
        ? t(
            "Đang chờ cập nhật từ trạm.",
            "Waiting for an update from the station.",
          )
        : rule(index, { ...profile, activity: "" });

  // Never rank stale readings, or fill a missing hour from another issue.
  const hours =
    error || staleForecast(data, now)
      ? []
      : next24Hours(data, now)
          .map((slot) => slot.forecast)
          .filter((f) => f && forecastLevel(f) >= 0);
  const warning = hours.find((f) => forecastAqi(f) > 100);
  const lowest = hours.reduce(
    (a, b) => (!a || forecastAqi(b) < forecastAqi(a) ? b : a),
    null,
  );
  const best =
    !alert &&
    lowest &&
    forecastLevel(lowest) <= 1 &&
    hours.some((f) => forecastAqi(f) > forecastAqi(lowest))
      ? lowest
      : null;
  return {
    status,
    tip,
    index,
    alert,
    hours,
    best,
    warning,
    aqi: index < 0 ? null : current.aqi,
    aqiTime: index < 0 ? null : current.time,
    temp:
      Number.isFinite(sample?.temp) && sample.temp >= -10 && sample.temp <= 60
        ? sample.temp
        : null,
    hum:
      Number.isFinite(sample?.hum) && sample.hum >= 0 && sample.hum <= 100
        ? sample.hum
        : null,
  };
}

// An outing keeps its original date even after the departure time passes.
export function outingPreview(station, p, view) {
  if (
    !p.activity ||
    !validTime(p.time) ||
    !(p.duration > 0 && p.duration <= 720)
  )
    return null;
  const en = !!p.en;
  const t = (vi, english) => (en ? english : vi);
  const target = timeOnDay(p.time, p.target ?? station.now);
  const title =
    nameOf(p.activity, en) +
    " · " +
    p.time +
    " " +
    dayLabel(target, station.now, en).toLowerCase();
  const state = outingState({ target, duration: p.duration }, station.now);
  if (state !== "upcoming") {
    const end = target + p.duration * minute;
    const status = outingStatus(state, en);
    return {
      title,
      target,
      status,
      summary:
        status +
        " · " +
        clock(target) +
        "–" +
        clock(end) +
        (date(end) !== date(target) ? " (" + date(end) + ")" : ""),
      tip:
        state === "past"
          ? t(
              "Lịch đã kết thúc. Bạn có thể xóa lịch này.",
              "This activity has ended. You can delete it.",
            )
          : t(
              "Hoạt động đang trong khung giờ đã đặt.",
              "This activity is within its scheduled time.",
            ),
    };
  }
  const { hours, alert, aqi } = view || todayView(station, p);
  if (target > station.now + day) {
    return {
      title,
      target,
      outsideForecast: true,
      status: t("Ngoài 24 giờ", "Beyond 24h"),
      summary: t(
        "Ngày này nằm ngoài khoảng dự báo 24 giờ.",
        "This date is outside the 24-hour forecast.",
      ),
      tip: t(
        "Bạn vẫn có thể lưu lịch. Mở lại khi gần đến ngày đi để xem dự báo.",
        "Save the activity and check back closer to the date.",
      ),
    };
  }
  const { kind, items } = selectForecast({ slots: hours }, target);
  // Before the first forecast, distinguish the live reading from the
  // next hourly point. Never extrapolate back to departure.
  const first = hours[0];
  const at = Date.parse(first?.time);
  if (!alert && kind === "nearest" && target < at && at <= station.now + hr) {
    const predicted = forecastAqi(first);
    const live = Number.isFinite(aqi);
    const currentGrade = live ? bandNames[+en][level(aqi)] : null;
    const during = at <= target + p.duration * minute;
    const grade = bandNames[+en][forecastLevel(first)];
    const when =
      clock(at) +
      (date(at) === date(station.now) ? "" : t(" ngày mai", " tomorrow"));
    return {
      title,
      target,
      status:
        live && !during
          ? t("Hiện tại", "Now") + " · AQI " + aqi
          : !live
            ? clock(at) + " · AQI " + predicted
            : currentGrade === grade
              ? grade
              : currentGrade + " → " + grade,
      aqiLabel: live && during ? "AQI " + aqi + " → " + predicted : undefined,
      summary:
        (live
          ? t("Hiện tại", "Now") + " · AQI " + aqi + " · " + currentGrade + "\n"
          : "") +
        t("Dự báo ", "Forecast at ") +
        when +
        " · AQI " +
        predicted +
        " · " +
        grade,
      tip: during
        ? t(
            "Mốc dự báo này nằm trong thời gian hoạt động.",
            "This forecast falls during your activity.",
          )
        : t(
            "Chưa có dự báo lúc " +
              p.time +
              ". Mốc " +
              clock(at) +
              " nằm sau khi hoạt động kết thúc.",
            "No forecast at " +
              p.time +
              ". The " +
              clock(at) +
              " forecast is after the activity ends.",
          ),
    };
  }
  // At half past the hour, show both surrounding forecasts. Don't interpolate
  // through a missing point or treat a nearby forecast as an exact reading.
  if (
    !alert &&
    kind === "bracket" &&
    Date.parse(items[1].time) - Date.parse(items[0].time) === hr
  ) {
    const grades = items.map((f) => bandNames[+en][forecastLevel(f)]);
    const readings = items.map(forecastAqi);
    return {
      title,
      target,
      status: grades[0] === grades[1] ? grades[0] : grades.join(" → "),
      aqiLabel: "AQI " + readings.join(" → "),
      summary: items
        .map(
          (f, i) => clock(f.time) + " · AQI " + readings[i] + " · " + grades[i],
        )
        .join("\n"),
      tip: t(
        "Chưa có dự báo đúng giờ đi. Đây là hai mốc gần nhất.",
        "No exact forecast. These are the two surrounding hours.",
      ),
    };
  }
  if (kind !== "exact" || alert)
    return {
      title,
      target,
      status: alert
        ? t("Cảnh báo bụi", "Dust alert")
        : t("Chưa có dự báo", "No forecast yet"),
      summary: alert
        ? t("Đang có cảnh báo bụi.", "Dust alert in effect.")
        : t("Chưa có dự báo sát giờ đi.", "No forecast near this time yet."),
      tip: t("Kiểm tra lại trước khi đi.", "Check again before leaving."),
    };
  const index = forecastLevel(items[0]);
  const aqiLabel = "AQI " + forecastAqi(items[0]);
  const grade = bandNames[+en][index].toLowerCase();
  const tip = rule(
    index,
    {
      ...p,
      durationKnown: true,
      child: p.activity === "Đón con" || p.group === "child",
    },
    p.duration < 15,
  );
  return {
    title,
    target,
    status: bandNames[+en][index],
    aqiLabel,
    summary:
      t("Dự báo ", "Forecast at ") +
      clock(items[0].time) +
      " · " +
      aqiLabel +
      " · " +
      grade +
      ".",
    tip,
  };
}
