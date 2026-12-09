// WebSocket 冒烟：连接 nginx 暴露的 /km 命名空间，等一条 import.finished 事件。
// 运行：node tests/ws_smoke.js <accessToken> <importJobId>
const { io } = require('F:/works/CRM/apps/admin/node_modules/socket.io-client');

const token = process.argv[2];
const jobId = process.argv[3] || `ws-${Date.now()}`;
const socket = io('http://127.0.0.1:8443/km', {
  transports: ['websocket'],
  extraHeaders: { Authorization: `Bearer ${token}` },
  timeout: 8000,
});

const timer = setTimeout(() => {
  console.log('TIMEOUT: 8s 内未收到事件');
  socket.close();
  process.exit(2);
}, 8000);

socket.on('connect', async () => {
  console.log('CONNECTED id=' + socket.id);
  // 触发一次导入事件（ADMIN）
  const res = await fetch('http://127.0.0.1:8443/api/v1/customers/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      importJobId: jobId,
      rows: [{ name: 'WS冒烟', phone: '137' + String(Date.now()).slice(-8), remark: '' }],
    }),
  });
  const body = await res.json();
  console.log('IMPORT code=' + body.code + ' created=' + (body.data && body.data.created));
});

socket.on('km:event', (envelope) => {
  console.log('EVENT ' + envelope.eventName + ' job=' + (envelope.payload && envelope.payload.importJobId));
  clearTimeout(timer);
  socket.close();
  process.exit(envelope.eventName === 'import.finished' ? 0 : 3);
});

socket.on('connect_error', (err) => {
  console.log('CONNECT_ERROR ' + err.message);
  clearTimeout(timer);
  process.exit(4);
});
