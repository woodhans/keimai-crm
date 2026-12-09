/**
 * 生产环境真实浏览器验证：登录 → F5 刷新 → 观察菜单与页面可用性。
 *
 * ★ 用途（2026-12-08）：坐实「F5 后 role 恒为 null ⇒ 菜单清空 + 内容区被弹回首页」
 *   这条生产 P0 缺陷，同时作为指南页三角色走查的基线脚本。
 *
 * 运行前置：
 *   1. npm i playwright（建议装在独立目录，如 .workbuddy/e2e/）
 *   2. 指定本地 chromium：环境变量 LOCALAPPDATA 下 ms-playwright/chromium-*/chrome-win64/chrome.exe
 *   3. 账号密码走环境变量注入，勿硬编码进仓库
 *
 * 用法：ACCOUNT=xxx PASSWORD=yyy node verify_f5_reload.js
 */
const { chromium } = require('playwright');

const BASE = 'https://www.chlszkj.com';
const ACCOUNT = process.env.ACCOUNT || 'admin';
const PASSWORD = process.env.PASSWORD || '';

(async () => {
  const EXEC = process.env.LOCALAPPDATA + '\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe';
  const browser = await chromium.launch({ executablePath: EXEC });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });

  console.log('=== STEP1 打开登录页 ===');
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  console.log('  URL =', page.url());

  console.log('=== STEP2 登录 ===');
  const inputs = await page.locator('input').count();
  console.log('  输入框数量 =', inputs);
  await page.locator('input').nth(0).fill(ACCOUNT);
  await page.locator('input').nth(1).fill(PASSWORD);
  await page.locator('button[type=submit], button:has-text("登录")').first().click();
  await page.waitForTimeout(3000);
  console.log('  登录后 URL =', page.url());

  const menuAfterLogin = await page.locator('.ant-menu-item, .ant-menu-submenu-title').allInnerTexts();
  console.log('  登录后菜单项 =', JSON.stringify(menuAfterLogin));
  const headerTags = await page.locator('.ant-tag').allInnerTexts();
  console.log('  顶栏标签 =', JSON.stringify(headerTags));

  console.log('\n=== STEP3 F5 刷新（模拟用户按刷新）===');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  console.log('  刷新后 URL =', page.url());

  const menuAfterReload = await page.locator('.ant-menu-item, .ant-menu-submenu-title').allInnerTexts();
  console.log('  刷新后菜单项 =', JSON.stringify(menuAfterReload));
  console.log('  ★ 菜单项数量 =', menuAfterReload.length, menuAfterReload.length === 0 ? '  ← 菜单被清空！' : '');
  const tagsAfterReload = await page.locator('.ant-tag').allInnerTexts();
  console.log('  刷新后顶栏标签 =', JSON.stringify(tagsAfterReload));

  const mainText = await page.locator('.ant-layout-content').innerText().catch(() => '(无内容区)');
  console.log('  内容区前 120 字 =', JSON.stringify(mainText.slice(0, 120)));

  const ls = await page.evaluate(() => ({
    access: localStorage.getItem('km_access_token') ? '有' : '无',
    refresh: localStorage.getItem('km_refresh_token') ? '有' : '无',
    user: localStorage.getItem('km_user') ? '有' : '无',
    role: localStorage.getItem('km_role') ? '有' : '无',
    allKeys: Object.keys(localStorage),
  }));
  console.log('  localStorage =', JSON.stringify(ls));

  console.log('\n=== STEP4 结论 ===');
  if (menuAfterReload.length === 0) {
    console.log('  ★★★ 缺陷坐实：F5 后菜单为空，角色信息未持久化 ★★★');
  } else {
    console.log('  菜单未清空 —— 与静态分析不符，需进一步调查');
  }
  if (consoleErrors.length > 0) {
    console.log('  控制台错误 =', JSON.stringify(consoleErrors.slice(0, 5)));
  }

  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
