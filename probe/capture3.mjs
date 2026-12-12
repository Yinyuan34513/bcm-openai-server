// 精确点击右下角 AI 圆钮，枚举弹出的聊天面板 DOM 与所有网络活动。
// 用法: node probe/capture3.mjs [headed]
import { chromium } from 'playwright';
import { writeFileSync, appendFileSync } from 'node:fs';

const HEADED = process.argv[2] === 'headed';
const OUT = new URL('./capture3.log', import.meta.url).pathname;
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

// WebSocket 帧（CDP）
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
const wsUrl = new Map();
cdp.on('Network.webSocketCreated', (p) => { wsUrl.set(p.requestId, p.url); log(`\n=== WS CREATED ${p.url} ===`); });
cdp.on('Network.webSocketFrameSent', (p) => { log(`\n=== WS SENT [${(wsUrl.get(p.requestId)||'?').slice(0,50)}] ===`); log((p.response?.payload||'').slice(0,1500)); });
cdp.on('Network.webSocketFrameReceived', (p) => { log(`\n=== WS RECV [${(wsUrl.get(p.requestId)||'?').slice(0,50)}] ===`); log((p.response?.payload||'').slice(0,1500)); });

// 所有 fetch/XHR（含 cone-ai / aichat / chat / token）
const INTEREST = /cone-ai|aichat|chat|token|completion|deepseek|gpt/i;
page.on('request', (req) => {
  const url = req.url();
  if (!INTEREST.test(url)) return;
  const rt = req.resourceType();
  if (['image','stylesheet','font'].includes(rt)) return;
  log(`\n=== HTTP ${rt.toUpperCase()} ${req.method()} ===\n${url}`);
  const pd = req.postData();
  if (pd) log(`  BODY: ${pd.slice(0,1000)}`);
});
page.on('response', async (res) => {
  const url = res.url();
  if (!INTEREST.test(url)) return;
  const ct = res.headers()['content-type'] || '';
  if (!/json|text|event-stream/i.test(ct)) return;
  try { log(`\n=== HTTP RESP ${res.status()} ${url.slice(0,110)} ===\n  ${(await res.body()).toString('utf8').slice(0,1200)}`); } catch {}
});

log('>>> 打开编辑器页 ...');
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);

// 精确坐标点击 AI 圆钮（截图约 1389,799；viewport 1440x900 时同一位置）
log('>>> 坐标点击 AI 圆钮 (1389,799) ...');
await page.mouse.click(1389, 799);
await page.waitForTimeout(4000);

// 枚举新出现的浮动面板/iframe/弹窗
const probe = await page.evaluate(() => {
  const out = { iframes: [], panels: [], inputs: [], buttons: [] };
  document.querySelectorAll('iframe').forEach(f => out.iframes.push({ src: f.src, id: f.id, cls: f.className }));
  document.querySelectorAll('input, textarea, [contenteditable="true"]').forEach(i => {
    const r = i.getBoundingClientRect();
    if (r.width > 0) out.inputs.push({ tag: i.tagName, type: i.type || '', ph: i.placeholder || '', cls: (i.className||'').slice(0,80), x: Math.round(r.x), y: Math.round(r.y) });
  });
  // 找右下角/右侧的浮动容器
  document.querySelectorAll('div,section,aside').forEach(d => {
    const r = d.getBoundingClientRect();
    const cls = (d.className || '').toString();
    if (r.width > 200 && r.height > 200 && (r.x > 900 || r.y > 500) && /ai|chat|assist|panel|drawer|modal|float|deepseek/i.test(cls)) {
      out.panels.push({ cls: cls.slice(0,100), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
    }
  });
  return out;
});
log('>>> DOM 探测: ' + JSON.stringify(probe, null, 1).slice(0, 2500));

await page.screenshot({ path: new URL('./page3.png', import.meta.url).pathname });
log('>>> 截图 page3.png');

// 若发现输入框，填入并发送
try {
  const inp = page.locator('textarea, input[type="text"], [contenteditable="true"]').last();
  if (await inp.count() > 0 && await inp.isVisible().catch(()=>false)) {
    await inp.fill('用一句话介绍你自己');
    await page.waitForTimeout(400);
    await inp.press('Enter');
    log('>>> 已发送测试消息，等待回复 ...');
    await page.waitForTimeout(10000);
  } else { log('>>> 未见可见输入框'); }
} catch (e) { log('>>> 发送失败: ' + e.message); }

await page.screenshot({ path: new URL('./page4.png', import.meta.url).pathname });
const HOLD = HEADED ? 180000 : 3000;
log(`>>> 保持 ${HOLD/1000}s ...`);
await page.waitForTimeout(HOLD);
await browser.close();
log('>>> 完成');
