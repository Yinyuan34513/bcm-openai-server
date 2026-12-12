// Playwright 抓取 kn.codemao.cn 编辑器页的 AI 聊天网络请求/响应。
// 用法: node probe/capture.mjs [headed]
// 输出: probe/capture.log（所有 cone-ai / aichat / chat 相关请求 + 响应体片段）
import { chromium } from 'playwright';
import { writeFileSync, appendFileSync } from 'node:fs';

const HEADED = process.argv[2] === 'headed';
const OUT = new URL('./capture.log', import.meta.url).pathname;
writeFileSync(OUT, '');

const log = (s) => {
  console.log(s);
  appendFileSync(OUT, s + '\n');
};

const INTEREST = /cone-ai|aichat|chat|completion|sse|stream|llm|deepseek|gpt/i;

const browser = await chromium.launch({
  headless: !HEADED,
  executablePath: process.env.PW_CHROME || '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
});
const ctx = await browser.newContext({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  viewport: { width: 1440, height: 900 },
});
const page = await ctx.newPage();

// 捕获所有请求
page.on('request', (req) => {
  const url = req.url();
  if (!INTEREST.test(url)) return;
  const rt = req.resourceType();
  if (rt === 'image' || rt === 'stylesheet' || rt === 'font') return;
  log(`\n=== REQUEST ${rt.toUpperCase()} ${req.method()} ===`);
  log(url);
  const headers = req.headers();
  for (const k of ['content-type', 'authorization', 'cookie', 'x-*', 'accept']) {
    if (headers[k]) log(`  H ${k}: ${String(headers[k]).slice(0, 200)}`);
  }
  const pd = req.postData();
  if (pd) log(`  BODY: ${pd.slice(0, 1500)}`);
});

// 捕获响应体（仅非静态资源）
page.on('response', async (res) => {
  const url = res.url();
  if (!INTEREST.test(url)) return;
  const ct = res.headers()['content-type'] || '';
  if (!/json|text|event-stream|octet/i.test(ct)) return;
  try {
    const buf = await res.body();
    const text = buf.toString('utf8').slice(0, 2000);
    log(`\n=== RESPONSE ${res.status()} ${url.slice(0, 160)} ===`);
    log(`  CT: ${ct}`);
    log(`  BODY: ${text}`);
  } catch { /* body 不可读则跳过 */ }
});

log('>>> 打开编辑器页 ...');
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);

// 尝试找到 AI 聊天入口并触发（若页面有可见的 AI 面板/按钮）
try {
  const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 500));
  log('>>> 页面文本片段: ' + bodyText.replace(/\n+/g, ' | ').slice(0, 300));
} catch {}

// 截图便于人工确认页面状态
await page.screenshot({ path: new URL('./page.png', import.meta.url).pathname, fullPage: false });
log('>>> 截图已存 probe/page.png');

// 保持浏览器打开一段时间供人工交互（headed 模式下可手动点 AI 聊天）
const HOLD = HEADED ? 120000 : 3000;
log(`>>> 保持 ${HOLD / 1000}s 供抓取/交互 ...`);
await page.waitForTimeout(HOLD);

await browser.close();
log('>>> 完成');
