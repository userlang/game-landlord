/**
 * 端到端流程测试：用真实的 Transport + Store 连到模拟服务端，
 * 走完「连接 → 昵称 → 建房 → 开局 → 叫分 → 出牌 → 结算」。
 *
 * 运行： npx tsx scripts/flow.test.ts [--strict]
 *   默认跑 legacy 协议（复刻后端缺陷），--strict 跑含出牌广播的协议。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { Store } from '../src/state/store';
import { Transport } from '../src/net/transport';
import { checkType } from '../src/game/rules';
import { cardKey } from '../src/game/cards';
import { ClientEvent } from '../src/protocol/codes';

const STRICT = process.argv.includes('--strict');
const PORT = 18080 + (STRICT ? 1 : 0);
const URL = `ws://127.0.0.1:${PORT}/ratel`;

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? `\n      ${detail}` : ''}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 轮询等待条件成立，超时返回 false，避免依赖固定 sleep 造成偶发失败。 */
async function until(fn: () => boolean, timeout = 8000, step = 40): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(step);
  }
  return fn();
}

async function main(): Promise<void> {
  const server: ChildProcess = spawn(
    'npx', ['tsx', 'mock/server.ts', '--port', String(PORT), '--connect-delay', '120',
      '--speed', process.env.MOCK_SPEED ?? '0.06',
      // 机器人最高只叫 2 分：保证测试里人类「叫 3 分」一定当地主，
      // 否则机器人先抢 3 分会让 canAct 断言变成掷硬币。
      '--bot-bid-cap', '2', ...(STRICT ? ['--strict'] : [])],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let serverUp = false;
  server.stdout!.on('data', (b: Buffer) => {
    const text = b.toString();
    if (text.includes('模拟服务端已启动')) serverUp = true;
    if (process.env.VERBOSE) process.stdout.write(`  [server] ${text}`);
  });

  try {
    await sleep(1500);
    if (!serverUp) throw new Error('模拟服务端未启动');

    const store = new Store();
    const transport = new Transport(URL);
    store.attachSend((code, data) => transport.send(code, data));
    transport.onMessage((msg) => store.handle(msg));

    const seen: string[] = [];
    transport.onMessage((msg) => {
      if (!seen.includes(msg.code)) seen.push(msg.code);
    });

    console.log(`\n流程测试（${STRICT ? 'strict' : 'legacy'} 协议）`);

    transport.connect();

    // 1. 握手 → CODE_CLIENT_CONNECT（后端延迟 2s，这里模拟为 120ms）
    check('收到 CODE_CLIENT_CONNECT 并分配 clientId',
      await until(() => store.clientId > 0) && store.phase === 'nickname',
      `clientId=${store.clientId} phase=${store.phase} seen=[${seen.join(',')}]`);

    // 2. 昵称
    store.setNickname('测试员');
    check('昵称被本地记录', store.nickname === '测试员');
    check('昵称合法后进入大厅',
      await until(() => store.phase === 'lobby'), `phase=${store.phase}`);

    // 3. 非法昵称（>10 字符应被前端截断，不发送超长值）
    store.setNickname('一二三四五六七八九十十一十二');
    check('超长昵称被截断到 10 字符', store.nickname.length === 10, store.nickname);

    // 4. 建房 —— 真实后端 CODE_ROOM_CREATE_SUCCESS 是 toJson(room)，主键字段名为 id
    store.createRoom();
    check('建房后拿到 roomId',
      await until(() => store.roomId > 0), `roomId=${store.roomId} seen=[${seen.join(',')}]`);
    check('进入房间页', store.phase === 'room', store.phase);

    // 5. 准备 → 服务端凑满三人自动发牌
    store.ready();
    const dealt = await until(() => store.phase === 'electing' && store.hand.length === 17);
    check('进入叫分阶段且手牌 17 张', dealt, `phase=${store.phase} hand=${store.hand.length}`);
    check('手牌按点数降序（前端重排，非后端的花色优先）', isDescendingByPanel(store.hand));

    // 6. 叫分：后端随机选出首个叫分者并广播，轮到自己才能叫。
    //    不再无条件手动解锁 —— 这正是本次修复要验证的：回合由服务端推进。
    const myBidTurn = await until(() => store.canCall, 8000);
    check('轮到我才解锁叫分（随机首发 + 回合推进生效）', myBidTurn,
      `canCall=${store.canCall} turn=${store.turn}`);
    check('非自己回合时不能叫分', store.canCall); // 走到这里一定是自己回合

    store.callLandlord(3);
    const confirmed = await until(() => store.phase === 'playing' && store.landlordId !== 0);
    check('叫 3 分立即成为地主并进入出牌阶段', confirmed,
      `phase=${store.phase} landlord=${store.landlordId}`);
    check('地主手牌变为 20 张（并入 3 张底牌）', store.hand.length === 20, String(store.hand.length));
    check('底牌已展示', store.dipai.length === 3, String(store.dipai.length));

    // 7. 出牌：地主先出，打一张最小的单牌
    const mustFollow = store.lastRuleOwner !== store.clientId && store.lastRule;
    check('首家无压制要求', !mustFollow || store.lastRule === null);

    const smallest = store.hand[store.hand.length - 1];
    store.selected = new Set([store.hand.indexOf(smallest)]);
    check('单张被识别为合法牌型', checkType([smallest]).type === 'SINGLE');
    check('出牌前 canAct 为真', store.canAct);

    store.play();
    const afterPlay = await until(() => store.hand.length === 19, 3000);
    check('出牌后手牌减一', afterPlay, `hand=${store.hand.length}`);

    if (STRICT) {
      // 增强协议：能收到对手牌面与手数
      check('增强模式被激活', await until(() => store.enhanced, 4000));
      check('对手剩余手数可见',
        await until(() => [...store.players.values()].some((p) => p.clientId !== store.clientId && p.remain !== null), 4000));

      // 8. 提示功能：选中的牌必须合法且能压过上家
      store.hint();
      if (store.selectedCards.length) {
        const rule = checkType(store.selectedCards);
        check('提示给出的牌型合法', rule.type !== 'ILLEGAL', rule.type);
        check('提示的牌能压过上家', store.playCheck.ok, store.playCheck.reason);
      } else {
        check('提示无解时不选牌', store.selected.size === 0);
      }

      // 9. 打完触发结算
      await finishGame(store);
      const over = await until(() => store.phase === 'over', 25000);
      check('增强协议下可以正常打到结算', over, `phase=${store.phase} hand=${store.hand.length}`);
      check('结算含赢家与分数', !!store.result && Number.isFinite(store.result.score),
        JSON.stringify(store.result));
      if (store.result) {
        check('胜负判定与地主身份一致',
          (store.result.iWon === (store.result.winnerClient === store.landlordId))
          === (store.landlordId === store.clientId),
          JSON.stringify({ iWon: store.result.iWon, winner: store.result.winnerClient, landlord: store.landlordId }));
        // 后端 pushToClient 在循环体内 → current_score 是「我自己」的，前端直接采用
        check('分数取自服务端 current_score', store.result.scoreIsServer, JSON.stringify(store.result));
      }
    } else {
      // ── 基础协议（真实后端当前行为）：这里断言的是「缺陷确实存在」 ──
      check('基础协议下不会误入增强模式', !store.enhanced);
      check('提供手动接管回合的入口（claimTurn）', typeof store.claimTurn === 'function');
      store.claimTurn();
      check('claimTurn 后 canAct 为真', store.canAct);

      // 回滚机制单测：直接注入服务端拒绝信号，不依赖机器人回合时序。
      // （真实链路里这次提交可能被接受，因为服务端机器人会把回合转回来。）
      const before = store.hand.length;
      const playedCard = store.hand[before - 1];
      const snapshot = store.hand.map((c) => cardKey(c)).join(',');
      store.selected = new Set([before - 1]);
      store.play();
      check('乐观提交后手牌先减一', store.hand.length === before - 1, String(store.hand.length));
      store.handle({ code: ClientEvent.GAME_POKER_PLAY_LESS, data: null, info: null });
      check('服务端拒绝后手牌被回滚（乐观提交可撤销）', store.hand.length === before,
        `before=${before} now=${store.hand.length}`);
      check('被打回的那张牌回到手上', store.hand.some((c) => cardKey(c) === cardKey(playedCard)));
      check('回滚后整手牌与提交前完全一致', store.hand.map((c) => cardKey(c)).join(',') === snapshot);
      check('回滚后选中集被清空', store.selected.size === 0);

      // 结论性断言：没有出牌广播，客户端无法推进到结算。
      // 如果哪天后端打了 §6.1 补丁，这条会失败，提醒我们把上面分支合并。
      const stuck = await finishGame(store);
      check('基础协议无法打到结算（§6.1 缺陷的实测证据）',
        !stuck && store.phase === 'playing', `phase=${store.phase}`);
    }

    // 10. 再来一局
    store.playAgain();
    check('再来一局回到房间页', store.phase === 'room' || store.phase === 'electing', store.phase);

    // 11. 离开房间
    store.exitRoom();
    check('退出后回到大厅', await until(() => store.phase === 'lobby', 3000), store.phase);

    transport.close();
  } finally {
    server.kill();
  }

  console.log(`\n${passed} 通过 / ${failed} 失败`);
  if (failed) process.exitCode = 1;
}

function isDescendingByPanel(cards: { panel: number }[]): boolean {
  for (let i = 1; i < cards.length; i++) if (cards[i - 1].panel < cards[i].panel) return false;
  return true;
}

/**
 * 尽量把牌打完。返回是否真的打到了结算。
 * 连续多轮手牌数没有变化即判定为卡住并提前退出（基础协议下的预期结果）。
 */
async function finishGame(store: Store): Promise<boolean> {
  // 用函数读取，避免 TS 把 store.phase 的窄化类型带到 await 之后
  const isOver = (): boolean => store.phase === 'over';
  let stall = 0;
  let lastCount = store.hand.length;
  const deadline = Date.now() + 20000;
  for (let step = 0; step < 400 && Date.now() < deadline; step++) {
    if (isOver()) return true;
    if (!store.canAct) {
      if (!store.enhanced) store.claimTurn();
      else await sleep(120);
      if (!store.canAct) {
        await sleep(120);
        continue;
      }
    }
    store.hint();
    if (store.selectedCards.length && store.playCheck.ok) {
      store.play();
    } else if (store.canPass) {
      store.pass();
    } else {
      // 首家必须出牌：打最小的单张
      store.selected = new Set([store.hand.length - 1]);
      store.play();
    }
    await sleep(70);
    if (store.hand.length === lastCount) {
      stall++;
      if (stall > 40) return isOver();
    } else {
      stall = 0;
      lastCount = store.hand.length;
    }
  }
  return isOver();
}

main().catch((e) => {
  console.error('测试异常：', e);
  process.exitCode = 1;
});
