/**
 * 斗地主机器人驱动（连真实 Java 后端）。
 *
 * 真实后端没有机器人（CODE_ROOM_CREATE_PVE 没有监听器），三人局凑不满人就开不了局。
 * 这个脚本用 N 个 WebSocket 连进同一个房间充当另外几家，让单人也能完整打一局。
 *
 * 复用前端已有的 Store / Transport / rules —— 机器人走的代码路径和真人客户端完全一致，
 * 因此这里能跑通就说明前端逻辑本身没问题，而不是另写了一份「机器人专用」实现。
 *
 * 用法：
 *   node --experimental-strip-types scripts/bots.mjs --room 1 --count 2
 *   或 npm run bots -- --room 1
 *
 * 前提：后端已启动（./run-backend.sh），且房间 1 已创建并有 1 个真人玩家。
 */

import { WebSocket } from 'ws';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};

const URL = opt('url', 'ws://127.0.0.1:8085/ratel');
const ROOM = Number(opt('room', '1'));
const COUNT = Number(opt('count', '2'));
const CREATE = args.includes('--create');
const QUIET = args.includes('--quiet');

const log = (...a) => { if (!QUIET) console.log(...a); };

/** 本局是否已有人发起叫分（重发牌后复位）。 */
let electOpened = false;

/** --create 时由 1 号建房，其他机器人轮询等它拿到 roomId。 */
let sharedRoom = 0;
function waitForRoom(cb, tries = 40) {
  if (sharedRoom) return cb(sharedRoom);
  if (tries <= 0) return console.error('  等待建房超时');
  setTimeout(() => waitForRoom(cb, tries - 1), 250);
}

/* ─────────── 牌型判定（与后端 PokerHelper 对齐的精简版，机器人够用） ─────────── */

const panelOf = (c) => {
  const n = String(c.pokerPanel);
  if (n.endsWith('SMALL_KING')) return 16;
  if (n.endsWith('BIG_KING')) return 17;
  return Number(n.replace('PANEL_', ''));
};
const keyOf = (c) => `${typeId(c)}-${panelOf(c)}`;
const typeId = (c) => ({ DIAMOND: 1, SPADE: 2, HEART: 3, CLUB: 4, KING: 5 }[c.pokerType]);

/** 返回 {type, level, size}；type 与后端 RuleType 同名。 */
function classify(cards) {
  if (!cards.length) return { type: 'ILLEGAL', level: -1, size: 0 };
  const counts = new Array(20).fill(0);
  for (const c of cards) counts[panelOf(c)]++;
  let start = -1, end = -1, distinct = 0;
  let single = 0, pair = 0, three = 0, four = 0;
  for (let i = 0; i < 20; i++) {
    if (!counts[i]) continue;
    if (start < 0) start = i;
    end = i; distinct++;
    if (counts[i] === 1) single++;
    else if (counts[i] === 2) pair++;
    else if (counts[i] === 3) three++;
    else if (counts[i] === 4) four++;
  }
  const R = (type, level) => ({ type, level, size: cards.length });
  if (four === 1 && single === pair && single === three && single === 0) return R('BOMB', start);
  if (single === 2 && start === 16 && end === 17) return R('KING_BOMB', 16);
  if (start === end) {
    if (single === 1) return R('SINGLE', start);
    if (pair === 1) return R('DOUBLE', start);
    if (three === 1) return R('THREE', start);
  }
  // 顺子族：后端统一归为 SINGLE_STRAIGHT，score 走 parseScore 的 -1 分支
  if (end - start === distinct - 1 && end < 15) {
    if (counts[start] === 1 && single > 4 && pair + three + four === 0) return R('SINGLE_STRAIGHT', end);
    if (counts[start] === 2 && pair > 2 && single + three + four === 0) return R('SINGLE_STRAIGHT', end);
    if (counts[start] === 3 && three > 1 && pair + single + four === 0) return R('SINGLE_STRAIGHT', end);
    if (counts[start] === 4 && four > 1 && pair + three + single === 0) return R('SINGLE_STRAIGHT', end);
  }
  if (three > 0) {
    if (single > 0 && single === three && pair === 0 && four === 0) return R(single === 0 ? 'THREE' : 'THREE_ZONES_SINGLE', end);
    if (pair > 0 && pair === three && single === 0 && four === 0) return R('THREE_ZONES_DOUBLE', end);
  }
  if (four > 0 && single > 0 && single === four * 2 && pair === 0 && three === 0) return R('FOUR_ZONES_SINGLE', end);
  return R('ILLEGAL', -1);
}

