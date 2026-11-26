/**
 * 端到端验证：真实浏览器 + 真实 Java 后端(:8085) + 2 个 bot 陪打，走 vite 代理。
 * 证明「真人打开页面就能连真实后端玩一局」，并验证出牌广播补丁让前端进入增强模式。
 *
 * 前提：后端已起（run-backend.sh 8085），vite 已起（5173，代理 /ratel→8085）。
 * 运行： node scripts/e2e-real.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let bots = null;
let browser = null;
try {
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));

  // 不带 ?url：前端默认连同源 /ratel，由 vite 代理转发到真实后端 8085
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'load' });
  await page.waitForSelector('.modal input', { timeout: 15000 });
  await page.fill('.modal input', '真人玩家');
  await page.click('.modal .btn.primary');
  await page.waitForSelector('.panel h2', { timeout: 10000 });
  await page.click('text=创建房间');
  await page.waitForSelector('.seats-grid', { timeout: 10000 });

  const roomId = await page.evaluate(() => window.__landlord.store.roomId);
  console.log('浏览器建房成功 roomId =', roomId);

  // 起 2 个 bot 加入这个房（第 3 人 join 时后端自动开局）
  bots = spawn('node', ['scripts/bots.mjs', '--room', String(roomId), '--count', '2'],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  bots.stdout.on('data', (d) => process.stdout.write('  [bot] ' + d));

  // 等发牌
  await page.waitForSelector('.hand .card', { timeout: 20000 });
  console.log('发牌完成，手牌', await page.locator('.hand .card').count(), '张');

  // 叫分：后端随机选出首发者并强制回合校验，等到「叫 3 分」按钮出现（轮到自己）再叫。
  const call = page.locator('button:has-text("叫 3 分")');
  try {
    await call.waitFor({ state: 'visible', timeout: 20000 });
  } catch {
    console.log('⚠️ 20s 内没轮到真人叫分（机器人可能已抢当地主），继续观察');
  }
  if (await call.count()) await call.first().click().catch(() => undefined);
  await sleep(1200);

  // 出牌循环直到结算
  for (let i = 0; i < 70; i++) {
    if (await page.locator('.result .verdict').count()) break;
    const claim = page.locator('text=轮到我 →');
    if (await claim.count()) await claim.first().click().catch(() => undefined);
    const hint = page.locator('button:has-text("提示")');
    if (await hint.count()) await hint.first().click().catch(() => undefined);
    await sleep(120);
    const play = page.locator('button:has-text("出牌")');
    if (await play.count() && await play.first().isEnabled()) await play.first().click().catch(() => undefined);
    else {
      const pass = page.locator('button:has-text("不出")');
      if (await pass.count() && await pass.first().isEnabled()) await pass.first().click().catch(() => undefined);
    }
    await sleep(220);
  }

  const st = await page.evaluate(() => {
    const s = window.__landlord.store;
    return {
      phase: s.phase, enhanced: s.enhanced, hand: s.hand.length, roomId: s.roomId,
      landlord: s.landlordId, me: s.clientId,
      players: [...s.players.values()].map((x) => ({ n: x.nickname, r: x.remain })),
    };
  });
  console.log('最终状态:', JSON.stringify(st, null, 2));
  await page.screenshot({ path: '/tmp/e2e-real.png' });
  console.log('渲染错误:', errs.length ? errs.join(' | ') : '无');
  console.log(st.phase === 'over' && st.enhanced ? '\n✅ 真实后端 + 浏览器 + bot 全链路打到结算，增强模式生效' : '\n⚠️ 未达预期，见上方状态');
} catch (e) {
  console.error('失败:', e.message);
  process.exitCode = 1;
} finally {
  if (bots) bots.kill();
  if (browser) await browser.close();
}
