#!/usr/bin/env tsx
/**
 * 斗地主协议模拟服务端（Node + ws）。
 *
 * 目标：在没有 JRE 的机器上完整跑通前端时序。行为严格对齐
 * src/main/java/lonelylang/com 下的实现，包括 PROTOCOL.md §6 记录的缺陷：
 *   · 出牌结果只推给出牌者本人，且不含打出的牌（§6.1）
 *   · CODE_GAME_READY 群发给发起者自己，且 key/value 带前导空格（§6.2）
 *   · CODE_ROOM_JOIN 走 pushToServer，下行的是 ServerEventCode 名（§6.3）
 *   · 开局不下发「谁来叫分」，也不下发座位归属
 *
 * 刻意「不复刻」的两点 —— 它们曾被误判为缺陷，核对源码后否定（§6.4）：
 *   · CODE_ROOM_CREATE_SUCCESS 正常下发 toJson(room)，创建时 next/pre 为 null 无循环引用
 *   · CODE_GAME_OVER 的 push 在循环体内，每个玩家收到的是自己的 current_score
 *
 * 与真实后端的差异（仅这些是 mock 独有）：
 *   · 真实后端没有机器人（CODE_ROOM_CREATE_PVE 无监听器），这里用 --bots 补位，方便单人测试
 *   · 真实后端创建房间时不会补机器人，这里为了可单人游玩而补位
 *   · --strict 打开 §6.1 的出牌广播补丁，用于验证前端的增强模式渲染
 *   · --legacy-prefix-bug 复刻 §6.0 的 LISTENER_PREFIX 拼错（修复前的后端），
 *     此时所有业务事件都无响应，只有心跳能通
 *
 * 用法： npx tsx mock/server.ts [--strict] [--legacy-prefix-bug]
 *                           [--port 8080] [--bots 2] [--connect-delay 2000]
 */

import { WebSocketServer, type WebSocket } from 'ws';
import { checkType, canBeat, type Rule } from '../src/game/rules';
import { SUIT_IDS, PANEL_NAMES, type Card, type SuitName } from '../src/game/cards';

/* ────────────────────── CLI ────────────────────── */

interface Opts { port: number; bots: number; strict: boolean; connectDelay: number; legacyPrefixBug: boolean; speed: number; botBidCap: number }

function parseArgs(argv: string[]): Opts {
  const o: Opts = { port: 8080, bots: 2, strict: false, connectDelay: 2000, legacyPrefixBug: false, speed: 1, botBidCap: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--strict') o.strict = true;
    else if (a === '--port') o.port = Number(argv[++i]);
    else if (a === '--bots') o.bots = Number(argv[++i]);
    else if (a === '--connect-delay') o.connectDelay = Number(argv[++i]);
    else if (a === '--legacy-prefix-bug') o.legacyPrefixBug = true;
    else if (a === '--speed') o.speed = Number(argv[++i]) || 1;
    else if (a === '--bot-bid-cap') o.botBidCap = Math.max(0, Math.min(3, Number(argv[++i])));
  }
  return o;
}

const OPT = parseArgs(process.argv.slice(2));

/* ────────────────────── 数据模型 ────────────────────── */

interface Client {
  id: number;
  nickname: string;
  ws: WebSocket | null;
  role: 1 | 2;              // 1 玩家 2 机器人
  roomId: number;
  status: string;
  hand: Card[];
  shoutScore: number;
  round: number;
  type: 1 | 2;              // 1 地主 2 农民
  score: number;
  next: number;
  pre: number;
}

interface Room {
  id: number;
  owner: string;
  status: 'WAIT' | 'STARTING';
  type: 'PVP' | 'PVE';
  clientIds: number[];
  landlordId: number;
  dipai: Card[];
  lastRule: Rule | null;
  lastSeller: number;
  currentSeller: number;
  firstSeller: number;
  baseScore: number;
  scoreRate: number;
}

const clients = new Map<number, Client>();
const rooms = new Map<number, Room>();
let clientSeq = 1;
let roomSeq = 1;

/* ────────────────────── Java 风格序列化 ────────────────────── */
// 真实后端有两种拼法，这里分别复刻，避免前端解析器只测到一半。

