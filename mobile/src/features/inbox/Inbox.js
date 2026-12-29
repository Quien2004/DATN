import React from "react";
import { View, Pressable } from "react-native";
import { AqiBadge } from "../../../SkyForecast";
import { clock, fmt, level } from "../../../air.mjs";
import { fullDate } from "../../../assistant/shared.mjs";
import { white, Row, PanelBackground, mint, T, Icon, s } from "../../shared/ui";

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

export { InboxList, NoticeDetails };
