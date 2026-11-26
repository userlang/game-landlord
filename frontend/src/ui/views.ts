import { cardImage, cardLabel, type Card } from '../game/cards';
import { RULE_LABELS } from '../game/rules';
import type { PlayerState, Seat, Store } from '../state/store';
import { backEl, cardEl, h } from './h';

/* ─────────────────────── 昵称 ─────────────────────── */

export function viewNickname(onDone: (name: string) => void): HTMLElement {
  const input = h('input', {
    type: 'text', maxlength: '10', placeholder: '1-10 个字符', autofocus: 'true',
  }) as HTMLInputElement;
  const submit = () => {
    const v = input.value.trim();
    if (v) onDone(v);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });
  return h('div', { class: 'modal' }, [
    h('h3', { text: '设置昵称' }),
    h('p', { text: '连接已建立，服务端分配了 clientId。昵称同时作为房间房主名。' }),
    input,
    h('div', { class: 'foot' }, [h('button', { class: 'btn primary', onclick: submit, text: '进入大厅' })]),
  ]);
}

/* ─────────────────────── 大厅 ─────────────────────── */

export function viewLobby(store: Store, act: {
  create: () => void; join: (id: number) => void; refresh: () => void;
}): HTMLElement {
  const rooms = store.rooms.length
    ? h('div', { class: 'rooms' }, store.rooms.map((r) => {
        const full = r.roomClientCount >= 3;
        return h('div', { class: 'room' }, [
          h('span', { class: 'rid', text: `#${r.roomId}` }),
          h('span', { class: 'owner', text: `房主 ${r.roomOwner || '—'}` }),
          h('span', { class: `cnt ${full ? 'full' : ''}`, text: `${r.roomClientCount}/3 · ${r.roomType}` }),
          full
            ? h('button', { class: 'btn sm', disabled: true, text: '已满' })
            : h('button', { class: 'btn sm primary', text: '加入', onclick: () => act.join(r.roomId) }),
        ]);
      }))
    : h('div', { class: 'empty', text: '暂无房间，创建一个开始对战吧' });

  return h('div', { class: 'panel' }, [
    h('h2', { text: '对战大厅' }),
    h('p', { class: 'desc', text: `身份 ${store.nickname || '—'} · clientId ${store.clientId}。列表来自 CODE_GET_ROOMS → CODE_SHOW_ROOMS。` }),
    h('div', { class: 'rowbtns' }, [
      h('button', { class: 'btn primary', onclick: act.create, text: '创建房间' }),
      h('button', { class: 'btn', onclick: act.refresh, text: '刷新列表' }),
    ]),
    rooms,
  ]);
}

/* ─────────────────────── 房间等待 ─────────────────────── */

export function viewRoom(store: Store, act: { ready: () => void; exit: () => void }): HTMLElement {
  const ids = [store.clientId, ...[...store.players.keys()].filter((x) => x !== store.clientId)];
  const slots = [0, 1, 2].map((i) => {
    const id = ids[i] ?? 0;
    const p = id ? store.player(id) : null;
    const mine = i === 0;
    return h('div', { class: `slot ${mine ? 'me' : ''}` }, [
      h('div', { class: 'nick', text: p?.nickname || (mine ? store.nickname : '等待玩家…') }),
      h('div', { class: 'state', text: mine ? '（你）' : id ? '已入座' : '空位' }),
    ]);
  });
  return h('div', { class: 'panel' }, [
    h('h2', { text: `房间 #${store.roomId || '?'}` }),
    h('p', { class: 'desc', text: '三人到齐并全部准备后服务端自动发牌。后端 CODE_GAME_READY 存在群发缺陷（PROTOCOL.md §6.2），人数以房间列表为准。' }),
    h('div', { class: 'seats-grid' }, slots),
    h('div', { class: 'rowbtns' }, [
      h('button', { class: 'btn primary', onclick: act.ready, text: '准备 / 取消准备' }),
      h('button', { class: 'btn danger', onclick: act.exit, text: '离开房间' }),
    ]),
  ]);
}

/* ─────────────────────── 牌桌 ─────────────────────── */

/** 地主定了就用地主图，否则（含叫分阶段）一律农民图；左右各用各的素材。 */
function avatarSrc(store: Store, seat: Seat, p: PlayerState): string {
  const isLord = store.landlordId !== 0 && p.clientId === store.landlordId;
  return `/avatars/${seat}-${isLord ? 'landlord' : 'farmer'}.png`;
}

