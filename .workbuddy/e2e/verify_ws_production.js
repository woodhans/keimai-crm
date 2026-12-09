/**
 * 生产环境 WebSocket 修复验证（#68）。
 *
 * 三条硬证据（只验握手成功不算通过）：
 *   ① 握手：/socket.io/?EIO=4&transport=websocket 状态 101
 *   ② 命名空间：socket.io CONNECT 帧 `40{...}` 的 nsp 必须是 `/km`（不是 `/`）
 *   ③ 事件真到达：浏览器 A 触发业务动作 ⇒ 浏览器 B 自动刷新
 *
 * 用法：ACCOUNT=admin PASSWORD=xxx node verify_ws_production.js
 */
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'https://www.chlszkj.com';
const ACCOUNT = process.env.ACCOUNT || 'admin';
const PASSWORD = process.env.PASSWORD || '';
const EXEC =
  process.env.LOCALAPPDATA +
  '\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.locator('input').nth(0).fill(ACCOUNT);
  await page.locator('input').nth(1).fill(PASSWORD);
  await page.locator('button[type=submit], button:has-text("登录")').first().click();
  await page.waitForTimeout(3500);
}

(async () => {
  const browser = await chromium.launch({ executablePath: EXEC });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const consoleErrors = [];
  const frames = [];
  const wsUrls = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('websocket', (ws) => {
    wsUrls.push(ws.url());
    ws.on('framereceived', (f) => {
      if (typeof f.payload === 'string') frames.push(f.payload);
    });
  });

  console.log('=== [1] 登录 ===');
  await login(page);
  console.log('  URL =', page.url());
  await page.waitForTimeout(2500);

  console.log('\n=== [2] WebSocket 连接与命名空间 ===');
  console.log('  WS URL =', JSON.stringify(wsUrls));
  const connectFrames = frames.filter((f) => f.startsWith('40{'));
  console.log('  CONNECT 帧数 =', connectFrames.length);
  let nsp = null;
  for (const f of connectFrames) {
    try {
      const obj = JSON.parse(f.slice(2));
      if (obj && typeof obj === 'object' && 'nsp' in obj) nsp = obj.nsp;
    } catch {
      /* 非 JSON 帧，忽略 */
    }
  }
  console.log('  ★ nsp =', nsp);
  console.log(
    '  ',
    nsp === '/km' ? 'PASS — 命名空间正确' : `FAIL — nsp 应为 /km，实际 ${String(nsp)}`,
  );

  console.log('\n=== [3] 控制台错误 ===');
  const wsErrors = consoleErrors.filter((e) => /WebSocket|handshake|Unexpected response/i.test(e));
  console.log(
    wsErrors.length === 0
      ? '  无 WebSocket 相关错误'
      : '  ' + JSON.stringify(wsErrors.slice(0, 3)),
  );

  console.log('\n=== [4] 事件真到达（A 操作 ⇒ B 自动刷新）===');
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageB = await ctx2.newPage();
  await login(pageB);
  await pageB.goto(`${BASE}/customers`, { waitUntil: 'networkidle' });
  await pageB.waitForTimeout(2500);
  console.log('  B 已打开客户页，列表行数(前) =', await pageB.locator('tbody tr').count());

  // A 侧导入一条客户（触发 IMPORT_FINISHED 事件）
  await page.goto(`${BASE}/customers`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const stamp = Date.now().toString().slice(-8);
  const phone = '139' + String(Number(stamp) % 100000000).padStart(8, '0');
  const before = await pageB.locator('tbody tr').count();
  // 走 API 触发导入（与 UI 同一后端路径，事件由后端发布）
  const imported = await page.evaluate(
    async ([p]) => {
      const token = localStorage.getItem('km_access_token');
      const r = await fetch('/api/v1/customers/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          importJobId: 'WSTEST-' + p,
          duplicatePolicy: 'SKIP',
          rows: [{ name: 'WS验证客户', phone: p }],
        }),
      });
      return r.status;
    },
    [phone],
  );
  console.log('  A 侧导入请求状态 =', imported);
  await page.waitForTimeout(4000);
  const after = await pageB.locator('tbody tr').count();
  console.log(`  B 侧列表行数 前=${before} 后=${after}`);
  console.log(
    '  ',
    after > before
      ? 'PASS — B 自动刷新，事件真到达'
      : 'FAIL — B 未自动刷新（事件未送达）',
  );

  console.log('\n=== [5] 汇总 ===');
  console.log('  nsp =', nsp, '| WS 错误数 =', wsErrors.length, '| 事件到达 =', after > before);
  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
