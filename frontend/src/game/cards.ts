/**
 * 扑克牌模型。
 *
 * 后端 Poker 序列化为 {"pokerPanel":"PANEL_14","pokerType":"HEART"}，
 * 出牌请求里的标识是 "typeId-panelId"，例如 "3-14" = ♥A。
 */

export type SuitName = 'DIAMOND' | 'SPADE' | 'HEART' | 'CLUB' | 'KING';

export interface Card {
  /** 3..17，11=J 12=Q 13=K 14=A 15=2 16=小王 17=大王 */
  panel: number;
  panelName: string;
  suit: SuitName;
  suitId: number;
}

export const PANEL_NAMES: Record<number, string> = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};

export const SUIT_IDS: Record<SuitName, number> = {
  DIAMOND: 1, SPADE: 2, HEART: 3, CLUB: 4, KING: 5,
};

const SUIT_SYMBOLS: Record<SuitName, string> = {
  DIAMOND: '♦', SPADE: '♠', HEART: '♥', CLUB: '♣', KING: '',
};

/** resources/cards 的起始文件号（见 PROTOCOL.md §4）。 */
const SUIT_FILE_BASE: Record<SuitName, number> = {
  SPADE: 3, HEART: 16, CLUB: 29, DIAMOND: 42, KING: 0,
};

export function cardKey(c: Card): string {
  return `${c.suitId}-${c.panel}`;
}

export function cardLabel(c: Card): string {
  return c.panel >= 16 ? PANEL_NAMES[c.panel] : SUIT_SYMBOLS[c.suit] + PANEL_NAMES[c.panel];
}

/** 对应 src/main/resources/cards/*.jpg。 */
export function cardImage(c: Card): string {
  if (c.suit === 'KING') return c.panel === 16 ? '1' : '2';
  return String(SUIT_FILE_BASE[c.suit] + (c.panel - 3));
}

/** 后端 Gson 下发的枚举名 → panel 数字。 */
function panelFromName(name: string): number {
  if (name === 'PANEL_SMALL_KING') return 16;
  if (name === 'PANEL_BIG_KING') return 17;
  const m = /^PANEL_(\d+)$/.exec(name);
  return m ? Number(m[1]) : 0;
}

interface RawPoker {
  pokerPanel?: string;
  pokerType?: string;
}

export function decodePoker(raw: unknown): Card | null {
  const o = raw as RawPoker;
  if (!o || typeof o !== 'object') return null;
  const panel = panelFromName(String(o.pokerPanel ?? ''));
  const suit = String(o.pokerType ?? '') as SuitName;
  if (!panel || !(suit in SUIT_IDS)) return null;
  return { panel, panelName: PANEL_NAMES[panel], suit, suitId: SUIT_IDS[suit] };
}

export function decodeHand(raw: unknown): Card[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(decodePoker).filter((c): c is Card => c !== null);
}

/**
 * 前端排序：先点数倒序（大牌在左），同点数按花色。
 * 注意后端 PokerHelper.sort 用的是「先花色后点数」，直接展示会很乱，故这里重排。
 */
export function sortHand(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => b.panel - a.panel || a.suitId - b.suitId);
}

/** "3-14" → Card，用于把出牌请求里的字符串还原成可渲染的牌。 */
export function parseCardKey(key: string): Card | null {
  const m = /^(\d+)-(\d+)$/.exec(String(key).trim());
  if (!m) return null;
  const suitId = Number(m[1]);
  const panel = Number(m[2]);
  const suit = (Object.keys(SUIT_IDS) as SuitName[]).find((s) => SUIT_IDS[s] === suitId);
  if (!suit || !PANEL_NAMES[panel]) return null;
  return { panel, panelName: PANEL_NAMES[panel], suit, suitId };
}
