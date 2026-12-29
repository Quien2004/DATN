export const minute = 60000,
  day = 1440 * minute;
export const pad = (n) => String(n).padStart(2, "0");
const vn = (t) => new Date(+new Date(t) + 7 * 3600000);
export const clock = (t) => vn(t).toISOString().slice(11, 16);
export const date = (t) =>
  pad(vn(t).getUTCDate()) + "/" + pad(vn(t).getUTCMonth() + 1);
export const fullDate = (t) => date(t) + "/" + vn(t).getUTCFullYear();
export const fmt = (v) =>
  v == null ? "—" : Number(v).toFixed(1).replace(".", ",");
export const fresh = (d, now) =>
  d?.latest?.pm25 != null && now - Date.parse(d.latest.time) <= 15 * minute;
export const hourly = (d, now) =>
  d?.hourly?.aqi != null && now - Date.parse(d.hourly.time) < 130 * minute
    ? d.hourly
    : null;
export const labels = [
  "Tốt",
  "Trung bình",
  "Nhạy cảm cần lưu ý",
  "Không lành mạnh",
  "Rất không lành mạnh",
  "Nguy hại",
];
export const level = (a) =>
  [50, 100, 150, 200, 300, Infinity].findIndex((n) => a <= n);
export const activities = [
  "Đi bộ",
  "Chạy bộ",
  "Đạp xe",
  "Đón con",
  "Đá bóng",
  "Đi làm",
  "Làm ngoài trời",
];
export const defaults = {
  name: "",
  group: "unknown",
  distance: "",
  en: false,
  large: false,
  activity: "",
  time: "18:00",
  duration: 40,
  flex: true,
  sensitive: false,
  lead: 30,
};
export const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export function timeOnDay(time, now) {
  const [h, m] = time.split(":").map(Number);
  return (
    Math.floor((now + 420 * minute) / day) * day + (h * 60 + m - 420) * minute
  );
}
export function nextTime(time, now) {
  const t = timeOnDay(time, now);
  return t < now ? t + day : t;
}

export const groups = {
  unknown: ["Chưa chọn", "Skip"],
  healthy: ["Người khỏe", "Healthy"],
  child: ["Có trẻ nhỏ", "With children"],
  senior: ["Cao tuổi", "Older adult"],
  sensitive: ["Hô hấp / tim", "Heart or lung condition"],
  work: ["Làm ngoài trời", "Outdoor worker"],
  school: ["Lớp học", "School group"],
};
export const enActivities = [
  "Walking",
  "Running",
  "Cycling",
  "School pickup",
  "Football",
  "Commuting",
  "Outdoor work",
  "PE class",
  "Market visit",
  "Dry laundry",
];
activities.push("Thể dục cả lớp", "Đi chợ", "Phơi đồ");
export const nameOf = (act, en) =>
  en ? enActivities[activities.indexOf(act)] || act : act;
export function outingName(p) {
  if (p.stroll && !p.park && p.activity === "Đi bộ")
    return p.en ? "Stroll" : "Đi dạo";
  if (!p.park) return nameOf(p.activity, p.en);
  if (p.activity === "Đi bộ") return p.en ? "Park visit" : "Đi công viên";
  return nameOf(p.activity, p.en) + (p.en ? " at the park" : " ở công viên");
}
export const bandNames = [
  ["Tốt", "Trung bình", "Kém", "Xấu", "Rất xấu", "Nguy hại"],
  [
    "Good",
    "Moderate",
    "Sensitive groups at risk",
    "Unhealthy",
    "Very unhealthy",
    "Hazardous",
  ],
];
export function distance(p) {
  if (p.distance == null || String(p.distance).trim() === "") return null;
  const km = Number(String(p.distance).replace(",", "."));
  return Number.isFinite(km) && km >= 0 ? km : null;
}
export const limited = (p) => distance(p) == null || distance(p) > 5;
export function vicinity(p) {
  const km = distance(p);
  if (km == null)
    return p.en
      ? "Station area only"
      : "Dữ liệu quanh trạm";
  return (
    (p.en ? "About " : "Cách trạm khoảng ") +
    km +
    " km" +
    (km > 2
      ? p.en
        ? " · conditions may differ"
        : " · nơi bạn có thể khác"
      : "")
  );
}
export const hr = 3600000;
export function liveSample(data, now) {
  const row = data?.latest;
  const age = now - Date.parse(row?.time);
  return age >= -5000 && age <= 2 * minute ? row : null;
}

export function liveAqi(data, now) {
  const row = liveSample(data, now);
  const aqi = pm25Aqi(row?.pm25);
  return aqi == null ? null : { time: row.time, aqi };
}

// ts_hour marks the start of the last hour included in NowCast.
export function aqiHourLabel(start, now) {
  const end = Date.parse(start) + hr;
  const showDate = date(start) !== date(now) || date(start) !== date(end);
  const stamp = (time) => clock(time) + (showDate ? " " + date(time) : "");
  return stamp(start) + "–" + stamp(end);
}
// Older snapshots may omit band (the server's aqi_pred). EPA 2024,
// with PM2.5 breakpoints in tenths to match src/aqi_breakpoints.py.
const pm25Ranges = [
  [0, 90, 0, 50],
  [91, 354, 51, 100],
  [355, 554, 101, 150],
  [555, 1254, 151, 200],
  [1255, 2254, 201, 300],
  [2255, 3254, 301, 500],
];
export function forecastAqi(f) {
  if (Number.isInteger(f?.band) && f.band >= 0 && f.band <= 500) return f.band;
  return pm25Aqi(f?.pm);
}
function pm25Aqi(value) {
  if (!Number.isFinite(value) || value < 0) return null;
  const pm = Math.floor(value * 10);
  for (const [lo, hi, start, end] of pm25Ranges) {
    if (pm <= hi)
      return start + Math.round(((pm - lo) * (end - start)) / (hi - lo));
  }
  return 500;
}
export const point = (f, en) =>
  clock(f.time) +
  " " +
  date(f.time) +
  (en ? " ~ AQI " : " khoảng AQI ") +
  (forecastAqi(f) ?? "—");
