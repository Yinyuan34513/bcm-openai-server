// 编程猫 (codemao.cn) AI 聊天上游客户端 —— 基于原生 ws 实现的 Socket.IO 客户端。
//
// 逆向结论（来自 Playwright CDP 抓取 wss://cr-aichat.codemao.cn/aichat/）：
//   传输层是 Socket.IO / engine.io v3 (EIO=3, transport=websocket)。
//   握手必须带完整查询参数 + 请求头，否则服务端返回 401/1006：
//     URL:  ?stag=6&rf=&token=&source_label=kn&question_type=undefined&EIO=3&transport=websocket
//     头:   Cookie(登录态) + Origin: https://kn.codemao.cn + UA + Referer
//   engine.io 帧格式（字符串帧）：
//     "0{...}"          握手响应（sid, pingInterval...）
//     "40"              engine.io upgrade（可忽略）
//     "42[...]"         Socket.IO 消息（JSON 数组）
//     "2" / "3"         engine.io ping / pong（需回 "3" 响应 ping）
//   Socket.IO 事件（42 前缀）：
//     发送: "42[\"join\"]" / "42[\"preset_chat_message\",{...}]" / "42[\"chat\",{...}]"
//     接收: "42[\"join_ack\",...]" / "42[\"chat_ack\",...]"
//   聊天请求 "chat"：
//     {"session_id": <uuid>, "messages": [{"role":"user","content":"..."}],
//      "chat_type": "chat_v3", "msg_channel": 0}
//   响应 "chat_ack" 流式返回，data.content_type 依次：
//     stream_output_begin -> stream_output_content(增量) -> stream_output_end
//   关键：messages 数组里只有 user 消息，**没有 system 消息**。编程猫把系统
//   提示词通过 preset_chat_message(system_content_enum) 在服务端单独注入，不走
//   messages —— 所以提示词挂在用户消息侧，很容易被后续用户消息覆盖/遗忘。
//
// 认证：需要登录 cookie（authorization JWT + auth__ca_uid_key__ 等）。

import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';

const AICHAT_HOST = process.env.BCM_AICHAT_HOST || 'cr-aichat.codemao.cn';
const CONNECT_TIMEOUT = Number(process.env.BCM_CONNECT_TIMEOUT || 20000);
const REPLY_TIMEOUT = Number(process.env.BCM_REPLY_TIMEOUT || 120000);

/** 从原始 cookie 字符串/数组构造 Cookie 头。 */
export function buildCookieHeader(rawCookies) {
  if (Array.isArray(rawCookies)) return rawCookies.map(c => `${c.name}=${c.value}`).join('; ');
  return String(rawCookies || '').trim();
}

/**
 * 建立一次编程猫聊天连接并完成 join/preset 握手。
 * @param {string} rawCookies 登录 cookie
 * @param {object} [opts]
 * @param {string} [opts.systemContent] 覆盖编程猫服务端注入的系统提示词
 *        （preset_chat_message 的 system_content 字段，实测可覆盖默认知识库提示）
 * @returns {Promise<{conn: object, sessionId: string}>} conn 上挂 send/close/on
 */
