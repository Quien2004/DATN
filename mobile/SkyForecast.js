import { chartRows } from "./chart.mjs";
import React, { useState } from "react";
import {
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  ScrollView,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, {
  Path,
  Circle,
  G,
  Defs,
  Stop,
  LinearGradient as Fill,
  Line,
  Text as Label,
} from "react-native-svg";
import Feather from "@expo/vector-icons/Feather";
import { clock, date, forecastAqi, forecastLevel, bandNames } from "./air.mjs";
import { dayLabel, hourLabel, nightAt } from "./today.mjs";

const river = require("./assets/sky/clear.png");
const haze = require("./assets/sky/smog.png");
const colors = [
  "#7ce8bd",
  "#ffdc79",
  "#ffac6a",
  "#ff8a87",
  "#ddadff",
  "#ff9cc6",
];
export function AqiBadge({ value, index, large = false }) {
  return (
    <Text
      style={{
        color: "#10263a",
        fontWeight: "700",
        fontSize: large ? 18 : 15,
        paddingHorizontal: large ? 12 : 9,
        paddingVertical: 4,
        backgroundColor: colors[index],
        borderRadius: 10,
        flexShrink: 0,
        textAlign: "center",
        overflow: "hidden",
        fontVariant: ["tabular-nums"],
      }}
    >
      AQI {value}
    </Text>
  );
}
export function skyColors(now) {
  return nightAt(now)
    ? {
        top: "#0c1e40",
        base: "#0a2139",
        panel: ["#305a87", "#376fa6"],
        tint: "#a7e8fa",
      }
    : {
        top: "#09528b",
        base: "#0d4967",
        panel: ["#346597", "#3879b1"],
        tint: "#b9f2ff",
      };
}

// Coordinates follow the bridge and river in the bundled Thanh Khê backdrop.
function NightLights() {
  const windows = [
    6, 14, 21, 30, 41, 48, 53, 61, 74, 86, 92, 104, 117, 124, 135, 148, 163,
    176, 187, 203, 216, 227, 249, 263, 276, 289, 306, 322, 337, 345, 361,
  ];
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 370 420"
      preserveAspectRatio="none"
      style={StyleSheet.absoluteFill}
    >
      {Array.from({ length: 66 }, (_, j) => (
        <Circle
          key={j}
          cx={(j * 137 + 12) % 370}
          cy={((j * j * 17 + j * 43) % 247) + 8}
          r={j % 9 === 0 ? 1 : 0.65}
          opacity={0.17 + (j % 6) / 14}
          fill="#fff"
        />
      ))}
      <G transform="translate(333 276)">
        <Circle r="34" fill="#f9faff" opacity={0.035} />
        <Circle r="24" fill="#f9faff" opacity={0.06} />
        <Path
          d="M-6 -15 A16 16 0 1 0 15 4 A15 15 0 0 1 -6 -15"
          fill="#fff4cb"
        />
        <Path d="M18 -15l1 4 4 1 -4 1 -1 4 -1 -4 -4 -1 4 -1z" fill="#fff" />
      </G>
      {windows.map((x, j) => (
        <G key={x}>
          <Circle
            cx={x}
            cy={332 - (j % 5)}
            r={j % 3 ? 0.8 : 1.3}
            fill={j % 3 ? "#ffcf82" : "#cffbff"}
          />
          <Path
            d={`M${x} ${343 + (j % 7)}h2m-5 ${3 + (j % 4)}h5m-4 3h3m-2 ${4 + (j % 6)}h4`}
            opacity={j % 4 ? 0.16 : 0.38}
            stroke={j % 2 ? "#ffca74" : "#d6e7ff"}
            strokeWidth="1.3"
          />
        </G>
      ))}
      <Path
        d="M0 339L331 337M32 335q12 -13 24 0M61 334Q92 311 128 334M143 333Q192 303 243 332M264 333l49 -15"
        fill="none"
        stroke="#ffd385"
        strokeWidth="1.4"
        opacity={0.95}
      />
    </Svg>
  );
}

