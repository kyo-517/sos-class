export const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

export function nextSpeed(current: number, direction: number) {
  return direction > 0
    ? (speeds.find((s) => s > current) ?? speeds.at(-1)!)
    : ([...speeds].reverse().find((s) => s < current) ?? speeds[0]);
}

export function seekTime(current: number, delta: number, duration: number) {
  return Math.min(duration, Math.max(0, current + delta));
}

export function playbackKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey)
    return;
  const target = e.target as HTMLElement | null;
  if (
    target?.closest?.(
      "input:not([data-media-slider]), select, textarea, [contenteditable], audio, video, dialog, [role=dialog], [role=textbox], [role=separator], #assistant",
    )
  )
    return;
  if (e.shiftKey && e.key !== "<" && e.key !== ">") return;
  switch (e.key.toLowerCase()) {
    case " ":
      if (
        target?.closest?.(
          "button, a, summary, [role=button]:not([data-play-surface])",
        )
      )
        return;
      return "toggle";
    case "k":
      return "toggle";
    case "j":
      return "back";
    case "l":
      return "forward";
    case "[":
    case "<":
      return "slower";
    case "]":
    case ">":
      return "faster";
    case "m":
      return "mute";
    case "f":
      return "fullscreen";
    case "escape":
      return "exit";
    case "arrowleft":
    case "arrowright":
      if (target?.closest?.("input")) return;
      return e.key === "ArrowLeft" ? "previous" : "next";
    case "enter":
      if (target?.hasAttribute?.("data-play-surface")) return "toggle";
  }
}