function seatCard(store: Store, seat: Seat, active: boolean): HTMLElement {
  const p = store.seatView(seat);
  const known = store.landlordId !== 0;
  const isLord = known && p.clientId === store.landlordId;
  const tags: HTMLElement[] = [];
  if (known && p.clientId) tags.push(h('span', { class: `tag ${isLord ? 'landlord' : 'farmer'}`, text: isLord ? '地主' : '农民' }));
  if (p.remain !== null) tags.push(h('span', { class: 'tag count', text: `${p.remain} 张` }));
  const name = seat === 'self'
    ? `${store.nickname || '你'}（你）`
    : p.nickname || (p.clientId ? `玩家 #${p.clientId}` : '等待中');
  // 左右座位用角色头像；自己的座位（底部）不用头像，只保留文字标记。
  const avatar = seat === 'self'
    ? null
    : h('div', { class: 'avatar' }, [h('img', { src: avatarSrc(store, seat, p), alt: '' })]);
  return h('div', { class: `seat ${active ? 'turn' : ''}` }, [
    h('div', { class: 'row' }, [
      avatar,
      h('div', { class: 'who' }, [
        h('div', { class: 'nick', text: name }),
        h('div', { class: 'tags' }, tags),
      ]),
    ]),
  ]);
}

function pile(store: Store, seat: Seat): HTMLElement {
  const p = store.seatView(seat);
  const label = seat === 'self' ? '你' : p.nickname || '—';
  const rule = p.lastPlayed?.length ? store.ruleLabelFor(p.lastPlayed) : '';
  const body: HTMLElement[] = [];
  if (p.passed) body.push(h('div', { class: 'pass', text: '不出' }));
  else if (p.lastPlayed?.length) {
    body.push(h('div', { class: 'cards' }, p.lastPlayed.map((c: Card) =>
      cardEl(cardImage(c), 'tiny fly', cardLabel(c)))));
  }
  // 底部（自己）不用头像，只用文字标记地主 / 农民。
  const role = seat === 'self' && store.landlordId !== 0
    ? h('span', {
        class: `tag ${store.landlordId === p.clientId ? 'landlord' : 'farmer'}`,
        text: store.landlordId === p.clientId ? '地主' : '农民',
      })
    : null;
  return h('div', { class: 'pile' }, [
    h('div', { class: 'who' }, [h('b', { text: label }), role, rule ? h('span', { text: rule }) : null]),
    ...body,
  ]);
}

export interface TableActions {
  toggle: (i: number) => void; group: (panel: number) => void;
  play: () => void; pass: () => void; hint: () => void; clear: () => void;
  call: (score: number) => void; unlock: () => void; claim: () => void;
}

let lastDealNonce = -1;

export function viewTable(store: Store, act: TableActions): HTMLElement {
  // 只有真的换了新的一手牌才播放发牌动画；否则每次状态更新都会重播，
  // 在上一手牌还在淡出时留下残影。
  const animateDeal = store.dealNonce !== lastDealNonce;
  lastDealNonce = store.dealNonce;
  const electing = store.phase === 'electing';
  const myTurn = store.canAct;

  const hand = h('div', { class: 'hand' }, store.hand.map((c, i) => {
    const el = cardEl(cardImage(c), store.selected.has(i) ? 'sel' : '', cardLabel(c));
    if (animateDeal) {
      el.classList.add('deal');
      el.style.animationDelay = `${Math.min(i, 20) * 22}ms`;
    }
    el.addEventListener('click', () => act.toggle(i));
    el.addEventListener('dblclick', () => act.group(c.panel));
    return el;
  }));

  const dock: HTMLElement[] = [hand];

  if (electing) {
    // 轮到自己才给叫分按钮。新后端会广播随机首发者并逐家推进回合，
    // 抢先叫会被服务端拒绝，所以不给「手动解锁」按钮。
    // 但旧后端从不广播首发者 → turnId 恒为 0、canCall 永远 false，
    // 不给兜底按钮就彻底死锁，此时才显示「轮到我叫分」。
    const btns = store.canCall
      ? [0, 1, 2, 3].map((sc) => h('button', {
          class: `btn ${sc ? 'primary' : 'ghost'}`,
          disabled: sc !== 0 && sc <= store.myCall,
          text: sc ? `叫 ${sc} 分` : '不叫',
          onclick: () => act.call(sc),
        }))
      : store.electAnnounced
        ? []
        : [h('button', { class: 'btn primary', onclick: act.unlock, text: '轮到我叫分' })];
    const turnSeat = store.turn ?? 'right';
    const turnName = turnSeat === 'self' ? '你' : store.seatView(turnSeat).nickname || '对手';
    dock.unshift(h('div', { class: 'actions' }, [
      h('span', {
        class: 'hintline',
        html: store.canCall
          ? '<b>叫分阶段</b> · 轮到你 · 叫 3 分立即当地主，叫分需高于全场最高'
          : store.electAnnounced
            ? `<b>叫分阶段</b> · 随机由 <b>${turnName}</b> 先叫，逐家推进`
            : '<b>叫分阶段</b> · 旧后端未下发首发者，轮到你时点右侧按钮',
      }),
      ...btns,
    ]));
  } else {
    const check = store.playCheck;
    const rule = store.selectionRule;
    const chosen = store.selectedCards.length > 0;
    let status: string;
    if (chosen) {
      status = `${rule ? RULE_LABELS[rule.type] : '非法'} · ${
        check.ok ? '可出' : `<span class="bad">${check.reason ?? ''}</span>`}`;
    } else if (store.enhanced) {
      status = myTurn ? '<b>轮到你出牌</b>' : `<b>等待 ${store.seatView(store.turn ?? 'right').nickname || '对手'} 出牌…</b>`;
    } else {
      status = '<b>基础协议</b> · 对手出牌不会推送（§6.1），轮到你时点「轮到我」，服务端仍是权威';
    }

    dock.push(h('div', { class: 'actions' }, [
      h('button', {
        class: 'btn primary', disabled: !myTurn || !check.ok,
        onclick: act.play, text: '出牌',
      }),
      h('button', {
        class: 'btn', disabled: !myTurn || !store.canPass,
        onclick: act.pass, text: '不出',
      }),
      h('button', { class: 'btn', disabled: !myTurn, onclick: act.hint, text: '提示' }),
      h('button', {
        class: 'btn ghost sm', disabled: !store.selected.size,
        onclick: act.clear, text: '清空',
      }),
      !store.enhanced && store.turn !== 'self'
        ? h('button', { class: 'btn sm', onclick: act.claim, text: '轮到我 →' })
        : null,
    ].filter(Boolean) as HTMLElement[]));
    dock.push(h('div', { class: 'hintline', html: status }));
  }

  const dipai = store.dipai.length
    ? store.dipai.map((c) => cardEl(cardImage(c), 'tiny', cardLabel(c)))
    : [backEl('tiny'), backEl('tiny'), backEl('tiny')];

  const landlordFirst = store.landlordId !== 0 && store.turn === null;

  return h('div', { class: 'table' }, [
    h('div', { class: 'mid' }, [
      seatCard(store, 'left', store.turn === 'left'),
      h('div', { class: 'center' }, [
        h('div', { class: 'dipai' }, [
          h('div', { class: 'label', text: '底牌' }),
          h('div', { class: 'cards' }, dipai),
        ]),
        landlordFirst && store.landlordSeat !== 'self'
          ? h('div', { class: 'hintline', html: `地主先出 · <b>${store.seatView(store.landlordSeat ?? 'right').nickname}</b>` })
          : null,
        h('div', { class: 'played' }, [pile(store, 'left'), pile(store, 'right'), pile(store, 'self')]),
      ]),
      seatCard(store, 'right', store.turn === 'right'),
    ]),
    h('div', { class: 'hand-dock' }, dock),
  ]);
}

