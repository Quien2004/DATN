import React from "react";
import { useState } from "react";
import { View } from "react-native";
import { rule, bandNames, clock, date, level } from "../../../air.mjs";
import { rankPlans, planComparison } from "../../../insights.mjs";
import { hr, minute, nextTime } from "../../../assistant/shared.mjs";
import { green, muted, Row, T, Btn, s } from "../../shared/ui";
import { TimeSelect } from "../../shared/TimeSelect";

function Planner({ station, p, t, change, reminder }) {
  const [from, setFrom] = useState(p.time);
  const [until, setUntil] = useState(
    clock(nextTime(from, station.now) + 4 * hr),
  );
  const [open, setOpen] = useState(false);
  const [conflict, setConflict] = useState(null);
  const plans = rankPlans(
    station.data,
    station.now,
    from,
    until,
    p.duration,
    p.target,
  );
  const best = plans[0];
  const { original, improvement } = planComparison(
    station.data,
    station.now,
    p,
    best,
  );
  const canSwitch = best && (improvement === null || improvement > 0);
  const readings = (plan) =>
    plan.readings.map((r) => clock(r.time) + " · AQI " + r.aqi).join("  →  ");
  return (
    <>
      <Btn
        icon="calendar"
        title={t("Tìm giờ ít bụi hơn", "Find a lower-dust time")}
        action={() => setOpen(!open)}
      />
      {open && (
        <>
          <T size={13}>
            {t(
              "Chọn khoảng bạn có thể đi. Với mỗi buổi " +
                p.duration +
                " phút, app lấy AQI lớn nhất trong các mốc dự báo để so sánh. Số càng thấp, không khí dự kiến càng sạch.",
              "Choose your available hours. The app looks for a " +
                p.duration +
                "-minute slot with the lowest peak AQI.",
            )}
          </T>
          <Row>
            <TimeSelect
              label={t("Từ", "From")}
              value={from}
              onChange={setFrom}
              t={t}
            />
            <TimeSelect
              label={t("Đến", "Until")}
              value={until}
              onChange={setUntil}
              t={t}
            />
          </Row>
          {!best ? (
            <T>
              {t(
                "Không đủ mốc liên tiếp cho toàn bộ hoạt động. Hãy mở rộng khung giờ.",
                "No continuous forecast covers this activity. Widen the window.",
              )}
            </T>
          ) : (
            <View style={s.card}>
              <T bold size={17}>
                {t("Lịch đã đặt", "Scheduled")} · {clock(p.target)}–
                {clock(p.target + p.duration * minute)}
              </T>
              {original ? (
                <T>
                  {original.time !== best.time ? readings(original) + "\n" : ""}
                  {t("AQI cao nhất để so sánh", "Peak for comparison")} ·{" "}
                  {original.peak}
                </T>
              ) : (
                <T>
                  {t(
                    "Chưa đủ mốc gần giờ đã đặt để so sánh trực tiếp.",
                    "Not enough forecasts to compare your original start.",
                  )}
                </T>
              )}
              <T bold color={green}>
                {canSwitch
                  ? t("Khung giờ gợi ý", "Suggested time")
                  : t("Giữ giờ đã đặt", "Keep your time")}
              </T>
              {!canSwitch && (
                <T>
                  {t(
                    "Trong khoảng đã chọn, đổi giờ không giúp giảm mức AQI cao nhất dự kiến.",
                    "No option has a lower peak AQI.",
                  )}
                </T>
              )}
              <T>
                {t("Tốt nhất trong ", "Best of ")}
                {plans.length}
                {t(" lựa chọn", " options")} · {date(best.time)} ·{" "}
                {clock(best.time)}–{clock(best.finish)}
                {date(best.time) !== date(best.finish)
                  ? " · " + date(best.finish)
                  : ""}
              </T>
              <T bold>{readings(best)}</T>
              <T>
                {t("AQI cao nhất trong các mốc xét", "Highest AQI considered")}{" "}
                · {best.peak} · {bandNames[+p.en][level(best.peak)]}
              </T>
              {improvement > 0 && (
                <T bold color={green}>
                  {t("Giảm ", "Lower by ")}
                  {improvement}
                  {t(
                    " điểm AQI so với lịch đã đặt.",
                    " AQI points compared with your plan.",
                  )}
                </T>
              )}
              {best.last > best.finish && (
                <T size={13} color={muted}>
                  {t("Trạm dự báo theo giờ. Mốc ", "Forecasts are hourly. ") +
                    clock(best.last) +
                    t(
                      " là mốc đầu tiên sau khi kết thúc, dùng để ước tính khoảng cuối. Đây không phải số đo lúc ",
                      " is the first forecast after the activity. It helps assess the end of the slot and is not a reading at ",
                    ) +
                    clock(best.finish) +
                    "."}
                </T>
              )}
              <T>{rule(level(best.peak), p)}</T>
              {canSwitch && (
                <>
                  {reminder && (
                    <T size={13}>
                      {t(
                        "Lời nhắc cũ sẽ giữ nguyên giờ.",
                        "Existing reminder will not change.",
                      )}
                    </T>
                  )}
                  <Btn
                    primary
                    title={t(
                      "Đổi lịch sang " + clock(best.time),
                      "Reschedule to " + clock(best.time),
                    )}
                    action={async () => {
                      const changed = await change({
                        time: clock(best.time),
                        target: best.time,
                      });
                      setConflict(changed ? null : best.time);
                      if (changed) setOpen(false);
                    }}
                  />
                </>
              )}
              {conflict === best.time && (
                <T color="#99451a">
                  {t(
                    "Hoạt động này đã có vào giờ đó.",
                    "This activity is already scheduled at that time.",
                  )}
                </T>
              )}
            </View>
          )}
        </>
      )}
    </>
  );
}

export { Planner };
