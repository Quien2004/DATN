import React from "react";
import { useState, useEffect, useRef } from "react";
import { Pressable, StatusBar, KeyboardAvoidingView, Platform, AppState, ActivityIndicator } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { skyColors } from "./SkyForecast";
import { answerAqi } from "./today.mjs";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { outingKey } from "./notifications.mjs";
import useInbox from "./useInbox";
import { destination, forecastMessage } from "./inbox.mjs";
import { warnings } from "./insights.mjs";
import useStation from "./useStation";
import StationAccess from "./StationAccess";
import { clock, date, reply, intent, distinct, parseTime, clean } from "./air.mjs";
import { schedule, cancel, remindersAvailable, syncWarnings, notificationPermission, syncOutings, checkLive } from "./reminders";
import { resetContext } from "./assistant/state.mjs";
import { loadProfile, outingQuestion, saveOuting } from "./outings.mjs";
import { minute, timeOnDay } from "./assistant/shared.mjs";
import { light, Row, LargeText, T, Icon, s } from "./src/shared/ui";
import { SkyBackdrop } from "./src/shared/Background";
import { Home } from "./src/features/home/Home";
import { Profile } from "./src/features/profile/Profile";
import { Chat } from "./src/features/assistant/Chat";
import { DustBanner } from "./src/features/alerts/DustBanner";

const chatKey = "@nhiptho/chat";

const key = "@nhiptho/profile",
  alarm = "@nhiptho/alarm";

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
