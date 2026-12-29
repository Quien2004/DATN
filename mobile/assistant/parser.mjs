import { activities, pad, validTime } from "./shared.mjs";
export function clean(s) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d")
    .trim();
}
export function times(q) {
  const found = [];
  for (const m of q.matchAll(
    /\b([01]?\d|2[0-3])\s*(?:(?:gio|h|:)\s*(?:(\d{1,2})\b(?!\s*phut))?|(?=sang\b|chieu\b|toi\b|am\b|pm\b))\s*(sang|chieu|toi|am|pm)?\b/g,
  )) {
    let h = Number(m[1]);
    if (
      h < 12 &&
      (/^(chieu|toi|pm)$/.test(m[3]) || (!m[3] && /chieu nay|toi nay/.test(q)))
    )
      h += 12;
    if (h === 12 && m[3] === "am") h = 0;
    const t = pad(h) + ":" + pad(m[2] || 0);
    if (validTime(t)) found.push(t);
  }
  return found;
}
export const parseTime = (q) => times(q)[0] || null;

// Hide duration spans before parsing clock times, including "18 giờ 40 phút chạy bộ".
function durationOf(q) {
  const pattern =
    /\b(duoi |hon |khoang |tam )?(\d+(?:[,.]\d+)?|mot|hai|nua)\s*(phut|mins?|minutes?|tieng|hours?)\b(?!\s*(?:nua|from now))/;
  const match = q.match(pattern);
  if (!match) return { masked: q, duration: null };
  const [, prefix, value, unit] = match;
  const n =
    { mot: 1, hai: 2, nua: 0.5 }[value] ?? Number(value.replace(",", "."));
  const minutes = Math.round(n * (/phut|min/.test(unit) ? 1 : 60));
  return {
    masked: q.replace(pattern, " "),
    duration: minutes > 0 ? minutes : null,
    durationBound:
      prefix === "duoi " ? "under" : prefix === "hon " ? "over" : null,
  };
}
export function parseMessage(message, context = {}) {
  // Preserve "tối" (evening) before folding accents into "toi" (also "tôi").
  const q = clean(
    message
      .normalize("NFC")
      .replace(
        /^(buổi )?tối(?=\s+(?:có|nên|đi|chạy|không khí|trời|ra ngoài|tập|đạp|cho)\s)/i,
        "tối nay",
      ),
  )
    .slice(0, 500)
    .replace(/\s+/g, " ")
    .replace(/\b(?:zay|z|v)\b/g, "vay")
    .replace(/\bmay\s*(?:h|g)\b/g, "may gio")
    .replace(/\b(?:h|g) nao\b/g, "gio nao")
    .replace(
      /^(?:(vay|the|con)[ ,]+)?h (?=[a-z])/,
      (_, prefix) => (prefix ? prefix + " " : "") + "gio ",
    )
    .replace(/\b(?:bnh|bn)\s*(?:h|gio)\b/g, "may gio")
    .replace(/\bkk\b/g, "khong khi")
    .replace(/\bhnay\b/g, "hom nay")
    .replace(/\bpm\s*2\s*[.,]?\s*5\b/g, "pm2.5")
    .replace(/\bpm\s*10\b/g, "pm10")
    .replace(/\b(bh|bay h|bjo)\b/g, "bay gio")
    .replace(/\b(ko|kh|k|khg|khoong|hong|hok)\b/g, "khong")
    .replace(/\b(dc|dk)\b/g, "duoc")
    .replace(/\b(\d+)\s*(?:p|ph)\b/g, "$1 phut")
    .replace(/\b(\d{1,2})\s*(?:h|gio)\s*ruoi\b/g, "$1:30")
    .replace(/\b(\d{1,2})g(?=\d|\b)/g, "$1h")
    .replace(
      /\b(sang|chieu|toi) (nay|mai) luc (\d{1,2})\b(?!\s*(?:h|gio|:))/g,
      "$1 $2 luc $3h",
    );
  const { masked, duration, durationBound } = durationOf(
    q.replace(/nua gio\b/g, "nua tieng"),
  );
  const found = times(
    masked.replace(/(\d+)\s*[-–]\s*(\d+)(?=h|\s*gio)/, "$1h den $2"),
  );
  const instant =
    /bay gio|hien tai|luc nay|ngay gio|^(?:(?:the|vay|con|neu|the con) )?gio(?:[?!. ]*$|[ ,]+(?!nao|gi |tot nhat|it bui|mai|nay ngay mai))|\bnow\b/.test(
      q,
    );
  const acts = [
    /don con|don be|pickup|pick up/,
    /lop hoc|ca lop|tiet \d|the duc|giao vien|school|class/,
    /giao hang|lam ngoai|di ca|trong ca|chay xe|shipper|shift/,
    /da bong|da banh|choi bong|football|soccer/,
    /dap xe|cycling|cycle|bike/,
    /chay|jog|run/,
    /di bo|di dao|cong vien|di choi|walk|\bpark\b/,
    /di lam|commut/,
    /\b(di cho|ra cho|den cho|di mua do|di mua thuc pham|market visit|grocery shopping)\b/,
    /\b(phoi (?:quan ao|ao quan|do|chan|ao|quan)|dry laundry|hang laundry)\b/,
  ];
  let idx = acts.findIndex((r) => r.test(q));
  if (idx < 0 && /tới chợ/iu.test(message)) idx = 8;
  // "đá" can shorten "đá banh". Do not mistake the past marker "đã" for it.
  if (
    idx < 0 &&
    !/đã\s/iu.test(message) &&
    (/\b(?:nen|di|co the) da (?:luc|may gio|gio nao|khi nao|vao|bay gio)\b/.test(
      q,
    ) ||
      (context.activity === "Đá bóng" &&
        /\bda (?:luc|may gio|gio nao|duoc|vao|\d)|\b(?:may gio|gio nao) (?:thi )?da\b/.test(
          q,
        )))
  )
    idx = 3;
  const act = idx >= 0 ? activities[[3, 7, 6, 4, 2, 1, 0, 5, 8, 9][idx]] : null;
  const park = /cong vien|\bpark\b/.test(q);
  // A request to find a time is different from checking a specified time.
  const findTime =
    !found.length &&
    !instant &&
    (/\b(gio nao|may gio|luc nao|khi nao|thoi diem nao|thoi gian nao|khung gio nao|buoi nao|nen di luc|best time|what time|when (should|can|to)|good time|suitable time)\b/.test(
      q,
    ) ||
      /\b(thoi gian|thoi diem|khung gio|gio|luc)\b.*\b(thich hop|phu hop|ly tuong|hop ly|tot nhat|nen di|dep|thuan loi)\b/.test(
        q,
      ) ||
      /\b(goi y|tim|chon|de xuat)\b.*\b(gio|thoi gian|thoi diem)\b/.test(q) ||
      (!!act &&
        /\b(it bui nhat|sang nay|chieu nay|toi nay|sang mai|chieu mai|toi mai|this morning|afternoon|tonight|tomorrow morning)\b/.test(
          q,
        )));
  const sameTime =
    /^(neu |con |the |vay |what (if|about) |how about )|thi sao|gio do|luc do|cung gio|same time/.test(
      q,
    );
  const child =
    /\b(don con|voi con|voi be|cung be|cung con|con toi|cho be|tre em|tre nho|tre con|em be|tre so sinh|(?:be|tre|con) \d+ tuoi|con minh|dua con|children|child|kids?|don be)\b/.test(
      q,
    );
  const senior =
    /\b(cao tuoi|lon tuoi|nguoi gia|ong ba|elderly|older adults?|(?:[6-9]\d|100) tuoi)\b/.test(
      q,
    );
  const condition = /\b(bi hen|benh hen|hen suyen|hen phe quan|asthma)\b/.test(
    q,
  )
    ? "asthma"
    : /\b(benh tim|benh phoi|benh ho hap|benh nen|co benh|nguoi benh|viem phe quan|copd|heart disease|lung disease|tim mach|nguoi bi benh)\b/.test(
          q,
        )
      ? "condition"
      : null;
  const alone = /mot minh|chi minh toi|khong di voi con|alone/.test(q);
  const offset =
    q.match(/(\d+)\s*(?:(?:gio|tieng|h)\s*nua|hours? from now)/) ||
    q.match(/\+(\d+)\s*(?:h|gio)/);
  const dustNow =
    !found.length &&
    !offset &&
    !findTime &&
    !/\b(mai|du bao|sap toi|gio toi|tieng toi|toi nay|sang nay|chieu nay|hom qua|gio qua|tieng qua|gio do|luc do|nhat)\b/.test(
      q,
    ) &&
    (/\b(?:co |nhieu )?bui(?: min)?(?: nhieu| qua| lam| cao)? (?:khong|ko|k|khong vay|khong nhi)\b/.test(
      q,
    ) ||
      /\bngoai troi (?:co )?(?:nhieu )?bui\b/.test(q) ||
      (act === "Phơi đồ" &&
        !(sameTime && (context.timeSearch || context.hasTime))));

  return {
    q,
    found,
    instant: instant || dustNow,
    dustNow,
    idx,
    act,
    park,
    stroll: /\bdi dao\b/.test(q),
    findTime,
    sameTime,
    child,
    withChild:
      /\b(voi con|voi be|cung be|cung con|dua con|with (a )?(child|kid))\b/.test(
        q,
      ),
    senior,
    condition,
    audience: child || senior || !!condition,
    alone,
    duration,
    durationBound,
    offset,
  };
}
