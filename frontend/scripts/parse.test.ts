/**
 * 协议解析测试：覆盖 PROTOCOL.md §3 的三种 data 格式。
 * 运行： npx tsx scripts/parse.test.ts
 */

import assert from 'node:assert/strict';
import { parseArray, parseLenient, parseObject, str, num } from '../src/protocol/parse';

let passed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}\n    ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

console.log('parse.ts');

test('真 JSON 数组（Gson 手牌）', () => {
  const v = parseLenient('[{"pokerPanel":"PANEL_3","pokerType":"SPADE"}]') as object[];
  assert.equal(v.length, 1);
  assert.equal((v[0] as Record<string, string>).pokerPanel, 'PANEL_3');
});

test('Map.toString：数字/枚举还原', () => {
  const o = parseObject('{roomId=1, roomOwner=3, roomClientCount=2, roomType=PVP}');
  assert.equal(num(o.roomId), 1);
  assert.equal(str(o.roomOwner), '3');
  assert.equal(num(o.roomClientCount), 2);
  assert.equal(str(o.roomType), 'PVP');
});

test('Map.toString 列表（房间列表）', () => {
  const arr = parseArray('[{roomId=1, roomClientCount=2}, {roomId=2, roomClientCount=1}]');
  assert.equal(arr.length, 2);
  assert.equal(num((arr[1] as Record<string, unknown>).roomId), 2);
});

test('手写引号风格 + key 前导空格', () => {
  const o = parseObject('{"roomId"="1", " current_score"="3", " current_nickname"="小明"}');
  assert.equal(str(o.roomId), '1');
  assert.equal(str(o['current_score']), '3');
  assert.equal(str(o['current_nickname']), '小明');
});

test('手写引号 key + 裸 JSON value（CODE_GAME_LANDLORD_CONFIRM）', () => {
  // 后端写法：req.put("\"dipaiPokers\"", s) —— key 带引号，value 是裸 JSON（不加外层引号）
  const inner = '[{"pokerPanel":"PANEL_14","pokerType":"HEART"},{"pokerPanel":"PANEL_3","pokerType":"SPADE"}]';
  const o = parseObject(`{"roomId"="1", "dipaiPokers"=${inner}, "main_postion"="left"}`);
  assert.equal(str(o.roomId), '1');
  assert.equal(str(o.main_postion), 'left');
  const cards = o.dipaiPokers as unknown[];
  assert.ok(Array.isArray(cards), `dipaiPokers 应解析为数组，实际 ${typeof cards}`);
  assert.equal(cards.length, 2);
  assert.equal((cards[0] as Record<string, string>).pokerPanel, 'PANEL_14');
});

test('CODE_GAME_READY 的空格 key', () => {
  const o = parseObject('{ allReady= true }');
  assert.equal(str(o.allReady), 'true');
});

test('叫分事件缺字段（highestScore=0 时无 preClientId）', () => {
  const o = parseObject('{roomId=1, preClientNickname=机器人1, nextClientNickname=小明, nextClientId=3, highestScore=0}');
  assert.equal(num(o.preClientId, -1), -1);
  assert.equal(num(o.highestScore), 0);
  assert.equal(str(o.nextClientNickname), '小明');
});

test('纯文本 data', () => {
  assert.equal(str(parseLenient('创建房间或加入房间')), '创建房间或加入房间');
  assert.equal(num(parseLenient('7')), 7);
});

test('null / 空串', () => {
  assert.equal(parseLenient(null), undefined);
  assert.equal(parseLenient(''), undefined);
  assert.deepEqual(parseObject(null), {});
});

test('JSON 优先：不会被 map 解析器破坏', () => {
  const o = parseObject('{"a":"1","b":[1,2]}') as Record<string, unknown>;
  assert.equal(o.a, '1');
  assert.deepEqual(o.b, [1, 2]);
});

console.log(`\n${passed} 个用例通过`);
