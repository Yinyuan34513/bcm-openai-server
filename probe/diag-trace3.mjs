import WebSocket from 'ws';
const cookie = process.env.BCM_COOKIE;
const url = 'wss://cr-aichat.codemao.cn/aichat/?stag=6&rf=&token=&source_label=kn&question_type=undefined&EIO=3&transport=websocket';
const ws = new WebSocket(url, { headers: { Cookie: cookie, Origin: 'https://kn.codemao.cn', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', Referer: 'https://kn.codemao.cn/', 'Accept-Language': 'zh-CN,zh;q=0.9' } });
const send = (event, payload) => { const frame = payload === undefined ? `42["${event}"]` : `42[${JSON.stringify([event, payload])}]`; console.log('>> SEND', frame.slice(0,70)); try { ws.send(frame); } catch(e){ console.log('send err', e.message); } };
let chatAckCount = 0;
ws.on('open', () => { console.log('<< OPEN'); send('join'); });
ws.on('message', (data) => {
  const text = typeof data === 'string' ? data : data.toString('utf8');
  if (!text.length) return;
  const type = text[0];
  if (type === '4' && text[1] === '2') {
    const json = text.slice(2);
    if (json.startsWith('[')) {
      const evt = JSON.parse(json);
      console.log('<< EVT', evt[0]);
      if (evt[0] === 'join_ack') { send('preset_chat_message', { turn_count: 5, system_content_enum: 'default' }); send('get_text2Img_remaining_times'); send('chat', { session_id: 'trace3-001', messages: [{ role: 'user', content: '说一个字' }], chat_type: 'chat_v3', msg_channel: 0 }); console.log('>> chat sent'); }
      if (evt[0] === 'chat_ack') { chatAckCount++; const d = evt[1]?.data || {}; if (chatAckCount <= 5) console.log('   chat_ack content_type=', d.content_type, 'content=', JSON.stringify((d.content||'').slice(0,30))); if (d.content_type === 'stream_output_end') { console.log('>> stream_output_end, total chat_ack=', chatAckCount); process.exit(0); } }
    }
  }
});
ws.on('error', (e) => console.log('<< ERROR', e.message));
ws.on('close', (c) => console.log('<< CLOSE', c));
setTimeout(()=>{console.log('TIMEOUT chatAckCount=', chatAckCount);process.exit(2);},25000);
