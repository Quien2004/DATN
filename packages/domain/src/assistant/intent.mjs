import { clean, parseTime, times } from "./parser.mjs";

export function asksClock(q) {
  return /^(?:(?:bay gio|hien tai|luc nay|gio|o da nang|viet nam) )?(?:la |dang la |da |da la )?(?:may gio|bao nhieu gio)(?: roi| vay| hien tai| o viet nam| o da nang)*[?!. ]*$|^what time is it\b/.test(
    q,
  );
}

export function asksParticles(q) {
  return (
    /pm\s*(?:10|2[.,]?5)|bui min/.test(q) &&
    /la gi|nghia la|la loai|khai niem|giai thich|khac|phan biet|giong nhau|what is|difference|versus|\bvs\b|nguy hiem hon|(?:so sanh|compare).*(?:pm.*pm)/.test(
      q,
    )
  );
}
export function intent(message, ctx = {}) {
  const q = clean(message);
  if (
    /kho tho (rat )?(nang|du doi|nghiem trong|qua)|khong tho (duoc|noi)|can't breathe|cannot breathe|severe shortness/.test(
      q,
    )
  )
    return "urgent";
  if (
    /chan doan|bi benh gi|co phai.*(hen|benh)|uong thuoc|doi thuoc|diagnos|medication/.test(
      q,
    )
  )
    return "medical";
  if (
    /^(bat dau lai|lam lai tu dau|dat lai hoi thoai|restart|reset)[.!?]*$/.test(
      q,
    )
  )
    return "reset";
  if (
    asksClock(q) ||
    asksParticles(q) ||
    /(pm ?10|nowcast|pm ?2[.,]?5|aqi) (la gi|nghia la gi)|what is (nowcast|pm10)/.test(
      q,
    )
  )
    return "info";
  if (
    /^(nhac\b|dat (loi )?nhac|hay nhac |u, nhac |remind me)/.test(q) ||
    (ctx.waitingForReminder &&
      parseTime(q) &&
      times(q).length === 1 &&
      !/chay|di bo|don con/.test(q))
  )
    return "remind";
  if (
    /aqi la gi|pm2[.,]?5 la gi|what is (aqi|pm)|^chao|xin chao|^hi\b|cam on|thank|hello/.test(
      q,
    )
  )
    return "info";
  if (times(q).length > 1 || /so sanh|compare/.test(q)) return "compare";
  if (
    !times(q).length &&
    /bay gio|hien tai|luc nay|\bnow\b|do am|nhiet do|pm10|aqi|so do|khong khi/.test(
      q,
    ) &&
    !/mai|tomorrow/.test(q)
  )
    return "current";
  if (/mai|tomorrow/.test(q)) return "tomorrow";
  if (/don con|don be|voi con|voi be|cung be|cung con|mot minh/.test(q))
    return "companion";
  return "plan";
}
