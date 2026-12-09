
/** 生产 WS 探针：用 socket.io-client 直连，捕获 CONNECT 帧与事件。 */
const fs = require('node:fs');
const path = require('node:path');
const pnpmDir = 'F:/works/CRM/node_modules/.pnpm';
const find = (pfx) => {
  const d = fs.readdirSync(pnpmDir).filter((x) => x.startsWith(pfx));
  return path.join(pnpmDir, d[0], 'node_modules', pfx.split('@')[0]);
};
const { io } = require(find('socket.io-client@'));

const BASE = 'https://www.chlszkj.com';
const TOKEN = process.env.TOKEN || '';

function tryConnect(label, url) {
  return new Promise((resolve) => {
    console.log(`\n--- ${label} ---`);
    console.log('  URL =', url);
    const s = io(url, { auth: { token: TOKEN }, transports: ['websocket'] });
    let got = 0;
    s.on('connect', () => {
      console.log('  connected, s.nsp =', s.nsp);
      s.onAny((ev, ...a) => { got += 1; console.log('  ★ 收到事件:', ev, JSON.stringify(a).slice(0, 120)); });
    });
    s.on('connect_error', (e) => { console.log('  connect_error:', e.message); });
    s.on('km:event', (e) => { got += 1; console.log('  ★ km:event:', JSON.stringify(e).slice(0, 140)); });
    setTimeout(() => { console.log('  8s 内收到事件数 =', got); s.close(); resolve(); }, 8000);
  });
}

(async () => {
  await tryConnect('A: 默认命名空间 io(origin)', BASE);
  await tryConnect('B: 命名空间 io(origin + /km)', BASE + '/km');
  process.exit(0);
})();
