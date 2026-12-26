import { review, type Item, type Mark, type State } from "./core.ts";

type Schedule = Pick<Mark, "level" | "wrong" | "due">;
export type Rating = {
  key: string;
  good: boolean;
  before: Schedule;
  after: Schedule;
  event: State["events"][number];
};
export type FlashRound = {
  keys: string[];
  index: number;
  revealed: boolean;
  ratings: Rating[];
};

export function newRound(keys: string[], first?: string): FlashRound {
  return {
    keys,
    index: first ? Math.max(0, keys.indexOf(first)) : 0,
    revealed: false,
    ratings: [],
  };
}

export function visitCard(round: FlashRound, index: number): FlashRound {
  if (!round.keys[index]) return round;
  const revealed = round.ratings.some((r) => r.key === round.keys[index]);
  return { ...round, index, revealed };
}

// Browsing is independent of grading. After a rating, wrap to any ungraded
// cards (including skipped ones) before offering the end-of-round summary.
export function advanceCard(round: FlashRound, rating?: Rating): FlashRound {
  const { keys, index } = round;
  if (
    !keys[index] ||
    (rating &&
      (rating.key !== keys[index] ||
        round.ratings.some((r) => r.key === rating.key)))
  )
    return round;
  const ratings = rating ? [...round.ratings, rating] : round.ratings;
  const done = new Set(ratings.map((r) => r.key));
  for (let step = 1; step <= keys.length; step++) {
    const next = (index + step) % keys.length;
    if (!done.has(keys[next]))
      return next === index
        ? round
        : { keys, ratings, index: next, revealed: false };
  }
  return { keys, ratings, index: keys.length, revealed: false };
}

export function intervalText(ms: number) {
  return ms >= 86400000 ? ms / 86400000 + " 天" : ms / 60000 + " 分钟";
}

function schedule({ level, wrong, due }: Mark): Schedule {
  return { level, wrong, due };
}

export function rateCard(x: Item, good: boolean, at = Date.now()): Rating {
  return {
    key: x.key,
    good,
    before: schedule(x.m),
    after: schedule(review(x.m, good, at)),
    event: { type: "review", at, fresh: !x.m.due && !x.m.wrong },
  };
}

export function applyRating(s: State, r: Rating): State {
  return {
    ...s,
    marks: { ...s.marks, [r.key]: { ...s.marks[r.key], ...r.after } },
    events: [...s.events, r.event],
  };
}

export function canUndo(s: State, r: Rating) {
  const mark = s.marks[r.key];
  return (
    !!mark &&
    mark.due === r.after.due &&
    mark.level === r.after.level &&
    mark.wrong === r.after.wrong &&
    s.events.includes(r.event)
  );
}

// Only roll back the schedule and this specific review event. Notes, page
// visits and other changes made while reading the source must survive undo.
export function undoRating(s: State, r: Rating): State {
  if (!canUndo(s, r)) return s;
  const marks = { ...s.marks };
  const mark = { ...marks[r.key], ...r.before };
  for (const key of ["level", "wrong", "due"] as const)
    if (mark[key] === undefined) delete mark[key];
  if (Object.keys(mark).length) marks[r.key] = mark;
  else delete marks[r.key];
  return { ...s, marks, events: s.events.filter((e) => e !== r.event) };
}
