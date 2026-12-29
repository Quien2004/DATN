import {
  activities,
  defaults,
  nameOf,
  day,
  fullDate,
  minute,
  timeOnDay,
  validTime,
} from "./assistant/shared.mjs";

// Month arithmetic uses UTC fields of the Vietnam calendar date, independent
// of the phone's local timezone. Weeks start on Monday.
export function calendarMonth(anchor, offset = 0) {
  const midnight = timeOnDay("00:00", anchor);
  const local = new Date(midnight + 7 * 60 * minute);
  const start = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + offset, 1),
  );
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() + 1;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = start.getTime() - 7 * 60 * minute;
  const blanks = (start.getUTCDay() + 6) % 7;
  return { year, month, first, days, blanks };
}

export function newOuting() {
  const { activity, time, duration, flex } = defaults;
  return { activity, time, duration, flex };
}

export function activityName(value) {
  const name = value.trim().replace(/\s+/g, " ");
  return (
    activities.find((a) =>
      [a, nameOf(a, true)].some(
        (label) => label.toLowerCase() === name.toLowerCase(),
      ),
    ) || name
  );
}

// Monday = 0, Sunday = 6 in Vietnam.
function weekday(target) {
  return (new Date(target + 420 * minute).getUTCDay() + 6) % 7;
}

function repeatFields(days) {
  const repeat = [...new Set(Array.isArray(days) ? days : [])]
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 7)
    .sort();
  return repeat.length ? { repeat } : {};
}

export function nextOccurrence(item, from) {
  if (!item.repeat?.length) return item;
  let target =
    item.target + Math.max(0, Math.ceil((from - item.target) / day)) * day;
  for (let i = 0; i < 7; i++, target += day) {
    if (item.repeat.includes(weekday(target))) return { ...item, target };
  }
  return item;
}

export function occurrences(item, from, until) {
  if (!item.repeat?.length)
    return item.target >= from && item.target < until ? [item] : [];
  const rows = [];
  for (
    let target = nextOccurrence(item, from).target;
    target < until;
    target += day
  ) {
    if (item.repeat.includes(weekday(target))) rows.push({ ...item, target });
  }
  return rows;
}

function conflicts(a, b) {
  if (
    a.time !== b.time ||
    a.activity.toLowerCase() !== b.activity.toLowerCase()
  )
    return false;
  if (a.repeat && b.repeat) return a.repeat.some((n) => b.repeat.includes(n));
  const [series, single] = a.repeat ? [a, b] : [b, a];
  return nextOccurrence(series, single.target).target === single.target;
}

function valid(plan) {
  return (
    typeof plan?.activity === "string" &&
    plan.activity.trim() &&
    validTime(plan.time) &&
    Number.isInteger(plan.duration) &&
    plan.duration > 0 &&
    plan.duration <= 720
  );
}

// A calendar entry is independent from the assistant's current conversation.
// An empty array is authoritative, even if a legacy activity is still present.
export function loadProfile(raw = {}, now = Date.now()) {
  const profile = { ...defaults, saved: true, ...raw, distance: "" };
  const rows = Array.isArray(profile.outings) ? profile.outings : [profile];
  const ids = new Set();
  const outings = rows
    .filter(valid)
    .map(({ id, activity, time, duration, flex, target, repeat, history }) => {
      if (!Number.isSafeInteger(id) || id < 1 || ids.has(id)) {
        id = ids.size + 1;
        while (ids.has(id)) id++;
      }
      ids.add(id);
      return {
        id,
        activity: activityName(activity),
        time,
        target: timeOnDay(time, Number.isSafeInteger(target) ? target : now),
        duration,
        flex: flex !== false,
        ...repeatFields(repeat),
        ...(Array.isArray(history) ? { history } : {}),
      };
    });
  return { ...profile, ...newOuting(), outings };
}

export function saveOuting(outings, draft, now = Date.now()) {
  if (!valid(draft)) return null;
  const { id, time, duration, flex } = draft;
  const activity = activityName(draft.activity);
  const target = timeOnDay(time, draft.target ?? now);
  const plan = nextOccurrence(
    { activity, time, duration, flex, target, ...repeatFields(draft.repeat) },
    now + 1,
  );
  if (outings.some((item) => item.id !== id && conflicts(item, plan)))
    return null;
  if (id != null) {
    const old = outings.find((item) => item.id === id);
    if (!old || (!old.repeat && old.target <= now)) return null;
    if (old.history) plan.history = old.history;
    if (old.repeat && old.target <= now) {
      const { target, repeat, duration } = old;
      plan.history = [
        ...(old.history || []),
        { target, repeat, duration, until: now + 1 },
      ];
    }
    return outings.map((item) => (item.id === id ? { ...plan, id } : item));
  }
  const nextId = outings.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  return [...outings, { ...plan, id: nextId }];
}

export function outingState(item, now) {
  if (now < item.target) return "upcoming";
  return now < item.target + item.duration * minute ? "ongoing" : "past";
}

export function outingStatus(state, en) {
  if (state === "ongoing") return en ? "In progress" : "Đang diễn ra";
  if (state === "past") return en ? "Past" : "Đã qua";
  return null;
}

export function scheduleGroups(items, now) {
  const tomorrow = timeOnDay("00:00", now) + day;
  return {
    today: items.filter(
      (item) =>
        item.state === "ongoing" ||
        (item.state === "upcoming" && item.target < tomorrow),
    ),
    all: items.filter((item) => item.state === "upcoming"),
    past: items.filter((item) => item.state === "past"),
  };
}

export function upcoming(outings, now) {
  return outings
    .map((item) => nextOccurrence(item, now - item.duration * minute + 1))
    .map((item) => ({ ...item, state: outingState(item, now) }))
    .sort((a, b) => {
      if (a.state === "past" && b.state === "past") return b.target - a.target;
      if (a.state === "past") return 1;
      if (b.state === "past") return -1;
      return a.target - b.target;
    });
}

// Custom names may contain hours or words like "remind". They are labels,
// never commands for the chat parser.
export function outingQuestion(plan, en, now = Date.now()) {
  const tomorrow = timeOnDay("00:00", now) + day;
  const suffix =
    plan.target >= tomorrow + day
      ? " " + fullDate(plan.target)
      : plan.target >= tomorrow
        ? en
          ? " tomorrow"
          : " ngày mai"
        : "";
  const question = (name) =>
    plan.time +
    suffix +
    " " +
    name +
    " " +
    plan.duration +
    (en ? " min OK?" : " phút có ổn không?");
  const display = question(nameOf(plan.activity, en));
  return {
    display,
    text: activities.includes(plan.activity)
      ? display
      : question(en ? "going outside" : "ra ngoài"),
  };
}
