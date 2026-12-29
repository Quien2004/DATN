import { clock, date, fmt, forecastAqi, hr, minute } from "./shared.mjs";
import { rangeFor } from "../insights.mjs";

export function explainPoint(focus, data, now, en, uncertainty) {
  const t = (vi, eng) => (en ? eng : vi);
  const { f, alternative } = focus;
  const stamp = clock(f.time) + " · " + date(f.time);
  if (Date.parse(f.time) <= now || now - Date.parse(f.issued) > 2 * hr)
    return (
      stamp +
      t(
        " · Mốc đã qua hoặc bản dự báo đã cũ. Hãy chọn giờ mới.",
        " · This point has passed or the forecast is old. Choose a new time.",
      )
    );
  const lines = [
    stamp + " · AQI " + forecastAqi(f) + " · PM2.5 " + fmt(f.pm) + " µg/m³",
  ];
  if (uncertainty) {
    const range = rangeFor(data, f);
    const n = data?.quality?.[f.horizon]?.samples ?? 0;
    lines.push(
      range
        ? t("Khoảng tham khảo ", "Estimated range ") +
            fmt(range.low) +
            "–" +
            fmt(range.high) +
            " µg/m³. " +
            t(
              "Dựa trên phân vị 90% sai số tuyệt đối của ",
              "Based on the 90th percentile of absolute errors from ",
            ) +
            range.n +
            t(
              " lần đối chiếu cùng kỳ hạn trong 30 ngày. Giá trị thực có thể nằm ngoài khoảng này.",
              " matches at this horizon over 30 days. Actual readings may fall outside this range.",
            )
        : t(
            "Chưa có khoảng sai số phù hợp cho mốc này.",
            "No matching range yet.",
          ) +
            (n < 30
              ? " " + n + t("/30 cặp đo tối thiểu.", "/30 pairs required.")
              : ""),
    );
  } else {
    if (alternative) {
      const diff = forecastAqi(alternative) - forecastAqi(f);
      lines.push(
        diff === 0
          ? t("Hai mốc có cùng AQI.", "Both points have the same AQI.")
          : t("AQI thấp hơn ", "AQI is lower by ") +
              diff +
              t(" điểm so với ", " points compared with ") +
              clock(alternative.time) +
              " (" +
              forecastAqi(alternative) +
              ").",
      );
    }
    const effects = Object.entries(f.shap?.effects || {}).sort(
      (a, b) => Math.abs(b[1]) - Math.abs(a[1]),
    );
    if (effects.length) {
      const labels = {
        pm25: "PM2.5",
        pm10: "PM10",
        temp: t("Nhiệt độ", "Temperature"),
        hum: t("Độ ẩm", "Humidity"),
      };
      lines.push(
        t(
          "Hai yếu tố ảnh hưởng nhiều nhất đến mô hình",
          "Top model contributions",
        ),
      );
      for (const [key, value] of effects.slice(0, 2)) {
        const [sensor, lag] = key.split("_lag");
        lines.push(
          "• " +
            labels[sensor] +
            (lag
              ? t(" cách đây ", " ") + lag + t("", " ago")
              : t(" gần nhất", " latest")) +
            "  " +
            (value > 0 ? "+" : "") +
            fmt(value) +
            " µg/m³",
        );
      }
      lines.push(
        t(
          "SHAP giải thích dự báo, chưa xác định được nguồn gây bụi.",
          "SHAP explains the prediction. The pollution source is unknown.",
        ),
      );
    } else
      lines.push(
        t(
          "AQI được quy đổi từ PM2.5 dự báo. Chưa có SHAP cho đúng mốc này.",
          "AQI is converted from forecast PM2.5. No SHAP breakdown for this point.",
        ),
      );
  }
  return lines.join("\n");
}

// Compare like-for-like halves of the requested period, excluding missing minutes.
export function dustTrend(data, now, hours, en) {
  const t = (v, e) => (en ? e : v);
  if (hours < 1 || hours > 24)
    return t(
      "Mình có thể so sánh từ 1 đến 24 giờ qua.",
      "Choose a period of 1 to 24 hours.",
    );
  const end = Math.floor(now / minute) * minute;
  const start = end - hours * hr;
  const buckets = [[], []];
  for (const [time, value] of data?.history || []) {
    if (time >= start && time < end && Number.isFinite(value) && value >= 0)
      buckets[Number(time >= (start + end) / 2)].push(value);
  }
  if (buckets.some((group) => group.length < hours * 30 * 0.75))
    return t(
      "Chưa đủ số đo PM2.5 để so sánh. Mỗi nửa khoảng cần ít nhất 75% số phút có dữ liệu.",
      "Not enough PM2.5 readings. Each half needs at least 75% minute coverage.",
    );
  const [a, b] = buckets.map(
    (group) => group.reduce((x, y) => x + y, 0) / group.length,
  );
  const delta = Math.round((b - a) * 10) / 10;
  const direction =
    delta > 0
      ? t("tăng", "rose")
      : delta < 0
        ? t("giảm", "fell")
        : t("gần như không đổi", "was steady");
  return (
    "PM2.5 " +
    direction +
    (delta ? " " + fmt(Math.abs(delta)) + " µg/m³" : "") +
    t(" trong ", " over ") +
    hours +
    t(" giờ qua.", " hours.") +
    "\n" +
    t("Trung bình nửa đầu và nửa sau", "First and second half means") +
    " · " +
    fmt(a) +
    " → " +
    fmt(b) +
    " µg/m³\nnode01 · " +
    clock(start) +
    "–" +
    clock(end)
  );
}
