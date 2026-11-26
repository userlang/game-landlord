/**
 * 牌型识别 —— 与后端 PokerHelper.checkPokerType / parseScore 行为保持一致。
 * 目的只有一个：在本地判断「这手牌能不能压过上家」，避免玩家点了才被服务端拒绝。
 *
 * 刻意复刻了后端的两处特殊行为（详见 PROTOCOL.md §6.7）：
 *   - 双顺/三顺/四顺 都归为 SINGLE_STRAIGHT
 *   - SINGLE_STRAIGHT 的 score 为 -1
 */

import type { Card } from './cards';

export type RuleType =
  | 'ILLEGAL' | 'BOMB' | 'KING_BOMB' | 'SINGLE' | 'DOUBLE' | 'THREE'
  | 'THREE_ZONES_SINGLE' | 'THREE_ZONES_DOUBLE'
  | 'FOUR_ZONES_SINGLE' | 'FOUR_ZONES_DOUBLE'
  | 'SINGLE_STRAIGHT'
  | 'THREE_STRAIGHT_WITH_SINGLE' | 'THREE_STRAIGHT_WITH_DOUBLE'
  | 'FOUR_STRAIGHT_WITH_SINGLE' | 'FOUR_STRAIGHT_WITH_DOUBLE';

export interface Rule {
  type: RuleType;
  level: number;
  score: number;
  size: number;
}

export const RULE_LABELS: Record<RuleType, string> = {
  ILLEGAL: '不是合法牌型',
  BOMB: '炸弹',
  KING_BOMB: '王炸',
  SINGLE: '单牌',
  DOUBLE: '对子',
  THREE: '三张',
  THREE_ZONES_SINGLE: '三带一',
  THREE_ZONES_DOUBLE: '三带一对',
  FOUR_ZONES_SINGLE: '四带二',
  FOUR_ZONES_DOUBLE: '四带两对',
  SINGLE_STRAIGHT: '顺子',
  THREE_STRAIGHT_WITH_SINGLE: '飞机带单',
  THREE_STRAIGHT_WITH_DOUBLE: '飞机带对',
  FOUR_STRAIGHT_WITH_SINGLE: '四顺带单',
  FOUR_STRAIGHT_WITH_DOUBLE: '四顺带对',
};

const ILLEGAL: Rule = { type: 'ILLEGAL', level: -1, score: -1, size: 0 };

export function parseScore(type: RuleType, level: number): number {
  if (type === 'BOMB') return level * 4 + 999;
  if (type === 'KING_BOMB') return Number.MAX_SAFE_INTEGER;
  if (type === 'ILLEGAL') return -1;
  // 后端其余分支（含 SINGLE_STRAIGHT）都返回 level；SINGLE_STRAIGHT 未列入，落到末尾 -1。
  if (type === 'SINGLE_STRAIGHT') return -1;
  return level;
}

