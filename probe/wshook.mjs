import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, executablePath: '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome' });
const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', viewport: { width: 1440, height: 900 } });
await ctx.addCookies([
  { name: 'authorization', value: 'REDACTED_JWT', domain: '.codemao.cn', path: '/', expires: Math.floor(Date.now()/1000)+86400*365 },
  { name: 'auth__ca_uid_key__', value: 'REDACTED_UID', domain: '.codemao.cn', path: '/', expires: Math.floor(Date.now()/1000)+86400*365 },
]);
const page = await ctx.newPage();
// 钩子：注入到页面，拦截 WebSocket send/message
await page.addInitScript(() => {
  const origSend = WebSocket.prototype.send;
  WebSocket.prototype.send = function(data) {
    try { console.log('WSHOOK_SEND ' + (typeof data === 'string' ? data : '[binary ' + (data.byteLength||data.size||'?') + ']')); } catch(e){}
    return origSend.apply(this, arguments);
  };
  const origAdd = WebSocket.prototype.addEventListener;
  WebSocket.prototype.addEventListener = function(type, fn, opts) {
    if (type === 'message') {
      const wrapped = function(ev) {
        try { console.log('WSHOOK_MSG ' + (typeof ev.data === 'string' ? ev.data.slice(0,1500) : '[binary]')); } catch(e){}
        return fn.apply(this, arguments);
      };
      return origAdd.call(this, type, wrapped, opts);
    }
    return origAdd.apply(this, arguments);
  };
});
page.on('console', (msg) => { const t = msg.text(); if (t.startsWith('WSHOOK')) console.log(t.slice(0, 1600)); });
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);
await page.mouse.click(1389, 799);
await page.waitForTimeout(4000);
try {
  const ta = page.locator('textarea, [contenteditable="true"]').last();
  await ta.fill('用一句话介绍你自己');
  await page.waitForTimeout(300);
  await page.mouse.click(1371, 807);
  console.log('>>> 已发送');
} catch(e) { console.log('输入失败: ' + e.message); }
await page.waitForTimeout(12000);
await browser.close();
