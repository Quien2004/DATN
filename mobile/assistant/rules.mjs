import { distance, forecastAqi, level } from "./shared.mjs";
export function adviceKey(p, short = false) {
  if (distance(p) > 5) return "stationOnly";
  if (short) return "short";
  return p.sensitive || p.child || p.group !== "healthy" || distance(p) > 2
    ? "sensitive"
    : "healthy";
}
export function forecastLevel(f) {
  const aqi = forecastAqi(f);
  return aqi == null ? -1 : level(aqi);
}
const viRules = [
  [
    "Có thể hoạt động như thường lệ.",
    "Có thể hoạt động như thường lệ.",
    "Có thể đi như thường lệ.",
  ],
  [
    "Đa số có thể hoạt động như thường lệ.",
    "Nếu nhạy cảm với bụi, bạn nên vận động nhẹ.",
    "Đi nhẹ nhàng, chú ý nếu thấy khó chịu.",
  ],
  [
    "Theo dõi cơ thể khi vận động.",
    "Rút ngắn thời gian, vận động nhẹ và nghỉ nhiều hơn.",
    "Đi thong thả và tránh chờ lâu ngoài trời.",
  ],
  [
    "Rút ngắn và giảm cường độ hoạt động.",
    "Tránh gắng sức lâu, ưu tiên hoạt động trong nhà.",
    "Hạn chế ra ngoài. Nếu bắt buộc, cân nhắc khẩu trang lọc bụi phù hợp.",
  ],
  [
    "Tránh gắng sức lâu ngoài trời.",
    "Tránh vận động mạnh ngoài trời, ưu tiên nơi có không khí sạch.",
    "Chỉ đi khi cần thiết.",
  ],
  [
    "Tránh hoạt động thể chất ngoài trời.",
    "Ở trong nhà, hạn chế vận động.",
    "Chỉ đi khi bắt buộc.",
  ],
];
const enRules = [
  [
    "Normal activity is reasonable.",
    "Normal activity is reasonable.",
    "A short walk is reasonable.",
  ],
  [
    "Most people can follow their usual routine.",
    "If sensitive, ease off and watch for coughing or breathlessness.",
    "Keep the trip light and watch for symptoms.",
  ],
  [
    "Monitor how you feel.",
    "Shorten activity, slow down and take breaks.",
    "Walk slowly and limit waiting outdoors.",
  ],
  [
    "Reduce time and intensity.",
    "Avoid long exertion and consider indoor activities.",
    "Limit trips and consider a suitable particle respirator if essential.",
  ],
  [
    "Avoid prolonged exertion.",
    "Avoid vigorous outdoor activity and seek cleaner air.",
    "Only go out if necessary.",
  ],
  [
    "Avoid outdoor physical activity.",
    "Stay inside and limit activity.",
    "Only travel if essential.",
  ],
];
// Particle exposure guidance by AQI band. See
// https://document.airnow.gov/air-quality-guide-for-particle-pollution.pdf
function groupAdvice(i, p) {
  const t = (vi, en) => (p.en ? en : vi);
  const child = p.child || p.group === "child";
  const senior = p.group === "senior";
  const condition = p.condition || p.group === "sensitive";
  if (!child && !senior && !condition) return "";
  const action = [
    t(
      "Có thể sinh hoạt ngoài trời như thường lệ nếu thấy khỏe.",
      "Usual outdoor activity is reasonable if you feel well.",
    ),
    t(
      "Nếu dễ bị ảnh hưởng bởi bụi, hãy giảm cường độ và thời gian ngoài trời.",
      "If unusually sensitive to dust, shorten outdoor activity and slow down.",
    ),
    t(
      "Rút ngắn thời gian ngoài trời, giảm cường độ và nghỉ thường xuyên.",
      "Shorten outdoor activity, slow down and take more breaks.",
    ),
    t(
      "Tránh vận động mạnh hoặc kéo dài ngoài trời. Nên đổi giờ hoặc tập trong nhà.",
      "Avoid intense or prolonged outdoor exercise. Reschedule or move indoors.",
    ),
    t(
      "Tránh vận động ngoài trời. Chọn nơi trong nhà có không khí sạch.",
      "Avoid outdoor physical activity. Choose cleaner indoor air.",
    ),
    t(
      "Ở nơi có không khí sạch trong nhà và hạn chế vận động.",
      "Stay indoors in cleaner air and keep activity low.",
    ),
  ][i];
  const lines = [action];
  if (child)
    lines.push(
      t(
        "Với trẻ em, cho trẻ nghỉ nếu ho hoặc hụt hơi.",
        "For children, pause play if coughing or short of breath.",
      ),
    );
  if (senior)
    lines.push(
      t(
        "Người cao tuổi nên nghỉ nếu thấy mệt bất thường hoặc hụt hơi.",
        "Older adults should stop if unusually tired or short of breath.",
      ),
    );
  if (condition)
    lines.push(
      p.condition === "asthma"
        ? t(
            "Người bị hen nên làm theo kế hoạch kiểm soát hen của bác sĩ.",
            "People with asthma should follow their asthma action plan.",
          )
        : t(
            "Người có bệnh nền, nhất là bệnh tim hoặc phổi, nên theo hướng dẫn vận động của bác sĩ.",
            "People with medical conditions, especially heart or lung disease, should follow their clinician’s activity guidance.",
          ),
    );
  return lines.join(" ");
}
export function rule(i, p, short = false) {
  if (!(i >= 0)) return p.en ? "No recent AQI available." : "Chưa có AQI mới.";
  const key = adviceKey(p, short);
  const tip = (p.en ? enRules : viRules)[i][
    key === "short" ? 2 : key === "sensitive" ? 1 : 0
  ];
  if (distance(p) > 5)
    return p.en
      ? "Station readings only. Check conditions where you are."
      : "Chỉ có số liệu tại trạm. Hãy kiểm tra điều kiện tại nơi bạn ở.";
  const specific = groupAdvice(i, p);
  if (p.activity === "Phơi đồ") {
    if (i >= 2)
      return p.en
        ? "Consider drying laundry indoors or waiting for less dust."
        : "Nên phơi trong nhà hoặc chờ lúc ít bụi hơn.";
    return p.en
      ? "For dust, choose a spot away from traffic and construction. The station cannot forecast rain."
      : "Nếu phơi ngoài trời, chọn chỗ xa đường xe chạy và công trình. Trạm không dự báo mưa.";
  }
  if (specific && (p.activity !== "Đón con" || i >= 2 || p.condition))
    return specific;
  if (p.activity === "Đi chợ") {
    if (i <= 1)
      return p.en
        ? "Choose a market entrance away from traffic and avoid waiting near idling vehicles."
        : "Khi đi chợ, chọn lối vào ít xe và tránh đứng chờ gần nơi xe đang nổ máy.";
    return (
      (p.en
        ? "If possible, postpone the market trip. "
        : "Nếu có thể, hãy dời giờ đi chợ. ") + tip
    );
  }
  if (p.activity === "Đá bóng" && i === 1)
    return p.en
      ? "If sensitive to dust, play shorter periods and take breaks."
      : "Nếu nhạy cảm với bụi, hãy đá từng hiệp ngắn và nghỉ giữa hiệp.";
  if (i === 1 && !short) {
    if (p.activity === "Đón con" && p.durationKnown && !p.durationBound)
      return p.en
        ? "For a " + p.duration + "-minute wait, stay indoors until pickup."
        : "Nếu phải chờ " +
            p.duration +
            " phút, nên đợi trong nhà rồi ra đón con.";
    if (p.activity === "Đón con")
      return p.en
        ? "Keep the pickup brief and have your child wait indoors."
        : "Nên đón con nhanh, để bé chờ trong nhà.";
    if (p.group === "work")
      return p.en
        ? "Pace your shift and take breaks away from dust."
        : "Giữ nhịp làm việc vừa sức và chọn chỗ ít bụi để nghỉ giữa ca.";
    if (p.group === "school")
      return p.en
        ? "Offer light activity and extra breaks for sensitive pupils."
        : "Cho học sinh nhạy cảm tập nhẹ và nghỉ thêm.";
    if (p.activity === "Chạy bộ" && key === "sensitive")
      return p.en
        ? "Keep the run easy and watch for coughing or breathlessness."
        : "Nên giữ nhịp nhẹ và chú ý nếu ho hoặc hụt hơi.";
  }
  return tip;
}