export function checkType(cards: Card[]): Rule {
  if (!cards.length) return ILLEGAL;

  const counts = new Array<number>(20).fill(0);
  for (const c of cards) counts[c.panel]++;

  let startIndex = -1;
  let endIndex = -1;
  let count = 0;
  let singleCount = 0;
  let doubleCount = 0;
  let threeCount = 0;
  let fourCount = 0;
  let threeStartIndex = -1;
  let threeEndIndex = -1;
  let fourStartIndex = -1;
  let fourEndIndex = -1;

  for (let i = 0; i < counts.length; i++) {
    const n = counts[i];
    if (n === 0) continue;
    if (startIndex === -1) startIndex = i;
    endIndex = i;
    count++;
    if (n === 1) singleCount++;
    else if (n === 2) doubleCount++;
    else if (n === 3) {
      if (threeStartIndex === -1) threeStartIndex = i;
      threeEndIndex = i;
      threeCount++;
    } else if (n === 4) {
      if (fourStartIndex === -1) fourStartIndex = i;
      fourEndIndex = i;
      fourCount++;
    }
  }

  const rule = (type: RuleType, level: number): Rule => ({
    type, level, score: parseScore(type, level), size: cards.length,
  });

  if (fourCount === 1 && singleCount === doubleCount && singleCount === threeCount && singleCount === 0) {
    return rule('BOMB', startIndex);
  }
  if (singleCount === 2 && startIndex === 16 && endIndex === 17) {
    return rule('KING_BOMB', 16);
  }

  if (startIndex === endIndex) {
    if (singleCount === 1) return rule('SINGLE', startIndex);
    if (doubleCount === 1) return rule('DOUBLE', startIndex);
    if (threeCount === 1) return rule('THREE', startIndex);
  }

  if (endIndex - startIndex === count - 1 && endIndex < 15) {
    // 后端这四种顺子统一返回 SINGLE_STRAIGHT
    if (counts[startIndex] === 1 && singleCount > 4 && doubleCount + threeCount + fourCount === 0) {
      return rule('SINGLE_STRAIGHT', endIndex);
    }
    if (counts[startIndex] === 2 && doubleCount > 2 && singleCount + threeCount + fourCount === 0) {
      return rule('SINGLE_STRAIGHT', endIndex);
    }
    if (counts[startIndex] === 3 && threeCount > 1 && doubleCount + singleCount + fourCount === 0) {
      return rule('SINGLE_STRAIGHT', endIndex);
    }
    if (counts[startIndex] === 4 && fourCount > 1 && doubleCount + threeCount + singleCount === 0) {
      return rule('SINGLE_STRAIGHT', endIndex);
    }
  }

  if (threeCount !== 0) {
    if (singleCount !== 0 && singleCount === threeCount && doubleCount === 0 && fourCount === 0) {
      if (threeCount === 1) return rule('THREE_ZONES_SINGLE', threeEndIndex);
      if (threeEndIndex - threeStartIndex + 1 === threeCount && threeEndIndex < 15) {
        return rule('THREE_STRAIGHT_WITH_SINGLE', threeEndIndex);
      }
    } else if (doubleCount !== 0 && doubleCount === threeCount && singleCount === 0 && fourCount === 0) {
      if (threeCount === 1) return rule('THREE_ZONES_DOUBLE', threeEndIndex);
      if (threeEndIndex - threeStartIndex + 1 === threeCount && threeEndIndex < 15) {
        return rule('THREE_STRAIGHT_WITH_DOUBLE', threeEndIndex);
      }
    } else if (singleCount + doubleCount * 2 === threeCount && fourCount === 0) {
      return rule('THREE_STRAIGHT_WITH_SINGLE', threeEndIndex);
    }
  }

  if (fourCount !== 0) {
    if (singleCount !== 0 && singleCount === fourCount * 2 && doubleCount === 0 && threeCount === 0) {
      if (fourCount === 1) return rule('FOUR_ZONES_SINGLE', fourEndIndex);
      if (fourEndIndex - fourStartIndex + 1 === fourCount && fourEndIndex < 15) {
        return rule('FOUR_STRAIGHT_WITH_SINGLE', fourEndIndex);
      }
    } else if (doubleCount !== 0 && singleCount === fourCount * 2 && singleCount === 0 && threeCount === 0) {
      if (fourCount === 1) return rule('FOUR_ZONES_DOUBLE', fourEndIndex);
      if (fourEndIndex - fourStartIndex + 1 === fourCount && fourEndIndex < 15) {
        return rule('FOUR_STRAIGHT_WITH_DOUBLE', fourEndIndex);
      }
    }
  }

  return ILLEGAL;
}

