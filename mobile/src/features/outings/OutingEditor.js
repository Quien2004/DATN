import React from "react";
import { useState } from "react";
import { View, ScrollView, Pressable, TextInput, StyleSheet, Modal, Keyboard } from "react-native";
import { outingPreview } from "../../../today.mjs";
import { nameOf, activities } from "../../../air.mjs";
import { activityName, nextOccurrence, saveOuting } from "../../../outings.mjs";
import { timeOnDay, fullDate } from "../../../assistant/shared.mjs";
import { muted, light, white, Row, T, Icon, Btn, Toggle, activitiesIcons, s } from "../../shared/ui";
import { DateSelect } from "../../shared/DateSelect";
import { TimeSelect } from "../../shared/TimeSelect";
import { DeleteSchedule } from "./OutingList";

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

export { OutingEditor };
