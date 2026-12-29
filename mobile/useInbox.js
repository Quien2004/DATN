import { useEffect, useState, useRef } from "react";
import { AppState, Platform } from "react-native";
import Storage from "@react-native-async-storage/async-storage";
import { inboxKey, readNotice, updateInbox } from "./inbox.mjs";

export default function useInbox(open, onError) {
  const [rows, setRows] = useState(null);
  const callbacks = useRef();
  callbacks.current = { open, onError };
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let stopped = false;
    const waiting = [];
    let ready = false;
    function receive(notification, tapped = false) {
      const item = readNotice(
        notification.request,
        notification.date || Date.now(),
      );
      if (!item || stopped) return;
      if (!ready) {
        waiting.push([notification, tapped]);
        return;
      }
      setRows((old) => updateInbox(old, { type: "receive", item }));
      if (tapped) callbacks.current.open(item);
    }
    Storage.getItem(inboxKey)
      .then((raw) => (raw ? JSON.parse(raw) : []))
      .catch(() => {
        callbacks.current.onError();
        return [];
      })
      .then((saved) => {
        if (stopped) return;
        setRows(Array.isArray(saved) ? saved : []);
        ready = true;
        waiting.forEach((args) => receive(...args));
      });
    if (Platform.OS === "web")
      return () => {
        stopped = true;
      };
    const N = require("expo-notifications");
    const tapped = (response) => {
      if (!response?.notification.request.identifier.startsWith("node01-"))
        return;
      receive(response.notification, true);
      N.clearLastNotificationResponse();
    };
    const collect = () =>
      N.getPresentedNotificationsAsync()
        .then((list) => list.forEach((n) => receive(n)))
        .catch(() => {});
    const incoming = N.addNotificationReceivedListener((n) => receive(n));
    const response = N.addNotificationResponseReceivedListener(tapped);
    const active = AppState.addEventListener("change", (state) => {
      if (state === "active") collect();
    });
    tapped(N.getLastNotificationResponse());
    collect();
    return () => {
      stopped = true;
      incoming.remove();
      response.remove();
      active.remove();
    };
  }, []);
  useEffect(() => {
    if (rows)
      writes.current = writes.current
        .then(() => Storage.setItem(inboxKey, JSON.stringify(rows)))
        .catch(() => callbacks.current.onError());
  }, [rows]);
  const now = Date.now();
  const items = (rows || []).filter((x) => !x.deleted && x.at <= now);
  return {
    items,
    dispatch: (action) => setRows((old) => updateInbox(old || [], action)),
    clear: () =>
      setRows((old) =>
        updateInbox(old || [], { type: "clear", now: Date.now() }),
      ),
    unread: items.filter((x) => !x.read).length,
    mark: (id, read) => setRows((old) => updateInbox(old || [], { id, read })),
    erase: (item) => {
      setRows((old) => updateInbox(old, { type: "delete", id: item.id }));
      if (Platform.OS !== "web")
        require("expo-notifications")
          .dismissNotificationAsync(item.identifier)
          .catch(() => {});
    },
    add: (request) => {
      const item = readNotice(request, Date.now());
      if (item && rows)
        setRows((old) => updateInbox(old, { type: "receive", item }));
    },
    ready: !!rows,
  };
}
