// 真实 Java 后端连通性验证：握手 → 昵称 → 建房 → 拉列表
import WebSocket from 'ws';

const url = process.argv[2] ?? 'ws://127.0.0.1:8081/ratel';
const got = [];
const ws = new WebSocket(url);

const timeout = setTimeout(() => {
  console.log('超时。收到:', got.join(' → ') || '(无)');
  process.exit(1);
}, 20000);

ws.on('open', () => console.log('已连接', url));
ws.on('error', (e) => { console.log('❌ 连接失败:', e.message); process.exit(1); });
ws.on('message', (b) => {
  const m = JSON.parse(String(b));
  got.push(m.code);
  console.log('  ←', m.code, m.data ? String(m.data).slice(0, 90) : '');

  if (m.code === 'CODE_CLIENT_NICKNAME_SET' && m.data == null) {
    ws.send(JSON.stringify({ code: 'CODE_CLIENT_NICKNAME_SET', data: '真实后端测试' }));
  }
  if (m.code === 'CODE_SHOW_OPTIONS') {
    ws.send(JSON.stringify({ code: 'CODE_ROOM_CREATE', data: '' }));
  }
  if (m.code === 'CODE_ROOM_CREATE_SUCCESS') {
    console.log('✅ 建房成功（LISTENER_PREFIX 修复生效）');
    ws.send(JSON.stringify({ code: 'CODE_GET_ROOMS', data: '' }));
  }
  if (m.code === 'CODE_SHOW_ROOMS') {
    console.log('✅ 房间列表返回（CODE_GET_ROOMS 类名修复生效）');
    clearTimeout(timeout);
    ws.close();
    process.exit(0);
  }
});