/** 对应 Map.toString()：{k=v, k2=v2}（key/value 都不加引号） */
function javaMap(obj: Record<string, unknown>): string {
  return `{${Object.entries(obj).map(([k, v]) => `${k}=${fmt(v)}`).join(', ')}}`;
}

/**
 * 对应后端手写引号的写法，逐字段决定加不加引号：
 *   req.put("\"roomId\"", "\"" + id + "\"")   → "roomId"="1"
 *   req.put("\"dipaiPokers\"", json)          → "dipaiPokers"=[{...}]  ← value 不加引号
 * 所以这里接收已拼好的最终文本。
 */
function javaQuoted(entries: Array<[string, string]>): string {
  return `{${entries.map(([k, v]) => `${k}=${v}`).join(', ')}}`;
}

/** 手写引号的加引号 value。 */
const q = (v: string | number): string => `"${v}"`;

function fmt(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Gson 对枚举输出名字。 */
function wireCard(c: Card): { pokerPanel: string; pokerType: string } {
  const panelName = c.panel <= 15 ? `PANEL_${c.panel}` : c.panel === 16 ? 'PANEL_SMALL_KING' : 'PANEL_BIG_KING';
  return { pokerPanel: panelName, pokerType: c.suit };
}

const jsonCards = (cards: Card[]): string => JSON.stringify(cards.map(wireCard));

function send(to: Client | undefined, code: string, data: string | null = null, info: string | null = null): void {
  if (!to?.ws || to.ws.readyState !== 1) return;
  to.ws.send(JSON.stringify({ code, data, info }));
}

/** 后端只给 role==1 的客户端推送。 */
function pushRoom(room: Room, code: string, data: string | null): void {
  for (const id of room.clientIds) {
    const c = clients.get(id);
    if (c?.role === 1) send(c, code, data);
  }
}

/* ────────────────────── 牌 ────────────────────── */

const DECK: Card[] = (() => {
  const out: Card[] = [];
  const suits: SuitName[] = ['DIAMOND', 'SPADE', 'HEART', 'CLUB'];
  for (let panel = 3; panel <= 15; panel++) {
    for (const suit of suits) out.push({ panel, panelName: PANEL_NAMES[panel], suit, suitId: SUIT_IDS[suit] });
  }
  out.push({ panel: 16, panelName: '小王', suit: 'KING', suitId: 5 });
  out.push({ panel: 17, panelName: '大王', suit: 'KING', suitId: 5 });
  return out;
})();

/** 复刻 PokerHelper.sort：先花色 id，再 panel id。 */
const backendSort = (cards: Card[]): Card[] =>
  [...cards].sort((a, b) => a.suitId - b.suitId || a.panel - b.panel);

function deal(): Card[][] {
  const pool = [...DECK];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const dipai = backendSort(pool.slice(0, 3));
  const rest = pool.slice(3);
  const hands: Card[][] = [[], [], []];
  rest.forEach((c, i) => hands[i % 3].push(c));
  return [...hands.map(backendSort), dipai];
}

/** 复刻 PokerHelper.getSelectPokersIndexs：按 "suitId-panel" 匹配并从副本中挖掉。 */
function indexOfSelection(keys: string[], hand: Card[]): number[] | null {
  const copy: (Card | null)[] = [...hand];
  const out: number[] = [];
  for (const key of keys) {
    const at = copy.findIndex((c) => c && `${c.suitId}-${c.panel}` === key);
    if (at < 0) return null;
    out.push(at);
    copy[at] = null;
  }
  return out.sort((a, b) => a - b);
}

/* ────────────────────── 房间 / 座位 ────────────────────── */

function linkRing(ids: number[]): void {
  const n = ids.length;
  for (let i = 0; i < n; i++) {
    const c = clients.get(ids[i])!;
    c.next = ids[(i + 1) % n];
    c.pre = ids[(i - 1 + n) % n];
  }
}

function addBot(room: Room): Client {
  const id = clientSeq++;
  const bot: Client = {
    id, nickname: `机器人${room.clientIds.length}`, ws: null, role: 2,
    roomId: room.id, status: 'READY', hand: [], shoutScore: -1,
    round: 0, type: 2, score: 0, next: 0, pre: 0,
  };
  clients.set(id, bot);
  room.clientIds.push(id);
  return bot;
}

/* ────────────────────── 游戏流程 ────────────────────── */

function startGame(room: Room): void {
  const [h1, h2, h3, dipai] = deal();
  const seats = room.clientIds.map((id) => clients.get(id)!);
  const hands = [h1, h2, h3];
  seats.forEach((c, i) => {
    c.hand = hands[i] ? hands[i].slice() : [];
    c.type = 2;
    c.status = 'PLAYING';
    c.round = 0;
    c.shoutScore = -1;
  });
  room.dipai = dipai;
  room.status = 'STARTING';
  room.baseScore = 3;
  room.scoreRate = 1;
  room.lastRule = null;
  room.lastSeller = -1;
  room.landlordId = -1;
  const first = seats[Math.floor(Math.random() * seats.length)];
  room.currentSeller = first.id;
  room.firstSeller = first.id;
  for (const c of seats) if (c.role === 1) send(c, 'CODE_SHOW_POKERS', jsonCards(c.hand));
  // 开局全员昵称公告（与真实后端 CODE_ROOM_MEMBERS 一致）
  const members = JSON.stringify(seats.map((c) => ({ clientId: c.id, nickname: c.nickname })));
  for (const c of seats) if (c.role === 1) send(c, 'CODE_ROOM_MEMBERS', members);
  // 广播随机首发者（无 highestScore 字段 = 开局公告），与真实后端一致
  pushRoom(room, 'CODE_GAME_LANDLORD_ELECT', javaMap({
    roomId: room.id, nextClientId: first.id, nextClientNickname: first.nickname,
  }));
  log(`房间 #${room.id} 发牌完成，随机首发叫分者 #${first.id}`);
  if (first.role === 2) later(900, () => botElect(room, first));
}

/** 机器人/重发牌的延迟统一按 --speed 缩放，测试里可以加速。 */
function later(ms: number, fn: () => void): void {
  setTimeout(fn, Math.max(1, Math.round(ms * OPT.speed)));
}

function botElect(room: Room, bot: Client): void {
  const highest = Math.max(...room.clientIds.map((id) => Math.max(0, clients.get(id)!.shoutScore)));
  const willing = bot.id === room.firstSeller ? true : Math.random() < 0.55;
  const score = willing && highest < 3 ? Math.min(3, highest + 1 + Math.floor(Math.random() * 2)) : 0;
  // --bot-bid-cap 让测试可以固定「人类一定叫得到地主」，否则机器人抢 3 分是随机的
  doElect(room, bot, Math.max(0, Math.min(OPT.botBidCap, score)));
}

function doElect(room: Room, actor: Client, highestScore: number): void {
  // 地主已定 → 忽略迟到的叫分。机器人叫分是 setTimeout 排程的，
  // 人类抢 3 分后仍可能有一条已排程的 botElect 在之后触发；不拦住的话
  // 它会走进「一圈没人叫 → 重新发牌」分支，把已经开局的对局打回 electing。
  if (room.landlordId !== -1) return;

  // 1) 叫分必须轮到自己（与真实后端一致）
  if (room.currentSeller !== actor.id) {
    send(actor, 'CODE_GAME_POKER_PLAY_ORDER_ERROR');
    return;
  }
  if (highestScore < 0 || highestScore > 3) return;

  // 2) 非 0 叫分必须高于全场当前最高，而不是只跟上家比
  let currentMax = 0;
  for (const c of room.clientIds.map((id) => clients.get(id)!)) {
    if (c.id !== actor.id && c.shoutScore > currentMax) currentMax = c.shoutScore;
  }
  if (highestScore !== 0 && highestScore <= currentMax) {
    send(actor, 'SCORE_SMALL');
    return;
  }
  actor.shoutScore = highestScore;

  if (highestScore === 3) {
    room.baseScore = 3;
    confirmLandlord(room, actor);
    return;
  }
  const next = clients.get(actor.next)!;
  // 3) 下家是发起家 = 一圈叫完，定「全场最高分者」为地主（不是最后叫的人）
  if (next.id === room.firstSeller) {
    let winner: Client | null = null;
    let best = 0;
    for (const c of room.clientIds.map((id) => clients.get(id)!)) {
      if (c.shoutScore > best) { best = c.shoutScore; winner = c; }
    }
    if (!winner) {
      pushRoom(room, 'CODE_GAME_LANDLORD_CYCLE', null);
      log(`房间 #${room.id} 无人叫分，重新发牌`);
      for (const c of room.clientIds.map((id) => clients.get(id)!)) c.shoutScore = -1;
      later(700, () => startGame(room));
      return;
    }
    room.baseScore = best;
    confirmLandlord(room, winner);
    return;
  }
  room.currentSeller = next.id;
  const payload = highestScore !== 0
    ? javaMap({
        roomId: room.id, roomOwner: room.owner, roomClientCount: room.clientIds.length,
        preClientNickname: actor.nickname, preClientId: actor.id,
        nextClientNickname: next.nickname, nextClientId: next.id,
        highestScore, currentLandlordId: room.landlordId,
      })
    : javaMap({
        roomId: room.id, roomOwner: room.owner, roomClientCount: room.clientIds.length,
        preClientNickname: actor.nickname,
        nextClientNickname: next.nickname, nextClientId: next.id,
        highestScore,
      });
  pushRoom(room, 'CODE_GAME_LANDLORD_ELECT', payload);
  log(`${actor.nickname} ${highestScore ? `叫 ${highestScore} 分` : '不叫'} → 下家 #${next.id}`);
  if (next.role === 2) later(900, () => botElect(room, next));
}

function confirmLandlord(room: Room, actor: Client): void {
  actor.hand = backendSort([...actor.hand, ...room.dipai]);
  room.landlordId = actor.id;
  room.lastSeller = actor.id;
  room.currentSeller = actor.id;
  actor.type = 1;
  for (const c of room.clientIds.map((id) => clients.get(id)!)) {
    c.round = 0;
    c.shoutScore = -1;
    if (c.role !== 1) continue;
    // 逐字段对齐后端：roomId/main_postion 的 value 带引号，
    // dipaiPokers/pokers 的 value 是裸 JSON（后端 put 时没包 "\"\""）
    const entries: Array<[string, string]> = [
      ['"roomId"', q(room.id)],
      ['"dipaiPokers"', jsonCards(room.dipai)],
    ];
    if (c.id === actor.id) {
      entries.push(['"pokers"', jsonCards(actor.hand)], ['"main_postion"', q('this')]);
    } else if (c.pre === actor.id) entries.push(['"main_postion"', q('left')]);
    else if (c.next === actor.id) entries.push(['"main_postion"', q('right')]);
    send(c, 'CODE_GAME_LANDLORD_CONFIRM', javaQuoted(entries));
  }
  log(`${actor.nickname} 成为地主（底分 ${room.baseScore}）`);
  // 地主先出牌。真实后端没有机器人，这一步由人类客户端自己发起；
  // 这里地主可能是机器人，必须显式排程，否则回合永远不动。
  if (actor.role === 2) later(700, () => botPlay(room, actor));
}

function advance(room: Room, fromId: number): Client {
  const next = clients.get(clients.get(fromId)!.next)!;
  room.currentSeller = next.id;
  return next;
}

function broadcastPlay(room: Room, actor: Client, played: Card[], next: Client): void {
  const plain = javaQuoted([['"nextClientId"', q(next.id)], ['"nextNickName"', q(next.nickname)]]);
  // 后端原始循环把 pushToClient(client…) 写在了 for(client1) 里 → 只发给出牌者本人
  send(actor, 'CODE_SHOW_POKERS', plain);
  if (!OPT.strict) return;
  const enhanced = javaMap({
    sellerId: actor.id,
    sellerNickname: actor.nickname,
    nextClientId: next.id,
    nextNickName: next.nickname,
    remain: actor.hand.length,
    played: JSON.parse(jsonCards(played)),
  });
  for (const c of room.clientIds.map((id) => clients.get(id)!)) {
    if (c.role === 1) send(c, 'CODE_SHOW_POKERS', enhanced);
  }
}

function doPlay(room: Room, actor: Client, keys: string[]): void {
  if (room.currentSeller !== actor.id) {
    send(actor, 'CODE_GAME_POKER_PLAY_ORDER_ERROR');
    return;
  }
  const idx = indexOfSelection(keys, actor.hand);
  if (!idx || !idx.length) {
    send(actor, 'CODE_GAME_POKER_PLAY_INVALID');
    return;
  }
  const played = idx.map((i) => actor.hand[i]);
  const rule = checkType(played);
  if (rule.type === 'ILLEGAL') {
    send(actor, 'CODE_GAME_POKER_PLAY_INVALID');
    return;
  }
  if (room.lastSeller !== actor.id && room.lastRule) {
    const verdict = canBeat(rule, room.lastRule);
    if (!verdict.ok) {
      if (rule.type !== 'BOMB' && rule.type !== 'KING_BOMB'
        && (rule.type !== room.lastRule.type || rule.size !== room.lastRule.size)) {
        send(actor, 'CODE_GAME_POKER_PLAY_MISMATCH', javaMap({
          playType: rule.type, playCount: rule.size,
          preType: room.lastRule.type, preCount: room.lastRule.size,
        }));
      } else {
        send(actor, 'CODE_GAME_POKER_PLAY_LESS');
      }
      return;
    }
  }
  actor.round += 1;
  if (rule.type === 'BOMB' || rule.type === 'KING_BOMB') room.scoreRate *= 2;
  const next = advance(room, actor.id);
  room.lastSeller = actor.id;
  room.lastRule = rule;
  actor.hand = actor.hand.filter((_, i) => !idx.includes(i));
  broadcastPlay(room, actor, played, next);
  log(`${actor.nickname} 出牌 ${keys.join(' ')} → 下家 #${next.id}`);
  if (actor.hand.length === 0) {
    gameOver(room, actor);
    return;
  }
  if (next.role === 2) later(1100, () => botPlay(room, next));
}

function botPlay(room: Room, bot: Client): void {
  const mustFollow = room.lastSeller !== bot.id && room.lastRule !== null;
  const target = mustFollow ? room.lastRule : null;
  const pick = choosePlay(bot.hand, target);
  if (!pick) {
    doPass(room, bot);
    return;
  }
  doPlay(room, bot, pick.map((c) => `${c.suitId}-${c.panel}`));
}

/** 朴素机器人：找最小能压过的组合，压不过就不出。 */
function choosePlay(hand: Card[], last: Rule | null): Card[] | null {
  const groups = new Map<number, Card[]>();
  for (const c of hand) {
    const arr = groups.get(c.panel) ?? [];
    arr.push(c);
    groups.set(c.panel, arr);
  }
  const panels = [...groups.keys()].sort((a, b) => a - b);

  const bombs = panels.filter((p) => groups.get(p)!.length === 4).map((p) => groups.get(p)!);
  const kingBomb = [groups.get(16)?.[0], groups.get(17)?.[0]].filter(Boolean) as Card[];
  const hasKingBomb = kingBomb.length === 2;

  if (!last) return [hand[hand.length - 1]];

  const candidates: Card[][] = [];
  if (last.size === 1) candidates.push(...panels.map((p) => groups.get(p)!.slice(0, 1)));
  if (last.size === 2) candidates.push(...panels.filter((p) => groups.get(p)!.length >= 2).map((p) => groups.get(p)!.slice(0, 2)));
  if (last.size === 3) candidates.push(...panels.filter((p) => groups.get(p)!.length >= 3).map((p) => groups.get(p)!.slice(0, 3)));
  if (last.size === 4 || last.size === 5) {
    for (const p of panels.filter((x) => groups.get(x)!.length >= 3)) {
      const kick = panels.filter((x) => x !== p);
      if (last.size === 4 && kick.length) candidates.push([...groups.get(p)!.slice(0, 3), ...groups.get(kick[0])!.slice(0, 1)]);
      if (last.size === 5) {
        for (const k of kick.filter((x) => groups.get(x)!.length >= 2)) {
          candidates.push([...groups.get(p)!.slice(0, 3), ...groups.get(k)!.slice(0, 2)]);
        }
      }
    }
  }
  if (last.type === 'SINGLE_STRAIGHT') {
    for (let start = 3; start + last.size - 1 <= 14; start++) {
      const seq: Card[] = [];
      let ok = true;
      for (let p = start; p < start + last.size; p++) {
        const c = groups.get(p);
        if (!c?.length) { ok = false; break; }
        seq.push(c[0]);
      }
      if (ok) candidates.push(seq);
    }
  }

  const playable = candidates.filter((c) => canBeat(checkType(c), last).ok);
  if (playable.length) {
    playable.sort((a, b) => checkType(a).level - checkType(b).level);
    return playable[0];
  }
  if (last.type !== 'KING_BOMB') {
    const biggerBomb = bombs.filter((b) => canBeat(checkType(b), last).ok);
    if (biggerBomb.length) return biggerBomb[0];
    if (hasKingBomb && last.type !== 'BOMB') return kingBomb;
  }
  return null;
}

function doPass(room: Room, actor: Client): void {
  if (room.currentSeller !== actor.id) {
    send(actor, 'CODE_GAME_POKER_PLAY_ORDER_ERROR');
    return;
  }
  if (room.currentSeller === room.lastSeller) {
    send(actor, 'CODE_GAME_POKER_PLAY_CANT_PASS');
    return;
  }
  const next = advance(room, actor.id);
  const payload = javaMap({
    clientId: actor.id, clientNickname: actor.nickname,
    nextClientId: next.id, nextClientNickname: next.nickname,
  });
  for (const c of room.clientIds.map((id) => clients.get(id)!)) {
    if (c.role === 1) send(c, 'CODE_GAME_POKER_PLAY_PASS', payload);
    else if (OPT.strict) void c;
  }
  log(`${actor.nickname} 不出 → 下家 #${next.id}`);
  if (next.role === 2) later(900, () => botPlay(room, next));
}

function gameOver(room: Room, winner: Client): void {
  const landlordWon = winner.type === 1;
  const spring = room.clientIds
    .map((id) => clients.get(id)!)
    .filter((c) => c.type !== winner.type)
    .every((c) => c.round === 0);
  if (spring) room.scoreRate *= 2;

  // 真实后端：pushToClient 在循环体内，每个玩家收到的 current_score 是「自己」的（§6.4）
  room.status = 'WAIT';
  for (const c of room.clientIds.map((id) => clients.get(id)!)) {
    const landlordScore = room.baseScore * 2;
    const peasantScore = room.baseScore;
    c.score = c.type === 1
      ? (landlordWon ? landlordScore : -landlordScore)
      : (landlordWon ? -peasantScore : peasantScore);
    c.status = 'NO_READY';
    if (c.role !== 1) continue;
    const shared = javaQuoted([
      ['"winnerClient"', q(winner.id)],
      ['"current_score"', q(c.score)],
      ['"current_nickname"', q(c.nickname)],
    ]);
    send(c, 'CODE_GAME_OVER', shared);
  }
  log(`房间 #${room.id} 结束，赢家 ${winner.nickname}${spring ? '（春天 ×2）' : ''}`);
}

/* ────────────────────── 事件分发 ────────────────────── */

function roomOf(c: Client): Room | undefined {
  return c.roomId ? rooms.get(c.roomId) : undefined;
}

function handle(ws: WebSocket, code: string, data: string): void {
  const c = [...clients.values()].find((x) => x.ws === ws);
  if (!c) return;

  // §6.0：修复前的后端 LISTENER_PREFIX 包名拼错，Class.forName 找不到任何监听器，
  // get() 返回 null → null.call() NPE。表现就是「心跳能通、业务事件全无响应」。
  if (OPT.legacyPrefixBug && code !== 'CODE_CLIENT_HEAD_BEAT') {
    log(`[legacy-prefix-bug] 丢弃 ${code}（等价于 ClassNotFoundException → NPE）`);
    return;
  }

  switch (code) {
    case 'CODE_CLIENT_HEAD_BEAT':
      return;

    case 'CODE_CLIENT_NICKNAME_SET': {
      const name = String(data ?? '').trim();
      if (!name || name.length > 10) {
        send(c, 'CODE_CLIENT_NICKNAME_SET', javaMap({ message: '昵称无效' }));
        return;
      }
      c.nickname = name;
      send(c, 'CODE_SHOW_OPTIONS', '创建房间或加入房间');
      return;
    }

    case 'CODE_ROOM_CREATE': {
      const room: Room = {
        id: roomSeq++, owner: c.nickname, status: 'WAIT', type: 'PVP',
        clientIds: [c.id], landlordId: -1, dipai: [], lastRule: null,
        lastSeller: c.id, currentSeller: c.id, firstSeller: 0,
        baseScore: 3, scoreRate: 1,
      };
      rooms.set(room.id, room);
      c.roomId = room.id;
      c.status = 'NO_READY';
      for (let i = 0; i < OPT.bots; i++) addBot(room);
      linkRing(room.clientIds);
      // 真实后端这里发的是 JsonUtils.toJson(room)（整棵 Room 对象，字段名是 id 不是 roomId）。
      // 创建时房间里只有创建者、next/pre 均为 null，所以 Gson 不会遇到循环引用（§6.4）。
      // 本模拟服务端为了单人可玩会先补机器人，因此 next/pre 用 id 表达，避免 JSON 环。
      send(c, 'CODE_ROOM_CREATE_SUCCESS', JSON.stringify({
        id: room.id,
        roomOwner: room.owner,
        roomStatus: room.status,
        roomType: room.type,
        landlordId: room.landlordId,
        lastSellClient: room.lastSeller,
        currentSellClient: room.currentSeller,
        firstSellClient: room.firstSeller,
        scoreRate: room.scoreRate,
        baseScore: room.baseScore,
        clientSideList: room.clientIds.map((id) => {
          const p = clients.get(id)!;
          return {
            id: p.id, roomId: p.roomId, nickname: p.nickname, role: p.role,
            status: p.status, round: p.round, shoutScore: p.shoutScore,
            type: p.type, score: p.score,
            next: p.next || null, pre: p.pre || null,
            pokers: p.hand.length ? p.hand.map(wireCard) : null,
          };
        }),
      }));
      log(`房间 #${room.id} 创建（房主 ${c.nickname}，补位机器人 ${OPT.bots} 个）`);
      return;
    }

    case 'CODE_GET_ROOMS': {
      const list = [...rooms.values()].map((r) => ({
        roomId: r.id, roomOwner: r.owner,
        roomClientCount: r.clientIds.length, roomType: r.type,
      }));
      send(c, 'CODE_SHOW_ROOMS', `[${list.map((o) => javaMap(o)).join(', ')}]`);
      return;
    }

    case 'CODE_ROOM_JOIN': {
      const roomId = Number(String(data ?? '').trim());
      const room = rooms.get(roomId);
      if (!room) {
        send(c, 'CODE_ROOM_JOIN_FAIL_BY_INEXIST', `{"roomId":"${roomId}"}`);
        return;
      }
      if (room.clientIds.length >= 3) {
        send(c, 'CODE_ROOM_PLAY_FAIL_BY_INEXIST1', `{"roomId":"${roomId}","roomOwner":"${room.owner}"}`);
        return;
      }
      c.roomId = room.id;
      c.status = 'READY';
      room.clientIds.push(c.id);
      linkRing(room.clientIds);
      // 后端这里误用 pushToServer：下行 code 是 ServerEventCode 名
      for (const id of room.clientIds) {
        const peer = clients.get(id)!;
        if (peer.role === 1) {
          send(peer, 'CODE_ROOM_JOIN', javaMap({
            clientId: c.id, clientNickname: c.nickname,
            roomId: room.id, roomOwner: room.owner,
            roomClientCount: room.clientIds.length,
          }));
        }
      }
      if (room.clientIds.length === 3) startGame(room);
      return;
    }

    case 'CODE_GAME_READY': {
      const room = roomOf(c);
      if (!room || room.status === 'STARTING') return;
      c.status = c.status === 'READY' ? 'NO_READY' : 'READY';
      const humans = room.clientIds.map((id) => clients.get(id)!).filter((x) => x.role === 1);
      const allReady = humans.length > 0 && humans.every((x) => x.status === 'READY')
        && room.clientIds.length === 3;
      // 复刻后端两处行为（§6.2）：
      //   1. 循环变量是 clientSide，推送目标却写成 client → 只有发起者收到 N 份
      //   2. key/value 都带前导空格：req.put("\" allReady\"", "\" true \"")
      const payload = javaQuoted([['" allReady"', q(` ${allReady} `)]]);
      for (let i = 0; i < humans.length; i++) send(c, 'CODE_GAME_READY', payload);
      if (allReady) startGame(room);
      return;
    }

    case 'CODE_GAME_LANDLORD_ELECT': {
      const room = roomOf(c);
      if (!room) return;
      const obj = JSON.parse(String(data ?? '{}')) as { highestScore?: number };
      doElect(room, c, Math.round(Number(obj.highestScore ?? 0)));
      return;
    }

    case 'CODE_GAME_POKER_PLAY': {
      const room = roomOf(c);
      if (!room) return;
      const obj = JSON.parse(String(data ?? '{}')) as { outPoker?: string[] };
      doPlay(room, c, obj.outPoker ?? []);
      return;
    }

    case 'CODE_GAME_POKER_PLAY_PASS': {
      const room = roomOf(c);
      if (!room) return;
      doPass(room, c);
      return;
    }

    case 'CODE_CLIENT_EXIT': {
      const room = roomOf(c);
      if (!room) return;
      const payload = javaMap({
        roomId: room.id, exitClientId: c.id, exitClientNickname: c.nickname,
      });
      for (const id of room.clientIds) {
        const peer = clients.get(id)!;
        if (peer.role === 1) send(peer, 'CODE_CLIENT_EXIT', payload);
      }
      rooms.delete(room.id);
      c.roomId = 0;
      c.status = 'TO_CHOOSE';
      c.hand = [];
      log(`房间 #${room.id} 已删除（后端 CODE_CLIENT_EXIT 会删整个房间）`);
      return;
    }

    default:
      // CODE_ROOM_CREATE_PVE / CODE_GAME_WATCH 等在真实后端没有监听器 → NPE 无响应
      log(`未实现的事件：${code}（真实后端此处会 NPE）`);
      return;
  }
}

/* ────────────────────── 启动 ────────────────────── */

function log(text: string): void {
  console.log(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${text}`);
}

const wss = new WebSocketServer({ port: OPT.port, path: '/ratel' });

wss.on('connection', (ws) => {
  const id = clientSeq++;
  const client: Client = {
    id, nickname: String(id), ws, role: 1, roomId: 0, status: 'TO_CHOOSE',
    hand: [], shoutScore: -1, round: 0, type: 2, score: 0, next: 0, pre: 0,
  };
  clients.set(id, client);
  log(`客户端 #${id} 握手完成`);

  // 复刻 userEventTriggered 里的 Thread.sleep(2000)
  setTimeout(() => {
    send(client, 'CODE_CLIENT_CONNECT', String(id));
    send(client, 'CODE_CLIENT_NICKNAME_SET', null);
  }, OPT.connectDelay);

  ws.on('message', (buf) => {
    let msg: { code?: string; data?: string };
    try {
      msg = JSON.parse(String(buf)) as { code?: string; data?: string };
    } catch {
      return;
    }
    if (!msg.code) return;
    try {
      handle(ws, msg.code, msg.data ?? '');
    } catch (e) {
      log(`处理 ${msg.code} 异常：${(e as Error).message}`);
    }
  });

  ws.on('close', () => {
    const room = roomOf(client);
    if (room) {
      room.clientIds = room.clientIds.filter((x) => x !== id);
      if (room.clientIds.length < 2) rooms.delete(room.id);
      else linkRing(room.clientIds);
    }
    clients.delete(id);
    log(`客户端 #${id} 断开`);
  });
});

console.log(`模拟服务端已启动： ws://127.0.0.1:${OPT.port}/ratel`);
console.log(`模式：${OPT.strict ? 'strict（含 §6.1 出牌广播补丁）' : 'legacy（复刻后端缺陷）'} · 补位机器人 ${OPT.bots}${OPT.legacyPrefixBug ? ' · ⚠ legacy-prefix-bug（业务事件全部无响应）' : ''}`);
