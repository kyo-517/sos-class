import { api, type Item, type State } from "./core.ts";
import { role, isScope } from "./exam.ts";
import { connects, normalize, rank, queryText } from "./retrieve.ts";
import { rerankCandidates } from "./rerank.ts";
export type Match = { key: string; score: number; text: string; time?: number };
export type Semantic = {
  hits: Match[];
  enabled: boolean;
  count: number;
  total: number;
};
export async function semantic(space: string, q: string): Promise<Semantic> {
  try {
    return await api("semantic?space=" + space, { q });
  } catch {
    return { enabled: false, hits: [], total: 0, count: 0 };
  }
}
// Concept cues aid noisy OCR and short spoken questions. They affect retrieval only.
const concepts: [string, RegExp, RegExp?][] = [
  [
    "死锁",
    /互相|彼此|相互|都在|各自|循环|对方|互等/,
    /等|卡|资源|锁|不动|筷子/,
  ],
  [
    "页面置换",
    /内存|物理页|页框|缺页/,
    /淘汰|踢|换出|移走|不够|替换|满了|扔|赶|挤/,
  ],
  ["父子进程", /父子|父进程|子进程|fork|复制.*(程序|进程)|进程.*复制/i],
  [
    "进程互斥",
    /多个|两个|并发|同时|线程|共享/,
    /变量|同一|冲突|修改|改|计数|更新|访问/,
  ],
  ["信号量", /信号量|生产者|消费者|p操作|v操作|pv操作|空位|仓库|缓冲区满/i],
  ["优先级调度", /饿死|饥饿|轮不到|一直.*不到|插队|优先数/],
  ["磁盘高速缓存", /硬盘|磁盘|盘块/, /再读|重复|读过|重新|下次|缓存|加速/],
  ["虚拟存储", /地址空间|虚拟内存|比.*内存.*大|内存.*装不下/],
  ["上下文切换", /cpu|处理机|处理器|进程/i, /切换|现场|接着跑|恢复/],
  [
    "零点定理",
    /异号|横轴|穿过.*轴|正.*负|负.*正|过零/,
    /函数|曲线|连续|图像|区间/,
  ],
  [
    "洛必达法则",
    /洛[必比]达|罗必达|l[’\x27]?h[oô]s?pital|零比零|0\s*\/\s*0|无穷比无穷|分子.*分母|上下.*零|分别.*求导|未定式/i,
  ],
  [
    "Taylor 公式",
    /泰勒|taylor|多项式.*(近似|代替|逼近)|展开.*幂|近似.*多项式|余项/i,
  ],
  [
    "微分中值定理",
    /平均速度|瞬时速度|割线|切线.*平行|平均变化率|拉格朗日|罗尔定理/,
  ],
  ["定积分", /面积|累积量|曲线下面|曲边梯形|小矩形|分割.*求和|黎曼和/],
  ["微积分基本定理", /积分上限|变上限|上限.*变|积分.*求导|导数.*积分/],
  ["Stolz", /stolz|斯托尔茨|施托尔茨|差的比|差之比|差分.*极限|两.*数列.*比值/i],
  [
    "监督学习",
    /配对|成对|有标签|标注好|已知.*标签|学习.*映射|输入.*标签/,
    /标签|样本|训练|数据|映射/,
  ],
  ["假设空间", /假[值设]空间|所有可能的模型|候选函数/],
  ["数列收敛准则", /数列|序列/, /收敛|单调|有界|越来越近/],
  [
    "过拟合",
    /背住|记住|训练|训练集|训练时|样本内/,
    /测试|泛化|新样本|新数据|很差|变差|不行|没见过|换/,
  ],
  ["聚类", /没.*标签|无.*标签|无监督|自动分组|相似.*分组|没有标注|自动分成/],
  ["梯度下降", /梯度|学习率|步长|最陡|往下走/],
  ["正则化", /惩罚项|限制.*权重|权重衰减|模型.*复杂度/],
];
export function expand(q: string) {
  return concepts
    .filter(([, a, b]) => a.test(q) && (!b || b.test(q)))
    .map(([t]) => t);
}
export function hybrid(
  all: Item[],
  s: State,
  q: string,
  hits: Match[] = [],
  extra: string[] = [],
) {
  const pool = all.filter((x) => role(x.d, s) !== "仅阅读");
  const phrases = [...new Set([...expand(q), ...extra])].filter(
    (t) => t.length >= 2,
  );
  const scores = new Map<Item, number>(),
    labels = new Map<Item, string>();
  const by = new Map(pool.map((x) => [x.key, x]));
  function boost(x: Item | undefined, n: number, label?: string) {
    if (!x) return;
    scores.set(x, (scores.get(x) || 0) + n);
    if (label && !labels.has(x)) labels.set(x, label);
  }
  const query = queryText(q);
  const exact = rank(pool, q);
  exact.slice(0, 100).forEach((x, i) => {
    const strong =
      query.length >= 2 &&
      normalize(x.title + " " + x.text + " " + (x.context || "")).includes(
        query,
      );
    boost(
      x,
      (strong ? 2.3 : 0.57) / (1 + i * 0.16),
      strong ? "关键词" : undefined,
    );
  });
  for (const [i, h] of hits.entries())
    if (h.score >= 0.41 && h.score >= hits[0].score - 0.17)
      boost(
        by.get(h.key),
        1.6 / (1 + 0.14 * i) + Math.max(0, h.score - 0.45),
        i < 8 ? "语义" : undefined,
      );
  for (const t of phrases) {
    const aliases =
      t === "页面置换"
        ? ["置换算法", "页面淘汰"]
        : t === "进程互斥"
          ? ["临界区", "互斥"]
          : t === "过拟合"
            ? ["overfitting", "over-fitting"]
            : t === "聚类"
              ? ["clustering", "k-means"]
              : t === "优先级调度"
                ? ["饥饿", "优先权"]
                : t === "零点定理"
                  ? ["介值定理"]
                  : t === "Taylor 公式"
                    ? ["taylor", "泰勒"]
                    : t === "微分中值定理"
                      ? ["拉格朗日"]
                      : t === "父子进程"
                        ? ["fork"]
                        : [];
    const names = [t, ...aliases].map(normalize);
    for (const x of pool) {
      const title = normalize(x.title + " " + (x.m.question || ""));
      const head = normalize(x.context || "");
      const body = normalize(x.text);
      const graph = normalize((x.concepts || []).join(" "));
      const n = names.some((k) => title.includes(k))
        ? 3.2
        : names.some((k) => graph.includes(k))
          ? 2.65
          : names.some((k) => head.includes(k))
            ? 1.65
            : names.some((k) => body.includes(k))
              ? 1.3
              : 0;
      if (n)
        boost(
          x,
          n +
            (t === "Stolz" && /定理\s*\d+[.\d]*\s*[（(]\s*stolz/i.test(body)
              ? 4
              : 0) +
            (x.m.title?.includes(t) ? 0.55 : 0),
          t,
        );
    }
  }
  const sorted = () =>
    [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!);
  const seeds = sorted().slice(0, 5);
  for (const [i, x] of seeds.entries()) {
    const concepts = new Set(x.concepts || []);
    const related = new Set(s.links.filter((p) => p.includes(x.key)).flat());
    for (const y of pool) {
      if (y === x) continue;
      const manual = related.has(y.key);
      if (manual || connects(x, y))
        boost(y, (manual ? 1.8 : 1.25) / (i + 1), "关联");
      else if (concepts.size && y.concepts?.some((t) => concepts.has(t)))
        boost(y, 0.42 / (i + 1), "图谱");
    }
  }
  const fused = sorted();
  const ranked = rerankCandidates(
    q,
    fused.map((x) => ({ x, score: scores.get(x) || 0 })),
    s,
  ).map((row) => row.x);
  const types = [
    (x: Item) => ["pdf", "pptx"].includes(x.d.ext),
    (x: Item) => x.d.ext === "lesson",
  ];
  const near = types
    .map((f) =>
      ranked.find(
        (x) =>
          f(x) &&
          scores.get(x)! >= Math.max(0.85, (scores.get(ranked[0]) || 0) * 0.32),
      ),
    )
    .filter((x): x is Item => !!x);
  const list = [...new Set([...ranked.slice(0, 2), ...near, ...ranked])];
  if (/考吗|考不考|考试范围|不考|补考|正考|考试时间|几号考/.test(q))
    list.sort(
      (a, b) => Number(isScope(role(b.d, s))) - Number(isScope(role(a.d, s))),
    );
  return { list, labels, phrases };
}
