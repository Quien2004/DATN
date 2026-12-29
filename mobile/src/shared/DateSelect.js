import React from "react";
import { useState } from "react";
import { View, ScrollView, Pressable, StyleSheet, Modal, Keyboard } from "react-native";
import { calendarMonth } from "../../outings.mjs";
import { day, timeOnDay, fullDate } from "../../assistant/shared.mjs";
import { ink, green, muted, light, white, T, Icon, Btn, s } from "./ui";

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

export { DateSelect };
