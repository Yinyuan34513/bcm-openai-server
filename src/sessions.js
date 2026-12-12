// 编程猫 aichat 会话池：复用连接、过期/污染自动换新会话。
//
// 背景：每个编程猫 session_id 在服务端有上下文与"知识库检索"污染累积。
// 长时间复用同一会话会越答越偏（反复提"库函数/积木/知识库"）。本模块：
//   - 按 key（客户端传来的 X-BCM-Session 或自动分配）缓存活跃连接；
//   - 连接空闲超过 TTL、或回复被检测到平台污染时，自动丢弃并换新 session_id；
//   - 换新会话 = 新建 WSS 连接 + 新 randomUUID session_id + 重新 preset 握手，
//     旧上下文彻底清零（编程猫会话上下文跟随 session_id）。
//
// 污染检测：回复文本命中平台关键词（库函数/积木/知识库/代码清单等）即判定
// 当前会话已被平台提示词带偏，强制下次请求换新会话。

import { connect } from './upstream.js';

const SESSION_TTL_MS = Number(process.env.BCM_SESSION_TTL_MS || 10 * 60 * 1000); // 空闲 10 分钟换新
const SESSION_MAX_AGE_MS = Number(process.env.BCM_SESSION_MAX_AGE_MS || 60 * 60 * 1000); // 最长 1 小时强制换新
const MAX_POOLED = Number(process.env.BCM_SESSION_MAX || 8);

// 平台污染关键词：回复里出现这些说明会话已被编程猫知识库设定污染
const POLLUTION_PATTERNS = [
  /库函数/, /积木/, /知识库/, /代码清单/, /库代码/, /事件头/, /当开始运行/,
  /当触发事件/, /弹出对话框/, /定义脚本变量/, /编程猫平台/,
  // 编程猫 persona 特征词：角色操作类积木（截图污染回复里出现过）
  /设置角色状态/, /设置旋转/, /克隆体/, /广播/, /角色不停/, /不停旋转/,
  /生成符合规范/, /遵守禁用语法/,
  // 上游拒绝样板：编程猫服务端对无效/被污染会话返回的固定话术，
  // 出现即判定会话不可用，下次请求自动换新会话
  /请输入正确的内容/,
  /服务器响应异常/,
  /请稍后重试/,
];

/** 判断一段回复是否被平台提示词污染。 */
export function isPolluted(text) {
  if (!text) return false;
  return POLLUTION_PATTERNS.some(re => re.test(text));
}

class SessionPool {
  constructor() {
    /** @type {Map<string, {conn, sessionId, createdAt, lastUsed, busy}>} */
    this.pool = new Map();
  }

  _evictIfNeeded() {
    while (this.pool.size > MAX_POOLED) {
      // 删最久未用的
      let oldestKey = null, oldest = Infinity;
      for (const [k, v] of this.pool) {
        if (!v.busy && v.lastUsed < oldest) { oldest = v.lastUsed; oldestKey = k; }
      }
      if (oldestKey == null) break;
      const e = this.pool.get(oldestKey);
      try { e.conn.close(); } catch {}
      this.pool.delete(oldestKey);
    }
  }

  /**
   * 取一个可用连接。forceFresh=true 时强制换新会话。
   * @param {string} cookie 登录 cookie
   * @param {string} systemPrompt 强制注入的系统提示词
   * @param {string|null} key 会话键（客户端 X-BCM-Session）
   * @param {boolean} forceFresh 是否强制换新
   * @returns {Promise<{conn, sessionId, key, fresh: boolean}>}
   */
  async acquire(cookie, systemPrompt, key, forceFresh) {
    const now = Date.now();
    const k = key || 'default';

    // 强制换新：丢弃旧条目
    if (forceFresh) {
      const old = this.pool.get(k);
      if (old) { try { old.conn.close(); } catch {} this.pool.delete(k); }
    }

    const existing = this.pool.get(k);
    if (existing && !existing.busy) {
      const idle = now - existing.lastUsed;
      const age = now - existing.createdAt;
      if (idle < SESSION_TTL_MS && age < SESSION_MAX_AGE_MS) {
        existing.lastUsed = now;
        return { conn: existing.conn, sessionId: existing.sessionId, key: k, fresh: false };
      }
      // 过期：关闭并换新
      try { existing.conn.close(); } catch {}
      this.pool.delete(k);
    }

    // 新建连接（connect 返回 {sessionId, send, on, close}，整体作为 conn）
    const conn = await connect(cookie, { systemContent: systemPrompt });
    const sessionId = conn.sessionId;
    this.pool.set(k, { conn, sessionId, createdAt: now, lastUsed: now, busy: false });
    this._evictIfNeeded();
    return { conn, sessionId, key: k, fresh: true };
  }

  /** 标记用完（无论成功失败都更新 lastUsed；busy 复位）。 */
  release(key) {
    const e = this.pool.get(key);
    if (e) { e.lastUsed = Date.now(); e.busy = false; }
  }

  /** 标记忙（防止并发复用同一连接）。 */
  markBusy(key) {
    const e = this.pool.get(key);
    if (e) e.busy = true;
  }

  /** 会话被污染：丢弃该会话，下次请求自动换新。 */
  invalidate(key) {
    const e = this.pool.get(key);
    if (e) { try { e.conn.close(); } catch {} this.pool.delete(key); }
  }

  /** 健康检查：列出活跃会话。 */
  status() {
    const now = Date.now();
    const out = [];
    for (const [k, v] of this.pool) {
      out.push({ key: k, age_s: Math.round((now - v.createdAt) / 1000), idle_s: Math.round((now - v.lastUsed) / 1000), busy: v.busy });
    }
    return out;
  }

  closeAll() {
    for (const [, v] of this.pool) { try { v.conn.close(); } catch {} }
    this.pool.clear();
  }
}

export const sessionPool = new SessionPool();