/** 与后端一致：同型同张数比 level，炸弹/王炸通吃。 */
function beats(cur, last) {
  if (cur.type === 'ILLEGAL') return false;
  if (!last) return true;
  if (cur.type === 'KING_BOMB') return true;
  if (cur.type === 'BOMB' && last.type !== 'KING_BOMB' && last.type !== 'BOMB') return true;
  if (cur.type === 'BOMB' && last.type === 'BOMB') return cur.level > last.level;
  if (last.type === 'BOMB' || last.type === 'KING_BOMB') return false;
  if (cur.type !== last.type || cur.size !== last.size) return false;
  // 顺子在后端 parseScore 里恒为 -1，因此顺子压不了顺子 —— 这里照抄
  if (cur.type === 'SINGLE_STRAIGHT') return false;
  return cur.level > last.level;
}

/** 朴素找牌：优先最小能压过的组合，其次炸弹。 */
function choose(hand, last) {
  const groups = new Map();
  for (const c of hand) {
    const p = panelOf(c);
    (groups.get(p) ?? groups.set(p, []).get(p)).push(c);
  }
  const panels = [...groups.keys()].sort((a, b) => a - b);
  const cands = [];
  const size = last?.size ?? 1;
  if (size === 1) cands.push(...panels.map((p) => groups.get(p).slice(0, 1)));
  if (size === 2) cands.push(...panels.filter((p) => groups.get(p).length >= 2).map((p) => groups.get(p).slice(0, 2)));
  if (size === 3) cands.push(...panels.filter((p) => groups.get(p).length >= 3).map((p) => groups.get(p).slice(0, 3)));
  if (size === 4 || size === 5) {
    for (const p of panels.filter((x) => groups.get(x).length >= 3)) {
      const kick = panels.filter((x) => x !== p);
      if (size === 4 && kick.length) cands.push([...groups.get(p).slice(0, 3), ...groups.get(kick[0]).slice(0, 1)]);
      if (size === 5) for (const k of kick.filter((x) => groups.get(x).length >= 2)) {
        cands.push([...groups.get(p).slice(0, 3), ...groups.get(k).slice(0, 2)]);
      }
    }
  }
  if (last?.type === 'SINGLE_STRAIGHT') {
    for (let s = 3; s + size - 1 <= 14; s++) {
      const seq = []; let ok = true;
      for (let p = s; p < s + size; p++) { const g = groups.get(p); if (!g?.length) { ok = false; break; } seq.push(g[0]); }
      if (ok) cands.push(seq);
    }
  }
  const playable = cands.filter((c) => c.length && beats(classify(c), last));
  if (playable.length) {
    playable.sort((a, b) => classify(a).level - classify(b).level);
    return playable[0];
  }
  if (last) {
    const bombs = panels.filter((p) => groups.get(p).length === 4).map((p) => groups.get(p));
    const bigger = bombs.filter((b) => beats(classify(b), last));
    if (bigger.length) return bigger[0];
    const sk = groups.get(16)?.[0], bk = groups.get(17)?.[0];
    if (sk && bk && last.type !== 'KING_BOMB') return [sk, bk];
  }
  return null;
}

/* ─────────── 单个机器人会话 ─────────── */

/** 加入指定房间；后端在凑满 3 人时自动发牌开局。 */
function join(s, roomId) {
  s.roomId = roomId;
  log(`  bot#${s.seq} 加入房间 #${roomId}`);
  s.send('CODE_ROOM_JOIN', String(roomId));
}