/** 后端比较逻辑：同牌型同张数才比 score，炸弹/王炸可压一切。 */
export function canBeat(current: Rule, last: Rule | null): { ok: boolean; reason?: string } {
  if (current.type === 'ILLEGAL') return { ok: false, reason: RULE_LABELS.ILLEGAL };
  if (!last) return { ok: true };
  if (current.type === 'KING_BOMB') return { ok: true };
  if (current.type === 'BOMB' && last.type !== 'KING_BOMB' && last.type !== 'BOMB') return { ok: true };
  if (current.type === 'BOMB' && last.type === 'BOMB') {
    return current.score > last.score ? { ok: true } : { ok: false, reason: '炸弹不够大' };
  }
  if (last.type === 'BOMB' || last.type === 'KING_BOMB') return { ok: false, reason: '压不过炸弹' };
  if (current.type !== last.type || current.size !== last.size) {
    return { ok: false, reason: `牌型不匹配（需要 ${RULE_LABELS[last.type]}）` };
  }
  if (current.score <= last.score) return { ok: false, reason: '管不上上家' };
  return { ok: true };
}

/**
 * 提示：在手牌里找一手能压过 last 的牌（返回 panel 数组，尽量小）。
 * 简化搜索：按牌型族各自枚举候选，取 score 最小者。
 */
export function findHint(hand: Card[], last: Rule | null): Card[] | null {
  const byPanel = new Map<number, Card[]>();
  for (const c of hand) {
    const arr = byPanel.get(c.panel) ?? [];
    arr.push(c);
    byPanel.set(c.panel, arr);
  }
  const panels = [...byPanel.keys()].sort((a, b) => a - b);

  const beats = (cand: Card[]) => {
    const r = checkType(cand);
    return canBeat(r, last).ok ? r : null;
  };
  const pick = (cands: Card[][]) => {
    let best: { rule: Rule; cards: Card[] } | null = null;
    for (const c of cands) {
      const cards = c.filter(Boolean);
      if (!cards.length) continue;
      const r = beats(cards);
      if (r && (!best || r.score < best.rule.score)) best = { rule: r, cards };
    }
    return best?.cards ?? null;
  };

  const need = last?.size ?? 1;
  const cands: Card[][] = [];

  if (!last || need === 1) cands.push(...panels.map((p) => byPanel.get(p)!.slice(0, 1)));
  if (!last || need === 2) cands.push(...panels.filter((p) => byPanel.get(p)!.length >= 2).map((p) => byPanel.get(p)!.slice(0, 2)));
  if (!last || need === 3) cands.push(...panels.filter((p) => byPanel.get(p)!.length >= 3).map((p) => byPanel.get(p)!.slice(0, 3)));

  // 三带一 / 三带二
  if (!last || need === 4 || need === 5) {
    for (const p of panels.filter((x) => byPanel.get(x)!.length >= 3)) {
      const kickerPanels = panels.filter((x) => x !== p);
      if (need === 4 && kickerPanels.length) cands.push([...byPanel.get(p)!.slice(0, 3), ...byPanel.get(kickerPanels[0])!.slice(0, 1)]);
      if (need === 5) {
        for (const k of kickerPanels.filter((x) => byPanel.get(x)!.length >= 2)) {
          cands.push([...byPanel.get(p)!.slice(0, 3), ...byPanel.get(k)!.slice(0, 2)]);
        }
      }
    }
  }

  // 顺子（连续单张，长度 = need）
  if (last && need >= 5 && last.type === 'SINGLE_STRAIGHT') {
    for (let start = 3; start + need - 1 <= 14; start++) {
      const seq: Card[] = [];
      let ok = true;
      for (let p = start; p < start + need; p++) {
        const c = byPanel.get(p);
        if (!c?.length) { ok = false; break; }
        seq.push(c[0]);
      }
      if (ok) cands.push(seq);
    }
  }

  // 炸弹 / 王炸兜底
  if (last) {
    cands.push(...panels.filter((p) => byPanel.get(p)!.length === 4).map((p) => byPanel.get(p)!));
    const sk = byPanel.get(16)?.[0];
    const bk = byPanel.get(17)?.[0];
    if (sk && bk) cands.push([sk, bk]);
  }

  return pick(cands);
}
