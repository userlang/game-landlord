/**
 * 宽容解析后端 data 字段。
 *
 * 后端有三种格式（见 PROTOCOL.md §3）：
 *   1. 真 JSON          —— Gson 序列化，如 [{"pokerPanel":"PANEL_3","pokerType":"SPADE"}]
 *   2. Map.toString()   —— {roomId=1, roomType=PVP}
 *   3. Map.toString() + 手写引号 —— {"roomId"="1", " current_score"="3"}，且值里可能内嵌真 JSON
 *
 * 策略：先 JSON.parse，失败则用递归下降解析 Java 风格 map/list。
 */

type Value = string | number | boolean | null | Value[] | ValueObject;

/** 用 interface 承接递归，type alias + Record<> 会让 TS 判定为循环引用。 */
interface ValueObject {
  [key: string]: Value;
}

const BARE_END = new Set([',', '}', ']']);

class Reader {
  constructor(readonly s: string, public i = 0) {}
  peek(): string {
    return this.s[this.i] ?? '';
  }
  eof(): boolean {
    return this.i >= this.s.length;
  }
  skipSpaces(): void {
    while (/\s/.test(this.peek())) this.i++;
  }
  /**
   * 引号字符串，内部支持 \" 转义。
   *
   * 注意：后端把 Gson 产出的 JSON 直接作为 map value（req.put("\"dipaiPokers\"", json)），
   * Java 不会给这种 value 加外层引号，所以内嵌数组走的是 parseContainer 而不是这里。
   */
  readQuoted(): string {
    const q = this.peek();
    this.i++; // opening quote
    let out = '';
    while (!this.eof()) {
      const c = this.peek();
      if (c === '\\' && this.s[this.i + 1] !== undefined) {
        out += this.s[this.i + 1];
        this.i += 2;
        continue;
      }
      this.i++;
      if (c === q) break;
      out += c;
    }
    return out;
  }
  /** 裸 token：读到本层结束的 , } ] 为止。 */
  readBare(): string {
    let out = '';
    let depth = 0;
    while (!this.eof()) {
      const c = this.peek();
      if (c === '{' || c === '[') depth++;
      if (c === '}' || c === ']') {
        if (depth === 0) break;
        depth--;
      }
      if (depth === 0 && BARE_END.has(c)) break;
      out += c;
      this.i++;
    }
    return out.trim();
  }
}

function coerce(token: string): Value {
  if (token === 'null') return null;
  if (token === 'true') return true;
  if (token === 'false') return false;
  if (token !== '' && /^-?\d+(\.\d+)?$/.test(token)) return Number(token);
  return token;
}

/** key 可能带引号或前导空格（后端 req.put("\" current_score\"", ...)）。 */
function normalizeKey(raw: string): string {
  return raw.replace(/^"|"$/g, '').trim();
}

function parseContainer(r: Reader): Value {
  const isList = r.peek() === '[';
  r.i++; // { or [
  if (isList) {
    const arr: Value[] = [];
    for (;;) {
      r.skipSpaces();
      if (r.eof()) break;
      if (r.peek() === ']') {
        r.i++;
        break;
      }
      arr.push(parseEntry(r));
      r.skipSpaces();
      if (r.peek() === ',') r.i++;
    }
    return arr;
  }

  const obj: Record<string, Value> = {};
  for (;;) {
    r.skipSpaces();
    if (r.eof()) break;
    if (r.peek() === '}') {
      r.i++;
      break;
    }
    // key
    let key: string;
    if (r.peek() === '"' || r.peek() === "'") key = r.readQuoted();
    else if (/[a-zA-Z_$]/.test(r.peek())) {
      // 裸 key：读到 = 或 : 为止
      let out = '';
      while (!r.eof() && r.peek() !== '=' && r.peek() !== ':' && r.peek() !== ',') {
        out += r.peek();
        r.i++;
      }
      key = out;
    } else key = r.readBare();

    r.skipSpaces();
    if (r.peek() === '=' || r.peek() === ':') r.i++;
    r.skipSpaces();

    const value = parseEntry(r);
    obj[normalizeKey(key)] = value;

    r.skipSpaces();
    if (r.peek() === ',') r.i++;
  }
  return obj;
}

function parseEntry(r: Reader): Value {
  r.skipSpaces();
  const c = r.peek();
  if (c === '{' || c === '[') return parseContainer(r);
  if (c === '"' || c === "'") {
    const s = r.readQuoted();
    r.skipSpaces();
    // {"a"="b"} 里 value 后可能紧跟 " 开头的下一段，这里已消费完毕
    return s;
  }
  const token = r.readBare();
  // 裸 token 后面可能其实是个未加引号的 JSON 片段（少见），再试一次
  if (token.startsWith('{') || token.startsWith('[')) {
    const nested = parseLenient(token);
    if (nested !== undefined) return nested;
  }
  return coerce(token);
}

/** 解析失败返回 undefined，让调用方决定兜底。 */
export function parseLenient(data: string | null | undefined): Value | undefined {
  if (data === null || data === undefined) return undefined;
  const text = String(data).trim();
  if (text === '') return undefined;
  try {
    return JSON.parse(text) as Value;
  } catch {
    /* 继续用 Java-map 解析 */
  }
  if (text[0] === '{' || text[0] === '[') {
    try {
      return parseContainer(new Reader(text));
    } catch {
      return undefined;
    }
  }
  return text;
}

export function parseObject(data: string | null | undefined): Record<string, Value> {
  const v = parseLenient(data);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Value>) : {};
}

export function parseArray(data: string | null | undefined): Value[] {
  const v = parseLenient(data);
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    // 极端兜底：正则抓出所有 {...}
    const out: Value[] = [];
    for (const m of v.matchAll(/\{[^{}]*\}/g)) {
      const p = parseLenient(m[0]);
      if (p) out.push(p);
    }
    return out;
  }
  return [];
}

export function str(v: unknown): string {
  if (v === undefined || v === null) return '';
  return String(v);
}

export function num(v: unknown, fallback = 0): number {
  if (v === undefined || v === null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