/* ─────────────────────── 结算 ─────────────────────── */

const CONFETTI_COLORS = ['#f0c860', '#5fe3a1', '#ff6b6b', '#ffffff', '#8ad7ff'];

export function viewResult(store: Store, act: { again: () => void; exit: () => void }): HTMLElement {
  const r = store.result;
  if (!r) return h('div');
  const confetti = r.iWon
    ? h('div', { class: 'confetti' }, Array.from({ length: 70 }, () => {
        const el = h('i');
        el.style.setProperty('left', `${Math.random() * 100}%`);
        el.style.setProperty('background', CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)]);
        el.style.setProperty('animation-duration', `${1.6 + Math.random() * 2.2}s`);
        el.style.setProperty('animation-delay', `${Math.random() * 0.9}s`);
        return el;
      }))
    : null;
  const estimate = r.score;
  return h('div', { class: 'panel result' }, [
    confetti,
    h('div', { class: `verdict ${r.iWon ? '' : 'lose'}`, text: r.iWon ? '胜 利' : '失 利' }),
    h('div', { class: `delta ${estimate > 0 ? 'up' : 'down'}`, text: `${estimate > 0 ? '+' : ''}${estimate}` }),
    h('p', {
      class: 'desc',
      text: `赢家 ${r.winnerName} · 底分 ${store.baseScore || 3} · ${store.landlordId === store.clientId ? '你是地主' : '对手是地主'}${r.scoreIsServer ? '' : ' · 分数为本地估算'}`,
    }),
    h('div', { class: 'rowbtns', style: 'justify-content:center' }, [
      h('button', { class: 'btn primary', onclick: act.again, text: '再来一局' }),
      h('button', { class: 'btn ghost', onclick: act.exit, text: '回到大厅' }),
    ]),
    h('p', { class: 'note', text: r.note }),
  ]);
}

/* ─────────────────────── 连接失败 ─────────────────────── */

export function viewOffline(url: string, retry: () => void): HTMLElement {
  return h('div', { class: 'panel offline' }, [
    h('h2', { text: '无法连接服务端' }),
    h('p', { class: 'desc', text: '请确认 Netty 服务已启动，或改用内置的 Node 模拟服务端（npm run mock）。' }),
    h('div', { class: 'code', text: url }),
    h('div', { class: 'rowbtns', style: 'justify-content:center' }, [
      h('button', { class: 'btn primary', onclick: retry, text: '重新连接' }),
    ]),
  ]);
}

export type { PlayerState };
