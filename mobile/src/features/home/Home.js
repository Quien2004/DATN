import React from "react";
import { useState, useEffect, useRef } from "react";
import { View, Text, ScrollView, Pressable, useWindowDimensions, Platform, RefreshControl } from "react-native";
import { ForecastStrip, Scenery, AqiBadge, skyColors } from "../../../SkyForecast";
import { todayView, dayLabel, hourLabel, outingPreview } from "../../../today.mjs";
import * as Speech from "expo-speech";
import { clock, fmt, forecastAqi, forecastLevel, fresh } from "../../../air.mjs";
import { upcoming } from "../../../outings.mjs";
import { green, muted, white, Row, T, Icon, Btn, s } from "../../shared/ui";
import { Planner } from "../outings/Planner";
import { ForecastSheet } from "../forecast/ForecastSheet";
import { DeleteSchedule, OutingList } from "../outings/OutingList";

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

export { Home };
