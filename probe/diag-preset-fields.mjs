// hook 浏览器真实 preset_chat_message 发送，抓字段名；再实测 system_content 变体净化效果
import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, executablePath: '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome' });
const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', viewport: { width: 1440, height: 900 } });
await ctx.addCookies([
  { name: 'authorization', value: 'REDACTED_JWT', domain: '.codemao.cn', path: '/', expires: Math.floor(Date.now()/1000)+86400*365 },
]);
const page = await ctx.newPage();
// hook WebSocket send 抓 preset 真实字段
await page.addInitScript(() => {
  const orig = WebSocket.prototype.send;
  WebSocket.prototype.send = function(data) {
    try { const s = String(data); if (s.includes('preset') || s.includes('system')) console.log('BCM_SEND ' + s.slice(0,300)); } catch(e){}
    return orig.apply(this, arguments);
  };
});
page.on('console', m => { const t = m.text(); if (t.startsWith('BCM_SEND')) console.log(t.slice(0,320)); });
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);
await page.mouse.click(1389, 799);
await page.waitForTimeout(5000);
await browser.close();
