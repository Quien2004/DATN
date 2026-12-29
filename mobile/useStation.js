import Storage from "@react-native-async-storage/async-storage";
const cacheKey = "@nhiptho/station";
import { useCallback, useEffect, useRef, useMemo, useState } from "react";
import { AppState } from "react-native";

function useDust(request) {
  const [dust, setDust] = useState(null);
  useEffect(() => {
    let stopped = false;
    let pending;
    async function check() {
      if (pending || AppState.currentState === "background") return;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 8500);
      try {
        const response = await request("/station/node01/dust", {
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const event = await response.json();
        if (!stopped) setDust(event);
      } catch {
        if (!stopped) setDust({ status: "unavailable" });
      } finally {
        clearTimeout(timeout);
        pending = null;
      }
    }
    check();
    const timer = setInterval(check, 10000);
    const active = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setDust(null);
        check();
      }
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      active.remove();
      pending?.abort();
    };
  }, [request]);
  return dust;
}

export default function useStation(request) {
  const dust = useDust(request);
  const [data, setData] = useState(null),
    [error, setError] = useState(false);
  const [now, setNow] = useState(Date.now()),
    [busy, setBusy] = useState(false);
  // Outing boundaries are local clock minutes, even if a request is pending.
  useEffect(() => {
    let timer;
    function tick() {
      const time = Date.now();
      setNow(time);
      timer = setTimeout(tick, 60000 - (time % 60000));
    }
    tick();
    return () => clearTimeout(timer);
  }, []);
  const pending = useRef();
  const reload = useCallback(() => {
    if (pending.current) return pending.current;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    setBusy(true);
    pending.current = request("/station/node01", {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const value = await res.json();
        if (!Array.isArray(value.forecasts)) throw Error();
        value.cachedAt = Date.now();
        setData(value);
        Storage.setItem(cacheKey, JSON.stringify(value)).catch(() => {});
        setError(false);
        return value;
      })
      .catch(() => {
        setError(true);
        return null;
      })
      .finally(() => {
        clearTimeout(timer);
        pending.current = null;
        setBusy(false);
        setNow(Date.now());
      });
    return pending.current;
  }, [request]);
  useEffect(() => {
    Storage.getItem(cacheKey)
      .then((raw) => {
        if (raw) setData((current) => current || JSON.parse(raw));
      })
      .catch(() => {});
    reload();
    const interval = setInterval(reload, 60000);
    const active = AppState.addEventListener("change", (s) => {
      if (s === "active") reload();
    });
    return () => {
      clearInterval(interval);
      active.remove();
    };
  }, [reload]);
  // Refresh the sample without replacing the forecast on every dust poll.
  const current = useMemo(() => {
    if (
      !dust?.latest ||
      Date.parse(data?.latest?.time) >= Date.parse(dust.latest.time)
    )
      return data;
    return { ...data, latest: dust.latest };
  }, [data, dust]);
  return {
    request,
    data: current,
    forecastData: data,
    error,
    now: Math.max(now, Date.now()),
    busy,
    reload,
    dust,
  };
}