export function Scenery({ now, polluted }) {
  const night = nightAt(now);
  const theme = skyColors(now);
  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: "100%",
        maxHeight: 430,
        backgroundColor: theme.top,
      }}
      pointerEvents="none"
      aria-hidden
    >
      <Image
        source={polluted ? haze : river}
        resizeMode="stretch"
        style={{ width: "100%", height: "100%" }}
      />
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={
          night
            ? [theme.top, "#10264df5", "#284470c7", "#152b51a6", "#0e2442c4"]
            : [theme.top, "#0b457fc7", "#14376038", "#16335315", "#12385288"]
        }
        locations={[0, 0.37, 0.69, 0.8, 1]}
      />
      {night && !polluted && <NightLights />}
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={[theme.base + "00", theme.base]}
        locations={[0.8, 1]}
      />
    </View>
  );
}

// A sun or moon marks the time of day. The air symbol and text carry the level.
export function AirIcon({ time, index, size = 40 }) {
  const tint = colors[index] || "#ddd";
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44" aria-hidden>
      {nightAt(time) ? (
        <>
          <Path d="M22 4A13.5 13.5 0 1 0 39 19A14 14 0 0 1 22 4" fill={tint} />
          <Path
            d="M32 3l1.2 4.3L37 9l-3.8 1.2L32 14l-1.4-3.8L27 9l3.6-1.7z"
            fill="#fff9dc"
          />
        </>
      ) : (
        <>
          <Circle cx="26" cy="16" r="9" fill={tint} />
          <Path
            d="M26 2v2m-10 2 2 2M12 16h2M36 6l-2 2m6 8h-2"
            strokeWidth="2.4"
            strokeLinecap="round"
            stroke={tint}
          />
        </>
      )}
      <Path
        d="M4 24h16a3.5 3.5 0 1 0-3.5-3.5M2 30h31a3 3 0 1 0-3-3M9 36h11a2.5 2.5 0 1 1-2 3"
        stroke="#fff"
        strokeLinecap="round"
        strokeWidth="2.5"
        fill="none"
      />
    </Svg>
  );
}

