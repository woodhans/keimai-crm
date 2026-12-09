/**
 * #68 关键判定实测（对齐生产的 NestJS 行为）：
 *   实测结论（2026-12-08 本机实跑）：
 *     ① 服务端只认 /socket.io/（传输路径）→ / 返回 404
 *        ⇒ nginx proxy_pass 必须【不带尾斜号】保留该前缀；带尾斜号会剥掉前缀 ⇒ 404
 *     ② 客户端 namespace 唯一来源是 URI pathname；opts.namespace 在 v4 中不被支持
 *     ③ io(base) 收不到 /km 广播；io(base+'/km') 能收到
 *   ① 服务端 socket.io 只监听 /socket.io/（传输路径）→ 决定 nginx proxy_pass 能否带尾斜号
 *   ② 客户端 namespace 唯一来源是 URI pathname；opts.namespace 不被支持
 *   ③ 连上 /km 命名空间后能否收到该命名空间的广播
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const pnpmDir = 'F:/works/CRM/node_modules/.pnpm';
const find = (pfx) => {
  const d = fs.readdirSync(pnpmDir).filter((x) => x.startsWith(pfx));
  return path.join(pnpmDir, d[0], 'node_modules', pfx.split('@')[0]);
};
const { Server } = require(find('socket.io@'));
const { io } = require(find('socket.io-client@'));

function probe(base, p) {
  return new Promise((resolve) => {
    const req = http.get(`${base}${p}`, (res) => {
      let d = ''; res.on('data', (c) => (d += c));
      res.on('end', () => resolve({ status: res.statusCode, ct: res.headers['content-type'], body: d.slice(0, 60) }));
    });
    req.on('error', (e) => resolve({ status: 'ERR', ct: '-', body: e.message }));
    setTimeout(() => { req.destroy(); resolve({ status: 'TIMEOUT', ct: '-', body: '' }); }, 2500);
  });
}

(async () => {
  const srv = new Server(0);
  // ★ 对齐生产：events.gateway.ts 的 @WebSocketGateway({ namespace: '/km' })
  const km = srv.of('/km');
  km.on('connection', (s) => console.log('    server: joined nsp =', typeof s.nsp === 'string' ? s.nsp : '(Namespace obj)'));
  await new Promise((r) => (srv.httpServer.listening ? r() : srv.on('listening', r)));
  const port = srv.httpServer.address().port;
  const base = `http://127.0.0.1:${port}`;
  console.log('socket.io server 端口 =', port, '\n');

  console.log('=== ① 服务端握手路径（决定 proxy_pass 能否带尾斜号）===');
  for (const p of ['/socket.io/?EIO=4&transport=polling', '/?EIO=4&transport=polling']) {
    const r = await probe(base, p);
    console.log(`  ${p}\n    status=${r.status}  content-type=${r.ct}\n    body=${JSON.stringify(r.body)}`);
  }

  console.log('\n=== ② 客户端 namespace 来源 + ③ 事件是否真到达 ===');
  const mk = (label, url, opts) => new Promise((resolve) => {
    const s = io(url, { transports: ['websocket'], ...opts });
    let got = false;
    const done = (msg) => { console.log(`  ${label}\n    → ${msg}`); try { s.close(); } catch {} resolve(); };
    s.on('connect', () => {
      console.log(`  ${label}\n    → s.nsp = ${s.nsp}`);
      setTimeout(() => { try { km.emit('km:event', { hello: 'from-gateway' }); } catch {} }, 150);
    });
    s.on('km:event', (d) => { got = true; done(`RECEIVED km:event ${JSON.stringify(d)}`); });
    setTimeout(() => { if (!got) done('未收到 km:event'); }, 1800);
  });

  await mk('A: io(base) —— 当前生产行为（默认 ns）', base, {});
  await mk('B: io(base + "/km") —— URL pathname（修复后）', base + '/km', {});
  await mk('C: io(base, {namespace:"/km"}) —— opts.namespace', base, { namespace: '/km' });

  srv.close();
  process.exit(0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
