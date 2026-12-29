import React, { useState, useEffect, useRef } from "react";
import { View, ScrollView, Pressable, StyleSheet, Modal, useWindowDimensions, Keyboard } from "react-native";
import { clock } from "../../air.mjs";
import { pad } from "../../assistant/shared.mjs";
import { green, muted, light, white, Row, ProfilePanel, PanelBackground, mint, T, Icon, Btn, s } from "./ui";

const wheelRow = 48;

const TimeOption = React.memo(function TimeOption({
  label,
  number,
  selected,
  pick,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label + " " + number}
      accessibilityState={{ selected }}
      onPress={() => pick(number)}
      style={{
        height: wheelRow,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: selected ? green : "transparent",
      }}
    >
      <T size={19} bold={selected} color={selected ? white : undefined}>
        {number}
      </T>
    </Pressable>
  );
});

function TimeColumn({ label, count, value, onChange, height }) {
  const theme = React.useContext(ProfilePanel);
  const list = useRef(null);
  const rowHeight = wheelRow;
  const chosen = useRef(value);
  const timer = useRef(null);
  // Align the identical middle copy after a swipe to keep both directions open.
  const center = React.useCallback(
    (number) => {
      clearTimeout(timer.current);
      chosen.current = number;
      list.current?.scrollTo({
        y: (count + Number(number)) * rowHeight,
        animated: false,
      });
    },
    [count, rowHeight],
  );
  const pick = React.useCallback(
    (number) => {
      center(number);
      onChange(number);
    },
    [center, onChange],
  );
  useEffect(() => {
    if (value !== chosen.current) center(value);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  function scroll(event) {
    const y = event.nativeEvent.contentOffset.y;
    const row = Math.round(y / rowHeight);
    const number = pad(((row % count) + count) % count);
    if (chosen.current !== number) {
      chosen.current = number;
      onChange(number);
    }
    clearTimeout(timer.current);
    if (Math.abs(y - (count + Number(number)) * rowHeight) > 0.5)
      timer.current = setTimeout(() => center(number), 160);
  }
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <T
        bold
        size={14}
        color={theme ? white : muted}
        style={{ textAlign: "center" }}
      >
        {label}
      </T>
      <ScrollView
        ref={list}
        style={{
          height,
          borderRadius: 16,
          backgroundColor: theme ? "#092e5626" : "#f4f8f6",
        }}
        nestedScrollEnabled
        contentContainerStyle={{ paddingVertical: (height - rowHeight) / 2 }}
        onContentSizeChange={() => center(value)}
        onScroll={scroll}
        scrollEventThrottle={32}
        snapToInterval={rowHeight}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {Array.from({ length: count * 3 }, (_, i) => {
          const number = pad(i % count);
          const selected = number === value;
          return <TimeOption key={i} {...{ label, number, selected, pick }} />;
        })}
      </ScrollView>
    </View>
  );
}

function TimeSelect({ label, value, onChange, t, now }) {
  const theme = React.useContext(ProfilePanel);
  const [selection, setSelection] = useState(null);
  const pickHour = React.useCallback(
    (h) => setSelection((prev) => prev && [h, prev[1]]),
    [],
  );
  const pickMinute = React.useCallback(
    (m) => setSelection((prev) => prev && [prev[0], m]),
    [],
  );
  const { height } = useWindowDimensions();
  const columnHeight = Math.min(240, Math.max(96, height - 320));
  const close = () => setSelection(null);
  const shown = value || t("Bây giờ", "Now");
  return (
    <View style={{ flex: 1 }}>
      <T size={13} bold>
        {label}
      </T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ", " + shown}
        onPress={() => {
          Keyboard.dismiss();
          setSelection((value || clock(now)).split(":"));
        }}
        style={[
          s.input,
          theme && s.profileInput,
          s.row,
          { justifyContent: "space-between" },
        ]}
      >
        <T bold size={16} style={{ flexShrink: 1 }}>
          {shown}
        </T>
        <Icon color={theme ? mint : green} name="chevron-down" size={18} />
      </Pressable>
      {selection && (
        <Modal transparent animationType="fade" onRequestClose={close}>
          <View
            style={{
              flex: 1,
              backgroundColor: "#04172c70",
              justifyContent: "center",
              alignItems: "center",
              padding: 16,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Đóng", "Close")}
              style={StyleSheet.absoluteFill}
              onPress={close}
            />
            <View
              style={[
                theme ? [s.skyPanel, s.glass] : s.card,
                { width: "100%", maxWidth: 350, maxHeight: "100%" },
              ]}
            >
              {theme && <PanelBackground modal colors={theme} />}
              <ScrollView contentContainerStyle={{ gap: 14 }}>
                <Row>
                  <T style={{ flex: 1 }} size={17} bold>
                    {label}
                  </T>
                  <T bold color={theme ? mint : green} size={25}>
                    {selection.join(":")}
                  </T>
                </Row>
                <Row>
                  <TimeColumn
                    height={columnHeight}
                    label={t("Giờ", "Hour")}
                    count={24}
                    value={selection[0]}
                    onChange={pickHour}
                  />
                  <TimeColumn
                    height={columnHeight}
                    label={t("Phút", "Minute")}
                    count={60}
                    value={selection[1]}
                    onChange={pickMinute}
                  />
                </Row>
                <Row>
                  {["00", "15", "30", "45"].map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      accessibilityLabel={selection[0] + ":" + m}
                      accessibilityState={{ selected: selection[1] === m }}
                      onPress={() => setSelection([selection[0], m])}
                      style={{
                        flex: 1,
                        minHeight: 44,
                        borderRadius: 12,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: theme
                          ? selection[1] === m
                            ? green
                            : "#092e5626"
                          : selection[1] === m
                            ? light
                            : "#f4f8f6",
                      }}
                    >
                      <T bold color={theme ? white : green} size={14}>
                        {selection[0]}:{m}
                      </T>
                    </Pressable>
                  ))}
                </Row>
                {now != null && (
                  <Btn
                    title={t("Bây giờ", "Now")}
                    action={() => {
                      onChange("");
                      close();
                    }}
                  />
                )}
                <Row>
                  <View style={{ flex: 1 }}>
                    <Btn title={t("Hủy", "Cancel")} action={close} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Btn
                      primary
                      title={t("Xong", "Done")}
                      action={() => {
                        onChange(selection.join(":"));
                        close();
                      }}
                    />
                  </View>
                </Row>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

export { TimeSelect };
