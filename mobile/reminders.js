import { outingData, trackSchedules } from "./inbox.mjs";
import { liveEvent, liveKey, reconcileOutings } from "./notifications.mjs";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { nextTime, clock, fullDate } from "./air.mjs";
import { reconcileAlerts } from "./forecastAlerts.mjs";
import Storage from "@react-native-async-storage/async-storage";

export { forecastKey } from "./forecastAlerts.mjs";
let queue = Promise.resolve();

function configureHandler(N) {
  N.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// Serialize refreshes and preference changes. Leave the user's outing reminder alone.
export function syncWarnings(data, enabled, en, dispatch) {
  queue = queue
    .catch(() => {})
    .then(async () => {
      const N = require("expo-notifications");
      if (enabled && Platform.OS === "android")
        await N.setNotificationChannelAsync("forecast", {
          name: "Dự báo bụi",
          importance: N.AndroidImportance.HIGH,
        });
      if (enabled && !(await N.getPermissionsAsync()).granted)
        throw Error("permission");
      if (enabled) configureHandler(N);
      await reconcileAlerts(
        trackSchedules(N, dispatch),
        Storage,
        data,
        enabled,
        en,
        Date.now(),
      );
    });
  return queue;
}

export async function remindersAvailable() {
  if (Platform.OS === "web") return false;
  try {
    const N = require("expo-notifications");
    const permission = await N.getPermissionsAsync();
    return permission.granted || permission.canAskAgain;
  } catch {
    return false;
  }
}

export async function schedule(p, exact, dispatch) {
  const now = Date.now();
  const time = exact
    ? nextTime(exact, now)
    : (p.target ?? nextTime(p.time, now)) - p.lead * 60000;
  if (time <= now)
    throw Error("Đã qua giờ nhắc cho lần đi này. Hãy chọn thời gian khác.");
  if (Platform.OS === "web")
    throw Error("Hãy đặt lời nhắc trên điện thoại trong Expo Go.");
  const N = require("expo-notifications");
  if (Platform.OS === "android")
    await N.setNotificationChannelAsync("air", {
      name: "Nhắc trước khi đi",
      importance: N.AndroidImportance.DEFAULT,
    });
  if (!(await N.requestPermissionsAsync()).granted)
    throw Error("Hãy cho phép thông báo trong cài đặt của ứng dụng.");
  configureHandler(N);
  const id = await trackSchedules(N, dispatch).scheduleNotificationAsync({
    identifier: "node01-next-outing",
    content: {
      sound: "default",
      title: "Nhịp Thở",
      data: outingData(p, time),
      body: "Sắp đến giờ đi. Mở ứng dụng để xem số đo và dự báo mới nhất.",
    },
    trigger: {
      type: N.SchedulableTriggerInputTypes.DATE,
      date: new Date(time),
      channelId: "air",
    },
  });
  if (!id) throw Error("Chưa đặt được lời nhắc.");
  return {
    id,
    time,
    outingId: p.id,
    label: clock(time) + " ngày " + fullDate(time),
  };
}

export async function cancel(id, dispatch) {
  if (id && Platform.OS !== "web")
    await trackSchedules(
      require("expo-notifications"),
      dispatch,
    ).cancelScheduledNotificationAsync(id);
}

export async function dustPushToken() {
  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;
  if (
    Platform.OS === "web" ||
    Constants.executionEnvironment === "storeClient" ||
    !projectId
  )
    return null;
  const N = require("expo-notifications");
  if (Platform.OS === "android")
    await N.setNotificationChannelAsync("dust", {
      name: "Cảnh báo bụi",
      importance: N.AndroidImportance.HIGH,
      sound: "default",
    });
  if (!(await N.requestPermissionsAsync()).granted) throw Error();
  return (await N.getExpoPushTokenAsync({ projectId })).data;
}

export async function notificationPermission(ask = false) {
  const N = require("expo-notifications");
  configureHandler(N);
  if (Platform.OS === "android") {
    await N.setNotificationChannelAsync("air", {
      name: "Nhịp Thở",
      importance: N.AndroidImportance.HIGH,
      sound: "default",
    });
  }
  const result = await (ask
    ? N.requestPermissionsAsync()
    : N.getPermissionsAsync());
  if (!result.granted) throw Error("permission");
  return N;
}

export function syncOutings(profile, enabled, manual, dispatch) {
  queue = queue
    .catch(() => {})
    .then(async () => {
      const N = enabled
        ? await notificationPermission()
        : require("expo-notifications");
      await reconcileOutings(
        trackSchedules(N, dispatch),
        Storage,
        profile,
        enabled,
        manual,
        Date.now(),
      );
    });
  return queue;
}

export function checkLive(data, dust, en, system, add) {
  queue = queue
    .catch(() => {})
    .then(async () => {
      const key = liveKey + "/episode";
      const previous = JSON.parse((await Storage.getItem(key)) || "null");
      const event = liveEvent(previous, data, dust, Date.now());
      if (event.notify) {
        const title = event.spike
          ? en
            ? "Sudden dust increase"
            : "Bụi tăng bất thường"
          : en
            ? "Current AQI above 100"
            : "AQI hiện tại vượt 100";
        const body =
          "Thanh Khê" +
          (event.aqi != null ? " · AQI " + event.aqi : "") +
          (en
            ? ". Check the latest readings."
            : ". Mở Nhịp Thở để xem số đo mới.");
        const at = Date.now();
        const identifier = "node01-live-" + at;
        const content = {
          title,
          body,
          sound: "default",
          data: {
            kind: "live",
            uid: identifier,
            band: event.aqi ?? null,
            time: data?.latest?.time || dust.time,
            pm: data?.latest?.pm25 ?? null,
          },
        };
        add({ identifier, content });
        await Storage.setItem(key, JSON.stringify(event.state));
        if (!system) return;
        const N = require("expo-notifications");
        return N.scheduleNotificationAsync({
          identifier,
          content,
          trigger: Platform.OS === "android" ? { channelId: "air" } : null,
        });
      }
      if (JSON.stringify(previous) !== JSON.stringify(event.state))
        await Storage.setItem(key, JSON.stringify(event.state));
    });
  return queue;
}
