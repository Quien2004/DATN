import React, { useState } from "react";
import { View, Pressable, StyleSheet } from "react-native";
import { Scenery, skyColors } from "../../SkyForecast";
import { todayView } from "../../today.mjs";
import { white, ProfilePanel, PanelBackground, mint, T, Icon, s } from "./ui";

function SkyBackdrop({ station, profile }) {
  const { alert, index } = todayView(station, profile);
  const sky = skyColors(station.now);
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: sky.base }]}
    >
      <View style={{ height: 410, maxHeight: "100%" }}>
        <Scenery polluted={alert || index >= 3} now={station.now} />
      </View>
    </View>
  );
}

function Section({ icon, title, hint, children, action, initial = false }) {
  const [open, setOpen] = useState(initial);
  const panel = React.useContext(ProfilePanel);

  return (
    <View style={[s.skyPanel, open && s.glass, { paddingVertical: 8, gap: 0 }]}>
      {open && panel && <PanelBackground colors={panel} />}
      <Pressable
        accessibilityRole="button"
        accessibilityState={action ? undefined : { expanded: open }}
        onPress={action || (() => setOpen(!open))}
        style={({ pressed }) => [
          s.row,
          { minHeight: 56, gap: 12, opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <View
          style={{
            width: 38,
            height: 38,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 14,
            backgroundColor: "#ffffff18",
          }}
        >
          <Icon name={icon} color={mint} />
        </View>
        <View style={{ flex: 1, paddingVertical: 6, gap: 2 }}>
          <T bold size={16} color={white}>
            {title}
          </T>
          {!!hint && (
            <T color={open ? white : "#d4edff"} size={14}>
              {hint}
            </T>
          )}
        </View>
        <Icon
          name={action ? "chevron-right" : open ? "chevron-up" : "chevron-down"}
          color="#d4edff"
        />
      </Pressable>
      {open && <View style={{ gap: 12, paddingVertical: 10 }}>{children}</View>}
    </View>
  );
}

export { SkyBackdrop, Section };
