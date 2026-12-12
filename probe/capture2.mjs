// Playwright 抓取 kn.codemao.cn 编辑器 AI 聊天的 WebSocket 帧 + HTTP 请求。
// 自动点击右下角 AI 按钮触发聊天面板。
// 用法: node probe/capture2.mjs [headed]
import { chromium } from 'playwright';
import { writeFileSync, appendFileSync } from 'node:fs';

const HEADED = process.argv[2] === 'headed';
const OUT = new URL('./capture2.log', import.meta.url).pathname;
writeFileSync(OUT, '');
const log = (s) => { console.log(s); appendFileSync(OUT, s + '\n'); };

const browser = await chromium.launch({
  headless: !HEADED,
  executablePath: process.env.PW_CHROME || '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
});
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  viewport: { width: 1440, height: 900 },
});
const page = await ctx.newPage();

// ---- WebSocket 帧监听（CDP 网络域）----
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
const wsUrlByReq = new Map(); // requestId -> ws url

cdp.on('Network.webSocketCreated', (p) => {
  wsUrlByReq.set(p.requestId, p.url);
  log(`\n=== WS CREATED ${p.url} ===`);
});
cdp.on('Network.webSocketWillSendHandshakeRequest', (p) => {
  const h = p.request?.headers || {};
  log(`  WS handshake req ${p.requestId}: ${JSON.stringify(h).slice(0, 400)}`);
});
cdp.on('Network.webSocketHandshakeResponseReceived', (p) => {
  log(`  WS handshake resp status=${p.response?.status} ${p.response?.headers ? JSON.stringify(p.response.headers).slice(0,300) : ''}`);
});
cdp.on('Network.webSocketFrameSent', (p) => {
  const url = wsUrlByReq.get(p.requestId) || '?';
  log(`\n=== WS SENT [${url.slice(0, 60)}] ===`);
  log((p.response?.payload || '').slice(0, 2000));
});
cdp.on('Network.webSocketFrameReceived', (p) => {
  const url = wsUrlByReq.get(p.requestId) || '?';
  log(`\n=== WS RECV [${url.slice(0, 60)}] ===`);
  log((p.response?.payload || '').slice(0, 2000));
});
cdp.on('Network.webSocketClosed', (p) => log(`\n=== WS CLOSED ${wsUrlByReq.get(p.requestId) || '?'} ===`));

// ---- HTTP 请求/响应监听 ----
const INTEREST = /cone-ai|aichat|chat|token|config/i;
page.on('request', (req) => {
  const url = req.url();
  if (!INTEREST.test(url)) return;
  const rt = req.resourceType();
  if (['image', 'stylesheet', 'font', 'script'].includes(rt)) return;
  log(`\n=== HTTP ${rt.toUpperCase()} ${req.method()} ===`);
  log(url);
  const pd = req.postData();
  if (pd) log(`  BODY: ${pd.slice(0, 1200)}`);
});
page.on('response', async (res) => {
  const url = res.url();
  if (!INTEREST.test(url)) return;
  const ct = res.headers()['content-type'] || '';
  if (!/json|text|event-stream/i.test(ct)) return;
  try {
    const text = (await res.body()).toString('utf8').slice(0, 1500);
    log(`\n=== HTTP RESP ${res.status()} ${url.slice(0, 120)} ===`);
    log(`  BODY: ${text}`);
  } catch {}
});

log('>>> 打开编辑器页 ...');
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);

// ---- 尝试点击右下角 AI 按钮触发聊天面板 ----
// 截图坐标约 (1389, 799)。用多种策略定位：坐标点击 + DOM 选择器。
log('>>> 尝试点击 AI 按钮 ...');
const candidates = [
  'button:has-text("AI")', '[class*="ai" i]', '[class*="chat" i]',
  '[class*="float" i] button', '[class*="assist" i]',
  'div[class*="aiButton" i]', '[class*="deepseek" i]',
];
let clicked = false;
for (const sel of candidates) {
  try {
    const el = page.locator(sel).first();
    if (await el.count() > 0 && await el.isVisible().catch(() => false)) {
      await el.click({ timeout: 3000 });
      clicked = true;
      log(`>>> 已点击选择器: ${sel}`);
      break;
    }
  } catch {}
}
if (!clicked) {
  // 坐标点击（截图里 AI 圆钮位置）
  await page.mouse.click(1389, 799);
  log('>>> 未匹配选择器，改用坐标点击 (1389,799)');
}
await page.waitForTimeout(6000);
await page.screenshot({ path: new URL('./page2.png', import.meta.url).pathname });
log('>>> 截图已存 probe/page2.png');

// 若有输入框，尝试输入并发送一条测试消息以触发完整聊天流程
try {
  const input = page.locator('textarea, input[type="text"], [contenteditable="true"]').last();
  if (await input.count() > 0 && await input.isVisible().catch(() => false)) {
    await input.fill('你好，请介绍一下你自己');
    log('>>> 已在输入框填入测试消息');
    await page.waitForTimeout(500);
    await input.press('Enter');
    log('>>> 已按 Enter 发送');
    await page.waitForTimeout(8000);
  }
} catch (e) { log('>>> 输入框交互失败: ' + e.message); }

await page.screenshot({ path: new URL('./page3.png', import.meta.url).pathname });
const HOLD = HEADED ? 180000 : 4000;
log(`>>> 保持 ${HOLD / 1000}s ...`);
await page.waitForTimeout(HOLD);
await browser.close();
log('>>> 完成');
