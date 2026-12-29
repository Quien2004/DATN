import React from "react";

import { Platform } from "react-native";
import Constants from "expo-constants";

function request(path, options) {
  if (Platform.OS === "web") return fetch(path, options);
  const config = Constants.expoConfig;
  const key = config?.extra?.stationKey;
  if (key) {
    return fetch("https://180.93.207.78/go-api" + path, {
      ...options,
      headers: { "X-Station-Key": key },
    });
  }
  return fetch("http://" + config.hostUri + path, options);
}

export default function StationAccess({ screen: Screen }) {
  return <Screen request={request} />;
}
