/**
 * 游戏状态机。
 *
 * 后端协议缺三类信息，这里显式建模而不是假装它们存在：
 *
 * 1. 座位归属 —— 服务端从不下发「谁在你左边」。但 CODE_GAME_LANDLORD_CONFIRM 的
 *    main_postion 用了后端自己的约定：landlord == client.pre → "left"，
 *    landlord == client.next → "right"。于是可以从 (clientId → nextClientId) 边
 *    重建出 turn ring，把 pre 映射为 left、next 映射为 right（PROTOCOL.md §5.2）。
 *
 * 2. 首个叫分者 —— 新后端会广播随机选出的首发者（CODE_GAME_LANDLORD_ELECT 公告），
 *    回合由服务端逐家推进、强制校验，轮到自己才能叫。旧后端不广播，
 *    此时才退回「轮到我叫分」手动兜底（见 store.electAnnounced）。
 *
 * 3. 对手打出的牌 —— 未打补丁时只推给出牌者本人且不含牌面（§6.1）。
 *    检测到 played/remain/sellerId 字段即进入 enhanced 模式，否则降级为
 *    「轮到我」手动推进，并在 UI 上说明原因。
 */

import { ClientEvent, PLAY_FAILURES, ServerEvent } from '../protocol/codes';
import { num, parseArray, parseLenient, parseObject, str } from '../protocol/parse';
import type { Wire } from '../net/transport';
import { cardKey, decodeHand, sortHand, type Card } from '../game/cards';
import { now, setTimer as later } from '../net/timers';
import { canBeat, checkType, findHint, RULE_LABELS, type Rule } from '../game/rules';

export type Phase =
  | 'connecting' | 'nickname' | 'lobby' | 'room' | 'electing' | 'playing' | 'over';

export type Seat = 'self' | 'left' | 'right';

export interface PlayerState {
  clientId: number;
  nickname: string;
  isLandlord: boolean;
  remain: number | null;
  lastPlayed: Card[] | null;
  passed: boolean;
}

export interface RoomSummary {
  roomId: number;
  roomOwner: string;
  roomClientCount: number;
  roomType: string;
}

export interface Toast { id: number; text: string; tone: 'info' | 'warn' | 'good' }

export interface Result {
  winnerClient: number;
  winnerName: string;
  iWon: boolean;
  /** 本局得分：优先取后端 current_score，缺失时本地估算。 */
  score: number;
  scoreIsServer: boolean;
  note: string;
}

const emptyPlayer = (clientId = 0): PlayerState => ({
  clientId, nickname: '', isLandlord: false, remain: null, lastPlayed: null, passed: false,
});

/** 空座位共享一个只读快照，避免为 id=0 造出幽灵玩家。 */
const EMPTY_PLAYER: PlayerState = emptyPlayer(0);


/** 取引用型字段的 id：可能是数字，也可能是 {id: 3, ...} 这样的嵌套对象。 */
function refId(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'object') return num((v as Record<string, unknown>).id, 0);
  return num(v, 0);
}

export class Store {
  phase: Phase = 'connecting';
  clientId = 0;
  nickname = '';
  roomId = 0;
  rooms: RoomSummary[] = [];

  hand: Card[] = [];
  selected = new Set<number>();

  /** clientId → 状态。座位是派生视图，不是存储主键。 */
  players = new Map<number, PlayerState>();
  /** turn ring：clientId → 下一个 clientId。 */
  private nextOf = new Map<number, number>();

  landlordId = 0;
  turnId = 0;
  /** 叫分阶段是否已确认轮到自己（后端不下发首个叫分者）。 */
  electUnlocked = false;
  /** 后端是否广播过随机首发者（新后端 true，旧后端 false → 需手动兜底）。 */
  electAnnounced = false;
  myCall = 0;
  baseScore = 0;
  lastRule: Rule | null = null;
  lastRuleOwner = 0;
  dipai: Card[] = [];

