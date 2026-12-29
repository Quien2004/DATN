import Svg, { Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  Switch,
  StyleSheet,
  StatusBar,
  Modal,
  useWindowDimensions,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  Linking,
  AppState,
  ActivityIndicator,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  ForecastStrip,
  ForecastChart,
  Scenery,
  AirIcon,
  AqiBadge,
  skyColors,
} from "./SkyForecast";
import {
  todayView,
  dayLabel,
  hourLabel,
  hourQuestion,
  answerAqi,
  outingPreview,
} from "./today.mjs";
import * as Speech from "expo-speech";
import Feather from "@expo/vector-icons/Feather";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { outingKey } from "./notifications.mjs";
import useInbox from "./useInbox";
import { destination, forecastMessage } from "./inbox.mjs";
import { warnings } from "./insights.mjs";
import useStation from "./useStation";
import StationAccess from "./StationAccess";
import PushSettings from "./PushSettings";
import {
  groups,
  rule,
  nameOf,
  bandNames,
  clock,
  date,
  fmt,
  forecastAqi,
  forecastLevel,
  level,
  fresh,
  activities,
  reply,
  intent,
  distinct,
  suggestions,
  parseTime,
  clean,
} from "./air.mjs";
import {
  schedule,
  cancel,
  remindersAvailable,
  syncWarnings,
  notificationPermission,
  syncOutings,
  checkLive,
} from "./reminders";
import {
  monthExposure,
  exposureShade,
  rankPlans,
  planComparison,
} from "./insights.mjs";
import { resetContext } from "./assistant/state.mjs";
import {
  activityName,
  calendarMonth,
  loadProfile,
  newOuting,
  nextOccurrence,
  outingStatus,
  scheduleGroups,
  outingQuestion,
  saveOuting,
  upcoming,
} from "./outings.mjs";
import {
  day,
  hr,
  minute,
  nextTime,
  pad,
  timeOnDay,
  fullDate,
} from "./assistant/shared.mjs";

const ink = "#153f39",
  green = "#126957",
  muted = "#526e67",
  light = "#e2f3ec",
  white = "#fff";
