import { useState } from "react";
import { useStudy } from "./main";
import { api, type Message } from "./core";
import { guardInput } from "./agent/guard";
import {
  appendCardTurn,
  cardHistory,
  cardReply,
  cardTurn,
  hintCard,
} from "./cardChat";

type Session = { q?: string; busy?: string; note?: string; hint?: boolean };

// Drafts and pending requests stay local to the drawer. Completed turns are
// saved to the card that initiated the request, even if grading moved us on.
export function useCardChat(cloud: boolean, remember: boolean) {
  const a = useStudy();
  const focus = a.reviewFocus;
  const [sessions, change] = useState<Record<string, Session>>({});
  const id = focus?.id || "";
  const session = sessions[id] || {};
  function patch(values: Session) {
    change((prev) => ({ ...prev, [id]: { ...prev[id], ...values } }));
  }
  function tell(note: string) {
    patch({ note });
  }
  async function send(copy = false, question = session.q?.trim(), repeat?: Message) {
    if (!focus || !question || session.busy) return;
    const guard = guardInput(question);
    if (!guard.ok) return tell(guard.reason);
    patch({ busy: question, hint: !focus.revealed, note: "" });
    try {
      const turn = cardTurn(a.state, focus, question, remember, a.all, repeat);
      if (repeat)
        turn.prompt +=
          "\n请用更简单的话重新讲完整。先说从题目哪里看出要这样做，解释为什么想到这一步，再把计算逐行写清楚。遵守原问题对提示和答案的要求。";
      if (copy) {
        const context = turn.history.map(
          (m) => (m.user ? "学生 " : "助手 ") + m.text,
        );
        await navigator.clipboard.writeText(
          [...context, turn.prompt].join("\n\n"),
        );
        tell("已复制本题和关联资料");
        return;
      }
      if (!repeat && question === session.q?.trim()) patch({ q: "" });
      let text = "";
      let truncated = false;
      const savedHint =
        !focus.revealed && focus.card.card?.hint && question === hintCard;
      if (cloud && !savedHint) {
        try {
          const result = await api("ask?space=" + a.id, {
            prompt: turn.prompt,
            history: turn.history,
            purpose: "explanation",
            maxTokens: focus.revealed ? 8000 : 2400,
          });
          text = result.text;
          truncated = !!result.truncated;
        } catch (e: any) {
          tell(e.message + " 已改用本题的本地资料。");
        }
      }
      const reply = cardReply(focus, turn, text, truncated);
      if (repeat) {
        reply.follow = false;
        if (text) reply.retrieval = "重新讲解 · " + turn.refs.length + " 处来源";
      }
      a.update((s) => appendCardTurn(s, focus, question, reply));
    } catch (e: any) {
      tell(e.message);
    } finally {
      patch({ busy: "" });
    }
  }
  function clear() {
    if (confirm("清空本题的对话和提示？")) {
      a.update((s) => {
        const cardChats = { ...s.cardChats };
        delete cardChats[id];
        return { ...s, cardChats };
      });
    }
  }
  return {
    send,
    clear,
    tell,
    set: (q: string) => patch({ q }),
    q: session.q || "",
    note: session.note,
    busy:
      session.busy &&
      (focus?.revealed || session.hint ? session.busy : "正在准备本题讲解…"),
    history: focus ? cardHistory(a.state, focus) : [],
  };
}