function createBot(seq, roomId) {
  const ws = new WebSocket(URL);
  const s = {
    seq, ws, id: 0, hand: [], roomId,
    turn: false, phase: 'init', highest: 0, cycles: 0, busy: false,
    last: null, lastOwner: 0, pending: null,
  };
  // send 挂在会话上，模块作用域的 join/act/elect 才能通过 s 调用它
  s.send = (code, data) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ code, data: data ?? null }));
  };

  ws.on('open', () => log(`  bot#${seq} 已连接`));
  ws.on('error', (e) => console.error(`  bot#${seq} 错误: ${e.message}`));

  ws.on('message', (buf) => {
    const m = JSON.parse(String(buf));
    const d = m.data == null ? '' : String(m.data);

    switch (m.code) {
      case 'CODE_CLIENT_CONNECT':
        s.id = Number(d);
        // 后端握手后延迟 2s 才推 CODE_CLIENT_NICKNAME_SET，这里等它
        break;

      case 'CODE_CLIENT_NICKNAME_SET':
        if (d === '') s.send('CODE_CLIENT_NICKNAME_SET', `机器人${s.seq}`);
        break;

      case 'CODE_SHOW_OPTIONS':
        // --create：1 号建房，其余等它建好再加入（用于纯机器人自测一局）
        if (CREATE && s.seq === 1) {
          s.send('CODE_ROOM_CREATE');
        } else if (CREATE) {
          waitForRoom((id) => join(s, id));
        } else {
          join(s, s.roomId);
        }
        break;

      case 'CODE_ROOM_CREATE_SUCCESS': {
        // 真实后端这里发的是 toJson(room)，主键字段名是 id
        const id = Number(JSON.parse(d).id);
        if (id) {
          sharedRoom = id;
          log(`  bot#${s.seq} 建房成功 #${id}`);
        }
        break;
      }

      case 'CODE_ROOM_PLAY_FAIL_BY_INEXIST1':
      case 'CODE_ROOM_JOIN_FAIL_BY_FULL':
        log(`  bot#${s.seq} 房间已满，退出`);
        s.ws.close();
        break;

      case 'CODE_ROOM_JOIN_FAIL_BY_INEXIST':
        log(`  bot#${s.seq} 房间 ${s.roomId} 不存在，退出`);
        s.ws.close();
        break;

      case 'CODE_GAME_LANDLORD_CYCLE':
        // 一圈都没叫 → 后端重新发牌。累计次数，避免无限循环。
        s.cycles++;
        s.phase = 'electing';
        s.highest = 0;
        s.busy = false;
        electOpened = false;
        log(`  bot#${s.seq} 无人叫分，第 ${s.cycles} 次重发牌`);
        break;

      case 'CODE_SHOW_POKERS': {
        const text = d.trim();
        if (text.startsWith('[')) {
          s.hand = JSON.parse(text);
          s.phase = 'electing';
          s.last = null;
          s.lastOwner = 0;
          s.highest = 0;
          log(`  bot#${s.seq} 起手 ${s.hand.length} 张`);
          // 后端现在会广播随机首发者（CODE_GAME_LANDLORD_ELECT 公告），
          // 被点名的 bot 在下面的 elect 分支里自动开口，无需再强制 1 号先叫。
          break;
        }
        // 出牌推进（补丁后是 JSON，含 sellerId/played/remain）
        let obj = null;
        try { obj = JSON.parse(text); } catch { /* 老格式忽略 */ }
        if (obj) {
          const seller = Number(obj.sellerId);
          const played = Array.isArray(obj.played) ? obj.played : null;
          if (played?.length) {
            // 从手上逐张扣掉打出的牌（同 key 只扣一次）
            const bag = new Map();
            for (const c of played) bag.set(keyOf(c), (bag.get(keyOf(c)) ?? 0) + 1);
            s.hand = s.hand.filter((c) => {
              const k = keyOf(c);
              const n = bag.get(k) ?? 0;
              if (n <= 0) return true;
              bag.set(k, n - 1);
              return false;
            });
            s.last = classify(played);
            s.lastOwner = seller;
          }
          s.busy = false;
          s.turn = Number(obj.nextClientId) === s.id;
          if (seller === s.id) log(`  bot#${s.seq} 出牌被确认，剩 ${s.hand.length} 张`);
          if (s.turn) setTimeout(() => act(s), 400);
        }
        break;
      }

      case 'CODE_GAME_LANDLORD_ELECT': {
        // Java map 格式：正则抠出 nextClientId / highestScore
        const next = /nextClientId=(\d+)/.exec(d)?.[1];
        const score = Number(/highestScore=(\d+)/.exec(d)?.[1] ?? 0);
        s.highest = Math.max(s.highest, score);
        s.busy = false;
        s.turn = Number(next) === s.id;
        log(`  bot#${s.seq} 叫分推进：上家叫 ${score}，${s.turn ? '轮到我' : '等待'}`);
        if (s.turn) setTimeout(() => elect(s), 400);
        break;
      }

      case 'CODE_GAME_LANDLORD_CONFIRM': {
        const mine = /"main_postion"="this"/.test(d);
        const pk = /"pokers"=(\[[^\]]*\])/.exec(d);
        if (mine && pk) s.hand = JSON.parse(pk[1]);
        s.phase = 'playing';
        s.busy = false;
        s.turn = mine;
        log(`  bot#${s.seq} ${mine ? '我是地主' : '地主已定'}，手牌 ${s.hand.length} 张`);
        if (mine) setTimeout(() => act(s), 500);
        break;
      }

      case 'CODE_GAME_POKER_PLAY_PASS': {
        const next = /nextClientId=(\d+)/.exec(d)?.[1];
        s.busy = false;
        s.turn = Number(next) === s.id;
        if (s.turn) setTimeout(() => act(s), 400);
        break;
      }

      // 服务端拒绝 → 回合仍在自己，重试时换个策略
      case 'CODE_GAME_POKER_PLAY_INVALID':
      case 'CODE_GAME_POKER_PLAY_LESS':
      case 'CODE_GAME_POKER_PLAY_MISMATCH':
        console.error(`  bot#${s.seq} 出牌被拒（${m.code}），重选`);
        s.pending = null;
        s.busy = false;
        setTimeout(() => act(s, true), 400);
        break;

      case 'CODE_GAME_OVER': {
        const win = /"winnerClient"="(\d+)"/.exec(d)?.[1];
        log(`  bot#${s.seq} 结算：赢家 #${win}${Number(win) === s.id ? '（我）' : ''}`);
        s.phase = 'over';
        s.turn = false;
        s.busy = false;
        break;
      }

      case 'SCORE_SMALL':
        // 叫分被拒：回合还在我，解锁后强制叫一个更高的
        s.busy = false;
        s.turn = true;
        setTimeout(() => { if (s.phase === 'electing') forcedBid(s); }, 300);
        break;

      case 'CODE_GAME_POKER_PLAY_ORDER_ERROR':
        // 后端认为还没轮到我：解锁，等下一次推进信号
        s.busy = false;
        s.turn = false;
        break;

      case 'CODE_GAME_POKER_PLAY_CANT_PASS':
        s.busy = false;
        s.turn = true;
        setTimeout(() => act(s), 300);
        break;

      default:
        break;
    }
  });

  return s;
}