const Row = ({ children, style }) => (
  <View style={[s.row, style]}>{children}</View>
);
const LargeText = React.createContext(false);
const ProfilePanel = React.createContext(null);
function PanelBackground({ colors, modal = false }) {
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <LinearGradient
      pointerEvents="none"
      colors={colors.map((color) => color + (modal ? "f7" : "cb"))}
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: 21, overflow: "hidden" },
      ]}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <Defs>
          <RadialGradient id={"sky" + id} cx="94%" cy="12%" r="65%">
            <Stop offset="0" stopColor="#74dfff" stopOpacity={0.32} />
            <Stop offset="1" stopColor="#74dfff" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={"sea" + id} cx="8%" cy="78%" r="62%">
            <Stop offset="0" stopColor="#7b9aff" stopOpacity={0.32} />
            <Stop offset="1" stopColor="#7b9aff" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100" height="100" fill={"url(#sky" + id + ")"} />
        <Rect width="100" height="100" fill={"url(#sea" + id + ")"} />
      </Svg>
    </LinearGradient>
  );
}
const mint = "#b2f4e3";
function T({ children, size = 15, color, bold, style }) {
  const panel = React.useContext(ProfilePanel);
  color ??= panel ? "#ffffff" : ink;
  const large = React.useContext(LargeText);
  if (large) size = Math.round(size * 1.18);
  return (
    <Text
      style={[
        {
          color,
          fontSize: size,
          fontWeight: bold ? "700" : "400",
          lineHeight: Math.round(size * 1.42),
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
const Icon = ({ name, color = green, size = 19 }) => (
  <Feather name={name} size={size} color={color} />
);
function Btn({ title, icon, action, primary, selected, disabled, danger }) {
  const theme = React.useContext(ProfilePanel);
  const active = primary || selected;
  const foreground = danger
    ? theme
      ? "#ffe4dd"
      : "#a52d25"
    : primary || theme
      ? white
      : green;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled, selected }}
      onPress={action}
      style={({ pressed }) => [
        s.btn,
        {
          backgroundColor: theme
            ? active
              ? "#146b70"
              : "#092e5626"
            : primary
              ? green
              : selected
                ? light
                : white,
          borderColor: theme
            ? active
              ? "#88d4cb"
              : "#d4edff80"
            : active
              ? green
              : "#d8e5df",
          opacity: pressed || disabled ? 0.65 : 1,
        },
      ]}
    >
      {icon && <Icon name={icon} size={17} color={foreground} />}
      <T
        style={{ flexShrink: 1, textAlign: "center" }}
        bold
        color={foreground}
        size={primary ? 15 : 13}
      >
        {title}
      </T>
    </Pressable>
  );
}
function Toggle({ title, on, change }) {
  const theme = React.useContext(ProfilePanel);
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <T style={{ flex: 1 }}>{title}</T>
      <Switch
        accessibilityLabel={title}
        value={on}
        onValueChange={change}
        trackColor={
          theme ? { false: "#607b94", true: "#188674" } : { true: green }
        }
        ios_backgroundColor={theme ? "#607b94" : undefined}
      />
    </Row>
  );
}
const activitiesIcons = [
  "map-pin",
  "activity",
  "navigation",
  "users",
  "sun",
  "briefcase",
  "wind",
  "book-open",
  "shopping-bag",
  "sunrise",
];
function DateSelect({ value, now, t, onChange, chart }) {
  const [anchor, setAnchor] = useState(null);
  const selected = timeOnDay("00:00", value),
    today = timeOnDay("00:00", now);
  const { first, year, month, days, blanks } = calendarMonth(anchor ?? value);
  const close = () => setAnchor(null);
  const move = (delta, icon, label) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => setAnchor(calendarMonth(first, delta).first)}
      style={{
        width: 38,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={icon} size={19} color={green} />
    </Pressable>
  );
  return (
    <>
      {chart ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setAnchor(value)}
          style={[
            s.row,
            {
              justifyContent: "center",
              backgroundColor: "#0b294c66",
              borderRadius: 16,
              padding: 12,
            },
          ]}
        >
          <Icon name="calendar" color={white} />
          <T bold color={white}>
            {t("Chọn ngày", "Pick date")} · {fullDate(value)}
          </T>
          <Icon name="chevron-down" color={white} />
        </Pressable>
      ) : (
        <Btn
          icon="calendar"
          title={t("Chọn ngày", "Pick date") + " · " + fullDate(value)}
          action={() => {
            Keyboard.dismiss();
            setAnchor(value);
          }}
        />
      )}
      {anchor !== null && (
        <Modal transparent animationType="fade" onRequestClose={close}>
          <View
            style={{
              flex: 1,
              backgroundColor: "#04172c80",
              justifyContent: "center",
              alignItems: "center",
              padding: 12,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Đóng", "Close")}
              onPress={close}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                s.card,
                {
                  width: "100%",
                  maxWidth: 390,
                  maxHeight: "100%",
                  padding: 12,
                },
              ]}
            >
              <ScrollView contentContainerStyle={{ gap: 8 }}>
                <T size={17} bold style={{ textAlign: "center" }}>
                  {t("Chọn ngày đi", "Select activity date")}
                </T>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  {move(-12, "chevrons-left", t("Năm trước", "Previous year"))}
                  {move(-1, "chevron-left", t("Tháng trước", "Previous month"))}
                  <T
                    bold
                    color={green}
                    size={16}
                    style={{ flex: 1, textAlign: "center" }}
                  >
                    {t("Tháng ", "") + month + " / " + year}
                  </T>
                  {move(1, "chevron-right", t("Tháng sau", "Next month"))}
                  {move(12, "chevrons-right", t("Năm sau", "Next year"))}
                </View>
                <View style={{ flexDirection: "row" }}>
                  {t(
                    ["T2", "T3", "T4", "T5", "T6", "T7", "CN"],
                    ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
                  ).map((label) => (
                    <T
                      key={label}
                      bold
                      size={13}
                      color={muted}
                      style={{ flex: 1, textAlign: "center" }}
                    >
                      {label}
                    </T>
                  ))}
                </View>
                {Array.from(
                  { length: Math.ceil((blanks + days) / 7) },
                  (_, week) => (
                    <View key={week} style={{ flexDirection: "row" }}>
                      {Array.from({ length: 7 }, (_, column) => {
                        const index = week * 7 + column - blanks;
                        if (index < 0 || index >= days)
                          return <View key={column} style={{ flex: 1 }} />;
                        const target = first + index * day,
                          active = target === selected;
                        return (
                          <Pressable
                            key={column}
                            accessibilityRole="button"
                            accessibilityLabel={fullDate(target)}
                            accessibilityState={{ selected: active }}
                            onPress={() => {
                              onChange(target);
                              close();
                            }}
                            style={{
                              flex: 1,
                              minHeight: 40,
                              alignItems: "center",
                              justifyContent: "center",
                              borderRadius: 14,
                              backgroundColor: active
                                ? green
                                : target === today
                                  ? light
                                  : "transparent",
                            }}
                          >
                            <T
                              bold={active || target === today}
                              color={
                                active ? white : target === today ? green : ink
                              }
                            >
                              {index + 1}
                            </T>
                          </Pressable>
                        );
                      })}
                    </View>
                  ),
                )}
                <Btn title={t("Hủy", "Cancel")} action={close} />
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const wheelRow = 48;
const TimeOption = React.memo(function TimeOption({
  label,
  number,
  selected,
  pick,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label + " " + number}
      accessibilityState={{ selected }}
      onPress={() => pick(number)}
      style={{
        height: wheelRow,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: selected ? green : "transparent",
      }}
    >
      <T size={19} bold={selected} color={selected ? white : undefined}>
        {number}
      </T>
    </Pressable>
  );
});

function TimeColumn({ label, count, value, onChange, height }) {
  const theme = React.useContext(ProfilePanel);
  const list = useRef(null);
  const rowHeight = wheelRow;
  const chosen = useRef(value);
  const timer = useRef(null);
  // Align the identical middle copy after a swipe to keep both directions open.
  const center = React.useCallback(
    (number) => {
      clearTimeout(timer.current);
      chosen.current = number;
      list.current?.scrollTo({
        y: (count + Number(number)) * rowHeight,
        animated: false,
      });
    },
    [count, rowHeight],
  );
  const pick = React.useCallback(
    (number) => {
      center(number);
      onChange(number);
    },
    [center, onChange],
  );
  useEffect(() => {
    if (value !== chosen.current) center(value);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  function scroll(event) {
    const y = event.nativeEvent.contentOffset.y;
    const row = Math.round(y / rowHeight);
    const number = pad(((row % count) + count) % count);
    if (chosen.current !== number) {
      chosen.current = number;
      onChange(number);
    }
    clearTimeout(timer.current);
    if (Math.abs(y - (count + Number(number)) * rowHeight) > 0.5)
      timer.current = setTimeout(() => center(number), 160);
  }
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <T
        bold
        size={14}
        color={theme ? white : muted}
        style={{ textAlign: "center" }}
      >
        {label}
      </T>
      <ScrollView
        ref={list}
        style={{
          height,
          borderRadius: 16,
          backgroundColor: theme ? "#092e5626" : "#f4f8f6",
        }}
        nestedScrollEnabled
        contentContainerStyle={{ paddingVertical: (height - rowHeight) / 2 }}
        onContentSizeChange={() => center(value)}
        onScroll={scroll}
        scrollEventThrottle={32}
        snapToInterval={rowHeight}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {Array.from({ length: count * 3 }, (_, i) => {
          const number = pad(i % count);
          const selected = number === value;
          return <TimeOption key={i} {...{ label, number, selected, pick }} />;
        })}
      </ScrollView>
    </View>
  );
}

function TimeSelect({ label, value, onChange, t, now }) {
  const theme = React.useContext(ProfilePanel);
  const [selection, setSelection] = useState(null);
  const pickHour = React.useCallback(
    (h) => setSelection((prev) => prev && [h, prev[1]]),
    [],
  );
  const pickMinute = React.useCallback(
    (m) => setSelection((prev) => prev && [prev[0], m]),
    [],
  );
  const { height } = useWindowDimensions();
  const columnHeight = Math.min(240, Math.max(96, height - 320));
  const close = () => setSelection(null);
  const shown = value || t("Bây giờ", "Now");
  return (
    <View style={{ flex: 1 }}>
      <T size={13} bold>
        {label}
      </T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ", " + shown}
        onPress={() => {
          Keyboard.dismiss();
          setSelection((value || clock(now)).split(":"));
        }}
        style={[
          s.input,
          theme && s.profileInput,
          s.row,
          { justifyContent: "space-between" },
        ]}
      >
        <T bold size={16} style={{ flexShrink: 1 }}>
          {shown}
        </T>
        <Icon color={theme ? mint : green} name="chevron-down" size={18} />
      </Pressable>
      {selection && (
        <Modal transparent animationType="fade" onRequestClose={close}>
          <View
            style={{
              flex: 1,
              backgroundColor: "#04172c70",
              justifyContent: "center",
              alignItems: "center",
              padding: 16,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Đóng", "Close")}
              style={StyleSheet.absoluteFill}
              onPress={close}
            />
            <View
              style={[
                theme ? [s.skyPanel, s.glass] : s.card,
                { width: "100%", maxWidth: 350, maxHeight: "100%" },
              ]}
            >
              {theme && <PanelBackground modal colors={theme} />}
              <ScrollView contentContainerStyle={{ gap: 14 }}>
                <Row>
                  <T style={{ flex: 1 }} size={17} bold>
                    {label}
                  </T>
                  <T bold color={theme ? mint : green} size={25}>
                    {selection.join(":")}
                  </T>
                </Row>
                <Row>
                  <TimeColumn
                    height={columnHeight}
                    label={t("Giờ", "Hour")}
                    count={24}
                    value={selection[0]}
                    onChange={pickHour}
                  />
                  <TimeColumn
                    height={columnHeight}
                    label={t("Phút", "Minute")}
                    count={60}
                    value={selection[1]}
                    onChange={pickMinute}
                  />
                </Row>
                <Row>
                  {["00", "15", "30", "45"].map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      accessibilityLabel={selection[0] + ":" + m}
                      accessibilityState={{ selected: selection[1] === m }}
                      onPress={() => setSelection([selection[0], m])}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        borderRadius: 12,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: theme
                          ? selection[1] === m
                            ? green
                            : "#092e5626"
                          : selection[1] === m
                            ? light
                            : "#f4f8f6",
                      }}
                    >
                      <T bold color={theme ? white : green} size={14}>
                        {selection[0]}:{m}
                      </T>
                    </Pressable>
                  ))}
                </Row>
                {now != null && (
                  <Btn
                    title={t("Bây giờ", "Now")}
                    action={() => {
                      onChange("");
                      close();
                    }}
                  />
                )}
                <Row>
                  <View style={{ flex: 1 }}>
                    <Btn title={t("Hủy", "Cancel")} action={close} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Btn
                      primary
                      title={t("Xong", "Done")}
                      action={() => {
                        onChange(selection.join(":"));
                        close();
                      }}
                    />
                  </View>
                </Row>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

function Planner({ station, p, t, change, reminder }) {
  const [from, setFrom] = useState(p.time);
  const [until, setUntil] = useState(
    clock(nextTime(from, station.now) + 4 * hr),
  );
  const [open, setOpen] = useState(false);
  const [conflict, setConflict] = useState(null);
  const plans = rankPlans(
    station.data,
    station.now,
    from,
    until,
    p.duration,
    p.target,
  );
  const best = plans[0];
  const { original, improvement } = planComparison(
    station.data,
    station.now,
    p,
    best,
  );
  const canSwitch = best && (improvement === null || improvement > 0);
  const readings = (plan) =>
    plan.readings.map((r) => clock(r.time) + " · AQI " + r.aqi).join("  →  ");
  return (
    <>
      <Btn
        icon="calendar"
        title={t("Tìm giờ ít bụi hơn", "Find a lower-dust time")}
        action={() => setOpen(!open)}
      />
      {open && (
        <>
          <T size={13}>
            {t(
              "Chọn khoảng bạn có thể đi. Với mỗi buổi " +
                p.duration +
                " phút, app lấy AQI lớn nhất trong các mốc dự báo để so sánh. Số càng thấp, không khí dự kiến càng sạch.",
              "Choose your available hours. The app looks for a " +
                p.duration +
                "-minute slot with the lowest peak AQI.",
            )}
          </T>
          <Row>
            <TimeSelect
              label={t("Từ", "From")}
              value={from}
              onChange={setFrom}
              t={t}
            />
            <TimeSelect
              label={t("Đến", "Until")}
              value={until}
              onChange={setUntil}
              t={t}
            />
          </Row>
          {!best ? (
            <T>
              {t(
                "Không đủ mốc liên tiếp cho toàn bộ hoạt động. Hãy mở rộng khung giờ.",
                "No continuous forecast covers this activity. Widen the window.",
              )}
            </T>
          ) : (
            <View style={s.card}>
              <T bold size={17}>
                {t("Lịch đã đặt", "Scheduled")} · {clock(p.target)}–
                {clock(p.target + p.duration * minute)}
              </T>
              {original ? (
                <T>
                  {original.time !== best.time ? readings(original) + "\n" : ""}
                  {t("AQI cao nhất để so sánh", "Peak for comparison")} ·{" "}
                  {original.peak}
                </T>
              ) : (
                <T>
                  {t(
                    "Chưa đủ mốc gần giờ đã đặt để so sánh trực tiếp.",
                    "Not enough forecasts to compare your original start.",
                  )}
                </T>
              )}
              <T bold color={green}>
                {canSwitch
                  ? t("Khung giờ gợi ý", "Suggested time")
                  : t("Giữ giờ đã đặt", "Keep your time")}
              </T>
              {!canSwitch && (
                <T>
                  {t(
                    "Trong khoảng đã chọn, đổi giờ không giúp giảm mức AQI cao nhất dự kiến.",
                    "No option has a lower peak AQI.",
                  )}
                </T>
              )}
              <T>
                {t("Tốt nhất trong ", "Best of ")}
                {plans.length}
                {t(" lựa chọn", " options")} · {date(best.time)} ·{" "}
                {clock(best.time)}–{clock(best.finish)}
                {date(best.time) !== date(best.finish)
                  ? " · " + date(best.finish)
                  : ""}
              </T>
              <T bold>{readings(best)}</T>
              <T>
                {t("AQI cao nhất trong các mốc xét", "Highest AQI considered")}{" "}
                · {best.peak} · {bandNames[+p.en][level(best.peak)]}
              </T>
              {improvement > 0 && (
                <T bold color={green}>
                  {t("Giảm ", "Lower by ")}
                  {improvement}
                  {t(
                    " điểm AQI so với lịch đã đặt.",
                    " AQI points compared with your plan.",
                  )}
                </T>
              )}
              {best.last > best.finish && (
                <T size={13} color={muted}>
                  {t("Trạm dự báo theo giờ. Mốc ", "Forecasts are hourly. ") +
                    clock(best.last) +
                    t(
                      " là mốc đầu tiên sau khi kết thúc, dùng để ước tính khoảng cuối. Đây không phải số đo lúc ",
                      " is the first forecast after the activity. It helps assess the end of the slot and is not a reading at ",
                    ) +
                    clock(best.finish) +
                    "."}
                </T>
              )}
              <T>{rule(level(best.peak), p)}</T>
              {canSwitch && (
                <>
                  {reminder && (
                    <T size={13}>
                      {t(
                        "Lời nhắc cũ sẽ giữ nguyên giờ.",
                        "Existing reminder will not change.",
                      )}
                    </T>
                  )}
                  <Btn
                    primary
                    title={t(
                      "Đổi lịch sang " + clock(best.time),
                      "Reschedule to " + clock(best.time),
                    )}
                    action={async () => {
                      const changed = await change({
                        time: clock(best.time),
                        target: best.time,
                      });
                      setConflict(changed ? null : best.time);
                      if (changed) setOpen(false);
                    }}
                  />
                </>
              )}
              {conflict === best.time && (
                <T color="#99451a">
                  {t(
                    "Hoạt động này đã có vào giờ đó.",
                    "This activity is already scheduled at that time.",
                  )}
                </T>
              )}
            </View>
          )}
        </>
      )}
    </>
  );
}

const journalKey = "@nhiptho/exposure";
const exposureColors = [
  "#ffffff24",
  "#b5f3e2",
  "#ffda85",
  "#ff9980",
  "#c9a2ff",
];
function ExposureCalendar({ outings, entries, now, t }) {
  const [anchor, setAnchor] = useState(null);
  const [selected, setSelected] = useState(null);
  const today = timeOnDay("00:00", now);
  const { first, month, year, days, blanks } = calendarMonth(anchor ?? today);
  const rows = React.useMemo(
    () => monthExposure(outings, entries, now, first, days),
    [outings, entries, now, first, days],
  );
  const total = rows.reduce((n, r) => n + r.total, 0);
  const active = rows.find((r) => r.start === selected);
  const duration = (n) =>
    [
      n >= 60 ? Math.floor(n / 60) + t(" giờ", " h") : "",
      n % 60 || !n ? (n % 60) + t(" phút", " min") : "",
    ]
      .filter(Boolean)
      .join(" ");
  const move = (offset) => setAnchor(calendarMonth(first, offset).first);
  const close = () => setSelected(null);
  const theme = skyColors(now);
  const weekdays = t(
    ["T2", "T3", "T4", "T5", "T6", "T7", "CN"],
    ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
  );
  const labels = t(
    ["Chưa ghi", "1–29 phút", "30–59 phút", "60–119 phút", "Từ 2 giờ"],
    ["No log", "1–29 min", "30–59 min", "60–119 min", "2 h or more"],
  );
  const current = first + days * day > today;
  return (
    <View style={{ gap: 10 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Tháng trước", "Previous month")}
          style={s.round}
          onPress={() => move(-1)}
        >
          <Icon name="chevron-left" color={white} />
        </Pressable>
        <View style={{ flex: 1, alignItems: "center" }}>
          <T bold size={17}>
            {t("Tháng ", "") + pad(month) + " / " + year}
          </T>
          <T color={mint} size={14} bold>
            {t("Tổng ", "Total ") + duration(total)}
          </T>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Tháng sau", "Next month")}
          disabled={current}
          style={[s.round, { opacity: current ? 0.35 : 1 }]}
          onPress={() => move(1)}
        >
          <Icon name="chevron-right" color={white} />
        </Pressable>
      </Row>
      <View style={{ gap: 4 }}>
        <Row style={{ gap: 4 }}>
          {weekdays.map((label) => (
            <T
              key={label}
              size={13}
              bold
              color="#def2ff"
              style={{ flex: 1, textAlign: "center" }}
            >
              {label}
            </T>
          ))}
        </Row>
        {Array.from({ length: Math.ceil((blanks + days) / 7) }, (_, week) => (
          <Row key={week} style={{ gap: 4 }}>
            {weekdays.map((label, i) => {
              const index = week * 7 + i - blanks;
              const row = rows[index];
              if (!row) return <View style={{ flex: 1 }} key={label} />;
              const future = row.start > today;
              const shade = exposureShade(row.total);
              return (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={
                    fullDate(row.start) +
                    " · " +
                    (future
                      ? t("Chưa đến", "Upcoming")
                      : row.total
                        ? duration(row.total)
                        : labels[0])
                  }
                  disabled={future}
                  onPress={() => setSelected(row.start)}
                  style={({ pressed }) => ({
                    flex: 1,
                    minHeight: 40,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 8,
                    backgroundColor: future
                      ? "#09284b33"
                      : exposureColors[shade],
                    borderWidth: row.start === today ? 2 : 0,
                    borderColor: white,
                    opacity: pressed ? 0.65 : 1,
                  })}
                >
                  <T
                    bold={!!shade || row.start === today}
                    color={shade ? "#102b43" : future ? "#aec5dc" : white}
                    size={14}
                  >
                    {index + 1}
                  </T>
                </Pressable>
              );
            })}
          </Row>
        ))}
      </View>
      <Row style={{ flexWrap: "wrap", columnGap: 14, rowGap: 5 }}>
        {labels.map((label, i) => (
          <Row key={label} style={{ gap: 5 }}>
            <View
              style={{
                width: 12,
                height: 12,
                borderRadius: 3,
                backgroundColor: exposureColors[i],
              }}
            />
            <T size={12}>{label}</T>
          </Row>
        ))}
      </Row>
      {current && (
        <T bold>
          {t("Tiếp xúc trực tiếp hôm nay", "Direct exposure today")} ·{" "}
          {duration(rows.find((row) => row.start === today).total)}
        </T>
      )}
      {!current && (
        <Btn
          title={t("Về tháng này", "This month")}
          icon="calendar"
          action={() => setAnchor(null)}
        />
      )}
      {active && (
        <Modal transparent animationType="fade" onRequestClose={close}>
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              padding: 20,
              backgroundColor: "#04172c99",
            }}
          >
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={close}
              accessibilityLabel={t("Đóng chi tiết", "Dismiss details")}
            />
            <View
              style={[
                s.skyPanel,
                { width: "100%", maxWidth: 420, maxHeight: "80%" },
              ]}
            >
              <PanelBackground colors={theme.panel} modal />
              <Row>
                <Icon name="calendar" color={mint} />
                <T bold size={18} color={white} style={{ flex: 1 }}>
                  {fullDate(active.start)}
                </T>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("Đóng", "Close")}
                  style={s.round}
                  onPress={close}
                >
                  <Icon name="x" color={white} />
                </Pressable>
              </Row>
              <T color={white}>
                {t(
                  "Tổng thời gian tiếp xúc bụi ước tính",
                  "Estimated exposure time",
                )}
              </T>
              <T size={27} bold color={mint}>
                {duration(active.total)}
              </T>
              <ScrollView contentContainerStyle={{ gap: 9 }}>
                {active.intervals.map((r) => (
                  <Row
                    key={r.start}
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: "#ffffff30",
                      paddingTop: 10,
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                    }}
                  >
                    <T color={white}>
                      {clock(r.start)} –{" "}
                      {r.end === active.start + day ? "24:00" : clock(r.end)}
                    </T>
                    <T color={white} bold>
                      {duration((r.end - r.start) / minute)}
                    </T>
                  </Row>
                ))}
                <T size={13} color="#e3f4ff">
                  {active.total
                    ? t(
                        "Các khoảng trùng nhau chỉ tính một lần. Lịch đã kết thúc là thời gian dự kiến ngoài trời.",
                        "Overlaps count once. Completed plans estimate outdoor time.",
                      )
                    : t(
                        "Chưa có lịch đã kết thúc hoặc nhật ký cho ngày này.",
                        "No completed plans or diary entries for this day.",
                      )}
                </T>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

function Journal({ station, p, t }) {
  const [entries, setEntries] = useState(null);
  const [message, setMessage] = useState("");
  const failed = () =>
    setMessage(
      t(
        "Không truy cập được nhật ký trên máy.",
        "Cannot access the local diary.",
      ),
    );
  useEffect(() => {
    AsyncStorage.getItem(journalKey)
      .then((raw) => setEntries(raw ? JSON.parse(raw) : []))
      .catch(failed);
  }, []);
  const now = Math.floor(station.now / minute) * minute;
  async function save(next) {
    try {
      if (next.length)
        await AsyncStorage.setItem(journalKey, JSON.stringify(next));
      else await AsyncStorage.removeItem(journalKey);
      setEntries(next);
      setMessage("");
    } catch {
      failed();
    }
  }
  return (
    <View style={{ gap: 12 }}>
      {entries ? (
        <ExposureCalendar {...{ entries, now, t }} outings={p.outings} />
      ) : (
        !message && <ActivityIndicator color={mint} />
      )}
      {!!message && <T>{message}</T>}
      {!!entries?.length && (
        <>
          <T bold>
            {t("Đã lưu", "Saved")} · {entries.length}
          </T>
          {entries.map((e) => (
            <Row key={e.end}>
              <T size={13} style={{ flex: 1 }}>
                {date(e.end)} · {clock(e.start)}–{clock(e.end)} · {e.duration}
                {t(" phút", " min")}
              </T>
              <Btn
                title={t("Xóa", "Delete")}
                action={() =>
                  save(entries.filter((item) => item.end !== e.end))
                }
              />
            </Row>
          ))}
        </>
      )}
    </View>
  );
}

function SkyBackdrop({ station, profile }) {
  const { alert, index } = todayView(station, profile);
  const sky = skyColors(station.now);
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: sky.base }]}
    >
      <View style={{ height: 410, maxHeight: "100%" }}>
        <Scenery polluted={alert || index >= 3} now={station.now} />
      </View>
    </View>
  );
}

function Section({ icon, title, hint, children, action, initial = false }) {
  const [open, setOpen] = useState(initial);
  const panel = React.useContext(ProfilePanel);

  return (
    <View style={[s.skyPanel, open && s.glass, { paddingVertical: 8, gap: 0 }]}>
      {open && panel && <PanelBackground colors={panel} />}
      <Pressable
        accessibilityRole="button"
        accessibilityState={action ? undefined : { expanded: open }}
        onPress={action || (() => setOpen(!open))}
        style={({ pressed }) => [
          s.row,
          { minHeight: 56, gap: 12, opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <View
          style={{
            width: 38,
            height: 38,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 14,
            backgroundColor: "#ffffff18",
          }}
        >
          <Icon name={icon} color={mint} />
        </View>
        <View style={{ flex: 1, paddingVertical: 6, gap: 2 }}>
          <T bold size={16} color={white}>
            {title}
          </T>
          {!!hint && (
            <T color={open ? white : "#d4edff"} size={14}>
              {hint}
            </T>
          )}
        </View>
        <Icon
          name={action ? "chevron-right" : open ? "chevron-up" : "chevron-down"}
          color="#d4edff"
        />
      </Pressable>
      {open && <View style={{ gap: 12, paddingVertical: 10 }}>{children}</View>}
    </View>
  );
}

function InboxList({ inbox, t, theme }) {
  if (!inbox.items.length)
    return (
      <View style={{ paddingVertical: 36, gap: 14, alignItems: "center" }}>
        <Icon name="bell" size={36} color={theme.tint} />
        <T bold color={white}>
          {t("Chưa có thông báo", "No notifications yet")}
        </T>
        <T color="#d4edff" style={{ textAlign: "center" }}>
          {t(
            "Cảnh báo AQI và lời nhắc lịch sẽ hiện ở đây.",
            "AQI alerts and activity reminders will appear here.",
          )}
        </T>
      </View>
    );
  return inbox.items.map((item) => (
    <View
      key={item.id}
      style={[
        s.skyPanel,
        {
          overflow: "hidden",
          gap: 6,
          padding: 13,
          borderColor: item.read ? "#ffffff25" : "#94e9dd99",
        },
      ]}
    >
      {!item.read && <PanelBackground colors={theme.panel} />}
      <Pressable
        accessibilityRole="button"
        onPress={() => inbox.open(item)}
        style={[s.row, { paddingVertical: 5 }]}
      >
        <Icon
          name={
            item.data.kind === "forecast"
              ? "trending-up"
              : item.data.kind === "outing"
                ? "calendar"
                : "wind"
          }
          color={mint}
          size={22}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <T color={white} bold={!item.read} size={16}>
            {item.title}
          </T>
          <T color="#e4f4ff">{item.body}</T>
          <T size={13} color="#d4edff">
            {clock(item.at)} · {fullDate(item.at)}
          </T>
        </View>
        {!item.read && (
          <View
            style={{
              backgroundColor: mint,
              width: 9,
              height: 9,
              borderRadius: 5,
            }}
          />
        )}
        <Icon name="chevron-right" color={white} />
      </Pressable>
      <Row
        style={{
          justifyContent: "space-between",
          borderTopWidth: 1,
          borderTopColor: "#ffffff28",
        }}
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => inbox.mark(item.id, !item.read)}
          style={[s.row, { minHeight: 44, flex: 1 }]}
        >
          <Icon name={item.read ? "mail" : "check"} color={mint} size={16} />
          <T size={13} color={mint} bold style={{ flexShrink: 1 }}>
            {item.read
              ? t("Đánh dấu chưa đọc", "Mark unread")
              : t("Đánh dấu đã đọc", "Mark read")}
          </T>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => inbox.erase(item)}
          style={[s.row, { minHeight: 44, paddingHorizontal: 6 }]}
        >
          <Icon name="trash-2" size={15} color="#ffd1c9" />
          <T size={13} color="#ffd1c9">
            {t("Xóa", "Delete")}
          </T>
        </Pressable>
      </Row>
    </View>
  ));
}

function NoticeDetails({ item, t }) {
  const d = item.data;
  return (
    <View style={s.skyPanel}>
      <T bold size={19} color={white}>
        {item.title}
      </T>
      <T color={white}>{item.body}</T>
      {d.kind === "live" ? (
        <>
          <T color={mint}>
            {clock(d.time)} · {fullDate(d.time)}
          </T>
          {d.pm != null && <T color={white}>PM2.5 · {fmt(d.pm)} µg/m³</T>}
          {d.band != null && (
            <AqiBadge value={d.band} index={level(d.band)} large />
          )}
        </>
      ) : (
        <>
          <T bold color={white}>
            {d.activity} · {clock(d.target)} · {fullDate(d.target)}
          </T>
          {d.duration > 0 && (
            <T color={white}>
              {d.duration} {t("phút", "min")}
            </T>
          )}
          <T color={mint}>
            {d.outingId
              ? t(
                  "Lịch đã thay đổi hoặc đã bị xóa. Đây là thông tin lúc nhắc.",
                  "This activity changed or was removed. Showing the original reminder.",
                )
              : t("Lời nhắc riêng", "One-time reminder")}
          </T>
        </>
      )}
    </View>
  );
}
function ForecastSheet({
  inbox,
  request,
  hours,
  now,
  p,
  screen,
  setScreen,
  ask,
  alert,
  children,
}) {
  const en = !!p.en;
  const t = (vi, english) => (en ? english : vi);
  const theme = skyColors(now);
  const chartDay = screen?.day ?? timeOnDay("00:00", now);
  const [archive, setArchive] = useState(null);
  const [retry, setRetry] = useState(0);
  const needsReadings = screen?.list && chartDay <= timeOnDay("00:00", now);
  const refreshMinute =
    chartDay === timeOnDay("00:00", now) ? Math.floor(now / 60000) : 0;
  useEffect(() => {
    if (!needsReadings) return;
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 12000);
    const dateKey = new Date(chartDay + 7 * 3600000).toISOString().slice(0, 10);
    setArchive((old) => (old?.day === chartDay && !old.error ? old : null));
    request("/station/node01?day=" + dateKey, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("history unavailable");
        const data = await response.json();
        if (data.day !== dateKey || !Array.isArray(data.chart))
          throw new Error("wrong date");
        if (active) setArchive({ day: chartDay, history: data.chart });
      })
      .catch(() => {
        if (active)
          setArchive((old) =>
            old?.history && old.day === chartDay
              ? { ...old, stale: true }
              : { day: chartDay, error: true },
          );
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [needsReadings, chartDay, request, retry, refreshMinute]);
  const chosen = screen?.snapshot || hours.find((f) => f.time === screen?.time);
  const close = () => setScreen(null);
  const back = () =>
    screen?.fromInbox
      ? setScreen({ inbox: true })
      : screen?.fromList
        ? setScreen({ list: true, day: chartDay, selected: screen.time })
        : close();
  const title = screen?.inbox
    ? t("Thông báo", "Notifications")
    : screen?.detail
      ? t("Chi tiết thông báo", "Notification details")
      : screen?.list
        ? t("Dự báo AQI theo giờ", "Hourly AQI forecast")
        : screen?.plan
          ? t("Chi tiết hoạt động", "Activity details")
          : t("Dự báo không khí", "Air quality forecast");
  const labels = bandNames[+en];
  return (
    <Modal
      animationType="slide"
      transparent
      visible={!!screen}
      onRequestClose={back}
    >
      <View
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: "#04172c80",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Đóng dự báo", "Dismiss forecast")}
          style={StyleSheet.absoluteFill}
          onPress={close}
        />
        <View
          style={{
            backgroundColor: theme.base,
            maxHeight: "84%",
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingHorizontal: 20,
            paddingTop: 12,
          }}
        >
          <Row style={{ paddingVertical: 6 }}>
            {(screen?.fromList || screen?.fromInbox) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Quay lại", "Back")}
                style={s.round}
                onPress={back}
              >
                <Icon name="arrow-left" color={white} />
              </Pressable>
            )}
            <T size={19} bold color={white} style={{ flex: 1 }}>
              {title}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Đóng", "Close")}
              style={s.round}
              onPress={close}
            >
              <Icon name="x" color={white} />
            </Pressable>
          </Row>
          <ScrollView
            key={
              screen?.time ||
              screen?.detail?.id ||
              screen?.plan ||
              (screen?.inbox ? "inbox" : "list")
            }
            contentContainerStyle={{
              paddingBottom: 46,
              paddingTop: 8,
              gap: 12,
            }}
            keyboardShouldPersistTaps="handled"
          >
            {screen?.inbox ? (
              <>
                {Platform.OS === "web" &&
                  process.env.EXPO_PUBLIC_HOSTED === "1" && (
                    <PushSettings en={p.en} />
                  )}
                {Platform.OS !== "web" && inbox.systemAlerts === false && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => Linking.openSettings()}
                  >
                    <T color={mint}>
                      {t(
                        "Cho phép thông báo trong cài đặt điện thoại ›",
                        "Allow notifications in phone settings ›",
                      )}
                    </T>
                  </Pressable>
                )}
                <InboxList {...{ inbox, t, theme }} />
              </>
            ) : screen?.detail ? (
              <NoticeDetails item={screen.detail} t={t} />
            ) : screen?.plan ? (
              children
            ) : screen?.list ? (
              <View style={[s.skyPanel, { padding: 12, overflow: "hidden" }]}>
                <PanelBackground colors={theme.panel} />
                <DateSelect
                  chart
                  value={chartDay}
                  now={now}
                  t={t}
                  onChange={(day) => setScreen({ list: true, day })}
                />
                {needsReadings &&
                  archive?.day === chartDay &&
                  archive.stale && (
                    <T color="#fff1c7">
                      {t("Số đo chưa cập nhật", "Readings not refreshed")}
                    </T>
                  )}
                {needsReadings && archive?.day !== chartDay ? (
                  <ActivityIndicator color={white} />
                ) : needsReadings && archive?.error ? (
                  <Btn
                    icon="refresh-cw"
                    title={t(
                      "Không tải được số đo · Thử lại",
                      "Could not load readings · Retry",
                    )}
                    action={() => setRetry((x) => x + 1)}
                  />
                ) : (
                  <ForecastChart
                    key={chartDay}
                    start={chartDay}
                    history={needsReadings ? archive.history : []}
                    {...{ hours, now, en }}
                    large={p.large}
                    initial={screen.selected}
                    select={(f) =>
                      setScreen({ time: f.time, day: chartDay, fromList: true })
                    }
                  />
                )}
              </View>
            ) : chosen ? (
              <>
                <Row style={{ gap: 14 }}>
                  <AirIcon
                    size={50}
                    time={chosen.time}
                    index={forecastLevel(chosen)}
                  />
                  <View style={{ flex: 1 }}>
                    <T color={theme.tint}>
                      {screen?.snapshot
                        ? fullDate(chosen.time)
                        : dayLabel(chosen.time, now, en)}{" "}
                      · {clock(chosen.time)}
                    </T>
                    <T size={24} color={white} bold>
                      {labels[forecastLevel(chosen)]}
                    </T>
                  </View>
                </Row>
                <T color={white} size={17}>
                  {rule(forecastLevel(chosen), p)}
                </T>
                <T size={14} color={theme.tint}>
                  AQI {forecastAqi(chosen)} · {t("Bản tin ", "Issued ")}
                  {clock(chosen.issued)} {date(chosen.issued)}
                </T>
                {screen?.snapshot && (
                  <T color={mint}>
                    {t(
                      "Bản dự báo tại thời điểm gửi thông báo.",
                      "Forecast at the time of the alert.",
                    )}
                  </T>
                )}
                {alert && !screen?.snapshot && (
                  <T color="#ffd493">
                    {t(
                      "Hiện có cảnh báo bụi ở Thanh Khê.",
                      "There is a dust alert in Thanh Khê now.",
                    )}
                  </T>
                )}
                {!screen?.snapshot && (
                  <Btn
                    title={t("Hỏi về giờ này", "Ask about this hour")}
                    icon="message-circle"
                    action={() => {
                      close();
                      ask(hourQuestion(chosen, now, p));
                    }}
                  />
                )}
              </>
            ) : (
              <T color={white}>
                {t(
                  "Giờ này không còn trong dự báo mới nhất.",
                  "This hour is no longer available.",
                )}
              </T>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function DeleteSchedule({ t, onDelete, all = false, repeating }) {
  const theme = React.useContext(ProfilePanel);
  const [confirm, setConfirm] = useState(false);
  if (!confirm)
    return (
      <Btn
        danger
        icon="trash-2"
        title={
          all
            ? t("Xóa toàn bộ lịch", "Clear schedule")
            : repeating
              ? t("Xóa lịch lặp lại", "Delete repeating activity")
              : t("Xóa lịch này", "Delete activity")
        }
        action={() => setConfirm(true)}
      />
    );
  return (
    <View style={theme ? [s.card, s.profileInput] : s.card}>
      <T bold>
        {all
          ? t(
              "Xóa tất cả hoạt động và lời nhắc đi kèm?",
              "Delete all activities and their reminders?",
            )
          : repeating
            ? t(
                "Xóa tất cả các lần lặp và lời nhắc đi kèm?",
                "Delete all occurrences and reminders?",
              )
            : t(
                "Xóa hoạt động này và lời nhắc đi kèm?",
                "Delete this activity and its reminder?",
              )}
      </T>
      <Row>
        <View style={{ flex: 1 }}>
          <Btn title={t("Hủy", "Cancel")} action={() => setConfirm(false)} />
        </View>
        <View style={{ flex: 1 }}>
          <Btn
            danger
            icon="trash-2"
            title={t("Xóa", "Delete")}
            action={onDelete}
          />
        </View>
      </Row>
    </View>
  );
}

function OutingList({
  items,
  now,
  en,
  onSelect,
  onAdd,
  home = false,
  focusId,
  focusRow,
}) {
  const groups = scheduleGroups(items, now);
  const [section, setSection] = useState(
    () =>
      ["today", "all", "past"].find((key) =>
        groups[key].some((item) => item.id === focusId),
      ) ?? "today",
  );
  const rows = groups[section];
  const [expanded, setExpanded] = useState(
    () => rows.findIndex((item) => item.id === focusId) >= 3,
  );
  const t = (vi, english) => (en ? english : vi);
  const accent = "#b2f4e3";
  const color = white;
  const secondary = "#d4edff";
  const visible = expanded ? rows : rows.slice(0, 3);
  const tabs = [
    [
      "today",
      t("Hôm nay", "Today"),
      t("Không còn hoạt động nào hôm nay.", "No activities left today."),
    ],
    [
      "all",
      t("Tất cả", "All"),
      t("Không có lịch sắp tới.", "No upcoming activities."),
    ],
    [
      "past",
      t("Đã qua", "Past"),
      t("Chưa có hoạt động nào kết thúc.", "No past activities."),
    ],
  ];
  return (
    <View
      style={[home ? s.outlookRow : s.skyPanel, { gap: 0, paddingVertical: 6 }]}
    >
      <Row>
        <T bold color={color} size={17} style={{ flex: 1 }}>
          {t("Lịch của tôi", "My activities")}
        </T>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Thêm hoạt động", "Add activity")}
          onPress={onAdd}
          style={[s.row, { minHeight: 44, gap: 4, paddingHorizontal: 4 }]}
        >
          <Icon name="plus" size={17} color={accent} />
          <T bold color={accent}>
            {t("Thêm", "Add")}
          </T>
        </Pressable>
      </Row>
      <View
        style={{
          flexDirection: "row",
          backgroundColor: "#081c36",
          padding: 3,
          borderRadius: 14,
          marginBottom: 6,
        }}
      >
        {tabs.map(([key, label]) => {
          const active = section === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}
              style={{
                flex: 1,
                minHeight: 40,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 11,
                backgroundColor: active ? accent : "transparent",
              }}
              onPress={() => {
                setSection(key);
                setExpanded(false);
              }}
            >
              <T bold size={13} color={active ? ink : secondary}>
                {label} · {groups[key].length}
              </T>
            </Pressable>
          );
        })}
      </View>
      {!rows.length && (
        <T
          size={14}
          color={secondary}
          style={{ paddingVertical: 12, textAlign: "center" }}
        >
          {tabs.find(([key]) => key === section)[2]}
        </T>
      )}
      {section === "all" && !!rows.length && (
        <T size={13} color={secondary} style={{ paddingVertical: 5 }}>
          {t("Lịch chưa bắt đầu · Tất cả các ngày", "Upcoming · All dates")}
        </T>
      )}
      {visible.map((item) => (
        <Pressable
          key={item.id}
          ref={item.id === focusId ? focusRow : undefined}
          accessibilityRole="button"
          accessibilityLabel={
            item.preview
              ? item.preview.title + ". " + item.preview.summary
              : undefined
          }
          onPress={() => onSelect(item)}
          style={({ pressed }) => [
            s.row,
            {
              minHeight: 48,
              paddingVertical: 6,
              gap: 12,
              borderTopWidth: 1,
              borderColor: "#ffffff1a",
              opacity: pressed ? 0.6 : item.state === "past" ? 0.78 : 1,
            },
          ]}
        >
          <View style={{ minWidth: 55 }}>
            <T bold size={17} color={color}>
              {item.time}
            </T>
            {(section !== "today" ||
              timeOnDay("00:00", item.target) !== timeOnDay("00:00", now)) && (
              <T size={12} color={secondary}>
                {dayLabel(item.target, now, en)}
              </T>
            )}
          </View>
          <View
            style={{
              flex: 1,
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              columnGap: 8,
            }}
          >
            <T bold size={16} color={color} style={{ maxWidth: "100%" }}>
              {nameOf(item.activity, en)}
              {item.repeat ? " ↻" : ""}
            </T>
            <T
              size={14}
              bold={item.state !== "upcoming"}
              color={item.state === "ongoing" ? accent : secondary}
              style={{ maxWidth: "100%" }}
            >
              {outingStatus(item.state, en) ??
                item.preview?.aqiLabel ??
                item.preview?.status ??
                item.duration + t(" phút", " min")}
            </T>
          </View>
          <Icon
            name={
              home || item.state !== "upcoming" ? "chevron-right" : "edit-2"
            }
            size={17}
            color={secondary}
          />
        </Pressable>
      ))}
      {rows.length > 3 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={[s.row, { minHeight: 44, justifyContent: "center" }]}
        >
          <T bold color={accent} size={14}>
            {expanded
              ? t("Thu gọn", "Show less")
              : t("Xem tất cả", "Show all") + " (" + rows.length + ")"}
          </T>
          <Icon
            name={expanded ? "chevron-up" : "chevron-down"}
            color={accent}
            size={16}
          />
        </Pressable>
      )}
    </View>
  );
}

function Home({
  inbox,
  screen,
  setScreen,
  autoRemind,
  station,
  p,
  go,
  ask,
  remind,
  reminder,
  change,
  focusId,
  apply,
}) {
  const scroll = useRef(null);
  const focusRow = useRef(null);
  const focusPending = useRef(!!focusId);
  const showSavedRow = () => {
    if (!focusPending.current || !focusRow.current) return;
    focusPending.current = false;
    scroll.current?.measureInWindow((x, top, w, height) => {
      focusRow.current?.measureInWindow((rx, y, rw, rowHeight) => {
        const below = y + rowHeight - top - height;
        if (below > 0)
          scroll.current?.scrollTo({ y: below + 32, animated: false });
      });
    });
  };
  const { now, data, error, busy, reload } = station;
  const en = !!p.en;
  const t = (vi, english) => (en ? english : vi);

  const { height, width } = useWindowDimensions();
  const compact = height < 740 && !p.large;
  const view = todayView(station, p);
  const {
    hours,
    status,
    aqi,
    aqiTime,
    temp,
    hum,
    index,
    tip: summary,
    alert,
    best,
    warning,
  } = view;
  const outings = upcoming(p.outings, now).map((item) => ({
    ...item,
    preview: outingPreview(station, { ...p, ...item }, view),
  }));
  const selected = outings.find((item) => item.id === screen?.plan);
  const readingTime = aqiTime
    ? clock(aqiTime) + ":" + new Date(aqiTime).toISOString().slice(17, 19)
    : "";
  const temperature =
    temp == null ? "" : (en ? temp.toFixed(1) : fmt(temp)) + " °C";
  const humidity =
    hum == null ? "" : t("Độ ẩm ", "Humidity ") + Math.round(hum) + "%";
  const add = () => go(2, "new");
  const theme = skyColors(now);
  const select = (f) => setScreen({ time: f.time });
  const when = (f) =>
    hourLabel(f.time, en) + " " + dayLabel(f.time, now, en).toLowerCase();
  const highlight = warning || (!outings.length && best);
  const headline = warning
    ? t("Dự báo bụi cao", "High dust forecast")
    : t("Giờ ít bụi nhất", "Lowest dust forecast");
  const whenText = highlight
    ? (width < 360 || p.large ? "" : t("Khoảng ", "Around ")) + when(highlight)
    : "";
  const [reader, notify] = useState("");
  const [speaking, setSpeaking] = useState(false);
  useEffect(
    () => () => {
      Speech.stop().catch(() => {});
    },
    [],
  );
  async function listen() {
    const failed = () => {
      setSpeaking(false);
      notify(
        t(
          "Chưa phát được giọng đọc trên thiết bị này.",
          "Speech is unavailable on this device.",
        ),
      );
    };
    try {
      notify("");
      if (speaking) {
        await Speech.stop();
        setSpeaking(false);
        return;
      }
      setSpeaking(true);
      Speech.speak(
        "Thanh Khê, Đà Nẵng. " +
          status +
          (aqi == null
            ? ""
            : t(". AQI ước tính từ PM2.5 ", ". Estimated PM2.5 AQI ") +
              aqi +
              t(" lúc ", " at ") +
              readingTime) +
          (temperature ? ". " + temperature : "") +
          (humidity ? ". " + humidity : "") +
          ". " +
          summary +
          (highlight
            ? " " +
              headline +
              ". " +
              whenText +
              ". AQI " +
              forecastAqi(highlight) +
              "."
            : "") +
          outings
            .map(({ preview }) => " " + preview.title + ". " + preview.summary)
            .join(""),
        {
          language: en ? "en-US" : "vi-VN",
          onDone: () => setSpeaking(false),
          onStopped: () => setSpeaking(false),
          onError: failed,
        },
      );
    } catch {
      failed();
    }
  }

  return (
    <ScrollView
      ref={scroll}
      onContentSizeChange={showSavedRow}
      style={{ backgroundColor: theme.base }}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ flexGrow: 1, paddingBottom: compact ? 8 : 16 }}
      refreshControl={
        <RefreshControl
          refreshing={busy}
          onRefresh={reload}
          tintColor={white}
        />
      }
    >
      <View
        style={{
          backgroundColor: theme.top,
          minHeight: compact ? 315 : 330,
          flexGrow: 1,
          alignItems: "center",
          paddingTop: 10,
          paddingBottom: outings.length >= 2 ? 102 : compact ? 139 : 166,
        }}
      >
        <Scenery polluted={alert || index >= 3} now={now} />
        <View style={[s.row, { alignSelf: "stretch", paddingHorizontal: 16 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              speaking
                ? t("Dừng đọc", "Stop reading")
                : t("Nghe tóm tắt", "Read summary")
            }
            style={s.round}
            onPress={listen}
          >
            <Icon color={white} name={speaking ? "square" : "volume-2"} />
          </Pressable>
          <Row style={{ flex: 1, justifyContent: "center", gap: 5 }}>
            <Icon name="map-pin" color={white} size={16} />
            <T
              bold
              color={white}
              size={16}
              style={{ flexShrink: 1, textAlign: "center" }}
            >
              Thanh Khê, Đà Nẵng
            </T>
          </Row>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              t("Thông báo", "Notifications") +
              (inbox.unread
                ? " · " + inbox.unread + t(" chưa đọc", " unread")
                : "")
            }
            style={s.round}
            onPress={() => setScreen({ inbox: true })}
          >
            <Icon name="bell" color={white} size={21} />
            {inbox.unread > 0 && (
              <View
                style={{
                  position: "absolute",
                  top: -3,
                  right: -3,
                  borderRadius: 12,
                  backgroundColor: "#ffab85",
                  minWidth: 20,
                  paddingHorizontal: 4,
                  minHeight: 20,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{ fontSize: 12, fontWeight: "700", color: "#182d43" }}
                >
                  {inbox.unread > 99 ? "99+" : inbox.unread}
                </Text>
              </View>
            )}
          </Pressable>
        </View>
        <View
          style={{
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 22,
            paddingTop: height < 805 || outings.length >= 2 ? 12 : 26,
          }}
        >
          {aqi != null ? (
            <AqiBadge value={aqi} index={index} large />
          ) : (
            <T color="#e4f2ff" size={16}>
              {t("Chất lượng không khí", "Air quality")}
            </T>
          )}
          <T
            size={width < 360 || status.length > 13 ? 34 : 46}
            color={white}
            style={{
              fontWeight: "600",
              textAlign: "center",
              letterSpacing: -1.3,
              lineHeight: undefined,
            }}
          >
            {status}
          </T>
          {(!!temperature || !!humidity) && (
            <Row
              style={{
                justifyContent: "center",
                flexWrap: "wrap",
                columnGap: 16,
              }}
            >
              {!!temperature && (
                <Row style={{ gap: 4 }}>
                  <Icon name="thermometer" color="#d4edff" size={16} />
                  <T bold size={15} color={white}>
                    {temperature}
                  </T>
                </Row>
              )}
              {!!humidity && (
                <Row style={{ gap: 4 }}>
                  <Icon name="droplet" color="#d4edff" size={16} />
                  <T bold size={15} color={white}>
                    {humidity}
                  </T>
                </Row>
              )}
            </Row>
          )}
          <T
            size={compact ? 15 : 17}
            style={{
              maxWidth: compact ? 228 : 255,
              textAlign: "center",
              marginTop: 6,
            }}
            color={white}
          >
            {summary}
          </T>
          {!!reader && (
            <T size={14} color={white}>
              {reader}
            </T>
          )}
          {index < 0 && !alert && !!hours.length && (
            <Pressable
              accessibilityRole="button"
              onPress={reload}
              disabled={busy}
              style={[s.row, { minHeight: 44 }]}
            >
              <Icon name="refresh-cw" color={white} />
              <T color={white} bold>
                {busy
                  ? t("Đang cập nhật…", "Updating…")
                  : t("Thử lại", "Retry")}
              </T>
            </Pressable>
          )}
        </View>
      </View>
      <View style={{ gap: compact ? 8 : 12, paddingHorizontal: 16 }}>
        {warning && (
          <Pressable
            accessibilityRole="button"
            onPress={() => select(warning)}
            style={[s.row, s.outlookRow, { backgroundColor: "#663817" }]}
          >
            <Icon name="alert-triangle" color="#ffdaa3" size={23} />
            <View style={{ flex: 1 }}>
              <T color={white} bold size={17}>
                {headline}
              </T>
              <T color="#ffe3bf">
                {whenText} · AQI {forecastAqi(warning)}
              </T>
            </View>
            <Icon name="chevron-right" color={white} />
          </Pressable>
        )}
        {!!hours.length ? (
          <ForecastStrip
            key={hours[0].issued}
            {...{ hours, now, en, large: p.large, select }}
            showAll={() => setScreen({ list: true })}
          />
        ) : (
          <View style={[s.row, s.outlookRow]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setScreen({ list: true })}
            >
              <T color={theme.tint} bold>
                {t("Tất cả", "See all")}
              </T>
            </Pressable>
            <T color={white} style={{ flex: 1 }}>
              {error
                ? t(
                    "Cần kết nối để xem dự báo.",
                    "Go online to see the forecast.",
                  )
                : t("Chưa có dự báo mới.", "No recent forecast.")}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Cập nhật lại", "Refresh")}
              disabled={busy}
              style={s.round}
              onPress={reload}
            >
              <Icon color={white} name="refresh-cw" />
            </Pressable>
          </View>
        )}
        {!outings.length && !warning && best && (
          <Pressable
            accessibilityRole="button"
            onPress={() => select(best)}
            style={({ pressed }) => [
              s.row,
              s.outlookRow,
              compact && { paddingVertical: 10 },
              { opacity: pressed ? 0.65 : 1 },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <T size={14} color="#c8dfef">
                {headline}
              </T>
              <T bold size={18} color={white}>
                {whenText}
              </T>
            </View>
            <AqiBadge
              value={forecastAqi(best)}
              index={forecastLevel(best)}
              large={p.large}
            />
            <Icon name="chevron-right" color={theme.tint} />
          </Pressable>
        )}
        {outings.length ? (
          <OutingList
            items={outings}
            focusId={focusId}
            focusRow={focusRow}
            now={now}
            en={en}
            home
            onAdd={add}
            onSelect={(item) => setScreen({ plan: item.id })}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Thêm hoạt động", "Add activity")}
            style={[s.row, { alignSelf: "center", minHeight: 44 }]}
            onPress={add}
          >
            <Icon name="plus-circle" color={theme.tint} />
            <T color={white} bold>
              {t("Thêm hoạt động", "Add activity")}
            </T>
          </Pressable>
        )}
      </View>
      <ForecastSheet
        inbox={inbox}
        request={station.request}
        {...{ hours, now, p, screen, setScreen, ask, alert }}
      >
        {selected && (
          <View style={s.card}>
            <T bold size={18}>
              {selected.preview.title}
            </T>
            <T color={muted}>
              {selected.duration} {t("phút", "min")}
            </T>
            <T>{selected.preview.summary}</T>
            <T>{selected.preview.tip}</T>
            {selected.state === "upcoming" &&
              !selected.preview.outsideForecast &&
              selected.flex &&
              !["Đón con", "Đi làm"].includes(selected.activity) &&
              fresh(data, now) &&
              hours.length > 0 &&
              !alert && (
                <Planner
                  key={selected.id}
                  {...{ station, t, reminder }}
                  p={{ ...p, ...selected }}
                  change={(changes) => change({ ...selected, ...changes })}
                />
              )}
            {selected.state === "upcoming" &&
              !selected.preview.outsideForecast && (
                <Btn
                  title={t("Hỏi về hoạt động này", "Ask about this activity")}
                  icon="message-circle"
                  action={() => {
                    setScreen(null);
                    ask(null, selected);
                  }}
                />
              )}
            {selected.state === "upcoming" && (
              <Btn
                title={t("Sửa hoạt động", "Edit activity")}
                icon="edit-2"
                action={() => {
                  setScreen(null);
                  go(2, selected.id);
                }}
              />
            )}
            {selected.state === "upcoming" && autoRemind && (
              <T color={green}>
                {t("Đã bật nhắc lịch tự động", "Automatic reminders enabled")}
              </T>
            )}
            {selected.state === "upcoming" &&
              !autoRemind &&
              Platform.OS !== "web" && (
                <Btn
                  title={
                    reminder
                      ? t("Xem lời nhắc", "View reminder")
                      : t("Nhắc trước khi đi", "Remind me")
                  }
                  icon="bell"
                  action={() => {
                    setScreen(null);
                    reminder ? go(2) : remind({ ...selected, lead: p.lead });
                  }}
                />
              )}
            <DeleteSchedule
              key={selected.id}
              repeating={!!selected.repeat}
              t={t}
              onDelete={() => {
                setScreen(null);
                apply({
                  ...p,
                  outings: p.outings.filter((item) => item.id !== selected.id),
                });
              }}
            />
          </View>
        )}
      </ForecastSheet>
    </ScrollView>
  );
}
function RepeatSelect({ value = [], onChange, t }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const labels = t(
    [
      "Mỗi Thứ Hai",
      "Mỗi Thứ Ba",
      "Mỗi Thứ Tư",
      "Mỗi Thứ Năm",
      "Mỗi Thứ Sáu",
      "Mỗi Thứ Bảy",
      "Mỗi Chủ Nhật",
    ],
    [
      "Every Monday",
      "Every Tuesday",
      "Every Wednesday",
      "Every Thursday",
      "Every Friday",
      "Every Saturday",
      "Every Sunday",
    ],
  );
  const short = t(
    ["T2", "T3", "T4", "T5", "T6", "T7", "CN"],
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  );
  const summary = !value.length
    ? t("Không lặp lại", "Never")
    : value.length === 7
      ? t("Hằng ngày", "Every day")
      : value.join() === "0,1,2,3,4"
        ? t("Thứ Hai đến Thứ Sáu", "Weekdays")
        : value.join() === "5,6"
          ? t("Cuối tuần", "Weekends")
          : value.map((n) => short[n]).join(", ");
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[s.row, { minHeight: 48, gap: 8 }]}
      >
        <Icon name="repeat" />
        <T bold>{t("Lặp lại", "Repeat")}</T>
        <T style={{ flex: 1, textAlign: "right" }}>{summary}</T>
        <Icon name="chevron-right" />
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#04172c99",
            justifyContent: "center",
            alignItems: "center",
            padding: 16,
          }}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessibilityLabel={t("Đóng", "Close")}
          />
          <View
            style={{
              width: "100%",
              maxWidth: 430,
              maxHeight: "90%",
              padding: 16,
              borderRadius: 26,
              backgroundColor: "#1c1c1e",
              gap: 16,
            }}
          >
            <Row>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Quay lại", "Back")}
                onPress={close}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: "#303033",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="chevron-left" color={white} size={24} />
              </Pressable>
              <T
                bold
                color={white}
                size={18}
                style={{ flex: 1, textAlign: "center" }}
              >
                {t("Lặp lại", "Repeat")}
              </T>
              <View style={{ width: 40 }} />
            </Row>
            <ScrollView
              style={{ borderRadius: 18, backgroundColor: "#2c2c2e" }}
            >
              {labels.map((label, i) => {
                const checked = value.includes(i);
                return (
                  <Pressable
                    key={i}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={label}
                    onPress={() =>
                      onChange(
                        checked
                          ? value.filter((n) => n !== i)
                          : [...value, i].sort(),
                      )
                    }
                    style={({ pressed }) => [
                      s.row,
                      {
                        minHeight: 52,
                        paddingHorizontal: 16,
                        paddingVertical: 10,
                        backgroundColor: pressed ? "#39393d" : "transparent",
                        borderTopWidth: i ? StyleSheet.hairlineWidth : 0,
                        borderColor: "#47474a",
                      },
                    ]}
                  >
                    <T color={white} style={{ flex: 1 }}>
                      {label}
                    </T>
                    {checked && <Icon name="check" size={22} color="#ff9f0a" />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function OutingEditor({ initial, draft, station, save, submit, back, tr }) {
  const [plan, setPlan] = useState(() => ({
    ...initial,
    target: initial.target ?? timeOnDay(initial.time, station.now),
    activity: nameOf(initial.activity, draft.en),
  }));
  const shortcuts = [0, 1, 3];
  const [showMore, setShowMore] = useState(false);
  const edit = (part) => {
    setPlan((prev) => ({
      ...prev,
      ...part,
      target: timeOnDay(part.time ?? prev.time, part.target ?? prev.target),
    }));
  };
  const activity = activityName(plan.activity);
  const durationLabel =
    activity === "Đón con"
      ? tr("Chờ (phút)", "Wait (min)")
      : tr("Thời lượng (phút)", "Duration (min)");
  const first = nextOccurrence(plan, station.now + 1);
  const preview = outingPreview(station, { ...draft, ...first, activity });
  const next = saveOuting(draft.outings, plan, station.now);
  const adding = !plan.id;
  return (
    <ScrollView
      contentContainerStyle={s.stack}
      keyboardShouldPersistTaps="handled"
    >
      <Row>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Quay lại", "Back")}
          onPress={back}
          style={s.round}
        >
          <Icon name="arrow-left" color={white} />
        </Pressable>
        <T bold size={22} color={white} style={{ flex: 1 }}>
          {adding
            ? tr("Thêm hoạt động", "Add activity")
            : tr("Sửa hoạt động", "Edit activity")}
        </T>
      </Row>
      <View style={s.card}>
        <T bold size={17}>
          {tr("Bạn định làm gì?", "What are you planning?")}
        </T>
        <TextInput
          accessibilityLabel={tr("Tên hoạt động", "Activity name")}
          placeholder={tr(
            "Ví dụ: Đi chợ, tưới cây…",
            "E.g. Gardening, shopping…",
          )}
          placeholderTextColor={muted}
          style={s.input}
          value={plan.activity}
          maxLength={48}
          returnKeyType="done"
          onChangeText={(value) => edit({ activity: value })}
        />
        <Row style={{ flexWrap: "wrap" }}>
          {activities.map(
            (a, i) =>
              (showMore || shortcuts.includes(i) || a === activity) && (
                <Btn
                  key={a}
                  icon={activitiesIcons[i]}
                  title={nameOf(a, draft.en)}
                  selected={a === activity}
                  action={() => {
                    Keyboard.dismiss();
                    edit({
                      activity: a === activity ? "" : nameOf(a, draft.en),
                    });
                  }}
                />
              ),
          )}
          <Btn
            icon={showMore ? "chevron-up" : "chevron-down"}
            title={showMore ? tr("Thu gọn", "Less") : tr("Xem thêm", "More")}
            action={() => setShowMore(!showMore)}
          />
        </Row>
        <T size={13} bold>
          {tr("Ngày đi · giờ Việt Nam", "Date · Vietnam time")}
        </T>
        <DateSelect
          value={plan.target}
          now={station.now}
          t={tr}
          onChange={(target) => edit({ target })}
        />
        <Row style={{ alignItems: "flex-end" }}>
          <TimeSelect
            label={tr("Giờ đi", "Departure")}
            value={plan.time}
            t={tr}
            onChange={(time) => edit({ time })}
          />
          <View style={{ flex: 1 }}>
            <T size={13} bold>
              {durationLabel}
            </T>
            <TextInput
              accessibilityLabel={durationLabel}
              value={String(plan.duration || "")}
              style={s.input}
              maxLength={3}
              keyboardType="number-pad"
              onChangeText={(value) =>
                edit({ duration: Number(value.replace(/\D/g, "")) })
              }
            />
          </View>
        </Row>
        <RepeatSelect
          value={plan.repeat}
          t={tr}
          onChange={(repeat) => edit({ repeat })}
        />
        {!!plan.repeat?.length && (
          <T size={13}>
            {tr("Lần tới", "Next")} · {fullDate(first.target)} · {plan.time}
          </T>
        )}
        {!plan.duration || plan.duration > 720 ? (
          <T color="#99451a">
            {tr(
              "Chọn thời lượng từ 1 đến 720 phút.",
              "Use a duration of 1 to 720 minutes.",
            )}
          </T>
        ) : (
          preview &&
          !next && (
            <T color="#99451a">
              {tr(
                "Hoạt động này đã có trong lịch vào giờ đó.",
                "This activity is already scheduled at that time.",
              )}
            </T>
          )
        )}
        {!["Đón con", "Đi làm"].includes(activity) && (
          <Toggle
            title={tr("Gợi ý giờ ít bụi hơn", "Suggest less dusty times")}
            on={plan.flex}
            change={(flex) => edit({ flex })}
          />
        )}
      </View>
      {preview && (
        <View style={[s.card, { backgroundColor: light, gap: 6 }]}>
          <Row>
            <Icon name="clock" />
            <T size={16} bold style={{ flex: 1 }}>
              {preview.title}
            </T>
          </Row>
          <T>{preview.summary}</T>
          <T>{preview.tip}</T>
        </View>
      )}
      <Btn
        primary
        icon={adding ? "plus" : "check"}
        disabled={!next}
        title={
          adding
            ? tr("Thêm vào lịch", "Add to schedule")
            : tr("Lưu thay đổi", "Save changes")
        }
        action={() =>
          submit({ outings: next }, plan.id ?? next[next.length - 1].id)
        }
      />
      {!adding && (
        <DeleteSchedule
          repeating={!!initial.repeat}
          t={tr}
          onDelete={() =>
            submit({
              outings: draft.outings.filter((item) => item.id !== plan.id),
            })
          }
        />
      )}
      <T size={13} color="#e1efff">
        {save
          ? tr(
              "Lịch được lưu trên máy.",
              "Your schedule is saved on this device.",
            )
          : tr(
              "Chỉ hiện trong lần mở này. Để giữ lịch, bật lưu trong Của tôi → Lưu và xóa dữ liệu.",
              "Session only. To keep activities, enable saving in My plan → Data and storage.",
            )}
      </T>
    </ScrollView>
  );
}

function Profile({
  openPlan,
  p,
  apply,
  reset,
  reminder,
  remind,
  remove,
  station,
  autoRemind,
  toggleReminders,
}) {
  const tr = (v, e) => (p.en ? e : v);
  const [draft, set] = useState(p);
  const [save, setSave] = useState(!!p.saved);
  const [consent, setConsent] = useState(!!p.consent);
  const patch = (part) => set({ ...draft, ...part });
  const [editing, setEditing] = useState(() =>
    openPlan === "new"
      ? newOuting()
      : upcoming(draft.outings, station.now).find(
          (item) => item.id === openPlan,
        ),
  );
  const submit = (changes = {}, focusId) =>
    apply(
      {
        ...draft,
        ...changes,
        name: draft.name.trim(),
        saved: save,
        consent:
          save && consent && (draft.sensitive || draft.group === "sensitive"),
      },
      focusId,
    );
  const dirty =
    save !== !!p.saved ||
    consent !== !!p.consent ||
    Object.keys(draft).some((k) => draft[k] !== p[k]);
  if (editing?.id && editing.target <= station.now) {
    const preview = outingPreview(station, { ...draft, ...editing });
    return (
      <ScrollView contentContainerStyle={s.stack}>
        <View style={s.card}>
          <T bold size={18}>
            {preview.title}
          </T>
          <T>{preview.summary}</T>
          <T>
            {tr(
              "Chỉ có thể sửa lịch chưa bắt đầu.",
              "Only upcoming activities can be edited.",
            )}
          </T>
          <Btn
            icon="arrow-left"
            title={tr("Quay lại", "Back")}
            action={() => setEditing(null)}
          />
          <DeleteSchedule
            t={tr}
            onDelete={() =>
              submit({
                outings: draft.outings.filter((item) => item.id !== editing.id),
              })
            }
          />
        </View>
      </ScrollView>
    );
  }
  if (editing)
    return (
      <OutingEditor
        initial={editing}
        {...{ draft, station, save, submit, tr }}
        back={() => setEditing(null)}
      />
    );
  return (
    <ProfilePanel.Provider value={skyColors(station.now).panel}>
      <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={s.stack}
          keyboardShouldPersistTaps="handled"
        >
          <T
            size={24}
            bold
            color={white}
            style={{ textAlign: "center", marginVertical: 6 }}
          >
            {p.name ? tr("Chào ", "Hello ") + p.name : tr("Của tôi", "My plan")}
          </T>
          <Section
            icon="user"
            title={tr("Thông tin của tôi", "About me")}
            hint={
              draft.name ||
              tr("Để nhận lời khuyên phù hợp", "Personalize advice")
            }
          >
            <T bold>{tr("Tên gọi của bạn", "Your name")}</T>
            <TextInput
              style={[s.input, s.profileInput]}
              placeholderTextColor="#dceeff"
              accessibilityLabel={tr("Tên gọi của bạn", "Your name")}
              placeholder={tr("Không bắt buộc", "Optional")}
              value={draft.name}
              maxLength={22}
              onChangeText={(name) => patch({ name })}
            />

            <T bold>
              {tr(
                "Bạn muốn nhận lời khuyên cho ai?",
                "Who is this advice for?",
              )}
            </T>
            <Row style={{ flexWrap: "wrap" }}>
              {Object.entries(groups).map(([group, pair]) => (
                <Btn
                  key={group}
                  title={pair[+p.en]}
                  selected={group === draft.group}
                  action={() => patch({ group })}
                />
              ))}
            </Row>
            <Toggle
              title={tr("Tôi nhạy cảm với bụi", "Sensitive to dust")}
              on={draft.sensitive}
              change={(sensitive) => patch({ sensitive })}
            />
          </Section>
          <Section
            icon="type"
            title={tr("Ngôn ngữ và cỡ chữ", "Language and text size")}
          >
            <Toggle
              title="English"
              on={draft.en}
              change={(en) => patch({ en })}
            />
            <Toggle
              title={tr("Chữ lớn", "Large text")}
              on={draft.large}
              change={(large) => patch({ large })}
            />
          </Section>
          <Section
            icon="bell"
            title={tr("Nhắc lịch", "Activity reminders")}
            hint={
              reminder?.label ||
              tr("Nhắc trước " + p.lead + " phút", p.lead + " minutes before")
            }
          >
            {Platform.OS === "web" ? (
              <T>
                {tr(
                  "Bật nhắc lịch trên ứng dụng điện thoại.",
                  "Enable reminders on the phone app.",
                )}
              </T>
            ) : (
              autoRemind !== null && (
                <Toggle
                  title={tr(
                    "Tự động nhắc trước mỗi lịch",
                    "Remind me before each activity",
                  )}
                  on={autoRemind}
                  change={toggleReminders}
                />
              )
            )}
            {reminder && (
              <Btn
                title={tr("Hủy lời nhắc riêng", "Cancel one-time reminder")}
                action={remove}
              />
            )}
          </Section>
          <Section
            icon="book-open"
            title={tr("Thời gian tiếp xúc bụi", "Exposure diary")}
          >
            <Journal station={station} p={p} t={tr} />
          </Section>
          <Section
            icon="lock"
            title={tr("Lưu và xóa dữ liệu", "Data and storage")}
          >
            {!!p.outings.length && (
              <DeleteSchedule
                all
                t={tr}
                onDelete={() => apply({ ...p, outings: [] })}
              />
            )}
            <Toggle
              title={tr(
                "Lưu lịch, trò chuyện và tùy chọn trên máy",
                "Save schedule, chat and settings locally",
              )}
              on={save}
              change={setSave}
            />
            {save && (draft.sensitive || draft.group === "sensitive") && (
              <Toggle
                title={tr(
                  "Lưu mức nhạy cảm với bụi trên máy",
                  "Save sensitivity on this device",
                )}
                on={consent}
                change={setConsent}
              />
            )}
            <T size={13} color={white}>
              {tr(
                "Không cần tài khoản. Dữ liệu nằm trên thiết bị này. Tắt và áp dụng để xóa bản lưu lịch, trò chuyện và tùy chọn. Nhật ký ghi tay được lưu riêng.",
                "No account needed. Turn off and apply to erase stored schedules, chat and settings. Manual diary entries are separate.",
              )}
            </T>
            <Btn
              title={tr(
                "Xóa lịch, chat, lời nhắc và thông báo",
                "Clear schedule, chat, reminders and notifications",
              )}
              icon="trash-2"
              action={reset}
            />
          </Section>
        </ScrollView>
        {dirty && (
          <View style={{ paddingHorizontal: 18, paddingVertical: 10 }}>
            <Btn
              primary
              title={tr("Áp dụng thay đổi", "Apply changes")}
              action={() => submit()}
            />
          </View>
        )}
      </View>
    </ProfilePanel.Provider>
  );
}
function Chat({ messages, ask, clear, thinking, en, station, ctx, reminder }) {
  const large = React.useContext(LargeText);
  const last = messages[messages.length - 1];
  const canRemind =
    Platform.OS !== "web" &&
    !reminder &&
    ctx?.target - ctx?.lead * 60000 > station.now;
  const options =
    ctx && last?.chips
      ? last.chips.filter((chip) => canRemind || intent(chip) !== "remind")
      : suggestions(ctx, last?.kind, en, station.now, false);
  const stamp = station.data?.latest?.time;
  const tr = (v, e) => (en ? e : v);
  const [text, set] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [expanded, setExpanded] = useState(null);
  useEffect(() => setExpanded(null), [messages.length]);
  const canSuggest = !!messages.length && !thinking && options.length > 0;
  const scroll = useRef();
  const offline = station.error || !fresh(station.data, station.now);
  const starters = [
    ["wind", tr("Không khí bây giờ thế nào?", "Air quality now?")],
    ["clock", tr("Giờ nào ít bụi nhất?", "When is the best time to go out?")],
    ["activity", tr("Đi bộ bây giờ có ổn không?", "Can I walk now?")],
  ];
  const send = () => {
    if (text.trim() && !thinking) {
      setShowOptions(false);
      ask(text);
      set("");
    }
  };
  return (
    <View
      style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 10, gap: 10 }}
    >
      <Row style={{ minHeight: 44, paddingHorizontal: 48 }}>
        {!!messages.length && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("Bắt đầu lại", "Restart")}
            onPress={() => {
              set("");
              setShowOptions(false);
              clear();
            }}
            style={[s.round, { position: "absolute", left: 0 }]}
          >
            <Icon name="rotate-ccw" color={white} />
          </Pressable>
        )}
        <T
          bold
          size={21}
          color={white}
          style={{ flex: 1, textAlign: "center" }}
        >
          {tr("Trợ lý Nhịp Thở", "Nhịp Thở assistant")}
        </T>
      </Row>
      {offline && (
        <Row
          style={{ backgroundColor: "#fff1d9", borderRadius: 14, padding: 10 }}
        >
          <Icon name="wifi-off" color="#93530e" size={16} />
          <T style={{ flex: 1 }} color="#774109" size={13}>
            {station.busy
              ? tr("Đang cập nhật…", "Updating…")
              : stamp
                ? tr(
                    "Chưa có dữ liệu mới. Đang dùng bản đã lưu.",
                    "Using saved readings. No recent update.",
                  )
                : tr(
                    "Chưa kết nối trạm. Bạn vẫn có thể tra cứu.",
                    "Station offline. Reference answers still work.",
                  )}
          </T>
          <Btn
            title={tr("Thử lại", "Retry")}
            disabled={station.busy}
            action={station.reload}
          />
        </Row>
      )}
      <ScrollView
        ref={scroll}
        onContentSizeChange={() =>
          messages.length && expanded === null && scroll.current?.scrollToEnd()
        }
        contentContainerStyle={{ gap: 12, paddingVertical: 4, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        {!messages.length && (
          <View
            style={{
              gap: 10,
              marginTop: "auto",
              paddingTop: 32,
              paddingBottom: 12,
            }}
          >
            <T
              size={19}
              bold
              color={white}
              style={{
                textAlign: "center",
                marginBottom: 6,
                textShadowColor: "#092748",
                textShadowOffset: { width: 0, height: 1 },
                textShadowRadius: 5,
              }}
            >
              {tr("Bạn định ra ngoài lúc nào?", "When are you heading out?")}
            </T>
            {starters.map(([icon, q]) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                onPress={() => ask(q)}
                style={({ pressed }) => [
                  s.row,
                  s.skyPanel,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Icon name={icon} color="#b2f4e3" />
                <T bold size={15} color={white} style={{ flex: 1 }}>
                  {q}
                </T>
                <Icon name="arrow-up-right" color="#c2d6e8" size={16} />
              </Pressable>
            ))}
            <T color={white} size={13} style={{ textAlign: "center" }}>
              {tr(
                "Thông tin tham khảo quanh trạm Thanh Khê.",
                "For reference near the Thanh Khê station.",
              )}
            </T>
          </View>
        )}
        {messages.map(({ user, text, details, aqi, at }, i) => (
          <View
            key={i}
            style={[
              s.skyPanel,
              {
                alignSelf: user ? "flex-end" : "flex-start",
                paddingVertical: 11,
                paddingHorizontal: 14,
                maxWidth: user ? "85%" : "96%",
                borderBottomRightRadius: user ? 4 : 20,
                borderBottomLeftRadius: user ? 20 : 4,
                backgroundColor: user ? mint : "#092748ed",
              },
            ]}
          >
            <Text
              selectable
              style={{
                fontSize: large ? 19 : 16,
                lineHeight: large ? 28 : 24,
                color: user ? ink : white,
              }}
            >
              {details && expanded === i ? details : text}
            </Text>
            {!!at && !user && (
              <T color="#bcd5e8" size={12}>
                {clock(at) + " · " + fullDate(at)}
              </T>
            )}
            {!!details && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: expanded === i }}
                onPress={() => setExpanded(expanded === i ? null : i)}
                style={[
                  s.row,
                  { minHeight: 44, marginVertical: -8, flexWrap: "wrap" },
                ]}
              >
                <T size={14} bold color="#b2f4e3">
                  {expanded === i
                    ? tr("Thu gọn", "Show less")
                    : tr("Xem chi tiết", "Details")}
                </T>
                <Icon
                  color="#b2f4e3"
                  name={expanded === i ? "chevron-up" : "chevron-down"}
                  size={16}
                />
                {aqi && expanded !== i && (
                  <Row style={{ marginLeft: "auto" }}>
                    <T size={13} color="#d4edff">
                      {aqi.label}
                    </T>
                    <AqiBadge
                      value={aqi.value}
                      index={level(aqi.value)}
                      large={large}
                    />
                  </Row>
                )}
              </Pressable>
            )}
          </View>
        ))}
        {thinking && <ActivityIndicator color="#b2f4e3" />}
        {canSuggest && showOptions && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {options.map((q) => (
              <Btn
                key={q}
                title={q}
                action={() => {
                  setShowOptions(false);
                  ask(q);
                }}
              />
            ))}
          </View>
        )}
      </ScrollView>
      <Row>
        {canSuggest && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("Gợi ý câu hỏi", "Suggested questions")}
            accessibilityState={{ expanded: showOptions }}
            onPress={() => setShowOptions((open) => !open)}
            style={{
              width: 44,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name={showOptions ? "x" : "plus-circle"}
              size={23}
              color="#b2f4e3"
            />
          </Pressable>
        )}
        <TextInput
          accessibilityLabel={tr("Câu hỏi", "Question")}
          onFocus={() => setShowOptions(false)}
          value={text}
          placeholder={tr("Bạn muốn hỏi gì?", "Ask about plans, dust, AQI…")}
          placeholderTextColor="#c2d6e8"
          selectionColor="#a6f8df"
          maxLength={500}
          style={[
            s.input,
            {
              flex: 1,
              color: white,
              backgroundColor: "#082744ce",
              borderColor: "#ffffff55",
              borderRadius: 24,
            },
          ]}
          onChangeText={set}
          returnKeyType="send"
          onSubmitEditing={send}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Gửi", "Send")}
          onPress={send}
          disabled={thinking || !text.trim()}
          style={[
            s.btn,
            {
              borderColor: "#ffffff30",
              borderRadius: 24,
              width: 48,
              height: 48,
              backgroundColor:
                thinking || !text.trim() ? "#ffffff22" : "#b2f4e3",
            },
          ]}
        >
          <Icon
            name="send"
            color={thinking || !text.trim() ? "#c2d6e8" : ink}
          />
        </Pressable>
      </Row>
    </View>
  );
}
const chatKey = "@nhiptho/chat";
const key = "@nhiptho/profile",
  alarm = "@nhiptho/alarm";
function DustBanner({ dust, en }) {
  if (!dust || dust.status === "normal") return null;
  if (dust.status !== "alert")
    return (
      <View style={{ backgroundColor: "#ffedcc", padding: 10 }}>
        <T size={13} color="#69360c">
          {en
            ? "Live dust monitoring unavailable"
            : "Chưa có số đo mới để cảnh báo bụi tức thời"}
        </T>
      </View>
    );
  const title = dust.spike
    ? en
      ? "Dust spike"
      : "Bụi tăng đột biến"
    : en
      ? "High dust levels"
      : "Nồng độ bụi cao";
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{ backgroundColor: "#941b2f", padding: 12, gap: 4 }}
    >
      <T bold color={white}>
        {en ? "ALERT" : "CẢNH BÁO"} · {title}
      </T>
      <T color={white} size={14}>
        Thanh Khê · {clock(dust.time)}
      </T>
    </View>
  );
}

