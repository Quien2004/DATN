import Svg, { Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { View, Text, Pressable, Switch, StyleSheet } from "react-native";
import Feather from "@expo/vector-icons/Feather";

const ink = "#153f39",
  green = "#126957",
  muted = "#526e67",
  light = "#e2f3ec",
  white = "#fff";

const Row = ({ children, style }) => (
  <View style={[s.row, style]}>{children}</View>
);

const LargeText = React.createContext(false);

const ProfilePanel = React.createContext(null);

function PanelBackground({ colors, modal = false }) {
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <LinearGradient
      pointerEvents="none"
      colors={colors.map((color) => color + (modal ? "f7" : "cb"))}
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: 21, overflow: "hidden" },
      ]}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <Defs>
          <RadialGradient id={"sky" + id} cx="94%" cy="12%" r="65%">
            <Stop offset="0" stopColor="#74dfff" stopOpacity={0.32} />
            <Stop offset="1" stopColor="#74dfff" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id={"sea" + id} cx="8%" cy="78%" r="62%">
            <Stop offset="0" stopColor="#7b9aff" stopOpacity={0.32} />
            <Stop offset="1" stopColor="#7b9aff" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100" height="100" fill={"url(#sky" + id + ")"} />
        <Rect width="100" height="100" fill={"url(#sea" + id + ")"} />
      </Svg>
    </LinearGradient>
  );
}

const mint = "#b2f4e3";

function T({ children, size = 15, color, bold, style }) {
  const panel = React.useContext(ProfilePanel);
  color ??= panel ? "#ffffff" : ink;
  const large = React.useContext(LargeText);
  if (large) size = Math.round(size * 1.18);
  return (
    <Text
      style={[
        {
          color,
          fontSize: size,
          fontWeight: bold ? "700" : "400",
          lineHeight: Math.round(size * 1.42),
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

const Icon = ({ name, color = green, size = 19 }) => (
  <Feather name={name} size={size} color={color} />
);

function Btn({ title, icon, action, primary, selected, disabled, danger }) {
  const theme = React.useContext(ProfilePanel);
  const active = primary || selected;
  const foreground = danger
    ? theme
      ? "#ffe4dd"
      : "#a52d25"
    : primary || theme
      ? white
      : green;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled, selected }}
      onPress={action}
      style={({ pressed }) => [
        s.btn,
        {
          backgroundColor: theme
            ? active
              ? "#146b70"
              : "#092e5626"
            : primary
              ? green
              : selected
                ? light
                : white,
          borderColor: theme
            ? active
              ? "#88d4cb"
              : "#d4edff80"
            : active
              ? green
              : "#d8e5df",
          opacity: pressed || disabled ? 0.65 : 1,
        },
      ]}
    >
      {icon && <Icon name={icon} size={17} color={foreground} />}
      <T
        style={{ flexShrink: 1, textAlign: "center" }}
        bold
        color={foreground}
        size={primary ? 15 : 13}
      >
        {title}
      </T>
    </Pressable>
  );
}

function Toggle({ title, on, change }) {
  const theme = React.useContext(ProfilePanel);
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <T style={{ flex: 1 }}>{title}</T>
      <Switch
        accessibilityLabel={title}
        value={on}
        onValueChange={change}
        trackColor={
          theme ? { false: "#607b94", true: "#188674" } : { true: green }
        }
        ios_backgroundColor={theme ? "#607b94" : undefined}
      />
    </Row>
  );
}

const activitiesIcons = [
  "map-pin",
  "activity",
  "navigation",
  "users",
  "sun",
  "briefcase",
  "wind",
  "book-open",
  "shopping-bag",
  "sunrise",
];

const s = StyleSheet.create({
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff16",
  },
  outlookRow: {
    padding: 16,
    borderRadius: 24,
    gap: 14,
    backgroundColor: "#ffffff10",
    borderWidth: 1,
    borderColor: "#ffffff20",
  },
  glass: { backgroundColor: "transparent", borderColor: "#cceaff52" },
  skyPanel: {
    backgroundColor: "#0b2848b8",
    borderWidth: 1,
    borderColor: "#ffffff30",
    padding: 16,
    borderRadius: 22,
    gap: 12,
  },
  stack: { padding: 16, gap: 12, paddingBottom: 35 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  nav: {
    paddingVertical: 7,
    paddingHorizontal: 15,
    borderTopWidth: 1,
  },
  card: { backgroundColor: white, padding: 16, borderRadius: 21, gap: 12 },
  profileInput: {
    backgroundColor: "#08254059",
    borderColor: "#d4edff80",
    color: white,
  },
  input: {
    borderRadius: 15,
    backgroundColor: white,
    borderWidth: 1,
    borderColor: "#c8dcd4",
    fontSize: 16,
    padding: 12,
    color: ink,
    minHeight: 48,
  },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 16,
    gap: 7,
    minHeight: 46,
  },
});

export { ink, green, muted, light, white, Row, LargeText, ProfilePanel, PanelBackground, mint, T, Icon, Btn, Toggle, activitiesIcons, s };
