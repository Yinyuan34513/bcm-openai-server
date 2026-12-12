import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, executablePath: '/home/yin/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome' });
const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', viewport: { width: 1440, height: 900 } });
await ctx.addCookies([
  { name: 'authorization', value: 'REDACTED_JWT', domain: '.codemao.cn', path: '/', expires: Math.floor(Date.now()/1000)+86400*365 },
]);
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
cdp.on('Network.webSocketWillSendHandshakeRequest', (p) => {
  console.log('=== BROWSER WS HANDSHAKE REQ ===');
  console.log('URL:', p.request.url);
  console.log('HEADERS:', JSON.stringify(p.request.headers, null, 1));
});
cdp.on('Network.webSocketHandshakeResponseReceived', (p) => {
  console.log('=== BROWSER WS HANDSHAKE RESP ===');
  console.log('STATUS:', p.response.status, p.response.statusText);
  console.log('HEADERS:', JSON.stringify(p.response.headers, null, 1));
});
await page.goto('https://kn.codemao.cn/editor/?ai_chatbot=deepseek', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);
await page.mouse.click(1389, 799);
await page.waitForTimeout(5000);
await browser.close();
