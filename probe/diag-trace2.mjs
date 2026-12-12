// 直接 import upstream.connect，但 monkey-patch WebSocket 打印帧
import WebSocket from 'ws';
const RealWS = WebSocket;
globalThis.__trace = (s) => process.stderr.write('TRACE ' + s + '\n');
// 包装：拦截 send 和 message
class TraceWS extends RealWS {
  constructor(...a) { super(...a); this.on('message', d => globalThis.__trace('MSG ' + String(d).slice(0,90))); }
  send(...a) { globalThis.__trace('SEND ' + String(a[0]).slice(0,90)); return super.send(...a); }
}
// 替换 upstream 里的 WebSocket 引用
import { connect } from '../src/upstream.js';
// upstream.js 内部 import 的是它自己的 WebSocket，无法直接替换；改为复制其逻辑手动 trace
const cookie = process.env.BCM_COOKIE;
const url = 'wss://cr-aichat.codemao.cn/aichat/?stag=6&rf=&token=&source_label=kn&question_type=undefined&EIO=3&transport=websocket';
const ws = new TraceWS(url, { headers: { Cookie: cookie, Origin: 'https://kn.codemao.cn', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', Referer: 'https://kn.codemao.cn/', 'Accept-Language': 'zh-CN,zh;q=0.9' } });
const send = (event, payload) => { const frame = payload === undefined ? `42["${event}"]` : `42[${JSON.stringify([event, payload])}]`; globalThis.__trace('manual-send ' + frame.slice(0,60)); try { ws.send(frame); } catch {} };
ws.on('open', () => { globalThis.__trace('OPEN -> send join'); send('join'); });
ws.on('message', (data) => {
  const text = typeof data === 'string' ? data : data.toString('utf8');
  if (!text.length) { globalThis.__trace('EMPTY MSG'); return; }
  const type = text[0];
  globalThis.__trace('type=' + type + ' body=' + JSON.stringify(text.slice(0,80)));
  if (type === '4') {
    const body = text.slice(1);
    globalThis.__trace('  sio body startsWith[=' + body.startsWith('['));
    if (body.startsWith('[')) { const evt = JSON.parse(body); globalThis.__trace('  evt name=' + evt[0]); }
  }
});
ws.on('error', (e) => globalThis.__trace('ERROR ' + e.message));
setTimeout(()=>{globalThis.__trace('DONE');process.exit(0);},12000);
