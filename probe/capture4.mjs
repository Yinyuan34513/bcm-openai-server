// 注入登录 cookie 后抓取 AI 聊天请求/WS 帧。
// 用法: node probe/capture4.mjs [headed]
import { chromium } from 'playwright';
import { writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs';

const HEADED = process.argv[2] === 'headed';
const OUT = new URL('./capture4.log', import.meta.url).pathname;
writeFileSync(OUT, '');
const log = (s) => { console.log(s); appendFileSync(OUT, s + '\n'); };

// 登录 cookie（用户提供）。也可从 probe/cookies.json 覆盖。
const DEFAULT_COOKIES = [
  { name: 'auth__ca_uid_key__', value: 'REDACTED_UID', domain: '.codemao.cn', path: '/' },
  { name: 'aliyungf_tc', value: 'REDACTED_TC', domain: 'kn.codemao.cn', path: '/' },
  { name: 'authorization', value: 'REDACTED_JWT', domain: '.codemao.cn', path: '/' },
  { name: 'sajssdk_2015_cross_new_user', value: '1', domain: '.codemao.cn', path: '/' },
];
let cookies = DEFAULT_COOKIES;
const cjPath = new URL('./cookies.json', import.meta.url).pathname;
if (existsSync(cjPath)) {
  try { cookies = JSON.parse(readFileSync(cjPath, 'utf8')); log('>>> 使用 probe/cookies.json 覆盖'); } catch {}
}

const browser = await chromium.launch({
  headless: !HEADED,
  executablePath: process.env.PW_CHROME || '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
});
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  viewport: { width: 1440, height: 900 },
});
await ctx.addCookies(cookies.map(c => ({ ...c, expires: c.expires ?? Math.floor(Date.now()/1000) + 86400*365 })));
const page = await ctx.newPage();

// WebSocket 帧（CDP）
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
const wsUrl = new Map();
cdp.on('Network.webSocketCreated', (p) => { wsUrl.set(p.requestId, p.url); log(`\n=== WS CREATED ${p.url} ===`); });
cdp.on('Network.webSocketFrameSent', (p) => { log(`\n=== WS SENT [${(wsUrl.get(p.requestId)||'?').slice(0,50)}] ===`); log((p.response?.payload||'').slice(0,1500)); });
cdp.on('Network.webSocketFrameReceived', (p) => { log(`\n=== WS RECV [${(wsUrl.get(p.requestId)||'?').slice(0,50)}] ===`); log((p.response?.payload||'').slice(0,1500)); });

// 所有 fetch/XHR
const INTEREST = /cone-ai|aichat|chat|token|completion|deepseek|gpt|message/i;
page.on('request', (req) => {
  const url = req.url();
  if (!INTEREST.test(url)) return;
  const rt = req.resourceType();
  if (['image','stylesheet','font'].includes(rt)) return;
  log(`\n=== HTTP ${rt.toUpperCase()} ${req.method()} ===\n${url}`);
  const h = req.headers();
  if (h['content-type']) log(`  CT: ${h['content-type']}`);
  const pd = req.postData();
  if (pd) log(`  BODY: ${pd.slice(0,1200)}`);
});
page.on('response', async (res) => {
  const url = res.url();
  if (!INTEREST.test(url)) return;
  const ct = res.headers()['content-type'] || '';
  if (!/json|text|event-stream/i.test(ct)) return;
  try { log(`\n=== HTTP RESP ${res.status()} ${url.slice(0,110)} ===\n  ${(await res.body()).toString('utf8').slice(0,1200)}`); } catch {}
});

log('>>> 打开编辑器页（已注入登录 cookie）...');
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(10000);

// 点 AI 圆钮（右下角）
log('>>> 坐标点击 AI 圆钮 (1389,799) ...');
await page.mouse.click(1389, 799);
await page.waitForTimeout(5000);
await page.screenshot({ path: new URL('./page4.png', import.meta.url).pathname });
log('>>> 截图 page4.png');

// 若出现聊天输入框，发送测试消息
try {
  // 找右侧面板里的可见输入框（排除顶部作品名/关键词搜索）
  const inputs = await page.locator('textarea, [contenteditable="true"]').all();
  let target = null;
  for (const i of inputs) {
    if (await i.isVisible().catch(()=>false)) {
      const box = await i.boundingBox();
      if (box && box.x > 800) { target = i; break; }
    }
  }
  if (target) {
    await target.fill('用一句话介绍你自己');
    await page.waitForTimeout(400);
    await target.press('Enter');
    log('>>> 已发送测试消息，等待回复 ...');
    await page.waitForTimeout(12000);
  } else { log('>>> 未找到右侧聊天输入框'); }
} catch (e) { log('>>> 发送失败: ' + e.message); }

await page.screenshot({ path: new URL('./page5.png', import.meta.url).pathname });
const HOLD = HEADED ? 180000 : 3000;
log(`>>> 保持 ${HOLD/1000}s ...`);
await page.waitForTimeout(HOLD);
await browser.close();
log('>>> 完成');
