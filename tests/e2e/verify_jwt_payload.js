/**
 * JWT 载荷同步解析的可行性验证（生产实测）。
 *
 * 用途：为「F5 刷新后会话丢失」（P0 缺陷 #67）的修复方案提供生产数据依据。
 * 结论：access token 的 JWT 载荷**明文可解**，第 2 段 base64url 解码后
 *      直接含 { sub, account, role, supervisorId, tokenId, type, exp, iat, iss, aud }，
 *      因此「同步解 payload 取 role」路径**无需任何网络请求**。
 *
 * 配套脚本：verify_f5_reload.js（Playwright 真实浏览器复现 F5 白屏）
 *
 * 用法：TOKEN=<accessToken> node verify_jwt_payload.js
 */

const decodeSegment = (seg) =>
  JSON.parse(Buffer.from(seg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

const token = process.env.TOKEN || '';
if (token.length === 0) {
  console.error('请通过环境变量 TOKEN 传入 accessToken');
  process.exit(2);
}

const parts = token.split('.');
console.log('段数 =', parts.length);
if (parts.length !== 3) {
  console.error('不是合法的 JWT');
  process.exit(1);
}

const payload = decodeSegment(parts[1]);
console.log('载荷字段 =', Object.keys(payload).sort());
console.log('role        =', payload.role);
console.log('account     =', payload.account);
console.log('sub         =', payload.sub);
console.log('supervisorId=', payload.supervisorId);
console.log('exp(过期时刻) =', payload.exp ? new Date(payload.exp * 1000).toISOString() : 'n/a');
console.log('是否已过期 =', payload.exp ? payload.exp * 1000 < Date.now() : '未知');

console.log(
  payload.role
    ? '\n★ 同步解析可取得 role —— 路径 A（零网络请求）可行'
    : '\n★ 载荷中无 role，需走 refresh 路径 B',
);
