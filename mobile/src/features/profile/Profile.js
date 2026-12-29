import React from "react";
import { useState } from "react";
import { View, ScrollView, TextInput, Platform } from "react-native";
import { skyColors } from "../../../SkyForecast";
import { outingPreview } from "../../../today.mjs";
import { groups } from "../../../air.mjs";
import { newOuting, upcoming } from "../../../outings.mjs";
import { white, Row, ProfilePanel, T, Btn, Toggle, s } from "../../shared/ui";
import { Journal } from "../outings/Journal";
import { Section } from "../../shared/Background";
import { DeleteSchedule } from "../outings/OutingList";
import { OutingEditor } from "../outings/OutingEditor";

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

export { Profile };