export function ForecastChart({
  start,
  history,
  hours,
  now,
  en,
  large,
  initial,
  select,
}) {
  const [selected, setSelected] = useState(initial);
  const [width, setWidth] = useState(0);
  const ms = (f) => new Date(f.time).getTime();
  const rows = chartRows(start, now, history, hours);
  const current =
    rows.find((f) => f.time === selected) ||
    rows.find((f) => !f.measured) ||
    rows.at(-1);
  const text = { color: "white", fontSize: large ? 17 : 14 };
  const index = rows.indexOf(current);
  const values = rows.map(forecastAqi);
  const min = values.length ? Math.min(...values) : 0,
    max = values.length ? Math.max(...values) : 100;
  const step = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 125].find(
    (v) => Math.floor(min / v) * v + 4 * v >= max,
  );
  const bottom = Math.floor(min / step) * step;
  const left = 20,
    right = Math.max(left, width - 42);
  const xAt = (h) => left + ((right - left) * h) / 24;
  const points = rows.map((f, i) => ({
    x: xAt((ms(f) - start) / 3600000),
    y: 180 - (40 * (values[i] - bottom)) / step,
    color: colors[forecastLevel(f)],
  }));
  const focus = points[index];
  const ticks = [0, 6, 12, 18, 24];
  const choose = (x) => {
    const nearest = points.reduce(
      (best, p, i) =>
        Math.abs(p.x - x) < Math.abs(points[best].x - x) ? i : best,
      0,
    );
    setSelected(rows[nearest].time);
  };
  return (
    <>
      <Text style={text}>
        {en ? "━━ Measured     ┄┄ Forecast" : "━━ Đã đo     ┄┄ Dự báo"}
      </Text>
      {current ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <AirIcon
              time={current.time}
              size={40}
              index={forecastLevel(current)}
            />
            <View style={{ flex: 1 }}>
              <Text style={[text, { fontWeight: "700", fontSize: 22 }]}>
                {clock(current.time)}
              </Text>
              <Text style={text}>{bandNames[+en][forecastLevel(current)]}</Text>
            </View>
            <AqiBadge
              value={values[index]}
              index={forecastLevel(current)}
              large={large}
            />
          </View>
          <Text style={text}>
            {current.measured
              ? (en ? "Measured PM2.5" : "PM2.5 đã đo") +
                " · " +
                current.pm.toFixed(2) +
                " µg/m³"
              : en
                ? "Forecast"
                : "Dự báo"}
          </Text>
          <Text style={text}>
            {en ? "Low" : "Thấp nhất"} {min} · {en ? "High" : "Cao nhất"} {max}
          </Text>
        </>
      ) : (
        <Text style={text}>
          {start > now
            ? en
              ? "No forecast for this day"
              : "Chưa có dự báo cho ngày này"
            : en
              ? "No data for this day"
              : "Chưa có dữ liệu cho ngày này"}
        </Text>
      )}
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: 216, backgroundColor: "#071f3b66", borderRadius: 16 }}
      >
        {width > 0 && (
          <Svg width={width} height={216} pointerEvents="none">
            <Defs>
              <Fill
                id="aqiArea"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="10"
                x2="0"
                y2="190"
              >
                <Stop offset="0" stopColor="#aceaff" stopOpacity={0.44} />
                <Stop offset="1" stopColor="#aceaff" stopOpacity={0.02} />
              </Fill>
            </Defs>
            {[0, 1, 2, 3, 4].map((i) => (
              <G key={i}>
                <Line
                  x1={left}
                  x2={right}
                  y1={180 - i * 40}
                  y2={180 - i * 40}
                  stroke="#ffffff38"
                />
                <Label
                  x={width - 5}
                  y={184 - i * 40}
                  textAnchor="end"
                  fill="white"
                  fontSize={12}
                >
                  {String(bottom + i * step)}
                </Label>
              </G>
            ))}
            {ticks.map((i) => (
              <G key={i}>
                <Line
                  x1={xAt(i)}
                  x2={xAt(i)}
                  y1={20}
                  y2={180}
                  stroke="#ffffff24"
                  strokeDasharray="3 4"
                />
                <Label
                  x={xAt(i)}
                  y={203}
                  textAnchor="middle"
                  fill="white"
                  fontSize={12}
                >
                  {String(i).padStart(2, "0") + "h"}
                </Label>
              </G>
            ))}
            {points.map((b, i) => {
              if (
                !i ||
                !!rows[i].measured !== !!rows[i - 1].measured ||
                ms(rows[i]) - ms(rows[i - 1]) > 5400000
              )
                return null;
              const a = points[i - 1],
                mid = (a.x + b.x) / 2;
              const path =
                "M" +
                a.x +
                " " +
                a.y +
                " C" +
                mid +
                " " +
                a.y +
                " " +
                mid +
                " " +
                b.y +
                " " +
                b.x +
                " " +
                b.y;
              return (
                <G key={i}>
                  <Path
                    d={path + " L" + b.x + " 190 L" + a.x + " 190 Z"}
                    fill="url(#aqiArea)"
                  />
                  <Path
                    d={path}
                    fill="none"
                    stroke={a.color}
                    strokeDasharray={rows[i].measured ? undefined : "4 4"}
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                </G>
              );
            })}
            {focus && (
              <Line
                x1={focus.x}
                x2={focus.x}
                y1={10}
                y2={188}
                stroke="white"
                strokeDasharray="4 4"
              />
            )}
            {points.map((p, i) => (
              <Circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={i === index ? 6 : 3}
                fill={rows[i].measured || i === index ? p.color : "#143453"}
                stroke={i === index ? "white" : p.color}
                strokeWidth={i === index ? 2 : 1}
              />
            ))}
          </Svg>
        )}
        {current && (
          <View
            style={StyleSheet.absoluteFill}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={clock(current.time) + ", AQI " + values[index]}
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
            ]}
            onAccessibilityAction={(e) =>
              setSelected(
                rows[
                  index + (e.nativeEvent.actionName === "increment" ? 1 : -1)
                ]?.time ?? current.time,
              )
            }
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => choose(e.nativeEvent.locationX)}
            onResponderMove={(e) => choose(e.nativeEvent.locationX)}
          />
        )}
      </View>
      {current && (
        <>
          <Text
            style={[text, { fontSize: large ? 15 : 13, textAlign: "center" }]}
          >
            {en
              ? "Tap the chart to select an hour"
              : "Chạm vào biểu đồ để chọn giờ"}
          </Text>
          {current.measured ? (
            <Text
              style={[
                text,
                {
                  padding: 13,
                  textAlign: "center",
                  backgroundColor: "#092e5680",
                  borderRadius: 16,
                },
              ]}
            >
              {current.predicted != null
                ? (en ? "1h forecast" : "Dự báo trước 1 giờ") +
                  " · AQI " +
                  current.predicted
                : en
                  ? "No matching 1h forecast"
                  : "Không có dự báo 1 giờ cùng mốc"}
            </Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => select(current)}
              style={{
                padding: 13,
                borderRadius: 16,
                backgroundColor: "#092e5680",
              }}
            >
              <Text style={[text, { fontWeight: "700", textAlign: "center" }]}>
                {en ? "View details" : "Xem chi tiết"} · {clock(current.time)} ›
              </Text>
            </Pressable>
          )}
        </>
      )}
    </>
  );
}

