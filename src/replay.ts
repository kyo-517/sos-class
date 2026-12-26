export type Cue = { time: number; end?: number; text: string };
export function stamp(time: number) {
  return new Date(time).toISOString().slice(11, 23);
}
export function readTime(value: string) {
  const parts = value.replace(",", ".").split(":").map(Number);
  return Math.round(parts.reduce((sum, n) => sum * 60 + n, 0) * 1000);
}
export function recentThursday(date = new Date()) {
 const d = new Date(date)
 d.setDate(d.getDate()-((d.getDay()+3)%7))
 if (date.getDay()===4 && date.getHours()<12) d.setDate(d.getDate()-7)
 return localDate(d)
}
export function recentMonday(date = new Date()) {
  const d = new Date(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDate(d);
}
export function localDate(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function semesterRange(now = new Date()) {
  const today = new Date(now),
    month = today.getMonth(),
    year = today.getFullYear();
  const from =
    month >= 8
      ? year + "-09-01"
      : month === 0
        ? year - 1 + "-09-01"
        : year + "-02-01";
  if (today.getHours() < 18) today.setDate(today.getDate() - 1);
  const to = localDate(today);
  return { from: from > to ? to : from, to };
}
export function dateFor(day: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const m = day.match(/^(\d+)月(\d+) 周(.)$/);
  if (!m) return "";
  const now = new Date();
  for (const year of [
    now.getFullYear(),
    now.getFullYear() - 1,
    now.getFullYear() + 1,
  ])
    for (const offset of [0, 1, -1]) {
      const d = new Date(year, Number(m[1]) - 1 + offset, Number(m[2]));
      if (
        d.getDate() === Number(m[2]) &&
        "日一二三四五六"[d.getDay()] === m[3] &&
        Math.abs(+d - +now) < 190 * 86400000
      )
        return localDate(d);
    }
  return "";
}
export function clean(cues: Cue[]) {
  const out: Cue[] = [];
  let previous = "",
    last = -Infinity;
  for (const c of cues.slice().sort((a, b) => a.time - b.time)) {
    const raw = c.text.replace(/\s+/g, " ").trim();
    if (!raw || !Number.isFinite(c.time) || c.time < 0) continue;
    if (c.end !== undefined) {
      out.push({ ...c, text: raw });
      previous = "";
      last = -Infinity;
      continue;
    }
    let text = raw;
    if (c.time - last < 6000) {
      if (raw === previous) {
        last = c.time;
        continue;
      }
      if (previous && raw.startsWith(previous) && out.length) {
        out[out.length - 1].text += raw.slice(previous.length);
        previous = raw;
        last = c.time;
        continue;
      }
      for (let n = Math.min(raw.length, previous.length); n >= 5; n--) {
        if (previous.endsWith(raw.slice(0, n))) {
          text = raw.slice(n).trim();
          break;
        }
      }
    }
    previous = raw;
    last = c.time;
    if (text) out.push({ ...c, text });
  }
  return out;
}
export function toVtt(cues: Cue[]) {
  return (
    "WEBVTT\n\n" +
    cues
      .map(
        (c, i) =>
          stamp(c.time) +
          " --> " +
          stamp(
            Math.max(
              c.time + 100,
              c.end ??
                Math.min(
                  cues
                    .slice(i + 1, i + 4)
                    .find(
                      (x) => x.time > c.time && !x.text.startsWith("[切页]"),
                    )?.time ?? Infinity,
                  c.time + (c.text.startsWith("[切页]") ? 2000 : 6000),
                ),
            ),
          ) +
          "\n" +
          c.text.replace(/\n+/g, " "),
      )
      .join("\n\n")
  );
}
export function parseSubtitles(raw: string) {
  return raw
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .flatMap((b) => {
      const m = b.match(
        /((?:\d+:)?\d\d:\d\d[.,]\d+)\s*-->\s*((?:\d+:)?\d\d:\d\d[.,]\d+)[^\n]*\n([\s\S]+)/,
      );
      return m
        ? [
            {
              time: readTime(m[1]),
              end: readTime(m[2]),
              text: m[3].trim().replace(/<[^>]*>/g, ""),
            },
          ]
        : [];
    });
}
function terms(s: string) {
  const a = s.toLowerCase().match(/[a-z][a-z0-9_]+|[\u4e00-\u9fff]+/g) || [];
  return [
    ...new Set(
      a
        .flatMap((w) =>
          /^[a-z]/.test(w)
            ? [w]
            : Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)),
        )
        .filter(
          (w) =>
            ![
              "我们",
              "这个",
              "那个",
              "然后",
              "一个",
              "就是",
              "同学",
              "所以",
              "大家",
              "可以",
              "这里",
              "它的",
              "的话",
              "什么",
            ].includes(w),
        ),
    ),
  ];
}
// Extract actual sentences from each portion of the lecture, retaining time anchors.
export function digest(cues: Cue[], slides: Cue[] = []) {
  if (!cues.length) return "";
  const freq = new Map<string, number>();
  const sentences: Cue[] = [];
  for (const cue of cues) {
    const last = sentences.at(-1);
    if (
      last &&
      /[,，、；]$/.test(last.text) &&
      last.text.length < 120 &&
      cue.time - (last.end ?? last.time) < 14000
    ) {
      last.text += cue.text;
      last.end = cue.end;
    } else sentences.push({ ...cue });
  }
  const parts = sentences
    .flatMap((c) =>
      c.text
        .split(/(?<=[。！？!?；])|(?<=\.)\s+/)
        .map((t) => ({ time: c.time, text: t.trim().slice(0, 240) })),
    )
    .filter((c) => c.text);
  for (const c of parts)
    for (const t of terms(c.text)) freq.set(t, (freq.get(t) || 0) + 1);
  const score = (c: Cue) => {
    const words = terms(c.text);
    return (
      words.reduce((s, w) => s + Math.log(1 + (freq.get(w) || 0)), 0) /
        Math.sqrt(words.length + 1) +
      (/定义|关键|注意|原因|考试|重点|区别|公式|因此|意味着|分别|是指|结论|需要|必须/.test(
        c.text,
      )
        ? 4
        : 0) -
      (c.text.length < 8 ? 3 : 0)
    );
  };
  const length = Math.max(1, parts.at(-1)!.time - parts[0].time);
  const bins = Math.min(
    14,
    parts.length < 5 ? parts.length : Math.ceil(parts.length / 3),
    Math.max(3, Math.ceil(length / 420000)),
  );
  const groups = new Map<number, Cue>();
  for (const c of parts) {
    const bucket = Math.min(
      bins - 1,
      Math.floor(((c.time - parts[0].time) / length) * bins),
    );
    const prev = groups.get(bucket);
    if (!prev || score(c) > score(prev)) groups.set(bucket, c);
  }
  const selected = parts.length <= 5 ? parts : [...groups.values()];
  const topics = [...freq]
    .filter(
      ([t, n]) => n >= 2 && t.length >= 2 && !/字幕|页字|第一页|第二页/.test(t),
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map((x) => x[0]);
  const anchor = (c: Cue) => "[" + stamp(c.time).slice(0, 8) + "] " + c.text;
  const questions = parts
    .filter((x) => /考试|考点|作业|重点|注意|易错|[？?]/.test(x.text))
    .slice(0, 8);
  const focus = selected
    .flatMap((c) => {
      const phrase = c.text.match(
        /([\u4e00-\u9fffA-Za-z]{2,12})(?:是指|定义为|分为|包括|由.{1,5}组成|有[一二三四五六七八九十0-9]+种)/,
      )?.[1];
      if (!phrase) return [];
      const subject = phrase.replace(
        /^.*(?:学习|关于|下面介绍|讲解|再看|复习)/,
        "",
      );
      if (subject.length < 2) return [];
      return [
        "[" +
          stamp(c.time).slice(0, 8) +
          "] 如何用自己的话说明「" +
          subject +
          "」？",
      ];
    })
    .slice(0, 5);
  return [
    "## 课堂要点（原句摘录）",
    ...selected.map(anchor),
    ...(focus.length ? ["\n## 自测建议（自动生成）", ...focus] : []),
    ...(questions.length ? ["\n## 提问与提醒", ...questions.map(anchor)] : []),
    ...(slides.length
      ? ["\n## 课件切换", ...slides.slice(0, 120).map(anchor)]
      : []),
    ...(topics.length ? ["\n## 高频词", topics.join(" · ")] : []),
  ].join("\n");
}
export function summaryChunks(cues: Cue[], limit = 6000) {
  const chunks: string[] = [];
  let chunk = "";
  for (const c of cues) {
    const row = "[" + stamp(c.time).slice(0, 8) + "] " + c.text + "\n";
    if (chunk && chunk.length + row.length > limit) {
      chunks.push(chunk);
      chunk = "";
    }
    chunk += row;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

export function transferSummary(
  rows: { status: string; bytes?: number; total?: number }[],
) {
  let pending = 0, partial = 0, unknown = false;
  for (const r of rows) {
    // Completed rows retain their original byte count after cleanup.
    if (r.status !== "下载中") continue;
    partial += r.bytes || 0;
    if (!r.total) unknown = true;
    else pending += Math.max(0, r.total - (r.bytes || 0));
  }
  const size = (n: number) => n >= 1e9
    ? (n / 1e9).toFixed(2) + " GB"
    : Math.ceil(n / 1e6) + " MB";
  return [
    unknown ? "原片传输量统计中" : "原片待传输 " + size(pending),
    "临时分片 " + size(partial),
    "入库后清理原片",
  ].join(" · ");
}

// Only permanent course identifiers, never signed player URLs or session data.
export function replaySource(value: unknown): value is string {
  return typeof value === "string" && (
    /^https:\/\/look\.tongji\.edu\.cn\/livingroom\?course_id=\d+&sub_id=\d+&tenant_code=\d+$/.test(value) ||
    /^http:\/\/192\.168\.181\.238:8081\/videos\/lesson_video_[a-f0-9]{8}\.mp4$/.test(value)
  );
}

export function replayLink(room: unknown, ms: number) {
  if (!replaySource(room) || !Number.isFinite(ms) || ms < 0 || ms >= 86400000)
    return undefined;
  return room + (room.endsWith(".mp4") ? "#t=" : "#sos-time=") + Math.floor(ms / 1000);
}
