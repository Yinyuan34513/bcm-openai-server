import { io } from 'socket.io-client';
const cookie = process.env.BCM_COOKIE;
const socket = io('https://cr-aichat.codemao.cn/aichat/', {
  transports: ['websocket'],
  extraHeaders: { Cookie: cookie, Origin: 'https://kn.codemao.cn', Referer: 'https://kn.codemao.cn/' },
  reconnection: false, timeout: 15000,
});
socket.on('connect', () => { console.log('CONNECTED sid=', socket.id); socket.emit('join'); });
socket.on('join_ack', (d) => { console.log('JOIN_ACK', JSON.stringify(d).slice(0,200)); process.exit(0); });
socket.on('connect_error', (e) => { console.log('CONNECT_ERROR', e.message, e.description||''); process.exit(1); });
socket.on('error', (e) => console.log('ERR', e.message||e));
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 20000);
