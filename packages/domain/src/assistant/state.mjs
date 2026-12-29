import { defaults } from "./shared.mjs";

export function resetContext(context = {}) {
  const profile =
    context.profile ||
    Object.fromEntries(
      Object.entries(defaults).map(([key, value]) => [
        key,
        context[key] ?? value,
      ]),
    );
  return {
    ...profile,
    profile,
    hasTime: !!profile.activity,
    durationKnown: !!profile.activity,
    nearby: [],
  };
}

export function updatePlan(context, parsed, en) {
  const {
    q,
    found,
    idx,
    act,
    child,
    alone,
    duration,
    durationBound,
    findTime,
    sameTime,
    park,
  } = parsed;
  const profile = context.profile || context;
  const p = { ...context, profile, en, nearby: [], awaiting: null };
  const changed = act && (act !== context.activity || park !== !!context.park);
  if (findTime || (changed && !sameTime && !found.length)) {
    p.hasTime = false;
    p.immediate = false;
    p.awaitingTomorrow = false;
    p.tomorrowDate = null;
    p.awaitingShift = false;
    delete p.target;
    delete p.time;
  }
  if (changed || (alone && context.activity === "Đón con")) {
    p.flex = profile.flex;
    p.child = false;
    p.group = profile.group;
    p.condition = null;
    p.sensitive = profile.sensitive;
    p.duration = profile.duration;
    p.durationBound = null;
    p.durationKnown = false;
    p.activity =
      act ||
      (alone && context.activity !== "Đón con"
        ? context.activity
        : profile.activity);
  }
  if (alone) {
    p.child = false;
    p.group = profile.group;
  }
  if (parsed.audience && !alone) {
    p.condition = parsed.condition;
    p.sensitive = !!parsed.condition || profile.sensitive;
    p.child = child;
    p.withChild = parsed.withChild;
    p.group = parsed.senior
      ? "senior"
      : parsed.condition
        ? "sensitive"
        : "unknown";
  }
  if (act) {
    p.activity = act;
    p.park = park;
    p.stroll = parsed.stroll;
  }
  // A role used for another outing must not override the activity just named.
  if (act && ["work", "school"].includes(p.group) && idx !== 1 && idx !== 2) {
    p.group = "unknown";
    p.flex = true;
    p.awaitingShift = false;
  }
  if (alone && !p.activity && context.activity === "Đón con")
    p.activity = "Đi bộ";
  if (idx === 1) p.group = "school";
  if (idx === 2) {
    p.group = "work";
    if (context.group !== "work" && !found.length) p.hasTime = false;
  }
  if (
    /bat buoc|khong doi gio|phai di|phai don|khong the doi|cannot change/.test(
      q,
    )
  )
    p.flex = false;
  if (/co the doi gio|linh hoat/.test(q)) p.flex = true;
  if (/bi hen|de ho|nhay cam|viem mui|benh tim|asthma/.test(q))
    p.sensitive = true;
  if (/toi khoe|nguoi khoe|khong nhay cam/.test(q)) {
    p.sensitive = false;
    p.group = "healthy";
    p.condition = null;
    p.child = false;
  }

  if (duration != null) {
    p.duration = duration;
    p.durationKnown = true;
    p.durationBound = durationBound;
  }
  return p;
}