export function connect(rawCookies, opts = {}) {
  const cookie = buildCookieHeader(rawCookies);
  if (!cookie) throw new Error('缺少编程猫登录 cookie（BCM_COOKIE 环境变量或请求配置）');
  const sessionId = randomUUID();

  return new Promise((resolve, reject) => {
    const url = `wss://${AICHAT_HOST}/aichat/?stag=6&rf=&token=&source_label=kn&question_type=undefined&EIO=3&transport=websocket`;
    const ws = new WebSocket(url, {
      headers: {
        Cookie: cookie,
        Origin: 'https://kn.codemao.cn',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        Referer: 'https://kn.codemao.cn/',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });

    let settled = false;
    let handshakeDone = false;
    const listeners = { join_ack: [], chat_ack: [], close: [], error: [] };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      reject(err);
    };

    const timer = setTimeout(() => fail(new Error('连接编程猫 aichat 超时')), CONNECT_TIMEOUT + 3000);

    ws.on('open', () => {
      // engine.io v3：连接建立后立即发 join（与浏览器/诊断脚本一致，open 里直接 send 可靠）
      send('join');
    });

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      if (!text.length) return;
      const type = text[0];

      if (type === '0') {
        // engine.io 握手响应：{sid, upgrades, pingInterval, pingTimeout}
        handshakeDone = true;
        return;
      }
      if (type === '2') {
        // engine.io ping -> 回 pong "3"
        try { ws.send('3'); } catch {}
        return;
      }
      if (type === '3') return; // pong，忽略
      if (type === '4') {
        // engine.io 类型 4 = Socket.IO 消息。第二位是 Socket.IO 子类型：
        //   '40' = upgrade 探测，'42' = 事件数据（JSON 数组），'41'/'43' 等忽略。
        // 帧形如 42["join_ack",{...}]：slice(1) 得到 "2[...]"，需再去掉子类型位 '2'。
        const body = text.slice(1);
        if (body === '0') return; // Socket.IO upgrade，忽略
        if (body[0] !== '2') return; // 非事件数据子类型，忽略
        const json = body.slice(1); // 去掉子类型位 '2'，得到纯 JSON 数组
        if (!json.startsWith('[')) return;
        let evt;
        try { evt = JSON.parse(json); } catch { return; }
        const [name, ...args] = evt;
        if (name === 'join_ack') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            // 握手序列：join 已发，接着 preset + text2img（与浏览器一致）。
            // systemContent 非空时通过 system_content 字段覆盖编程猫服务端
            // 注入的默认知识库提示词（2026-12-12 实测有效）。
            const preset = { turn_count: 5, system_content_enum: 'default' };
            if (opts.systemContent) preset.system_content = opts.systemContent;
            send('preset_chat_message', preset);
            send('get_text2Img_remaining_times');
            resolve({
              sessionId,
              send: (event, payload) => send(event, payload),
              on: (ev, fn) => { (listeners[ev] || (listeners[ev] = [])).push(fn); },
              close: () => { try { ws.close(); } catch {} },
            });
          }
        }
        // 分发给监听器
        for (const fn of listeners[name] || []) {
          try { fn(...args); } catch {}
        }
        return;
      }
      // 其他 engine.io 类型忽略
    });

    ws.on('error', (e) => fail(new Error('连接编程猫 aichat 失败: ' + (e?.message || e))));
    ws.on('close', (code, reason) => {
      for (const fn of listeners.close) { try { fn(code, reason); } catch {} }
      if (!settled) fail(new Error('编程猫 aichat 连接关闭: ' + code + ' ' + String(reason || '')));
    });

    const send = (event, payload) => {
      // Socket.IO 帧格式：42["event", payload]（event 与 payload 为顶层并列元素）。
      // 无 payload 时：42["event"]
      const frame = payload === undefined
        ? `42[${JSON.stringify(event)}]`
        : `42[${JSON.stringify(event)},${JSON.stringify(payload)}]`;
      try { ws.send(frame); } catch {}
    };

    // join 已在 open 回调里发送（见上）
  });
}

/**
 * 发送一条用户消息并流式接收回复。
 * @param {object} conn connect() 返回的连接
 * @param {string} content 用户消息内容
 * @param {(chunk:string)=>void} onChunk 每段增量文本回调
 * @returns {Promise<{content:string}>}
 */
export function chatStream(conn, content, onChunk) {
  return new Promise((resolve, reject) => {
    let full = '';
    let settled = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.on('chat_ack', onAck); // no-op removal 简化：靠 settled 去重
      if (err) reject(err); else resolve({ content: full });
    };

    const onAck = (payload) => {
      try {
        const data = payload?.data || {};
        if (payload?.code && payload.code !== 1) {
          finish(new Error(payload.code_msg || 'chat_ack 返回错误 code=' + payload.code));
          return;
        }
        switch (data.content_type) {
          case 'stream_output_begin': break;
          case 'stream_output_content':
            if (typeof data.content === 'string' && data.content.length) { full += data.content; onChunk(data.content); }
            break;
          case 'stream_output_content_id': break;
          case 'stream_output_end': finish(null); break;
          default:
            if (typeof data.content === 'string' && data.content.length) { full += data.content; onChunk(data.content); }
        }
      } catch (e) { finish(e); }
    };

    const timer = setTimeout(() => finish(new Error('等待编程猫回复超时')), REPLY_TIMEOUT);
    conn.on('chat_ack', onAck);
    conn.send('chat', {
      session_id: conn.sessionId || undefined,
      messages: [{ role: 'user', content }],
      chat_type: 'chat_v3',
      msg_channel: 0,
    });
  });
}

/** 便捷封装：连接 + 发送 + 流式接收 + 关闭。 */
export async function chatOnce(rawCookies, content, onChunk) {
  const conn = await connect(rawCookies);
  try {
    return await chatStream(conn, content, onChunk);
  } finally {
    try { conn.close(); } catch {}
  }
}
