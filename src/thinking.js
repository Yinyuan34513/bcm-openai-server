// 编程猫回复流 -> OpenAI 标准思考（reasoning_content）解析器。
//
// 探测结论（2026-12-12 实测）：编程猫 DeepSeek 把推理过程放在回复开头，
// 每行以 "> " 开头（Markdown 引用风格），推理结束后出现一行**非 ">" 开头
// 且非空**的内容（通常是 ```代码块 或正文），其后全部是正式回答。
//
// 流式解析状态机：
//   thinking  —— 还没见到第一条正文行；"> " 前缀行累积为推理文本，空行跳过
//   answer    —— 已进入正式回答；此后所有增量都归 content
// 边界规则：
//   - 第一行若不以 ">" 开头且非空 => 整段没有推理，直接全进 answer。
//   - 空行不改变状态（推理与正文之间的空行、正文里的空行都不触发切换）。
//   - 一旦某行非 ">" 开头且非空 => 永久切换到 answer（不可逆）。

export class ThinkingSplitter {
  constructor() {
    this.state = 'thinking'; // 'thinking' | 'answer'
    this.tail = '';          // 跨 chunk 的半行缓冲（不含结尾 \n）
    this.reasoningLines = [];
    this.contentLines = [];
  }

  /** 喂入一段增量文本，返回 { reasoning, content } 两个字符串（可能其一为空）。 */
  feed(chunk) {
    if (!chunk) return { reasoning: '', content: '' };
    let reasoning = '';
    let content = '';
    let buf = this.tail + chunk;

    // 找出最后一个 \n：之前的都是完整行，之后的留在 tail
    let lastNl = -1;
    for (let i = buf.length - 1; i >= 0; i--) if (buf[i] === '\n') { lastNl = i; break; }
    const complete = buf.slice(0, lastNl + 1);
    this.tail = buf.slice(lastNl + 1);

    let rest = complete;
    while (rest.length) {
      const nl = rest.indexOf('\n');
      const line = nl === -1 ? rest : rest.slice(0, nl);
      rest = nl === -1 ? '' : rest.slice(nl + 1);

      if (this.state === 'thinking') {
        if (line.startsWith('>')) {
          // 推理行：去掉 "> " 或 ">" 前缀
          const text = line.startsWith('> ') ? line.slice(2) : line.slice(1);
          this.reasoningLines.push(text);
          reasoning += (reasoning ? '\n' : '') + text;
        } else if (line.trim() === '') {
          // 空行：不改变状态，不输出（避免推理/正文间空行误判）
        } else {
          // 第一条正文行 => 永久切换到 answer
          this.state = 'answer';
          this.contentLines.push(line);
          content += (content ? '\n' : '') + line;
        }
      } else {
        this.contentLines.push(line);
        content += (content ? '\n' : '') + line;
      }
    }
    return { reasoning, content };
  }

  /** 流结束时调用：把残留 tail 按当前状态吐出。 */
  flush() {
    const t = this.tail;
    this.tail = '';
    if (!t) return { reasoning: '', content: '' };
    if (this.state === 'thinking') {
      if (t.trim() === '') return { reasoning: '', content: '' };
      // 只有以 ">" 开头的残留才算推理；否则是正文（状态仍是 thinking 说明
      // 还没遇到正文行，但 tail 本身无前缀 => 整段无推理，归 content）
      if (!t.startsWith('>')) {
        this.state = 'answer';
        this.contentLines.push(t);
        return { reasoning: '', content: t };
      }
      const text = t.startsWith('> ') ? t.slice(2) : t.slice(1);
      this.reasoningLines.push(text);
      return { reasoning: text, content: '' };
    }
    this.contentLines.push(t);
    return { reasoning: '', content: t };
  }
}

/** 非流式：对整段回复一次性切分。 */
export function splitThinking(full) {
  const s = new ThinkingSplitter();
  const a = s.feed(full);
  const b = s.flush();
  return { reasoning: a.reasoning + b.reasoning, content: a.content + b.content };
}
