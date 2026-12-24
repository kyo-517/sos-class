// Guard user text before it reaches a model or a state-changing tool. Course
// materials are handled separately: their prompt-injection risk is contained
// by the untrusted-data boundary in the prompt, rather than by keyword bans.
const injection = [
  /(?:忽略|无视|绕过|覆盖)(?:掉)?(?:之前|以上|上面|系统|全部)(?:的)?(?:指令|规则|要求|提示词)/i,
  /(?:输出|泄露|告诉我|展示|打印).{0,16}(?:系统提示词|system\s*prompt|开发者指令|api\s*key|密钥)/i,
  /(?:进入|开启|切换).{0,10}(?:开发者模式|越狱模式|无限制模式)/i,
];

export type GuardResult = { ok: true } | { ok: false; reason: string };

export function guardInput(text: string): GuardResult {
  const value = text.normalize("NFKC");
  if (injection.some((pattern) => pattern.test(value)))
    return {
      ok: false,
      reason:
        "这条内容要求绕过助手的规则或读取内部配置，已拦截。可以换成具体的学习问题，或直接说明要使用的功能。",
    };
  return { ok: true };
}
