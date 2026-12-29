import React, { useState, useEffect } from "react";
import { View, ScrollView, Pressable, StyleSheet, Modal, ActivityIndicator } from "react-native";
import { skyColors } from "../../../SkyForecast";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { clock, date } from "../../../air.mjs";
import { monthExposure, exposureShade } from "../../../insights.mjs";
import { calendarMonth } from "../../../outings.mjs";
import { day, minute, pad, timeOnDay, fullDate } from "../../../assistant/shared.mjs";
import { white, Row, PanelBackground, mint, T, Icon, Btn, s } from "../../shared/ui";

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

export { Journal };
