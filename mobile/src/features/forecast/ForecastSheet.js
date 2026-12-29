import React from "react";
import { useState, useEffect } from "react";
import { View, ScrollView, Pressable, StyleSheet, Modal, Platform, Linking, ActivityIndicator } from "react-native";
import { ForecastChart, AirIcon, skyColors } from "../../../SkyForecast";
import { dayLabel, hourQuestion } from "../../../today.mjs";
import PushSettings from "../../../PushSettings";
import { rule, bandNames, clock, date, forecastAqi, forecastLevel } from "../../../air.mjs";
import { timeOnDay, fullDate } from "../../../assistant/shared.mjs";
import { white, Row, PanelBackground, mint, T, Icon, Btn, s } from "../../shared/ui";
import { DateSelect } from "../../shared/DateSelect";
import { InboxList, NoticeDetails } from "../inbox/Inbox";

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

export { ForecastSheet };
