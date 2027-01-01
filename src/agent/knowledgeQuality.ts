import type { Item } from "../core.ts";

// A subtitle chunk is often named after its first sentence. Reject discourse,
// logistics and incomplete OCR even when the name happens to be short.
export function topicTitle(title: string) {
  return (
    title.trim().length >= 2 &&
    title.length <= 48 &&
    /[\p{L}]/u.test(title) &&
    !/(?:[。！？!?…，]|\. *\.|^[.、]|[啊呃嗯哎嘛吧啦哦]|(?:了|的|呢|吗|对不对|对吧)$|我们|你们|他们|(?:^|[，, ])(?:我|你|他)|这个|那个|然后|那么|所以|就是说|说就是|接下来|大家|同学们|上课|下课|老师|今天|上周|下周|签到|微信群|平时成绩|不考|考试时间|得分|暂[无缺]|课件原文|请打开|字幕主题|画面切换|引导语|正在上课|(?:我|你|他)(?:现在|已经|之前|觉得|就|把|给)|^[即则]|^应用举例$)/.test(
      title,
    ) &&
    !/^(?:例题?|定理|定义|引理|命题|证明|习题|题目|推论|问题|答案|公式|方法|目录|索引|小结|总结|本页考点|第.+[页章节讲])[\d\s.:：、§]*$/.test(
      title,
    ) &&
    !/^(?:是什么|如何|看一下|记住|注意(?!力)|说一下|先看|为什么|什么叫|举个例子|是不是|下面|现在|如图|可得|假设(?:有|存在|一个|这|它)|因为|如果|例如|因此|请(?!求)|怎么|但是|比如)/.test(
      title,
    )
  );
}

export function replayTopic(item: Item) {
  if (item.d.preview || item.d.course === "课堂复习") return "";
  const title = item.title.trim().replace(/[。.]$/, "");
  const term = title
    .match(
      /^([\p{L}\d -]{2,24}?)(?:是指|是一种|是一个|定义为|描述|指的是|用于|表示|研究|满足).{4,}/u,
    )?.[1]
    ?.trim();
  const name = term || title;
  if (
    name.length > 28 ||
    !topicTitle(name) ||
    /[,:：、；]|^(?:例|定义|定理)\s*\d/.test(name)
  )
    return "";
  if (term || item.m?.title) return name;
  const body = (item.transcript || item.text).trim();
  // A copy of the title in the page header is not independent evidence.
  const technical =
    /(?:定理|引理|不等式|公式|法则|原理|规律|性质|算法|方法|模型|结构|规则|过程|系统|概念|理论|分析|设计|求导|方程|函数|极限|准则|判别法|导数|收敛性|连续性|积分|集合|映射|变换|空间|学习|操作|概率|矩阵|网络|协议|机制|优化|管理|调度|分配|编码|排序|检验|[A-Z]{2,})$/;
  if (
    technical.test(name) ||
    (name.length <= 14 &&
      !body.startsWith(name) &&
      /定义|是指|称为|用于|描述|表示|包括|给出/.test(body))
  )
    return name;
  return "";
}

export function namedStatements(text: string) {
  const names = new Set<string>();
  for (const m of text.matchAll(
    /(?:定理|定义|命题|公式|引理)\s*(?:\d+(?:[.．]\d+){0,3})?\s*[（(]([^）)\n]{2,40})[）)]/g,
  )) {
    const name = m[1].replace(/\s+/g, " ").trim();
    if (
      topicTitle(name) &&
      /(?:定理|引理|不等式|法则|公式|性质|原理|准则|算法|条件|关系|方法|公理|判别法)$/.test(
        name,
      )
    )
      names.add(name);
  }
  return [...names];
}
