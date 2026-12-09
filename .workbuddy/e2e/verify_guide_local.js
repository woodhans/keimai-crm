/**
 * 本地前端 + 生产后端 的端到端验证（Playwright + Chromium）。
 *
 * 验证三件事：
 *   ① F5 刷新后菜单不再清空、顶栏角色标签仍在（#67 P0 修复）
 *   ② 「操作指南」入口在菜单末位、点击可打开（#70）
 *   ③ 指南页目录条目数 = 当前角色可见章节数（ADMIN 14 / SUPERVISOR 13 / SALES 10）
 *
 * 用法：BASE=http://127.0.0.1:5199 ACCOUNT=admin PASSWORD=xxx node verify_guide_local.js
 */
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const ACCOUNT = process.env.ACCOUNT || 'admin';
const PASSWORD = process.env.PASSWORD || '';
const EXEC =
  process.env.LOCALAPPDATA +
  '\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';

(async () => {
  const browser = await chromium.launch({ executablePath: EXEC });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  const apiCalls = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const failedRequests = [];
  page.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
  page.on('request', (r) => {
    if (r.url().includes('/api/')) apiCalls.push(r.url());
  });

  console.log('=== [1] 打开登录页 ===');
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.locator('input').nth(0).fill(ACCOUNT);
  await page.locator('input').nth(1).fill(PASSWORD);
  await page.locator('button[type=submit], button:has-text("登录")').first().click();
  await page.waitForTimeout(3500);
  console.log('  登录后 URL =', page.url());

  const menuAfterLogin = await page.locator('.ant-menu-item').allInnerTexts();
  const tagsAfterLogin = await page.locator('.ant-tag').allInnerTexts();
  console.log('  菜单项 =', JSON.stringify(menuAfterLogin));
  console.log('  顶栏标签 =', JSON.stringify(tagsAfterLogin));

  console.log('\n=== [2] F5 刷新（#67 验证点）===');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const menuAfterReload = await page.locator('.ant-menu-item').allInnerTexts();
  const tagsAfterReload = await page.locator('.ant-tag').allInnerTexts();
  console.log('  刷新后 URL =', page.url());
  console.log('  刷新后菜单项 =', JSON.stringify(menuAfterReload));
  console.log('  刷新后顶栏标签 =', JSON.stringify(tagsAfterReload));
  console.log(
    '  ★',
    menuAfterReload.length > 0
      ? 'PASS — 菜单未清空（F5 修复生效）'
      : 'FAIL — 菜单仍被清空',
  );

  console.log('\n=== [3] 指南页入口（#70 验证点）===');
  const guideEntry = page.locator('.ant-menu-item', { hasText: '操作指南' });
  const entryCount = await guideEntry.count();
  console.log('  菜单末位项 =', JSON.stringify(menuAfterReload.slice(-1)));
  console.log('  「操作指南」入口数 =', entryCount);
  if (entryCount > 0) {
    await guideEntry.first().click();
    await page.waitForTimeout(1800);
    console.log('  点击后 URL =', page.url());
    const tocItems = await page.locator('.ant-anchor-link-title').allInnerTexts();
    console.log('  目录条目数 =', tocItems.length);
    console.log('  目录 =', JSON.stringify(tocItems.slice(0, 5)));
    const cards = await page.locator('.ant-collapse-item').count();
    console.log('  章节卡片数 =', cards);
    const roleTag = await page.locator('.ant-tag').allInnerTexts();
    console.log('  角色/范围标签 =', JSON.stringify(roleTag));

    console.log('\n=== [4] 关联页按钮（越权链接应整条不渲染）===');
    const linkButtons = await page.locator('button:has-text("打开该页面")').count();
    console.log('  「打开该页面」按钮数 =', linkButtons);

    console.log('\n=== [5] 零业务请求（指南页不应发任何业务 API）===');
    const before = apiCalls.length;
    await page.locator('.ant-collapse-header').first().click();
    await page.waitForTimeout(1200);
    console.log('  展开章节后新增 API 请求数 =', apiCalls.length - before);
  }

  console.log('\n=== [6] 控制台错误 ===');
  console.log(errors.length === 0 ? '  无' : JSON.stringify(errors.slice(0, 5)));
  console.log('\n=== [7] 失败请求(>=400) ===');
  console.log(failedRequests.length === 0 ? '  无' : failedRequests.slice(0, 8).join('\n  '));

  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
