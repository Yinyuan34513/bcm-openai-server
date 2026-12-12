import { io } from 'socket.io-client';
// 试 1: 原生 WebSocket 直连 Socket.IO websocket 端点
const cookie = process.env.BCM_COOKIE;
const url = 'wss://cr-aichat.codemao.cn/aichat/?EIO=3&transport=websocket';
console.log('--- 原生 WebSocket 直连 ---');
try {
  const ws = new WebSocket(url, { headers: { Cookie: cookie } });
  ws.onopen = () => console.log('WS open');
  ws.onmessage = (e) => { console.log('WS msg:', String(e.data).slice(0,120)); };
  ws.onerror = (e) => console.log('WS error:', e.message||e.type, e.code||'');
  ws.onclose = (e) => { console.log('WS close code=', e.code, 'reason=', e.reason); process.exit(0); };
  setTimeout(()=>{console.log('WS timeout');process.exit(2);},12000);
} catch(e){ console.log('WS ctor fail:', e.message); }
