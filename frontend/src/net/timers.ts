/**
 * 环境无关的定时器 / WebSocket 出口。
 *
 * 浏览器里就是 window 上的原生实现；Node（≥22 自带全局 WebSocket）里可以直接驱动
 * Store 与 Transport，scripts/flow.test.ts 因此能端到端测试真实客户端代码，
 * 而不是另写一份「测试专用」的简化实现。
 */

export type TimerHandle = ReturnType<typeof setTimeout>;

export const setTimer = (fn: () => void, ms: number): TimerHandle => setTimeout(fn, ms);

export const setRepeat = (fn: () => void, ms: number): TimerHandle => setInterval(fn, ms);

export const clearTimer = (handle: TimerHandle | null): void => {
  if (handle === null) return;
  clearTimeout(handle);
};

export const clearRepeat = (handle: TimerHandle | null): void => {
  if (handle === null) return;
  clearInterval(handle);
};

export const now = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

/** Node 与浏览器都有全局 WebSocket，这里只做类型收窄。 */
export function openSocket(url: string): WebSocket {
  const Ctor = (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
  if (!Ctor) throw new Error('当前环境没有全局 WebSocket');
  return new Ctor(url);
}
