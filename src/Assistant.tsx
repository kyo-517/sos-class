import { backfill, queryPlan, type Branch } from "./context";
import { semesterAction, summary, supportedCourse } from "./Semester";
import { semantic } from "./hybrid";
import { stamp, readTime } from "./replay";
import { STUDIO } from "./Studio";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Copy,
  Settings,
  Sparkles,
  X,
  Plus,
  PanelRightClose,
} from "lucide-react";
import { useStudy } from "./main";
import { api, type Item, type Message } from "./core";
import { goalItems, localResult, role, isScope } from "./exam";
import katex from "katex";
import "katex/dist/katex.min.css";

function Answer({
  text,
  refs,
  open,
}: {
  text: string;
  refs: (Item | undefined)[];
  open: (x: Item) => void;
}) {
  return (
    <>
      {text
        .split(
          /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\[[\s\S]*?\\\]|\\\(.+?\\\)|\*\*[^*]+\*\*)/g,
        )
        .map((v, i) => {
          if (!(i % 2))
            return (
              <span key={i}>
                {v.split(/(\[\d{1,2}\])/g).map((part, j) => {
                  const r = j % 2 ? refs[Number(part.slice(1, -1)) - 1] : null;
                  return r ? (
                    <button
                      className="inlineRef"
                      key={j}
                      title={
                        r.d.name +
                        " · " +
                        (r.stamp || "第 " + (r.i + 1) + " 页")
                      }
                      onClick={() => open(r)}
                    >
                      {part}
                    </button>
                  ) : (
                    part
                  );
                })}
              </span>
            );
          if (v.startsWith("**"))
            return <strong key={i}>{v.slice(2, -2)}</strong>;
          const block = v.startsWith("$$") || v.startsWith("\\[");
          const n = block || v.startsWith("\\") ? 2 : 1;
          try {
            return (
              <span
                key={i}
                dangerouslySetInnerHTML={{
                  __html: katex.renderToString(v.slice(n, -n), {
                    displayMode: block,
                    trust: false,
                    maxSize: 10,
                    maxExpand: 500,
                    throwOnError: true,
                  }),
                }}
              />
            );
          } catch {
            return v;
          }
        })}
    </>
  );
}

