import WebSocket from 'ws';
const cookie = process.env.BCM_COOKIE;
const url = 'wss://cr-aichat.codemao.cn/aichat/?stag=6&rf=&token=&source_label=kn&question_type=undefined&EIO=3&transport=websocket';
console.log('--- 完整握手序列诊断 ---');
const ws = new WebSocket(url, { headers: { Cookie: cookie, Origin: 'https://kn.codemao.cn', 'User-Agent': 'Mozilla/5.0', Referer: 'https://kn.codemao.cn/' } });
let step = 0;
ws.on('open', () => { console.log(`[${++step}] OPEN`); ws.send('42["join"]'); console.log(`[${++step}] sent join`); });
ws.on('message', (d) => {
  const t = String(d);
  console.log(`[${++step}] MSG type=${t[0]} body=${t.slice(0,120)}`);
  if (t.startsWith('42') && t.includes('join_ack')) {
    console.log('>>> join_ack 收到，发 preset + text2img');
    ws.send('42["preset_chat_message",{"turn_count":5,"system_content_enum":"default"}]');
    ws.send('42["get_text2Img_remaining_times"]');
    ws.send('42["chat",{"session_id":"test-diag-001","messages":[{"role":"user","content":"说一个字"}],"chat_type":"chat_v3","msg_channel":0}]');
    console.log('>>> 已发 chat');
  }
  if (t.includes('stream_output_end')) { console.log('>>> stream_output_end 收到'); process.exit(0); }
});
ws.on('error', (e) => { console.log('ERROR:', e.message); process.exit(1); });
ws.on('close', (c, r) => { console.log('CLOSE', c, String(r).slice(0,60)); process.exit(0); });
setTimeout(()=>{console.log('TIMEOUT step='+step);process.exit(2);},25000);
