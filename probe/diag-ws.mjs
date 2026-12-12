import WebSocket from 'ws';
const cookie = process.env.BCM_COOKIE;
const url = 'wss://cr-aichat.codemao.cn/aichat/?EIO=3&transport=websocket';
console.log('--- ws 包直连（带完整头）---');
const ws = new WebSocket(url, {
  headers: {
    Cookie: cookie,
    Origin: 'https://kn.codemao.cn',
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
    Referer: 'https://kn.codemao.cn/',
  },
});
ws.on('open', () => { console.log('OPEN'); ws.send('0'); });
ws.on('message', (d) => { console.log('MSG:', String(d).slice(0,150)); });
ws.on('error', (e) => { console.log('ERROR:', e.message); });
ws.on('close', (c, r) => { console.log('CLOSE', c, String(r)); process.exit(0); });
setTimeout(()=>{console.log('TIMEOUT');process.exit(2);},15000);
