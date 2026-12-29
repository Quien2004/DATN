import React from "react";
import { View } from "react-native";
import { clock } from "../../../air.mjs";
import { white, T } from "../../shared/ui";

function DustBanner({ dust, en }) {
  if (!dust || dust.status === "normal") return null;
  if (dust.status !== "alert")
    return (
      <View style={{ backgroundColor: "#ffedcc", padding: 10 }}>
        <T size={13} color="#69360c">
          {en
            ? "Live dust monitoring unavailable"
            : "Chưa có số đo mới để cảnh báo bụi tức thời"}
        </T>
      </View>
    );
  const title = dust.spike
    ? en
      ? "Dust spike"
      : "Bụi tăng đột biến"
    : en
      ? "High dust levels"
      : "Nồng độ bụi cao";
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{ backgroundColor: "#941b2f", padding: 12, gap: 4 }}
    >
      <T bold color={white}>
        {en ? "ALERT" : "CẢNH BÁO"} · {title}
      </T>
      <T color={white} size={14}>
        Thanh Khê · {clock(dust.time)}
      </T>
    </View>
  );
}

export { DustBanner };
