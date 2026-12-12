import { connect } from '../src/upstream.js';
const cookie = process.env.BCM_COOKIE;
console.log('--- 调用 upstream.connect() ---');
try {
  const conn = await connect(cookie);
  console.log('>>> connect() 成功, sessionId=', conn.sessionId);
  let full = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('chat 超时')), 30000);
    conn.on('chat_ack', (p) => {
      const d = p?.data || {};
      if (d.content_type === 'stream_output_content') { full += d.content; process.stdout.write(d.content); }
      if (d.content_type === 'stream_output_end') { clearTimeout(t); console.log('\n>>> stream_output_end'); resolve(); }
    });
    conn.send('chat', { session_id: conn.sessionId, messages: [{ role: 'user', content: '说一个字' }], chat_type: 'chat_v3', msg_channel: 0 });
  });
  conn.close();
  process.exit(0);
} catch (e) { console.log('>>> connect/chat 失败:', e.message); process.exit(1); }