function SourceTree({
  rows,
  refs,
  open,
}: {
  rows: Branch[];
  refs: (Item | undefined)[];
  open: (x: Item) => void;
}) {
  const groups: { root: Branch; children: Branch[] }[] = [];
  for (const row of rows) {
    if (!row.depth || !groups.length) groups.push({ root: row, children: [] });
    else groups.at(-1)!.children.push(row);
  }
  function link(r: Branch) {
    const dest = refs.find((x) => x?.key === r.key);
    return (
      <button
        className={r.excluded ? "outside" : ""}
        disabled={!dest}
        onClick={() => dest && open(dest)}
      >
        <span>
          {r.title}
          {r.excluded && <small> · 正考范围外</small>}
        </span>
        <small>{dest ? "p. " + (dest.i + 1) : "已移除"}</small>
      </button>
    );
  }
  return (
    <section className="sourceTree" aria-label="可跳转的章节导图">
      <b>章节导图</b>
      {groups.map(({ root, children }, i) => (
        <details key={i} open={groups.length <= 2 || i === 0}>
          <summary>
            {root.title}
            {root.excluded ? " · 正考范围外" : ""}
          </summary>
          <div>
            {root.detail && <small>{root.detail}</small>}
            {link({ ...root, title: "打开本章" })}
            {children.map((r, j) => (
              <div key={j}>{link(r)}</div>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}
function Response({ m }: { m: Message }) {
  const a = useStudy();
  const refs = (m.refs || []).map((k) => a.all.find((x) => x.key === k));
  const home = refs.find((r) => r && !isScope(role(r.d, a.state))) || refs[0];
  const recording =
    refs.find(
      (r) =>
        r &&
        (r.d.track || r.d.recording || r.d.room) &&
        m.times?.[r.key] != null,
    ) ||
    refs.find(
      (r) =>
        r?.track ||
        r?.d.recording ||
        r?.d.room ||
        r?.d.track ||
        r?.moments?.length,
    );
  const saved = home?.m.note?.includes(m.text);
  function closeMobile() {
    if (matchMedia("(max-width: 999px)").matches) a.closeAssistant();
  }
  function open(r: Item) {
    a.jump(r, m.times?.[r.key]);
    closeMobile();
  }
  function listen(r: Item) {
    if (r.d.recording || r.d.room) return open(r);
    const cue = r.moments?.[0];
    const track = cue?.track || r.track || r.d.track;
    const time =
      m.times?.[r.key] ?? cue?.time ?? r.atMs ?? readTime(r.stamp || "0");
    if (track) {
      a.studio({
        tab: "原声",
        track,
        time,
        back: a.view === 6 ? a.active.key : undefined,
      });
      closeMobile();
    }
  }
  return (
    <>
      {m.retrieval ? (
        <small className="retrieved">
          {m.local ? "本机 · " : ""}
          {m.retrieval}
        </small>
      ) : (
        m.local && <small>本地检索 · 资料摘录</small>
      )}
      <Answer text={m.text} refs={refs} open={open} />
      {!!m.outline?.length && (
        <SourceTree rows={m.outline} refs={refs} open={open} />
      )}
      {!!refs.length && (
        <>
          <div className="replyActions">
            {recording &&
              (a.space?.studio ||
                recording.d.recording ||
                recording.d.room) && (
                <button onClick={() => listen(recording)}>
                  {recording.d.room ? "查看讲解" : "回听原声"}
                  {m.times?.[recording.key] != null
                    ? " " + stamp(m.times[recording.key]).slice(0, 8)
                    : ""}
                </button>
              )}
            {home && (
              <button
                disabled={saved}
                title={
                  home.d.name +
                  " · " +
                  (home.stamp || "第 " + (home.i + 1) + " 页")
                }
                onClick={() =>
                  a.mark(home.key, {
                    note: [home.m.note, m.text].filter(Boolean).join("\n\n"),
                  })
                }
              >
                {saved ? "已存入笔记" : "存入笔记"}
              </button>
            )}
            {home && (
              <button onClick={() => open(home)}>
                {home.d.ext === "quiz" ? "去自测" : "查看出处"}
              </button>
            )}
          </div>
          <details className="sources">
            <summary>参考资料 · {refs.length} 处</summary>
            {refs.map((r, j) =>
              r ? (
                <button key={j} onClick={() => open(r)}>
                  [{j + 1}] {r.d.name} ·{" "}
                  {m.times?.[r.key] != null
                    ? stamp(m.times[r.key]).slice(0, 8)
                    : r.stamp || "第 " + (r.i + 1) + " 页"}
                </button>
              ) : (
                <small key={j}>[{j + 1}] 原资料已移除</small>
              ),
            )}
          </details>
        </>
      )}
    </>
  );
}
export function Assistant() {
  const a = useStudy(),
    [q, set] = useState(""),
    [busy, wait] = useState(""),
    [note, tell] = useState(""),
    [rewrite, expand] = useState(false),
    [remember, rememberChange] = useState(
      () => localStorage.getItem("context-" + a.id) !== "off",
    ),
    [offline, local] = useState(
      () => localStorage.getItem("sos-assistant-mode") !== "cloud",
    );
  const history = a.state.chat,
    x = a.view === 6 || a.view === STUDIO ? a.active : undefined,
    cloud = a.config.model && !offline;
  const scroll = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (a.drawer) {
      input.current?.focus({ preventScroll: true });
      if (a.drawer.q) set(a.drawer.q);
    }
  }, [a.drawer]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [history.length, busy, !!a.drawer]);
  async function send(copy = false) {
    const question = q.trim();
    if (!question || busy) return;
    wait(question);
    tell("");
    const command = question.replace(/[。？！?!\s]/g, "");
    if (
      !copy &&
      supportedCourse(a.space?.name) &&
      /^(同步本学期回放|同步本学期字幕|暂停回放同步|查看回放进度|查看字幕进度)$/.test(
        command,
      )
    ) {
      const action = command.startsWith("同步")
        ? "sync"
        : command.startsWith("暂停")
          ? "pause"
          : "status";
      try {
        const value = await semesterAction(a.id, action);
        const text =
          summary(value) +
          (value.enabled && !value.online
            ? "\n在 Chrome 中打开这门课的回放，点 SOS Class 扩展的「连接本课程」。"
            : "") +
          "\n在「回放与录制」查看每一节。";
        a.update((s) => ({
          ...s,
          chat: [
            ...s.chat,
            { user: true, text: question, local: true },
            { text, local: true },
          ],
        }));
        set("");
      } catch (e: any) {
        tell(e.message);
      } finally {
        wait("");
      }
      return;
    }
    const contextState = remember ? a.state : { ...a.state, chat: [] };
    const query = queryPlan(a.all, contextState, question, x);
    const lookup = semantic(a.id, query.words);
    let extra: string[] = [];
    if (!copy && cloud && rewrite) {
      try {
        const reply = await api("ask?space=" + a.id, {
          brief: true,
          history: [],
          prompt:
            "从学习问题中提炼最多三个专业检索词。只输出 JSON 字符串数组。问题如下\n" +
            question.slice(0, 450),
        });
        const terms = JSON.parse(reply.text);
        if (Array.isArray(terms))
          extra = terms
            .filter(
              (t) => typeof t === "string" && t.length > 1 && t.length <= 24,
            )
            .slice(0, 3);
      } catch {
        tell("扩展词不可用，已用本机结果。");
      }
    }
    const { hits } = await lookup;
    const {
      refs,
      prompt,
      outline,
      summary: retrieval,
      answer: report,
      follow,
    } = goalItems(a.all, contextState, question, x, hits, extra);
    const times: Record<string, number> = Object.fromEntries(
      hits
        .filter((h) => h.time != null && refs.some((r) => r.key === h.key))
        .map((h) => [h.key, h.time!]),
    );
    const refKeys = new Set(refs.map((r) => r.key));
    const last = history.at(-1);
    const oldNumbers = (last?.refs || []).map(
      (k) => refs.findIndex((r) => r.key === k) + 1,
    );
    const historySafe =
      follow &&
      last?.refs?.length &&
      last.refs.every((k) =>
        a.all.some((t) => t.key === k && role(t.d, a.state) !== "仅阅读"),
      );
    const recap =
      historySafe && !last?.local && oldNumbers.some(Boolean)
        ? last.text
            .slice(0, 950)
            .replace(/\[(\d+)\]/g, (_, v) =>
              oldNumbers[+v - 1]
                ? "[" + oldNumbers[+v - 1] + "]"
                : "（上轮出处未引用）",
            )
        : "";
    if (follow)
      for (const [key, t] of Object.entries(last?.times || {}))
        if (refKeys.has(key) && times[key] == null) times[key] = t;
    if (copy) {
      try {
        await navigator.clipboard.writeText(prompt);
        tell("问题和资料已复制");
      } catch {
        tell("无法访问剪贴板");
      }
      wait("");
      return;
    }
    set("");
    let answer = "";
    try {
      if (cloud)
        answer = (
          await api("ask?space=" + a.id, {
            prompt,
            history: recap
              ? [{ user: true, text: query.prior }, { text: recap }]
              : [],
          })
        ).text;
    } catch (e: any) {
      tell(e.message + " 已改用本地检索。");
      local(true);
    }
    const fallback = !answer;
    if (fallback)
      answer = report || localResult(refs, question, contextState, hits);
    if (!fallback && refs.length) {
      let cited = false;
      answer = answer.replace(/\[(\d{1,3})\]/g, (str, n) => {
        if (!refs[+n - 1]) return "（出处待核对）";
        cited = true;
        return str;
      });
      if (!cited)
        answer +=
          "\n\n可核对的资料 " +
          refs
            .slice(0, 3)
            .map((_, i) => "[" + (i + 1) + "]")
            .join(" ");
    }
    if (
      !fallback &&
      /没有|未给|未提|未提供|找不到|看不到|缺少|没有给|没给|无该页|请上传|请提供|重传/.test(
        answer,
      )
    ) {
      const found = backfill(a.all, contextState, answer, refs);
      if (found.length) {
        const extra = found.map(({ x, title }) => {
          if (!refs.includes(x)) refs.push(x);
          return (
            "[" +
            (refs.indexOf(x) + 1) +
            "] " +
            title +
            " · 第 " +
            (x.i + 1) +
            " 页"
          );
        });
        answer += "\n\n本机补查到以下原页，请对照核实\n" + extra.join("\n");
      }
    }
    a.update((s) => ({
      ...s,
      chat: [
        ...s.chat,
        { user: true, text: question, local: fallback },
        {
          text: answer,
          times,
          refs: refs.map((r) => r.key),
          local: fallback,
          retrieval: retrieval.replace(/\d+ 处来源$/, refs.length + " 处来源"),
          outline,
        },
      ],
    }));
    wait("");
  }
  const prompts = x
    ? [
        "讲解本页，先说考试怎么用。",
        ...(a.space?.studio || a.docs.some((d) => d.recording || d.room)
          ? ["找出老师讲这部分的原声和例子。"]
          : []),
        "用本页出一道题，先不给答案。",
      ]
    : [
        "根据考试范围画一张思维导图。",
        "分析往年题，找出反复出现的题型。",
        "根据我的错题安排今天的复习。",
      ];
  const settings = () => {
    a.closeAssistant();
    a.go(7);
  };
  return (
    <section
      id="assistant"
      className={"assistant " + (a.drawer ? "opened" : "")}
      inert={!a.drawer}
      aria-label="复习助手"
    >
      <div className="row between drawerHead">
        <h2 className="row">
          <Sparkles size={19} />
          复习助手
        </h2>
        <div className="row">
          <button title="模型设置" onClick={settings}>
            <Settings size={18} />
          </button>
          <button title="收起助手" onClick={a.closeAssistant}>
            <PanelRightClose size={20} />
          </button>
        </div>
      </div>
      <div className="row between drawerContext">
        <small>
          {a.space?.name}{" "}
          {x?.stamp
            ? "· " + x.d.name + " " + x.stamp.slice(0, 8)
            : x
              ? "· 第 " + (x.i + 1) + " 页"
              : "· 全部资料"}
        </small>
        {a.config.model ? (
          <select
            aria-label="回答方式"
            value={offline ? "local" : "model"}
            onChange={(e) => {
              local(e.target.value === "local");
              localStorage.setItem(
                "sos-assistant-mode",
                e.target.value === "local" ? "local" : "cloud",
              );
              tell("");
            }}
          >
            <option value="model">{a.config.model}</option>
            <option value="local">本地检索</option>
          </select>
        ) : (
          <button className="more" onClick={settings}>
            接入模型
          </button>
        )}
      </div>
      <div className="messages" ref={scroll} role="log" aria-live="polite">
        {!history.length && !busy && (
          <div className="welcome">
            <h2>{x ? "这一页，哪里卡住了？" : "今天想先复习什么？"}</h2>
            <p>点回答中的编号，回到资料原页。</p>
            {[
              ...prompts,
              ...(supportedCourse(a.space?.name)
                ? ["同步本学期字幕", "查看回放进度"]
                : []),
            ].map((t) => (
              <button
                key={t}
                onClick={() => {
                  set(t);
                  input.current?.focus();
                }}
              >
                {t}
                <ArrowUp size={15} />
              </button>
            ))}
          </div>
        )}
        {history.map((m, i) => (
          <div className={m.user ? "bubble user" : "bubble"} key={i}>
            {m.user ? m.text : <Response m={m} />}
          </div>
        ))}
        {busy && (
          <>
            <div className="bubble user">{busy}</div>
            <p>正在结合资料回答…</p>
          </>
        )}
      </div>
      <div className="composer">
        {cloud && (
          <label className="searchHint">
            <input
              type="checkbox"
              style={{ width: "auto" }}
              checked={rewrite}
              onChange={(e) => expand(e.target.checked)}
            />{" "}
            让模型扩展检索词 · 额外调用 1 次
          </label>
        )}
        {a.docs.length > 0 && cloud && (
          <button
            className="more planLink"
            onClick={() => a.setModal("generate")}
          >
            生成复习清单
          </button>
        )}
        {note && (
          <div className="alert row between">
            {note}
            <button aria-label="关闭提示" onClick={() => tell("")}>
              <X size={15} />
            </button>
          </div>
        )}
        {!a.docs.length && (
          <button className="tag" onClick={() => a.setModal("upload")}>
            <Plus size={14} />
            添加课程资料
          </button>
        )}
        {!!history.length && (
          <div className="row between">
            <label
              className="memoryToggle"
              title="仅在追问时参考本课程上轮问题和出处"
            >
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => {
                  rememberChange(e.target.checked);
                  localStorage.setItem(
                    "context-" + a.id,
                    e.target.checked ? "on" : "off",
                  );
                }}
              />
              记住上文
            </label>
            <button
              className="more"
              onClick={() => {
                set(prompts[0]);
                input.current?.focus();
              }}
            >
              {x ? "讲解本页" : "梳理重点"}
            </button>
            <button
              disabled={!!busy}
              className="more"
              onClick={() => {
                if (confirm("清空当前工作区的对话？"))
                  a.update((s) => ({ ...s, chat: [] }));
              }}
            >
              清空对话
            </button>
          </div>
        )}
        <textarea
          ref={input}
          value={q}
          maxLength={4000}
          onChange={(e) => set(e.target.value)}
          placeholder={
            x ? "结合本页和考纲提问…" : "输入问题，Shift + Enter 换行"
          }
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="row between">
          <button
            className="more"
            disabled={!q.trim() || !!busy}
            onClick={() => send(true)}
          >
            <Copy size={15} />
            复制给 ChatGPT
          </button>
          <button
            className="btn primary"
            disabled={!q.trim() || !!busy}
            onClick={() => send()}
          >
            <ArrowUp size={16} />
            {cloud ? "发送" : "检索"}
          </button>
        </div>
        <small>
          {cloud
            ? "发送资料清单、相关摘录与笔记。开启记忆时，追问会带上轮上下文。"
            : "仅在本机匹配资料，不调用模型。"}
        </small>
      </div>
    </section>
  );
}

export function ModelForm() {
  const a = useStudy(),
    cfg = a.config;
  const [msg, tell] = useState(""),
    [busy, wait] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  async function save(action: string) {
    const data = Object.fromEntries(new FormData(form.current!));
    wait(true);
    tell("");
    try {
      const result = await api("model", {
        ...data,
        test: action === "test",
        off: action === "off",
      });
      if (action !== "test") {
        (form.current!.elements.namedItem("key") as HTMLInputElement).value =
          "";
        a.reload();
      }
      tell(
        result.message ||
          (action === "off" ? "已切换到本地检索" : "已保存，所有工作区生效"),
      );
    } catch (e: any) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="modelForm"
      key={cfg.modelBase + ":" + cfg.model}
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        save("save");
      }}
    >
      <h3>复习助手 · {cfg.model || "本地检索"}</h3>
      <p>
        支持 OpenAI
        兼容接口。密钥保存在本机服务端，所有工作区共用。仅在主动发送问题、生成卡片或总结时调用。免费额度和用完即停由服务商控制。
      </p>
      <label>
        接口地址
        <input
          required
          type="url"
          name="base"
          defaultValue={cfg.modelBase}
          placeholder="https://…/v1"
          autoComplete="off"
        />
      </label>
      <label>
        模型名称
        <input
          required
          name="name"
          defaultValue={cfg.model}
          placeholder="模型 Code"
        />
      </label>
      <label>
        API Key
        <input
          name="key"
          type="password"
          autoComplete="new-password"
          placeholder={
            cfg.hasKey ? "已保存 · 地址不变时留空沿用" : "本机模型可留空"
          }
        />
      </label>
      <div className="row wrap">
        <button disabled={busy} className="btn primary">
          保存设置
        </button>
        <button
          disabled={busy}
          type="button"
          className="btn"
          onClick={() => save("test")}
        >
          测试连接
        </button>
        {cfg.model && (
          <button
            type="button"
            className="more"
            disabled={busy}
            onClick={() => {
              if (confirm("移除本机模型配置并切回本地检索？")) save("off");
            }}
          >
            移除配置
          </button>
        )}
      </div>
      <p role="status">{busy ? "处理中…" : msg}</p>
    </form>
  );
}
