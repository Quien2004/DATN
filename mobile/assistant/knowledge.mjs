import { clean } from "./parser.mjs";
import { clock, forecastAqi, hr } from "./shared.mjs";
import { outlook, staleForecast } from "./forecast.mjs";
import { rangeFor } from "../insights.mjs";

// https://www.epa.gov/pm-pollution/particulate-matter-pm-basics
export function particleAnswer(q, en) {
  const fine = /pm2[.]5|bui min/.test(q);
  const coarse = /pm10/.test(q);
  if ((fine && coarse) || /khac|phan biet|nguy hiem hon|difference/.test(q))
    return en
      ? "PM10 includes PM2.5. PM2.5 covers fine particles up to 2.5 µm across. PM10 also includes larger particles up to 10 µm. Fine particles can reach deep into the lungs. Do not add the two concentrations."
      : "PM10 bao gồm cả PM2.5. PM2.5 là bụi mịn có đường kính khí động học đến 2,5 µm. PM10 còn gồm các hạt lớn hơn 2,5 µm đến 10 µm. Bụi mịn có thể đi sâu vào phổi. Vì hai nhóm chồng lấp, bạn không nên cộng hai số đo.";
  if (coarse)
    return en
      ? "PM10 means inhalable particles up to 10 µm in aerodynamic diameter, including PM2.5. The station measures their mass per cubic metre of air (µg/m³)."
      : "PM10 là nhóm hạt bụi có thể hít vào, có đường kính khí động học đến 10 µm, bao gồm cả PM2.5. Trạm đo khối lượng bụi trong mỗi mét khối không khí (µg/m³).";
  return en
    ? "PM2.5 means fine airborne particles up to 2.5 µm in aerodynamic diameter. They can reach deep into the lungs. The station reports concentration in µg/m³."
    : "PM2.5 là bụi mịn trong không khí có đường kính khí động học đến 2,5 micromét (µm). Các hạt này có thể đi sâu vào phổi. Trạm đo nồng độ bụi theo µg/m³.";
}

// Local retrieval corpus. Each excerpt names the project source it summarizes.
const passages = [
  [
    "nowcast",
    "src/qc.py",
    ["nowcast", "aqi gio", "hourly aqi"],
    "NowCast dùng trung bình có trọng số trong tối đa 12 giờ. AQI giờ tại trạm lấy chỉ số cao hơn giữa PM2.5 và PM10.",
    "NowCast weights up to 12 hours of observations. The station reports the higher of the PM2.5 and PM10 indices.",
  ],
  [
    "model",
    "src/predict.py",
    [
      "xgboost",
      "mo hinh",
      "aqi du bao",
      "forecast aqi",
      "du bao aqi",
      "du doan aqi",
    ],
    "XGBoost dự đoán nồng độ PM2.5 ở từng kỳ hạn. App quy đổi nồng độ này sang AQI tại mốc đó. Vì thế AQI dự báo có thể khác AQI giờ NowCast.",
    "XGBoost predicts PM2.5 for each horizon. The app converts it to a point AQI, which can differ from hourly NowCast.",
  ],
  [
    "inputs",
    "src/node_inputs.py",
    ["dac trung", "dau vao", "features", "model inputs"],
    "Mô hình đầy đủ có 20 đặc trưng. PM2.5, PM10, nhiệt độ và độ ẩm được lấy trung bình 60 phút tại hiện tại và cách đây 3, 6, 12, 24 giờ.",
    "The 20 features are hourly means of PM2.5, PM10, temperature and humidity now and 3, 6, 12 and 24 hours ago.",
  ],
  [
    "shap",
    "deploy/mobile_shap.py",
    ["shap", "dong gop", "feature contribution"],
    "SHAP phân bổ chênh lệch giữa giá trị nền của mô hình và PM2.5 dự báo cho các đặc trưng. Dấu + làm tăng dự báo, dấu − làm giảm. Không thể suy ra nguồn phát thải từ các giá trị này.",
    "SHAP attributes the difference from the model baseline to its inputs. Positive effects raise the prediction and negative effects lower it. These are not emission sources.",
  ],
  [
    "interval",
    "deploy/mobile_read.py",
    ["bat dinh", "khoang du bao", "uncertainty", "p90", "khoang sai so"],
    "Khoảng tham khảo dùng phân vị 90% của sai số tuyệt đối cùng kỳ hạn trong 30 ngày, với ít nhất 30 cặp đã đối chiếu. Mức bao phủ tương lai có thể thay đổi.",
    "The range uses the 90th percentile of absolute errors for the same horizon in the last 30 days, with at least 30 pairs. Future coverage may differ.",
  ],
  [
    "alert",
    "mobile/insights.mjs",
    ["canh bao som", "canh bao du bao", "early warning"],
    "Cảnh báo sớm dựa vào AQI dự báo vượt 100 tại node01. Thông báo trên điện thoại dùng dự báo lúc app cập nhật gần nhất.",
    "Early warnings use forecast AQI above 100 at node01. Phone alerts use the last forecast synced by the app.",
  ],
  [
    "diary",
    "mobile/insights.mjs",
    ["nhat ky", "phoi nhiem", "tiep xuc bui", "exposure"],
    "Nhật ký cộng nồng độ PM2.5 từng phút có số đo rồi chia 60 để tính µg·h/m³. Đây là ước tính theo trạm, không đo lượng bụi bạn hít vào.",
    "The diary sums available minute PM2.5 concentrations and divides by 60 for µg·h/m³. This station proxy does not measure inhaled dose.",
  ],
];

export function knowledgeAnswer(message, data, now, en) {
  const q = clean(message)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (
    !/la gi|nghia la|giai thich|tinh sao|the nao|tai sao|vi sao|cach tinh|bao nhieu dac trung|what is|explain|how does|why/.test(
      q,
    ) &&
    !["shap", "nowcast", "p90"].includes(q)
  )
    return null;
  const ranked = passages
    .map(([id, source, terms, vi, english]) => ({
      id,
      source,
      body: en ? english : vi,
      score: terms.reduce(
        (n, t) => n + ((" " + q + " ").includes(" " + t + " ") ? t.length : 0),
        0,
      ),
    }))
    .filter((hit) => hit.score)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return null;
  const hits = ranked.slice(0, 2);
  const parts = hits.map((hit) => hit.body);
  const f = !staleForecast(data, now) && outlook(data, now).slots[0];
  if (
    f &&
    now - Date.parse(f.issued) <= 2 * hr &&
    hits.some((h) => ["model", "shap", "interval"].includes(h.id))
  ) {
    const range = rangeFor(data, f);
    parts.push(
      `node01 · ${clock(f.time)} · PM2.5 ${f.pm.toFixed(1)} µg/m³` +
        (range
          ? ` (${range.low.toFixed(1)}–${range.high.toFixed(1)} µg/m³)`
          : "") +
        ` · AQI ${forecastAqi(f)}`,
    );
    if (f.shap && hits.some((h) => h.id === "shap")) {
      const [name, value] = Object.entries(f.shap.effects).sort(
        (a, b) => Math.abs(b[1]) - Math.abs(a[1]),
      )[0];
      parts.push(
        (en ? "Largest effect · " : "Đóng góp lớn nhất · ") +
          name +
          " " +
          (value > 0 ? "+" : "") +
          value.toFixed(2) +
          " µg/m³",
      );
    }
  }
  return (
    parts.join("\n") +
    "\n" +
    (en ? "Sources · " : "Nguồn · ") +
    hits.map((h) => h.source).join(", ")
  );
}
