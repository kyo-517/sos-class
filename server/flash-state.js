import { randomUUID } from "node:crypto";

// A tab opened before the first generated batch may still post its entire
// workspace. Keep only the missing batch data, never an old general chat.
// An explicit flashSets (including []) or a workspace reset takes precedence.
export function preserveFlashSets(next, previous) {
  const sets = previous?.agent?.flashSets;
  if (!next?.agent || Object.hasOwn(next.agent, "flashSets") || !sets?.length)
    return next;
  const ids = new Set(sets.map((set) => set.id));
  function preserve(saved, current) {
    const entries = Object.entries(saved || {}).filter(([key]) => {
      const [type, id] = key.split(":");
      return type === "flash" && ids.has(id);
    });
    return entries.length
      ? { ...Object.fromEntries(entries), ...current }
      : current;
  }
  return {
    ...next,
    agent: { ...next.agent, flashSets: sets },
    marks: preserve(previous.marks, next.marks),
    cardChats: preserve(previous.cardChats, next.cardChats),
  };
}

// Tabs post full snapshots. Refuse a stale snapshot before it can restore
// a withdrawn quiz grade or replace a newer deck, conversation or rating.
export function workspaceSave(next, previous) {
  if ((next._revision ?? null) !== (previous._revision ?? null)) return;
  const state = preserveFlashSets(next, previous);
  return { ...state, _revision: randomUUID() };
}
