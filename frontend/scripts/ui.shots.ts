/**
 * UI 冒烟测试：用真实浏览器（Chrome headless）打开页面，连模拟服务端，
 * 逐步截图验证渲染层而不是只测状态机。
 *
 * 运行： npx tsx scripts/ui.shots.ts
 * 依赖：本机 Google Chrome；输出在 .shots/
 */

import { mkdirSync, existsSync } from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { chromium } from 'playwright-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MOCK_PORT = 18088;
const WEB_PORT = 5188;
const OUT = '.shots';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url: string, timeout = 20000): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (res.ok) return true;
    } catch {
      /* 还没起来 */
    }
    await sleep(300);
  }
  return false;
}

function start(cmd: string, args: string[], tag: string): ChildProcess {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout!.on('data', (b: Buffer) => {
    if (process.env.VERBOSE) console.log(`[${tag}] ${b.toString().trim()}`);
  });
  p.stderr!.on('data', (b: Buffer) => console.error(`[${tag}:err] ${b.toString().trim()}`));
  return p;
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

const mock = start('npx', ['tsx', 'mock/server.ts', '--strict', '--port', String(MOCK_PORT),
  '--connect-delay', '300', '--speed', '0.25'], 'mock');
const web = start('npx', ['vite', '--port', String(WEB_PORT), '--strictPort'], 'vite');

let browser;
try {
  if (!(await waitForHttp(`http://127.0.0.1:${WEB_PORT}/`))) throw new Error('vite 未启动');
  browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });

  const url = `http://127.0.0.1:${WEB_PORT}/?url=${encodeURIComponent(`ws://127.0.0.1:${MOCK_PORT}/ratel`)}`;
  await page.goto(url, { waitUntil: 'load' });

  await page.screenshot({ path: `${OUT}/1-connecting.png` });

  // 昵称弹窗（模拟服务端延迟 300ms 下发 CODE_CLIENT_CONNECT）
  await page.waitForSelector('.modal input', { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/2-nickname.png` });
  await page.fill('.modal input', '牌桌新星');
  await page.click('.modal .btn.primary');

  // 大厅
  await page.waitForSelector('.panel h2', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/3-lobby.png` });

  // 建房 → 房间页
  await page.click('text=创建房间');
  await page.waitForSelector('.seats-grid', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/4-room.png` });

  // 准备 → 发牌 → 叫分
  await page.click('text=准备 / 取消准备');
  await page.waitForSelector('.hand .card', { timeout: 15000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/5-elect.png` });

  // 解锁叫分并叫 3 分
  const snap = async (tag: string) => {
    const s = await page.evaluate(() => {
      const st = (window as unknown as {
        __landlord: { store: {
          phase: string; clientId: number; electUnlocked: boolean; canCall: boolean;
          myCall: number; landlordId: number; turnId: number; hand: unknown[];
        } }
      }).__landlord.store;
      return { phase: st.phase, id: st.clientId, unlocked: st.electUnlocked, canCall: st.canCall,
        myCall: st.myCall, landlord: st.landlordId, turn: st.turnId, hand: st.hand.length };
    });
    console.log(`  · ${tag}: ${JSON.stringify(s)}`);
    return s;
  };
  await snap('叫分前');

  const unlock = page.locator('text=轮到我叫分');
  if (await unlock.count()) {
    await unlock.first().click();
    await snap('已点解锁');
  }
  const callBtn = page.locator('button:has-text("叫 3 分")');
  console.log(`  · 找到「叫 3 分」按钮：${await callBtn.count()} 个，disabled=${await callBtn.first().isDisabled().catch(() => 'n/a')}`);
  await callBtn.first().click();
  await snap('已叫 3 分');
  await page.waitForTimeout(1200);
  await snap('等待确认后');
  await page.waitForSelector('.dipai .card', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/6-table.png` });

  // 提示 + 出牌，走几轮
  for (let i = 0; i < 6; i++) {
    const claim = page.locator('text=轮到我 →');
    if (await claim.count()) await claim.first().click().catch(() => undefined);
    const hint = page.locator('button:has-text("提示")');
    if (await hint.count()) {
      await hint.first().click().catch(() => undefined);
      await page.waitForTimeout(120);
    }
    const play = page.locator('button:has-text("出牌")');
    if (await play.count() && await play.first().isEnabled()) {
      await play.first().click().catch(() => undefined);
    } else {
      const pass = page.locator('button:has-text("不出")');
      if (await pass.count() && await pass.first().isEnabled()) await pass.first().click().catch(() => undefined);
    }
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path: `${OUT}/7-midplay.png` });

  // 尽量打到结算
  for (let i = 0; i < 40; i++) {
    if (await page.locator('.result .verdict').count()) break;
    const claim = page.locator('text=轮到我 →');
    if (await claim.count()) await claim.first().click().catch(() => undefined);
    const hint = page.locator('button:has-text("提示")');
    if (await hint.count()) await hint.first().click().catch(() => undefined);
    await page.waitForTimeout(80);
    const play = page.locator('button:has-text("出牌")');
    if (await play.count() && await play.first().isEnabled()) await play.first().click().catch(() => undefined);
    else {
      const pass = page.locator('button:has-text("不出")');
      if (await pass.count() && await pass.first().isEnabled()) await pass.first().click().catch(() => undefined);
    }
    await page.waitForTimeout(320);
  }
  const reachedResult = await page.locator('.result .verdict').count();
  if (reachedResult) await page.screenshot({ path: `${OUT}/8-result.png` });

  const state = await page.evaluate(() => {
    const d = (window as unknown as { __landlord: { store: {
      phase: string; hand: unknown[]; enhanced: boolean; roomId: number;
      landlordId: number; players: Map<number, { nickname: string; remain: number | null }>;
    } } }).__landlord.store;
    return {
      phase: d.phase, handCount: d.hand.length, enhanced: d.enhanced,
      roomId: d.roomId, landlordId: d.landlordId,
      players: [...d.players.values()].map((p) => ({ n: p.nickname, r: p.remain })),
    };
  });

  console.log('\n最终状态：', JSON.stringify(state, null, 2));
  console.log(`到达结算页：${reachedResult ? '是' : '否'}`);
  console.log(`渲染错误：${errors.length ? `\n${errors.join('\n')}` : '无'}`);

  await page.screenshot({ path: `${OUT}/9-final.png`, fullPage: false });
} catch (e) {
  console.error('UI 测试失败：', (e as Error).message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  mock.kill();
  web.kill();
}
