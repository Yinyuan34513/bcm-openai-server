import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, executablePath: '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome' });
const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', viewport: { width: 1440, height: 900 } });
await ctx.addCookies([
  { name: 'authorization', value: 'REDACTED_JWT', domain: '.codemao.cn', path: '/', expires: Math.floor(Date.now()/1000)+86400*365 },
  { name: 'auth__ca_uid_key__', value: 'REDACTED_UID', domain: '.codemao.cn', path: '/', expires: Math.floor(Date.now()/1000)+86400*365 },
]);
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
let recv=0, sent=0;
cdp.on('Network.webSocketFrameSent', (p) => { sent++; console.log('CDP_SENT ' + JSON.stringify(p.response).slice(0,400)); });
cdp.on('Network.webSocketFrameReceived', (p) => { recv++; if(recv<=30) console.log('CDP_RECV ' + JSON.stringify(p.response).slice(0,1000)); });
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(10000);
await page.mouse.click(1389, 799);
await page.waitForTimeout(4000);
try {
  const ta = page.locator('textarea, [contenteditable="true"]').last();
  await ta.fill('用一句话介绍你自己');
  await page.waitForTimeout(500);
  await page.mouse.click(1371, 807);
  console.log('>>> 已点发送');
} catch(e) { console.log('输入失败: ' + e.message); }
await page.waitForTimeout(15000);
console.log(`>>> CDP 统计 sent=${sent} recv=${recv}`);
await browser.close();
