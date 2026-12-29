import React, { useState } from "react";
import { View, Pressable } from "react-native";
import { dayLabel } from "../../../today.mjs";
import { nameOf } from "../../../air.mjs";
import { outingStatus, scheduleGroups } from "../../../outings.mjs";
import { timeOnDay } from "../../../assistant/shared.mjs";
import { ink, white, Row, ProfilePanel, T, Icon, Btn, s } from "../../shared/ui";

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

export { DeleteSchedule, OutingList };