function Main({ request }) {
  const station = useStation(request);
  const [systemAlerts, setSystemAlerts] = useState(null);
  const [autoRemind, setAutoRemind] = useState(null);
  const [screen, setScreen] = useState(null);
  const [pendingOpen, setPendingOpen] = useState(null);
  const [openPlan, setOpenPlan] = useState(null);
  function go(index, plan = null) {
    setScreen(null);
    setOpenPlan(plan);
    setTab(index);
  }
  const [tab, setTab] = useState(0),
    [p, setP] = useState(loadProfile),
    [messages, setMessages] = useState([]),
    [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState(""),
    [reminder, setReminder] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const chatReady = useRef(false);
  const context = useRef(null),
    generation = useRef(0);
  const alertFailure = () =>
    setNotice(
      p.en
        ? "Check notification permissions."
        : "Không cập nhật được cảnh báo. Hãy kiểm tra quyền thông báo.",
    );
  const inbox = useInbox(setPendingOpen, () =>
    setNotice(
      p.en
        ? "Could not save notification history."
        : "Không lưu được lịch sử thông báo.",
    ),
  );
  function openNotice(item) {
    inbox.mark(item.id, true);
    setTab(0);
    setOpenPlan(null);
    setScreen(destination(item, p.outings));
  }
  useEffect(() => {
    if (!loaded || !pendingOpen) return;
    openNotice(pendingOpen);
    setPendingOpen(null);
  }, [loaded, pendingOpen]);
  useEffect(() => {
    if (Platform.OS === "web") {
      setSystemAlerts(false);
      return;
    }
    AsyncStorage.getItem(outingKey)
      .then((v) => setAutoRemind(v === "on"))
      .catch(alertFailure);
    notificationPermission(true)
      .then(() => setSystemAlerts(true))
      .catch(() => setSystemAlerts(false));
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active")
        notificationPermission()
          .then(() => setSystemAlerts(true))
          .catch(() => setSystemAlerts(false));
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (
      !loaded ||
      !inbox.ready ||
      systemAlerts === null ||
      !station.forecastData ||
      station.error ||
      station.busy ||
      Date.now() - station.forecastData.cachedAt >= minute
    )
      return;
    if (systemAlerts)
      syncWarnings(station.forecastData, true, p.en, inbox.dispatch).catch(
        alertFailure,
      );
    else
      for (const { f, at } of warnings(station.forecastData, Date.now())) {
        if (at <= Date.now())
          inbox.add({
            identifier: "node01-forecast-" + Date.parse(f.time),
            content: forecastMessage(f, p.en),
          });
      }
  }, [
    loaded,
    inbox.ready,
    systemAlerts,
    station.forecastData,
    station.error,
    station.busy,
    p.en,
  ]);
  async function toggleReminders(on) {
    try {
      if (on) {
        await notificationPermission(true);
        setSystemAlerts(true);
      }
      await AsyncStorage.setItem(outingKey, on ? "on" : "off");
      setAutoRemind(on);
      setNotice("");
    } catch {
      alertFailure();
    }
  }
  const reminderDay = timeOnDay("00:00", station.now);
  useEffect(() => {
    if (
      !loaded ||
      !inbox.ready ||
      autoRemind === null ||
      (autoRemind && systemAlerts !== true)
    )
      return;
    syncOutings(p, autoRemind, reminder, inbox.dispatch).catch(alertFailure);
  }, [loaded, inbox.ready, p, autoRemind, reminder, systemAlerts, reminderDay]);
  useEffect(() => {
    if (loaded && inbox.ready && systemAlerts !== null && station.dust)
      checkLive(
        station.data,
        station.dust,
        p.en,
        systemAlerts,
        inbox.add,
      ).catch(alertFailure);
  }, [loaded, inbox.ready, systemAlerts, station.dust, station.data, p.en]);
  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(key),
      AsyncStorage.getItem(alarm),
      AsyncStorage.getItem(chatKey),
    ])
      .then(async ([a, b, chat]) => {
        if (chat && (!a || JSON.parse(a).saved !== false)) {
          const history = JSON.parse(chat);
          if (!Array.isArray(history)) throw new Error("Invalid chat history");
          setMessages(history);
        }
        if (b && JSON.parse(b).time > Date.now()) setReminder(JSON.parse(b));
        if (a) {
          const raw = JSON.parse(a);
          const profile = loadProfile(raw);
          setP(profile);
          // Persist the date assigned to legacy clock-only entries just once.
          if (
            raw.distance ||
            profile.outings.some(
              (item, i) => item.target !== raw.outings?.[i]?.target,
            )
          )
            await AsyncStorage.setItem(key, JSON.stringify(profile));
        }
        chatReady.current = true;
      })
      .catch(() => setNotice("Không đọc được thông tin trên máy."))
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (reminder && reminder.time <= station.now) setReminder(null);
  }, [station.now, reminder]);
  useEffect(() => {
    if (!loaded || !chatReady.current) return;
    const write =
      p.saved && messages.length
        ? AsyncStorage.setItem(chatKey, JSON.stringify(messages))
        : AsyncStorage.removeItem(chatKey);
    write.catch(() => setNotice("Không lưu được lịch sử trò chuyện trên máy."));
  }, [messages, p.saved, loaded]);
  const clear = () => {
    generation.current++;
    context.current = null;
    setMessages([]);
    setThinking(false);
  };
  async function remove() {
    try {
      await cancel(reminder?.id, inbox.dispatch);
      setReminder(null);
      await AsyncStorage.removeItem(alarm);
      setNotice("Đã bỏ lời nhắc.");
      return true;
    } catch {
      setNotice("Chưa hủy được lời nhắc. Kiểm tra quyền thông báo.");
      return false;
    }
  }
  async function remind(custom, exact) {
    if (reminder) {
      const msg =
        "Bạn đã có lịch nhắc " +
        reminder.label +
        ". Hãy hủy trong Của tôi trước khi đặt lại.";
      setNotice(msg);
      return msg;
    }
    try {
      const r = await schedule(custom || p, exact, inbox.dispatch);
      setReminder(r);
      await AsyncStorage.setItem(alarm, JSON.stringify(r));
      const msg = "Đã đặt lời nhắc một lần lúc " + r.label + ".";
      setNotice(msg);
      return msg;
    } catch (e) {
      const msg = "Chưa thể xác nhận lời nhắc. " + e.message;
      setNotice(msg);
      return msg;
    }
  }
  async function apply(next, focusId) {
    try {
      if (
        focusId &&
        p.outings.some(
          (item) =>
            item.id === focusId && !item.repeat && item.target <= Date.now(),
        )
      ) {
        setNotice(
          p.en
            ? "This activity has already started."
            : "Lịch đã bắt đầu, không thể sửa.",
        );
        return;
      }
      const deleting = next.outings.length < p.outings.length;
      const cancelLinked =
        reminder?.outingId != null &&
        !next.outings.some(
          (item) =>
            item.id === reminder.outingId &&
            item.target === p.outings.find((old) => old.id === item.id)?.target,
        );
      if (cancelLinked && !(await remove())) return;
      if (next.saved)
        await AsyncStorage.setItem(
          key,
          JSON.stringify({
            ...next,
            sensitive: next.consent && next.sensitive,
            group:
              next.group === "sensitive" && !next.consent
                ? "unknown"
                : next.group,
          }),
        );
      else await AsyncStorage.setItem(key, JSON.stringify({ saved: false }));
      setP(next);
      context.current = null;
      go(0, focusId);
      setNotice(
        deleting
          ? p.en
            ? "Schedule updated."
            : "Đã xóa lịch đã chọn."
          : reminder && !cancelLinked
            ? "Lời nhắc cũ vẫn giữ giờ " + reminder.label + "."
            : "",
      );
      return true;
    } catch {
      setNotice("Không thể cập nhật lịch trên máy.");
    }
  }
  async function ask(message, plan = null) {
    if (thinking) return;
    const token = generation.current;
    const { text, display } = plan
      ? outingQuestion(plan, p.en)
      : { text: message, display: message };
    const last = messages[messages.length - 1];
    const search =
      !plan &&
      !context.current &&
      last?.timeSearch &&
      timeOnDay("00:00", last.at) === timeOnDay("00:00", Date.now())
        ? last.timeSearch
        : null;
    const ctx =
      tab === 0 || !context.current
        ? {
            ...resetContext(p),
            activity: plan?.activity || search?.activity || "",
            timeSearch: search,
            flex: plan?.flex ?? true,
            lastAnswer: context.current?.lastAnswer,
          }
        : context.current;
    go(1);
    setThinking(true);
    setMessages((m) => [...m, { user: true, text: display, at: Date.now() }]);
    const q = clean(text);
    const kind = intent(text, ctx);
    let result, chips, details, aqi;
    if (kind === "reset") {
      clear();
      return;
    }
    if (kind === "remind" && Platform.OS === "web") {
      result = p.en
        ? "Reminders require the phone app."
        : "Bản web không đặt được lời nhắc. Hãy mở Nhịp Thở trên điện thoại.";
      context.current = { ...ctx, waitingForReminder: false };
    } else if (kind === "remind") {
      const exact = parseTime(q);
      context.current = { ...ctx, waitingForReminder: !exact && !ctx.hasTime };
      result =
        !exact && !ctx.hasTime
          ? p.en
            ? "What time should I remind you?"
            : "Bạn muốn mình nhắc lúc mấy giờ?"
          : await remind(ctx, exact);
    } else {
      // Reference questions and follow-ups can use the current snapshot immediately.
      let data = station.data;
      let offline = station.error;
      if (
        !["urgent", "medical", "info"].includes(kind) &&
        !station.error &&
        (!data || Date.now() - data.cachedAt > 65000)
      ) {
        const updated = await station.reload();
        offline = !updated;
        data = updated ?? data;
      }
      if (token !== generation.current) return;
      const reminders =
        Platform.OS !== "web" &&
        !reminder &&
        !["urgent", "medical", "info"].includes(kind) &&
        (await remindersAvailable());
      if (token !== generation.current) return;
      const ans = reply(
        text,
        data,
        { ...ctx, waitingForReminder: false },
        Date.now(),
        { reminders, dustAlert: station.dust?.status === "alert" },
      );
      chips = ans.chips;
      if (
        !offline &&
        station.dust?.status !== "alert" &&
        ans.facts.brief &&
        !ans.facts.measurementStale
      ) {
        details = ans.text;
        aqi = answerAqi(ans, p.en);
        ans.text = ans.facts.brief;
      }
      context.current = ans.context;
      result =
        offline &&
        data &&
        !["medical", "urgent", "info"].includes(kind) &&
        (ans.facts.points.length ||
          ans.facts.measurement ||
          ans.facts.hourly ||
          ans.facts.followup ||
          ans.facts.trendHours)
          ? (p.en ? "Saved data · " : "Dữ liệu đã lưu · ") +
            clock(data.cachedAt) +
            " " +
            date(data.cachedAt) +
            "\n" +
            ans.text
          : ans.text;
    }
    if (token === generation.current) {
      if (kind === "remind") result = distinct(result, ctx.lastAnswer, p.en);
      context.current = { ...context.current, lastAnswer: result };
      setMessages((m) => [
        ...m,
        {
          text: result,
          kind,
          chips,
          details,
          aqi,
          at: Date.now(),
          timeSearch: context.current.timeSearch,
        },
      ]);
      setThinking(false);
    }
  }
  const sky = skyColors(station.now);
  if (!loaded) return <ActivityIndicator />;
  return (
    <LargeText.Provider value={p.large}>
      <SafeAreaView
        edges={["top", "left", "right"]}
        style={{ flex: 1, backgroundColor: sky.top }}
      >
        <StatusBar barStyle="light-content" />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flex: 1, width: "100%", maxWidth: 560, alignSelf: "center" }}
        >
          {tab !== 0 && <SkyBackdrop station={station} profile={p} />}
          <DustBanner dust={station.dust} en={p.en} />
          {!!notice && (
            <Pressable
              onPress={() => setNotice("")}
              style={{ backgroundColor: light, padding: 12 }}
            >
              <T size={13}>{notice} ×</T>
            </Pressable>
          )}
          {tab === 0 ? (
            <Home
              focusId={openPlan}
              change={async (plan) => {
                const outings = saveOuting(p.outings, plan);
                if (!outings) return false;
                return apply({ ...p, outings }, plan.id);
              }}
              autoRemind={autoRemind}
              screen={screen}
              setScreen={setScreen}
              inbox={{ ...inbox, open: openNotice, systemAlerts }}
              {...{ p, station, go, ask, remind, reminder, apply }}
            />
          ) : tab === 1 ? (
            <Chat
              en={p.en}
              ctx={context.current}
              {...{ messages, ask, clear, thinking, station, reminder }}
            />
          ) : (
            <Profile
              openPlan={openPlan}
              {...{
                p,
                apply,
                reminder,
                remind,
                remove,
                station,
                autoRemind,
                toggleReminders,
              }}
              reset={async () => {
                if (await remove()) {
                  clear();
                  inbox.clear();
                  await apply(loadProfile());
                }
              }}
            />
          )}
          <SafeAreaView
            edges={["bottom"]}
            style={{ backgroundColor: sky.base }}
          >
            <Row
              style={[
                s.nav,
                { backgroundColor: sky.base, borderColor: "#ffffff1f" },
              ]}
            >
              {[
                ["home", p.en ? "Today" : "Hôm nay"],
                ["message-circle", p.en ? "Assistant" : "Hỏi trợ lý"],
                ["user", p.en ? "My plan" : "Của tôi"],
              ].map(([icon, t], i) => (
                <Pressable
                  key={t}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === i }}
                  style={{
                    flex: 1,
                    alignItems: "center",
                    gap: 3,
                    paddingVertical: 8,
                    borderRadius: 18,
                    backgroundColor: tab === i ? "#ffffff14" : "transparent",
                  }}
                  onPress={() => {
                    go(i);
                    setNotice("");
                  }}
                >
                  <Icon
                    name={icon}
                    size={21}
                    color={tab === i ? "#a6f8df" : "#c2d6e8"}
                  />
                  <T bold size={12} color={tab === i ? "#a6f8df" : "#c2d6e8"}>
                    {t}
                  </T>
                </Pressable>
              ))}
            </Row>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LargeText.Provider>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StationAccess screen={Main} />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff16",
  },
  outlookRow: {
    padding: 16,
    borderRadius: 24,
    gap: 14,
    backgroundColor: "#ffffff10",
    borderWidth: 1,
    borderColor: "#ffffff20",
  },
  glass: { backgroundColor: "transparent", borderColor: "#cceaff52" },
  skyPanel: {
    backgroundColor: "#0b2848b8",
    borderWidth: 1,
    borderColor: "#ffffff30",
    padding: 16,
    borderRadius: 22,
    gap: 12,
  },
  stack: { padding: 16, gap: 12, paddingBottom: 35 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  nav: {
    paddingVertical: 7,
    paddingHorizontal: 15,
    borderTopWidth: 1,
  },
  card: { backgroundColor: white, padding: 16, borderRadius: 21, gap: 12 },
  profileInput: {
    backgroundColor: "#08254059",
    borderColor: "#d4edff80",
    color: white,
  },
  input: {
    borderRadius: 15,
    backgroundColor: white,
    borderWidth: 1,
    borderColor: "#c8dcd4",
    fontSize: 16,
    padding: 12,
    color: ink,
    minHeight: 48,
  },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 16,
    gap: 7,
    minHeight: 46,
  },
});