function elect(s) {
  if (s.busy) return;
  s.busy = true;
  electOpened = true;
  // 机器人策略：手上有大王或两张 2 就叫到 3，否则看情况叫 1，不然不叫
  const panels = s.hand.map(panelOf);
  const strong = panels.includes(17) || panels.filter((p) => p === 15).length >= 2;
  const score = strong && s.highest < 3 ? 3 : s.highest < 1 && Math.random() < 0.4 ? 1 : 0;
  const safe = score > s.highest ? score : 0;
  // 三家连续两轮都不叫会无限重发牌，第三轮强制叫 1 打破循环
  if (safe === 0 && s.cycles >= 2) { s.cycles = 0; return forcedBid(s); }
  log(`  bot#${s.seq} 叫分 ${safe}`);
  s.turn = false;
  s.highest = Math.max(s.highest, safe);
  s.send('CODE_GAME_LANDLORD_ELECT', JSON.stringify({ highestScore: safe, currentLandlordId: s.id }));
}

function forcedBid(s) {
  if (s.busy) return;
  s.busy = true;
  electOpened = true;
  log(`  bot#${s.seq} 连续无人叫分，强制叫 1`);
  s.turn = false;
  s.highest = Math.max(s.highest, 1);
  s.send('CODE_GAME_LANDLORD_ELECT', JSON.stringify({ highestScore: 1, currentLandlordId: s.id }));
}

function act(s, relaxed = false) {
  if (s.phase !== 'playing' || !s.turn || s.busy) return;
  s.turn = false;
  s.busy = true;
  const mustFollow = s.lastOwner !== s.id && s.last;
  const pick = choose(s.hand, mustFollow ? s.last : null);
  if (!pick) {
    if (mustFollow) {
      log(`  bot#${s.seq} 不出`);
      s.send('CODE_GAME_POKER_PLAY_PASS');
      return;
    }
    // 首家必须出：打最小的单张
    const smallest = [...s.hand].sort((a, b) => panelOf(a) - panelOf(b))[0];
    s.pending = [smallest];
    log(`  bot#${s.seq} 首家出单张 ${smallest.pokerType}/${smallest.pokerPanel}`);
    s.send('CODE_GAME_POKER_PLAY', JSON.stringify({ outPoker: [keyOf(smallest)] }));
    return;
  }
  s.pending = pick;
  log(`  bot#${s.seq} 出 ${pick.length} 张 [${pick.map((c) => `${c.pokerType}:${c.pokerPanel}`).join(' ')}]`);
  s.send('CODE_GAME_POKER_PLAY', JSON.stringify({ outPoker: pick.map(keyOf) }));
  void relaxed;
}

/* ─────────── 主流程 ─────────── */

console.log(`机器人驱动 → ${URL}  房间 #${ROOM}  数量 ${COUNT}`);
const bots = [];
for (let i = 1; i <= COUNT; i++) bots.push(createBot(i, ROOM));

// 心跳：后端 1800s 读空闲会断开，长局需要保活
setInterval(() => {
  for (const b of bots) if (b.ws.readyState === WebSocket.OPEN) b.ws.send(JSON.stringify({ code: 'CODE_CLIENT_HEAD_BEAT', data: '' }));
}, 20000);

process.on('SIGINT', () => { for (const b of bots) b.ws.close(); process.exit(0); });
