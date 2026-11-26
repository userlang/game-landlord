# 斗地主前端

纯 TypeScript + Vite 的 WebSocket 客户端，零运行时依赖（构建产物 33 KB JS / 12 KB CSS），
对接本仓库的 Java + Netty 后端。

```
src/
  protocol/   codes.ts 枚举名 · parse.ts 宽容解析（后端 data 有三种格式）
  net/        transport.ts 连接/重连/心跳 · timers.ts 环境无关定时器
  game/       cards.ts 牌模型与图片映射 · rules.ts 牌型识别（复刻 PokerHelper）
  state/      store.ts 状态机，协议缺陷都在这里吸收
  ui/         h.ts 极简 hyperscript · views.ts 各阶段视图
  main.ts     装配与渲染
  styles.css  视觉层
mock/server.ts   Node 模拟服务端（无 JRE 也能跑通全流程）
scripts/         parse.test.ts · flow.test.ts · ui.shots.ts
PROTOCOL.md      协议对接文档，含后端缺陷清单与建议补丁
```

## 跑起来

### 方式一：连真实 Java 后端（推荐）

```bash
./run-backend.sh          # 终端 A：编译并启动 Netty 后端，ws://0.0.0.0:8085/ratel
npm install && npm run dev # 终端 B：http://127.0.0.1:5173
```

直接打开 http://127.0.0.1:5173/ 即可 —— vite 已把 `/ratel` 代理到后端 8085（见 `vite.config.ts`），
前端默认连同源地址，不用拼 `?url=`。`run-backend.sh` 优先用 mvn 解析依赖，拉不到时退回 javac + `~/.m2` 缓存。

> 真实后端**没有机器人**，房间要 3 个真人才能开局。单人测试用内置 bot 陪打：
> 浏览器里点「创建房间」拿到 roomId 后，另开终端 `node scripts/bots.mjs --room <roomId> --count 2`。

### 方式二：纯前端自测（无需 Java）

```bash
npm run mock     # 终端 A：ws://localhost:8080/ratel（含 2 个机器人，单人可玩）
npm run dev      # 终端 B：http://localhost:5173
```

连别的后端用 `?url=` 覆盖：`http://localhost:5173/?url=ws://192.168.1.20:8080/ratel`。

### 端到端验证脚本

`node scripts/e2e-real.mjs` 会拉起真实浏览器 + 2 个 bot，连真实后端打完整一局并截图，
用于验证出牌广播补丁确实送达前端（`enhanced: true`）。前提：后端 8085 与 vite 5173 已在跑。

## 两种协议模式

> 注：本仓库后端**已打上 §6.1 出牌广播补丁**，所以连真实后端默认就是增强模式
> （顶栏显示「协议 · 出牌广播」）。下表描述的是补丁前后的差别。

后端 `CODE_GAME_POKER_PLAY` 原本只把出牌结果推给**出牌者本人**，且不含牌面
（`PROTOCOL.md` §6.1）。补丁后改为广播全房间并带牌面：

| 模式 | 触发条件 | 能看到 | 看不到 |
| --- | --- | --- | --- |
| 基础 | 未打补丁的后端 | 轮到谁、谁不出 | 对手打出的牌、对手手数、无法自动推进回合 |
| 增强 | 打了补丁（含本仓库后端） | 全部 | — |

前端自动探测：收到带 `played/remain/sellerId` 的推送即切到增强模式，顶栏 chip 同步变化。
`npm run mock` 跑的是基础模式（复刻未打补丁的行为），`npm run mock:strict` 跑增强模式。

## 测试

```bash
npm run test          # 全量：parse 10 例 + flow 基础 28 例 + flow 增强 27 例
npm run test:parse    # 只测解析：Java map / 引号 / 前导空格 key / 裸 JSON 内嵌
npm run test:flow     # 只测流程（基础协议）
npm run test:flow:strict
npm run build         # tsc --noEmit + vite build
npm run ui            # Chrome 真实 DOM 冒烟测试，截图输出到 .shots/
```

`test:flow` 会自己拉起 `mock/server.ts`，无需额外服务。

## 交互

- 单击选牌，**双击**选中同点数全部（快速凑对子/三张/炸弹）
- `Enter` 出牌 · `空格` 不出 · `H` 提示
- 提示会给出**能压过上家**的最小组合，无解时直接提示「只能不出」
- 出牌是乐观提交：服务端拒绝（牌型不合法/管不上/顺序错）时**手牌自动回滚**

## 已知的前端侧妥协

都写在 `PROTOCOL.md` §6，这里只列结论：

1. **叫分需要手动确认「轮到我」** —— 后端不下发首个叫分者。
2. **座位左右靠推断** —— 后端不说谁在你左边；前端用 `(clientId → nextClientId)` 边
   重建 turn ring，并按后端 `main_postion` 的 `pre→left / next→right` 约定校验。
3. **结算分数不含翻倍** —— 后端不下发 `scoreRate`，炸弹/春天只影响服务端内部计算。
4. **房间人数靠轮询** —— `CODE_GAME_READY` 群发有缺陷（§6.2），不依赖它。

牌型判定与后端 `PokerHelper` 逐分支对齐，包括两处后端特性：顺子统一归为
`SINGLE_STRAIGHT`、`parseScore` 对顺子返回 `-1`（导致顺子之间互相压不过）。
前端**照抄而不纠正**，否则本地预校验会和服务端判定不一致，出现「前端说能出、服务端拒绝」。