  /** 每次真正发牌自增，视图用它区分「新牌局」与「同一手牌重新渲染」。 */
  dealNonce = 0;

  enhanced = false;
  result: Result | null = null;
  toasts: Toast[] = [];
  log: string[] = [];

  send: (code: string, data?: unknown) => void = () => {};

  private listeners = new Set<() => void>();
  private toastSeq = 0;
  private pendingRoomAfterCreate = false;
  private roomLookupDeadline = 0;

  attachSend(send: (code: string, data?: unknown) => void): void {
    this.send = send;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  toast(text: string, tone: Toast['tone'] = 'info'): void {
    const id = ++this.toastSeq;
    this.toasts = [...this.toasts, { id, text, tone }];
    this.log = [text, ...this.log].slice(0, 60);
    this.emit();
    later(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id);
      this.emit();
    }, 2600);
  }

  // ───────────────────────────── 座位派生 ─────────────────────────────

  /**
   * 补齐 turn ring。
   *
   * 三人局里环是一个「每个节点恰好一条出边、一条入边、无自环」的置换，
   * 所以只要知道部分边就能用度数约束唯一推出剩下的边。
   * 例：已知 2→3 且玩家为 {1,2,3} → 1 的出边只能指向唯一没有入边的非自身节点 2，
   *     于是 1→2，剩下 3→1。
   * 这一步是必需的：后端 CODE_GAME_LANDLORD_CONFIRM 只说地主在 "left"/"right"，
   * 从不说地主的 clientId（mainId 那行在源码里被注释掉了），前端必须自己还原。
   */
  private completeRing(): void {
    const ids = [...this.players.keys()].filter((x) => x !== 0);
    if (ids.length !== 3) return;
    for (let guard = 0; guard < 4; guard++) {
      const froms = new Set(this.nextOf.keys());
      const tos = new Set(this.nextOf.values());
      const noOut = ids.filter((x) => !froms.has(x));
      const noIn = ids.filter((x) => !tos.has(x));
      if (noOut.length === 0) return;

      let assigned = false;
      for (const from of noOut) {
        const candidates = noIn.filter((to) => to !== from);
        if (candidates.length === 1) {
          this.nextOf.set(from, candidates[0]);
          assigned = true;
          break;
        }
      }
      if (!assigned) {
        for (const to of noIn) {
          const candidates = noOut.filter((from) => from !== to);
          if (candidates.length === 1) {
            this.nextOf.set(candidates[0], to);
            assigned = true;
            break;
          }
        }
      }
      if (!assigned) return;
    }
  }

  private learnEdge(from: number, to: number): void {
    if (from && to && from !== to) this.nextOf.set(from, to);
  }

  private learnName(id: number, name: string): void {
    if (!id || !name) return;
    const p = this.player(id);
    if (!p.nickname) p.nickname = name;
    if (id === this.clientId) this.nickname = this.nickname || name;
  }

  /** id → 座位。查不到硬证据时的兜底分配会被记住，保证渲染不抖动。 */
  private seatCache = new Map<number, Seat>();

  player(id: number): PlayerState {
    if (!id) return EMPTY_PLAYER;
    let p = this.players.get(id);
    if (!p) {
      p = emptyPlayer(id);
      this.players.set(id, p);
    }
    return p;
  }

  seatOf(id: number): Seat | null {
    if (!id) return null;
    if (id === this.clientId) return 'self';
    // 硬证据：ring 里 me→id 即 id 是下家（右），id→me 即 id 是上家（左）
    if (this.nextOf.get(this.clientId) === id) return 'right';
    if (this.nextOf.get(id) === this.clientId) return 'left';
    const cached = this.seatCache.get(id);
    if (cached) return cached;
    // 兜底：安置到第一个没被占用的座位。占用情况同时考虑硬证据与已记住的分配，
    // 否则两个对手都会被判成 'right'，左座变成幽灵。
    const taken = new Set<Seat>();
    for (const other of this.players.keys()) {
      if (!other || other === id || other === this.clientId) continue;
      if (this.nextOf.get(this.clientId) === other) taken.add('right');
      if (this.nextOf.get(other) === this.clientId) taken.add('left');
      const c = this.seatCache.get(other);
      if (c) taken.add(c);
    }
    const seat: Seat = taken.has('left') ? 'right' : 'left';
    this.seatCache.set(id, seat);
    return seat;
  }

  idOfSeat(seat: Seat): number {
    if (seat === 'self') return this.clientId;
    // 优先用 ring 的硬证据
    if (seat === 'right') {
      const n = this.nextOf.get(this.clientId);
      if (n) return n;
    } else {
      for (const [from, to] of this.nextOf) if (to === this.clientId) return from;
    }
    for (const [id, s] of this.seatCache) if (s === seat) return id;
    for (const id of this.players.keys()) if (this.seatOf(id) === seat) return id;
    return 0;
  }

  /** 供渲染用：三个座位的状态。空座返回常量对象，不写入 players。 */
  seatView(seat: Seat): PlayerState {
    return this.player(this.idOfSeat(seat));
  }

  get turn(): Seat | null {
    return this.turnId ? this.seatOf(this.turnId) : null;
  }

  get landlordSeat(): Seat | null {
    return this.landlordId ? this.seatOf(this.landlordId) : null;
  }

  get myTurn(): boolean {
    if (this.turnId === this.clientId) return true;
    // 原始协议下收不到对手推进通知，turnId 可能过期；允许玩家手动接管
    return this.turnId === 0 && !this.enhanced && this.phase === 'playing';
  }

  get canAct(): boolean {
    return this.phase === 'playing' && this.myTurn;
  }

  get canCall(): boolean {
    return this.phase === 'electing' && this.electUnlocked;
  }

  /** 首家不允许不出，与后端 CANT_PASS 一致。 */
  get canPass(): boolean {
    if (this.phase !== 'playing') return false;
    return this.lastRule !== null && this.lastRuleOwner !== this.clientId;
  }

  ruleLabelFor(cards: Card[]): string {
    const r = checkType(cards);
    return r.type === 'ILLEGAL' ? '' : RULE_LABELS[r.type];
  }

  // ───────────────────────────── 入站 ─────────────────────────────

  handle(msg: Wire): void {
    const { code, data } = msg;
    switch (code) {
      case ClientEvent.CLIENT_CONNECT:
        this.clientId = num(parseLenient(data), 0);
        this.player(this.clientId).nickname = this.nickname;
        this.phase = 'nickname';
        break;

      case ClientEvent.CLIENT_NICKNAME_PROMPT: {
        const obj = parseObject(data);
        const message = str(obj.message);
        if (message) this.toast(message, 'warn');
        else this.phase = 'nickname';
        break;
      }

      case ClientEvent.SHOW_OPTIONS:
        if (String(data ?? '').includes('房间')) this.phase = 'lobby';
        break;

      case ClientEvent.SHOW_ROOMS:
        this.rooms = parseArray(data).map((r) => {
          const o = r as Record<string, unknown>;
          return {
            roomId: num(o.roomId, 0),
            roomOwner: str(o.roomOwner),
            roomClientCount: num(o.roomClientCount, 0),
            roomType: str(o.roomType),
          };
        });
        this.resolveRoomFromList();
        break;

      case ClientEvent.ROOM_CREATE_SUCCESS: {
        // 真实后端是 toJson(room)，房间主键字段名是 Room.id → JSON 里叫 "id"；
        // 打了 §6.1 补丁或模拟服务端可能给 "roomId"，两者都认。
        const o = parseObject(data);
        const id = num(o.id, 0) || num(o.roomId, 0);
        if (id) {
          this.roomId = id;
          this.pendingRoomAfterCreate = false;
          this.ingestRoom(o);
          this.phase = 'room';
          this.toast(`房间 #${id} 已创建`, 'good');
        }
        break;
      }

      case ClientEvent.ROOM_JOIN_FAIL_BY_INEXIST:
        this.toast('房间不存在', 'warn');
        this.pendingRoomAfterCreate = false;
        break;

      case ClientEvent.ROOM_PLAY_FAIL_BY_INEXIST1:
      case ClientEvent.ROOM_JOIN_FAIL_BY_FULL:
        this.toast('房间人数已满', 'warn');
        this.pendingRoomAfterCreate = false;
        break;

      // 后端此处误用 pushToServer，下行的是 ServerEventCode 名（§6.3）
      case ServerEvent.ROOM_JOIN:
      case ClientEvent.ROOM_JOIN_SUCCESS: {
        const o = parseObject(data);
        this.learnName(num(o.clientId, 0), str(o.clientNickname));
        this.pendingRoomAfterCreate = false;
        if (this.roomId) this.phase = 'room';
        this.requestRooms();
        break;
      }

      case ClientEvent.SHOW_POKERS:
        this.onShowPokers(data);
        break;

      case ClientEvent.ROOM_MEMBERS: {
        // 开局全员昵称公告：[{clientId, nickname}, ...]
        for (const raw of parseArray(data)) {
          const m = raw as Record<string, unknown>;
          this.learnName(num(m.clientId, 0), str(m.nickname || m.clientNickname));
        }
        break;
      }

      case ClientEvent.GAME_LANDLORD_ELECT:
        this.onElect(data);
        break;

      case ClientEvent.SCORE_SMALL:
        this.toast('叫分必须高于上家', 'warn');
        break;

      case ClientEvent.GAME_LANDLORD_CYCLE:
        this.toast('无人叫分，重新发牌', 'info');
        this.resetForDeal();
        break;

      case ClientEvent.GAME_LANDLORD_CONFIRM:
        this.onConfirm(data);
        break;

      case ClientEvent.GAME_POKER_PLAY_PASS:
        this.onPass(data);
        break;

      case ClientEvent.GAME_READY:
        if (str(parseObject(data).allReady).includes('true')) this.toast('全员就绪，开局！', 'good');
        break;

      case ClientEvent.CLIENT_EXIT: {
        const o = parseObject(data);
        const id = num(o.exitClientId, 0);
        const name = str(o.exitClientNickname) || '玩家';
        this.toast(`${name} 离开了房间`, 'warn');
        if (id) {
          this.players.delete(id);
          this.nextOf.delete(id);
        }
        if (this.phase !== 'playing') this.phase = 'lobby';
        break;
      }

      case ClientEvent.GAME_OVER:
        this.onGameOver(data);
        break;

      default:
        if (PLAY_FAILURES[code]) {
          this.toast(PLAY_FAILURES[code], 'warn');
          // 出牌被拒 → 手牌必须回来
          if (code !== ClientEvent.SCORE_SMALL) this.rollbackPlay();
          if (code === ClientEvent.GAME_POKER_PLAY_ORDER_ERROR) this.turnId = 0;
        }
        break;
    }
    this.completeRing();
    this.emit();
  }

  /**
   * CODE_ROOM_CREATE_SUCCESS 的 data 是后端 toJson(room) 的整棵 Room 对象。
   * 创建时只有我一个客户端，但结构里带了 clientSideList / landlordId / baseScore 等，
   * 能提前登记的先登记，后面靠叫分/出牌事件补全 turn ring。
   */
  private ingestRoom(room: Record<string, unknown>): void {
    this.baseScore = num(room.baseScore, this.baseScore);
    const list = room.clientSideList;
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      const c = raw as Record<string, unknown>;
      const id = num(c.id, 0);
      if (!id) continue;
      this.learnName(id, str(c.nickname));
      // 真实后端 toJson(room) 里 next/pre 是嵌套的 ClientSide 对象，
      // 打了补丁/模拟服务端可能直接给 id，两种都吃。
      const next = refId(c.next);
      const pre = refId(c.pre);
      if (next) this.learnEdge(id, next);
      if (pre) this.learnEdge(pre, id);
      this.seatCache.delete(id);
    }
  }

  private onShowPokers(data: string | null): void {
    // 收到任何推进推送即说明服务端接受了上一步出牌，快照失效
    this.pending = null;
    const text = String(data ?? '').trim();
    // 形态①：开局手牌（真 JSON 数组）
    if (text.startsWith('[')) {
      this.hand = sortHand(decodeHand(parseLenient(text)));
      this.resetForDeal();
      this.dealNonce++;
      this.phase = 'electing';
      this.toast(`已发牌 ${this.hand.length} 张，等待叫分`, 'info');
      return;
    }
    // 形态②：出牌后的推进（Java map）
    const o = parseObject(text);
    const sellerId = num(o.sellerId, 0);
    const nextId = num(o.nextClientId, 0);
    this.learnName(sellerId, str(o.sellerNickname));
    this.learnName(nextId, str(o.nextNickName));
    if (sellerId) this.learnEdge(sellerId, nextId);

    const played = Array.isArray(o.played) ? decodeHand(o.played) : null;
    if (played?.length) this.enhanced = true;

    if (sellerId && played?.length) {
      const p = this.player(sellerId);
      p.lastPlayed = played;
      p.passed = false;
      p.remain = num(o.remain, this.hand.length);
      this.lastRule = checkType(played);
      this.lastRuleOwner = sellerId;
    }
    if (nextId) this.turnId = nextId;
    if (this.phase === 'electing') this.phase = 'playing';
  }

  private onElect(data: string | null): void {
    const o = parseObject(data);
    // 后端字段名有误导：preClientId 其实是「本次叫分者」，nextClientId 是下家。
    // 两种形态：
    //   开局公告   {roomId, nextClientId, nextClientNickname}          ← 随机首发者，无叫分字段
    //   有人行动   {..., preClientId?, preClientNickname, nextClientId, highestScore}
    const caller = num(o.preClientId, 0);
    const nextId = num(o.nextClientId, 0);
    const isAnnounce = o.highestScore === undefined;
    const score = num(o.highestScore, 0);
    const callerName = str(o.preClientNickname);
    this.learnName(caller, callerName);
    this.learnName(nextId, str(o.nextClientNickname));
    if (caller && nextId) this.learnEdge(caller, nextId);
    // 「不叫」的广播没有 preClientId，用当前回合补上这条边，ring 才完整
    if (!caller && this.turnId && nextId && !isAnnounce) this.learnEdge(this.turnId, nextId);

    if (isAnnounce) {
      // 随机首发者公告：轮到谁一目了然，不再需要手动解锁
      const name = str(o.nextClientNickname) || `#${nextId}`;
      this.electAnnounced = true;
      this.toast(`随机由 ${name} 先叫分`, 'info');
    } else {
      const name = callerName || `#${caller || '上家'}`;
      this.toast(`${name} ${score ? `叫 ${score} 分` : '不叫'}`, 'info');
    }
    if (score > this.baseScore) this.baseScore = score;
    if (nextId) {
      this.turnId = nextId;
      this.electUnlocked = nextId === this.clientId;
    }
  }

  private onConfirm(data: string | null): void {
    const o = parseObject(data);
    this.dipai = decodeHand(o.dipaiPokers);
    const position = str(o.main_postion);
    if (position === 'this') {
      this.landlordId = this.clientId;
      const mine = decodeHand(o.pokers);
      if (mine.length) {
        this.hand = sortHand(mine);
        this.dealNonce++; // 并入 3 张底牌，手牌确实变了，重播一次入场动画
      }
    } else if (position === 'left' || position === 'right') {
      // main_postion 的 left/right 就是后端 pre/next 约定，反推地主 clientId
      const seat: Seat = position;
      const id = this.idOfSeat(seat);
      if (id) this.landlordId = id;
    }
    for (const [, p] of this.players) p.isLandlord = p.clientId === this.landlordId;
    this.player(this.landlordId).isLandlord = true;

    this.phase = 'playing';
    this.turnId = this.landlordId || this.clientId;
    this.electUnlocked = true;
    this.selected.clear();
    this.lastRule = null;
    this.lastRuleOwner = 0;
    for (const [, p] of this.players) {
      p.lastPlayed = null;
      p.passed = false;
      if (p.clientId !== this.clientId) p.remain = 17;
    }
    this.player(this.clientId).remain = this.hand.length;
    if (this.landlordId === this.clientId) this.toast('你是地主，先出牌', 'good');
    else this.toast(`${this.player(this.landlordId).nickname || '对手'} 是地主`, 'info');
  }

  private onPass(data: string | null): void {
    this.pending = null;
    const o = parseObject(data);
    const who = num(o.clientId, 0);
    const nextId = num(o.nextClientId, 0);
    const name = str(o.clientNickname);
    this.learnName(who, name);
    this.learnName(nextId, str(o.nextClientNickname));
    if (who && nextId) this.learnEdge(who, nextId);

    if (who) {
      const p = this.player(who);
      p.passed = true;
      p.lastPlayed = null;
    }
    if (nextId) this.turnId = nextId;
    // 上家自己不出 → 本轮规则失效，由下家重新起牌
    if (who && who === this.lastRuleOwner) {
      this.lastRule = null;
      this.lastRuleOwner = 0;
    }
    this.toast(`${name || '玩家'} 不出`, 'info');
  }

  private onGameOver(data: string | null): void {
    this.pending = null;
    const o = parseObject(data);
    const winner = num(o.winnerClient, 0);
    // pushToClient 在循环体内（§6.4），所以 current_score/current_nickname 就是「我自己」的
    const myScore = num(o.current_score, NaN);
    const base = this.baseScore || 3;
    const iAmLandlord = this.landlordId === this.clientId;
    const landlordWon = this.landlordId !== 0 && winner === this.landlordId;
    const win = landlordWon === iAmLandlord;
    const fallbackUnit = iAmLandlord ? base * 2 : base;
    this.result = {
      winnerClient: winner,
      winnerName: this.player(winner).nickname || `#${winner}`,
      iWon: win,
      score: Number.isFinite(myScore) ? myScore : (win ? fallbackUnit : -fallbackUnit),
      scoreIsServer: Number.isFinite(myScore),
      note: Number.isFinite(myScore)
        ? '分数来自后端 current_score；后端未下发 scoreRate，炸弹/春天翻倍不体现在此分数中'
        : '后端未提供 current_score，按 底分×(地主±2/农民±1) 本地估算',
    };
    this.phase = 'over';
  }

  // ───────────────────────────── 出站 ─────────────────────────────

  setNickname(name: string): void {
    const clean = name.trim().slice(0, 10);
    if (!clean) {
      this.toast('昵称不能为空', 'warn');
      return;
    }
    this.nickname = clean;
    this.player(this.clientId).nickname = clean;
    this.send(ServerEvent.CLIENT_NICKNAME_SET, clean);
    this.emit();
  }

  private requestRooms(): void {
    this.send(ServerEvent.GET_ROOMS);
  }

  createRoom(): void {
    this.send(ServerEvent.ROOM_CREATE);
    this.pendingRoomAfterCreate = true;
    this.roomLookupDeadline = now() + 5000;
    this.toast('正在创建房间…', 'info');
    // 正常路径：CODE_ROOM_CREATE_SUCCESS 直接给 roomId。
    // 兜底：若该事件因任何原因没到（旧后端/网络），用房间列表反查一次。
    later(() => this.requestRooms(), 800);
    this.emit();
  }

  joinRoom(roomId: number): void {
    this.roomId = roomId;
    this.send(ServerEvent.ROOM_JOIN, String(roomId));
    this.phase = 'room';
    this.emit();
  }

  /** 找到「房主是我、只有 1 人」的最大 roomId —— 就是我刚建的那个。 */
  private resolveRoomFromList(): void {
    if (!this.pendingRoomAfterCreate) return;
    const mine = this.rooms
      .filter((r) => r.roomOwner === this.nickname && r.roomClientCount === 1)
      .sort((a, b) => b.roomId - a.roomId)[0];
    if (!mine) {
      if (now() < this.roomLookupDeadline) {
        later(() => this.requestRooms(), 700);
      } else {
        this.pendingRoomAfterCreate = false;
        this.toast('创建房间未确认，请刷新重试', 'warn');
      }
      return;
    }
    this.pendingRoomAfterCreate = false;
    this.roomId = mine.roomId;
    this.phase = 'room';
    this.emit();
  }

  refreshRooms(): void {
    this.requestRooms();
  }

  ready(): void {
    this.send(ServerEvent.GAME_READY);
    this.emit();
  }

  /** 后端不下发首个叫分者，玩家自行确认「轮到我」。 */
  unlockElect(): void {
    this.electUnlocked = true;
    this.emit();
  }

  callLandlord(score: number): void {
    if (!this.electUnlocked) return;
    if (score && score <= this.myCall) return;
    this.myCall = score;
    // 叫 3 分后端会立即定地主、不再下发叫分事件，这里就地记下底分，
    // 否则顶栏「底分」在整局里都是空的。
    if (score === 3) this.baseScore = 3;
    this.learnEdge(this.clientId, this.turnId || this.idOfSeat('right'));
    this.send(ServerEvent.GAME_LANDLORD_ELECT, { highestScore: score, currentLandlordId: this.landlordId });
    this.toast(score ? `我叫 ${score} 分` : '不叫', 'info');
    this.emit();
  }

  toggleSelect(index: number): void {
    if (this.selected.has(index)) this.selected.delete(index);
    else this.selected.add(index);
    this.emit();
  }

  /** 双击某张牌 → 选中同点数的全部牌（快速凑对子/三张/炸弹）。 */
  selectSamePanel(panel: number): void {
    const same = this.hand.map((c, i) => ({ c, i })).filter(({ c }) => c.panel === panel);
    const allSelected = same.every(({ i }) => this.selected.has(i));
    for (const { i } of same) {
      if (allSelected) this.selected.delete(i);
      else this.selected.add(i);
    }
    this.emit();
  }

  get selectedCards(): Card[] {
    return [...this.selected].sort((a, b) => a - b).map((i) => this.hand[i]).filter(Boolean);
  }

  get selectionRule(): Rule | null {
    const cards = this.selectedCards;
    if (!cards.length) return null;
    return checkType(cards);
  }

  /** 本地预校验，服务端仍是权威。 */
  get playCheck(): { ok: boolean; reason?: string } {
    const cards = this.selectedCards;
    if (!cards.length) return { ok: false, reason: '先选牌' };
    const rule = checkType(cards);
    const mustFollow = this.lastRuleOwner !== this.clientId && this.lastRule;
    return canBeat(rule, mustFollow ? this.lastRule : null);
  }

  /**
   * 出牌是「乐观提交 + 失败回滚」：
   * 基础协议下服务端不会把牌面推回来，所以本地必须先落地才能显示；
   * 但服务端仍可能判定 INVALID/MISMATCH/LESS/ORDER_ERROR，
   * 收到这些 code 时按 pending 快照回滚，否则手牌会被误删且再也回不来。
   */
  private pending: {
    hand: Card[];
    rule: Rule | null;
    ruleOwner: number;
    lastPlayed: Card[] | null;
    remain: number | null;
  } | null = null;

  play(): void {
    const cards = this.selectedCards;
    if (!cards.length) return;
    const me = this.player(this.clientId);
    this.pending = {
      hand: this.hand,
      rule: this.lastRule,
      ruleOwner: this.lastRuleOwner,
      lastPlayed: me.lastPlayed,
      remain: me.remain,
    };
    this.send(ServerEvent.GAME_POKER_PLAY, { outPoker: cards.map(cardKey) });
    const set = new Set(this.selected);
    this.hand = this.hand.filter((_, i) => !set.has(i));
    me.lastPlayed = cards;
    me.passed = false;
    me.remain = this.hand.length;
    this.lastRule = checkType(cards);
    this.lastRuleOwner = this.clientId;
    this.selected.clear();
    const next = this.nextOf.get(this.clientId) ?? this.idOfSeat('right');
    this.turnId = this.enhanced ? next : 0;
    this.emit();
  }

  /** 服务端拒绝本次出牌 → 回滚到提交前。 */
  private rollbackPlay(): void {
    if (!this.pending) return;
    const p = this.pending;
    this.pending = null;
    this.hand = p.hand;
    this.lastRule = p.rule;
    this.lastRuleOwner = p.ruleOwner;
    const me = this.player(this.clientId);
    me.lastPlayed = p.lastPlayed;
    me.remain = p.remain;
    this.turnId = this.clientId;
    this.emit();
  }

  pass(): void {
    this.send(ServerEvent.GAME_POKER_PLAY_PASS);
    const me = this.player(this.clientId);
    me.passed = true;
    me.lastPlayed = null;
    if (this.lastRuleOwner === this.clientId) {
      this.lastRule = null;
      this.lastRuleOwner = 0;
    }
    const next = this.nextOf.get(this.clientId) ?? this.idOfSeat('right');
    this.turnId = this.enhanced ? next : 0;
    this.emit();
  }

  hint(): void {
    const mustFollow = this.lastRuleOwner !== this.clientId && this.lastRule;
    const cards = findHint(this.hand, mustFollow ? this.lastRule : null);
    if (!cards?.length) {
      this.toast('没有能压过的牌，只能不出', 'warn');
      return;
    }
    const used = new Set<number>();
    const pool = this.hand.map((c, i) => ({ c, i }));
    for (const target of cards) {
      const hit = pool.find(({ c, i }) => c.panel === target.panel && c.suit === target.suit && !used.has(i));
      if (hit) used.add(hit.i);
    }
    this.selected = used;
    this.emit();
  }

  clearSelection(): void {
    this.selected.clear();
    this.emit();
  }

  /** 原始协议：对手出牌不推送，玩家自行声明「轮到我了」。 */
  claimTurn(): void {
    this.turnId = this.clientId;
    this.emit();
  }

  exitRoom(): void {
    this.send(ServerEvent.CLIENT_EXIT);
    this.resetAll();
    this.phase = 'lobby';
    this.requestRooms();
    this.emit();
  }

  playAgain(): void {
    this.result = null;
    this.resetForDeal();
    this.phase = 'room';
    this.hand = [];
    this.emit();
    this.ready();
  }

  private resetForDeal(): void {
    this.selected = new Set();
    this.myCall = 0;
    this.baseScore = 0;
    this.lastRule = null;
    this.lastRuleOwner = 0;
    this.landlordId = 0;
    this.turnId = 0;
    this.electUnlocked = false;
    this.electAnnounced = false;
    this.dipai = [];
    this.result = null;
    // 同桌连打多局时 players / seatCache 要保留：昵称是跨局知识，
    // 清掉会让左右座位在叫分开始后又变回「等待中」（叫分事件之前
    // 后端不下发任何昵称）。整房退出走 resetAll 才全清。
    for (const [, p] of this.players) {
      p.isLandlord = false;
      p.remain = null;
      p.lastPlayed = null;
      p.passed = false;
    }
    this.player(this.clientId).nickname = this.nickname;
  }

  private resetAll(): void {
    this.resetForDeal();
    this.nextOf = new Map();
    this.hand = [];
    this.roomId = 0;
    this.enhanced = false;
  }
}
