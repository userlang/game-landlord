import { Transport, type TransportStatus } from './net/transport';
import { Store } from './state/store';
import { clear, h } from './ui/h';
import { viewLobby, viewNickname, viewOffline, viewResult, viewRoom, viewTable } from './ui/views';

const params = new URLSearchParams(location.search);
// 默认连同源地址，由 vite 的 /ratel 代理转发到真实 Java 后端（见 vite.config.ts）。
// 直连别的后端用 ?url= 覆盖：?url=ws://192.168.1.20:8080/ratel
const WS_URL = params.get('url') ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ratel`;

const store = new Store();
const transport = new Transport(WS_URL);
store.attachSend((code, data) => transport.send(code, data));

const stage = document.getElementById('stage') as HTMLElement;
const badgeConn = document.getElementById('badge-conn') as HTMLElement;
const badgeRoom = document.getElementById('badge-room') as HTMLElement;
const badgeScore = document.getElementById('badge-score') as HTMLElement;
const badgeMode = document.getElementById('badge-mode') as HTMLElement;
const toastRoot = document.getElementById('toasts') as HTMLElement;
const modalRoot = document.getElementById('modal-root') as HTMLElement;
const logList = document.getElementById('log-list') as HTMLElement;

let lastLogLen = 0;
let lastToastIds = '';

/* ───────────────── 渲染 ───────────────── */

function renderStage(): void {
  clear(stage);
  const act = {
    create: () => store.createRoom(),
    join: (id: number) => store.joinRoom(id),
    refresh: () => store.refreshRooms(),
    ready: () => store.ready(),
    exit: () => store.exitRoom(),
    toggle: (i: number) => store.toggleSelect(i),
    group: (panel: number) => store.selectSamePanel(panel),
    play: () => store.play(),
    pass: () => store.pass(),
    hint: () => store.hint(),
    clear: () => store.clearSelection(),
    call: (score: number) => store.callLandlord(score),
    unlock: () => store.unlockElect(),
    claim: () => store.claimTurn(),
    again: () => store.playAgain(),
  };

  if (store.phase === 'nickname') {
    modalRoot.hidden = false;
    clear(modalRoot);
    modalRoot.appendChild(viewNickname((name) => {
      modalRoot.hidden = true;
      store.setNickname(name);
    }));
    return;
  }
  modalRoot.hidden = true;

  switch (store.phase) {
    case 'connecting':
      stage.appendChild(viewOffline(WS_URL, () => transport.connect()));
      break;
    case 'lobby':
      stage.appendChild(viewLobby(store, act));
      break;
    case 'room':
      stage.appendChild(viewRoom(store, act));
      break;
    case 'electing':
    case 'playing':
      stage.appendChild(viewTable(store, act));
      break;
    case 'over':
      stage.appendChild(viewTable(store, act));
      stage.appendChild(viewResult(store, act));
      break;
  }
}

function renderChips(): void {
  badgeRoom.textContent = store.roomId ? `房间 #${store.roomId}` : '房间 —';
  // 底分只有在叫分事件里才会出现；scoreRate 后端从不下发，不要假装有倍数
  badgeScore.textContent = store.baseScore ? `底分 ${store.baseScore}` : '底分 —';
  badgeMode.textContent = store.enhanced ? '协议 · 出牌广播' : '协议 · 基础';
  badgeMode.classList.toggle('on', store.enhanced);
}

function renderToasts(): void {
  const ids = store.toasts.map((t) => t.id).join(',');
  if (ids === lastToastIds) return;
  lastToastIds = ids;
  clear(toastRoot);
  // 最多同时 3 条，且去重相邻同文案，否则机器人互不出的时候会把底牌整排盖住
  const shown: typeof store.toasts = [];
  for (const t of [...store.toasts].reverse()) {
    if (shown.length >= 3) break;
    if (shown.some((s) => s.text === t.text)) continue;
    shown.push(t);
  }
  for (const t of shown) {
    toastRoot.appendChild(h('div', { class: `toast ${t.tone}`, text: t.text }));
  }
}

function renderLog(): void {
  if (store.log.length === lastLogLen) return;
  lastLogLen = store.log.length;
  clear(logList);
  for (const line of store.log.slice(0, 25)) {
    logList.appendChild(h('li', { text: line }));
  }
}

function render(): void {
  renderStage();
  renderChips();
  renderToasts();
  renderLog();
}

store.subscribe(render);

/* ───────────────── 连接状态 ───────────────── */

let status: TransportStatus = 'connecting';

function paintStatus(): void {
  badgeConn.classList.toggle('ok', status === 'open');
  badgeConn.classList.toggle('bad', status === 'closed' || status === 'error');
  badgeConn.textContent =
    status === 'open' ? '已连接' :
    status === 'connecting' ? '连接中' :
    status === 'closed' ? '已断开（自动重连）' : '连接异常';
  if (status === 'closed' || status === 'error') {
    if (store.phase === 'connecting') renderStage();
  }
}

transport.onStatus((s) => {
  status = s;
  paintStatus();
});

transport.onMessage((msg) => {
  // 后端把失败原因放在 info 里时也一并展示
  store.handle(msg);
  if (msg.info) store.toast(String(msg.info), 'info');
});

paintStatus();
render();
transport.connect();

/* 键盘快捷键：回车出牌、空格不出、H 提示 */
window.addEventListener('keydown', (e) => {
  if (store.phase !== 'playing' || !store.canAct) return;
  if (e.key === 'Enter') { e.preventDefault(); store.play(); }
  if (e.key === ' ') { e.preventDefault(); if (store.canPass) store.pass(); }
  if (e.key.toLowerCase() === 'h') store.hint();
});

/* 调试出口，方便在控制台观察协议 */
(window as unknown as Record<string, unknown>).__landlord = { store, transport, WS_URL };
