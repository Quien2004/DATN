import React, { useState, useEffect, useRef } from "react";
import { View, Text, ScrollView, Pressable, TextInput, Platform, ActivityIndicator } from "react-native";
import { AqiBadge } from "../../../SkyForecast";
import { clock, level, fresh, intent, suggestions } from "../../../air.mjs";
import { fullDate } from "../../../assistant/shared.mjs";
import { ink, white, Row, LargeText, mint, T, Icon, Btn, s } from "../../shared/ui";

function Chat({ messages, ask, clear, thinking, en, station, ctx, reminder }) {
  const large = React.useContext(LargeText);
  const last = messages[messages.length - 1];
  const canRemind =
    Platform.OS !== "web" &&
    !reminder &&
    ctx?.target - ctx?.lead * 60000 > station.now;
  const options =
    ctx && last?.chips
      ? last.chips.filter((chip) => canRemind || intent(chip) !== "remind")
      : suggestions(ctx, last?.kind, en, station.now, false);
  const stamp = station.data?.latest?.time;
  const tr = (v, e) => (en ? e : v);
  const [text, set] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [expanded, setExpanded] = useState(null);
  useEffect(() => setExpanded(null), [messages.length]);
  const canSuggest = !!messages.length && !thinking && options.length > 0;
  const scroll = useRef();
  const offline = station.error || !fresh(station.data, station.now);
  const starters = [
    ["wind", tr("Không khí bây giờ thế nào?", "Air quality now?")],
    ["clock", tr("Giờ nào ít bụi nhất?", "When is the best time to go out?")],
    ["activity", tr("Đi bộ bây giờ có ổn không?", "Can I walk now?")],
  ];
  const send = () => {
    if (text.trim() && !thinking) {
      setShowOptions(false);
      ask(text);
      set("");
    }
  };
  return (
    <View
      style={{ flex: 1, paddingHorizontal: 16, paddingVertical: 10, gap: 10 }}
    >
      <Row style={{ minHeight: 44, paddingHorizontal: 48 }}>
        {!!messages.length && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("Bắt đầu lại", "Restart")}
            onPress={() => {
              set("");
              setShowOptions(false);
              clear();
            }}
            style={[s.round, { position: "absolute", left: 0 }]}
          >
            <Icon name="rotate-ccw" color={white} />
          </Pressable>
        )}
        <T
          bold
          size={21}
          color={white}
          style={{ flex: 1, textAlign: "center" }}
        >
          {tr("Trợ lý Nhịp Thở", "Nhịp Thở assistant")}
        </T>
      </Row>
      {offline && (
        <Row
          style={{ backgroundColor: "#fff1d9", borderRadius: 14, padding: 10 }}
        >
          <Icon name="wifi-off" color="#93530e" size={16} />
          <T style={{ flex: 1 }} color="#774109" size={13}>
            {station.busy
              ? tr("Đang cập nhật…", "Updating…")
              : stamp
                ? tr(
                    "Chưa có dữ liệu mới. Đang dùng bản đã lưu.",
                    "Using saved readings. No recent update.",
                  )
                : tr(
                    "Chưa kết nối trạm. Bạn vẫn có thể tra cứu.",
                    "Station offline. Reference answers still work.",
                  )}
          </T>
          <Btn
            title={tr("Thử lại", "Retry")}
            disabled={station.busy}
            action={station.reload}
          />
        </Row>
      )}
      <ScrollView
        ref={scroll}
        onContentSizeChange={() =>
          messages.length && expanded === null && scroll.current?.scrollToEnd()
        }
        contentContainerStyle={{ gap: 12, paddingVertical: 4, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        {!messages.length && (
          <View
            style={{
              gap: 10,
              marginTop: "auto",
              paddingTop: 32,
              paddingBottom: 12,
            }}
          >
            <T
              size={19}
              bold
              color={white}
              style={{
                textAlign: "center",
                marginBottom: 6,
                textShadowColor: "#092748",
                textShadowOffset: { width: 0, height: 1 },
                textShadowRadius: 5,
              }}
            >
              {tr("Bạn định ra ngoài lúc nào?", "When are you heading out?")}
            </T>
            {starters.map(([icon, q]) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                onPress={() => ask(q)}
                style={({ pressed }) => [
                  s.row,
                  s.skyPanel,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Icon name={icon} color="#b2f4e3" />
                <T bold size={15} color={white} style={{ flex: 1 }}>
                  {q}
                </T>
                <Icon name="arrow-up-right" color="#c2d6e8" size={16} />
              </Pressable>
            ))}
            <T color={white} size={13} style={{ textAlign: "center" }}>
              {tr(
                "Thông tin tham khảo quanh trạm Thanh Khê.",
                "For reference near the Thanh Khê station.",
              )}
            </T>
          </View>
        )}
        {messages.map(({ user, text, details, aqi, at }, i) => (
          <View
            key={i}
            style={[
              s.skyPanel,
              {
                alignSelf: user ? "flex-end" : "flex-start",
                paddingVertical: 11,
                paddingHorizontal: 14,
                maxWidth: user ? "85%" : "96%",
                borderBottomRightRadius: user ? 4 : 20,
                borderBottomLeftRadius: user ? 20 : 4,
                backgroundColor: user ? mint : "#092748ed",
              },
            ]}
          >
            <Text
              selectable
              style={{
                fontSize: large ? 19 : 16,
                lineHeight: large ? 28 : 24,
                color: user ? ink : white,
              }}
            >
              {details && expanded === i ? details : text}
            </Text>
            {!!at && !user && (
              <T color="#bcd5e8" size={12}>
                {clock(at) + " · " + fullDate(at)}
              </T>
            )}
            {!!details && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: expanded === i }}
                onPress={() => setExpanded(expanded === i ? null : i)}
                style={[
                  s.row,
                  { minHeight: 44, marginVertical: -8, flexWrap: "wrap" },
                ]}
              >
                <T size={14} bold color="#b2f4e3">
                  {expanded === i
                    ? tr("Thu gọn", "Show less")
                    : tr("Xem chi tiết", "Details")}
                </T>
                <Icon
                  color="#b2f4e3"
                  name={expanded === i ? "chevron-up" : "chevron-down"}
                  size={16}
                />
                {aqi && expanded !== i && (
                  <Row style={{ marginLeft: "auto" }}>
                    <T size={13} color="#d4edff">
                      {aqi.label}
                    </T>
                    <AqiBadge
                      value={aqi.value}
                      index={level(aqi.value)}
                      large={large}
                    />
                  </Row>
                )}
              </Pressable>
            )}
          </View>
        ))}
        {thinking && <ActivityIndicator color="#b2f4e3" />}
        {canSuggest && showOptions && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {options.map((q) => (
              <Btn
                key={q}
                title={q}
                action={() => {
                  setShowOptions(false);
                  ask(q);
                }}
              />
            ))}
          </View>
        )}
      </ScrollView>
      <Row>
        {canSuggest && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tr("Gợi ý câu hỏi", "Suggested questions")}
            accessibilityState={{ expanded: showOptions }}
            onPress={() => setShowOptions((open) => !open)}
            style={{
              width: 44,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              name={showOptions ? "x" : "plus-circle"}
              size={23}
              color="#b2f4e3"
            />
          </Pressable>
        )}
        <TextInput
          accessibilityLabel={tr("Câu hỏi", "Question")}
          onFocus={() => setShowOptions(false)}
          value={text}
          placeholder={tr("Bạn muốn hỏi gì?", "Ask about plans, dust, AQI…")}
          placeholderTextColor="#c2d6e8"
          selectionColor="#a6f8df"
          maxLength={500}
          style={[
            s.input,
            {
              flex: 1,
              color: white,
              backgroundColor: "#082744ce",
              borderColor: "#ffffff55",
              borderRadius: 24,
            },
          ]}
          onChangeText={set}
          returnKeyType="send"
          onSubmitEditing={send}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr("Gửi", "Send")}
          onPress={send}
          disabled={thinking || !text.trim()}
          style={[
            s.btn,
            {
              borderColor: "#ffffff30",
              borderRadius: 24,
              width: 48,
              height: 48,
              backgroundColor:
                thinking || !text.trim() ? "#ffffff22" : "#b2f4e3",
            },
          ]}
        >
          <Icon
            name="send"
            color={thinking || !text.trim() ? "#c2d6e8" : ink}
          />
        </Pressable>
      </Row>
    </View>
  );
}

export { Chat };