export function ForecastStrip({ hours, now, en, large, showAll, select }) {
  const [width, setWidth] = useState(0);
  const theme = skyColors(now);
  const minWidth = large || en ? 98 : 78;
  const size = width
    ? width / Math.max(1, Math.floor(width / minWidth))
    : minWidth;
  return (
    <View style={s.strip}>
      <Pressable
        accessibilityRole="button"
        onPress={showAll}
        style={({ pressed }) => [s.header, { opacity: pressed ? 0.65 : 1 }]}
      >
        <Feather name="clock" size={17} color="#d0e5f8" />
        <Text style={[s.title, { fontSize: large ? 18 : 16 }]}>
          {en ? "Hourly AQI forecast" : "Dự báo AQI theo giờ"}
        </Text>
        <Text style={{ color: theme.tint, fontSize: large ? 16 : 14 }}>
          {en ? "See all" : "Tất cả"}
        </Text>
        <Feather name="chevron-right" size={17} color={theme.tint} />
      </Pressable>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        snapToInterval={size}
        directionalLockEnabled
        contentContainerStyle={{ paddingTop: 11 }}
      >
        {hours.map((f, j) => {
          const i = forecastLevel(f);
          const aqi = forecastAqi(f);
          const tomorrow = date(f.time) !== date(now);
          const label = bandNames[+en][i];
          const startDay =
            tomorrow && (!j || date(hours[j - 1].time) !== date(f.time));
          return (
            <Pressable
              key={f.time}
              onPress={() => select(f)}
              accessibilityRole="button"
              accessibilityLabel={[
                dayLabel(f.time, now, en),
                clock(f.time),
                "AQI " + aqi,
                label,
              ].join(", ")}
              style={({ pressed }) => [
                s.cell,
                {
                  width: size,
                  backgroundColor: pressed ? "#ffffff20" : "transparent",
                  borderLeftWidth: startDay ? 1 : 0,
                  borderColor: "#ffffff40",
                },
              ]}
            >
              <Text
                style={{
                  fontSize: large ? 18 : 15,
                  fontWeight: "600",
                  color: "#fff",
                }}
              >
                {hourLabel(f.time, en)}
                {tomorrow && (
                  <Text
                    style={{ color: theme.tint, fontSize: large ? 14 : 12 }}
                  >
                    {en ? " +1" : " mai"}
                  </Text>
                )}
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  minHeight: 36,
                }}
              >
                <AirIcon index={i} time={f.time} size={large ? 32 : 26} />
                <Text
                  style={{
                    fontSize: large ? 24 : 21,
                    fontWeight: "700",
                    color: colors[i],
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {aqi}
                </Text>
              </View>
              <Text
                style={{
                  color: "#f3f9ff",
                  fontSize: large ? 15 : 13,
                  textAlign: "center",
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  strip: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    backgroundColor: "#ffffff10",
    borderWidth: 1,
    borderColor: "#ffffff20",
    borderRadius: 24,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    gap: 7,
    paddingHorizontal: 5,
    borderBottomWidth: 1,
    borderBottomColor: "#ffffff23",
  },
  title: { flex: 1, color: "#fff", fontWeight: "600" },
  cell: { alignItems: "center", paddingVertical: 4, gap: 6, borderRadius: 12 },
});
