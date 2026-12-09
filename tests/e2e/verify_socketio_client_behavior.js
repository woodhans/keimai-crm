/**
 * socket.io 客户端行为取证 —— 支撑 #68「WS 事件推送失效」的根因判定。
 *
 * 用法：node verify_socketio_client_behavior.js
 * 需在项目根运行（依赖本项目的 node_modules 里的 socket.io-client）。
 *
 * 结论（本脚本逐条从源码读出并打印）：
 *   ① `opts.path`（engine.io 传输路径）默认 `/socket.io` —— 客户端**默认就请求 /socket.io/**
 *   ② socket.io **命名空间由 URL 的 path 段决定**，与 `opts.path` 无关
 *   ③ 因此 `io(origin)` ⇒ 传输路径 `/socket.io` ✓ + 命名空间 `/` ✗（服务端只发 `/km`）
 *      `io(origin + '/km')` ⇒ 传输路径仍 `/socket.io` ✓ + 命名空间 `/km` ✓
 */

const fs = require('node:fs');
const path = require('node:path');

function findPkg() {
  const base = path.join(__dirname, '..', '..', 'node_modules', '.pnpm');
  const dirs = fs.readdirSync(base).filter((d) => d.startsWith('socket.io-client@'));
  if (dirs.length === 0) {
    console.error('未找到 socket.io-client，请先 pnpm install');
    process.exit(2);
  }
  return path.join(base, dirs[0], 'node_modules', 'socket.io-client', 'build', 'cjs');
}

const cjs = findPkg();
console.log('socket.io-client 构建目录:', cjs, '\n');

const read = (f) => fs.readFileSync(path.join(cjs, f), 'utf8');

// ① manager.js: 默认 path
const manager = read('manager.js');
const pathLine = manager.split('\n').find((l) => l.includes('opts.path = opts.path ||'));
console.log('=== ① manager.js 默认传输路径 ===');
console.log(pathLine ? pathLine.trim() : '(未找到)');

// ② index.js: lookup() 的命名空间推导
const index = read('index.js');
console.log('\n=== ② index.js lookup() 关键段 ===');
const start = index.indexOf('function lookup(');
if (start !== -1) {
  const seg = index.slice(start, start + 1400);
  const lines = seg.split('\n').filter((l) =>
    /parsed|url\(|socket\(|opts\.path|const path/.test(l),
  );
  lines.forEach((l) => console.log('  ' + l.trim()));
}

console.log('\n=== ③ 结论 ===');
console.log('  opts.path（未指定）= /socket.io  → engine.io 传输路径，客户端默认就请求它');
console.log('  命名空间 = URL 的 path 段        → io(origin) 得 "/"，io(origin+"/km") 得 "/km"');
console.log('  ⇒ 两维度独立：修命名空间只需改 URL 的 path 段，不必动 opts.path');
