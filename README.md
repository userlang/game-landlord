<div align="center">

# 🃏 斗地主 · Game Landlord

**Java + Netty 后端 · TypeScript + Vite 前端 · WebSocket 实时对战**

一张夜景牌桌，三个座位，54 张牌 —— 从发牌、叫分、抢地主到炸弹翻倍，全流程实时对战。

![Java](https://img.shields.io/badge/Java-8-orange?logo=openjdk&logoColor=white)
![Netty](https://img.shields.io/badge/Netty-4.1.89-red?logo=netty&logoColor=white)
![WebSocket](https://img.shields.io/badge/WebSocket-实时通信-blue?logo=socketdotio&logoColor=white)
![Maven](https://img.shields.io/badge/Maven-3-C71A36?logo=apachemaven&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=nodedotjs&logoColor=white)
![License](https://img.shields.io/badge/License-Apache%202.0-green)

![对战画面](image/5玩家正在对战.png)

</div>

---

## ✨ 特性一览

| | |
|---|---|
| ⚡ **实时对战** | Netty WebSocket 事件驱动，出牌、叫分、结算毫秒级推送 |
| 🧠 **17 种牌型** | 单牌到四顺带对，比牌算法逐分支对齐，前后端判定一致 |
| 💣 **翻倍体系** | 炸弹 ×2、火箭 ×2、春天 ×2，房间分实时叠加 |
| 🎨 **夜景牌桌** | 3D 场景背景、角色头像、发牌/出牌动画、胜利彩带 |
| 📦 **零依赖前端** | 纯 TypeScript 手写渲染层，构建产物 ~34 KB JS |
| 🤖 **机器人陪打** | 内置 bot 驱动，单人也能凑满三缺一开局 |
| 🧪 **可回归** | 协议解析 10 例 + 全流程 28+27 例 + 浏览器端到端截图测试 |

---

## 🎮 对局流程

**① 房主创建房间，等待玩家加入**

![创建房间](image/1创建房间等待玩家加入.png)

**② 玩家在列表中找到心仪的房间**

![寻找房间](image/2玩家寻找房间并加入.png)

**③ 三人入座，准备就绪自动发牌**

![等待第三个人](image/3房主创建好房间一个玩家已经加入房间还在等另一个人.png)

**④ 随机首发叫分 —— 叫 3 分即刻地主，1/2 分逐家轮转**

![叫分](image/4已发发牌等待当前玩家叫分.png)

**⑤ 地主收底牌、先出牌，农民合力围剿**

![对战](image/5玩家正在对战.png)

**⑥ 胜负揭晓，分数落袋**

| 🎉 胜利 | 💧 失败 |
|:---:|:---:|
| ![胜利](image/6胜利的结算画面.png) | ![失败](image/7玩家失败结算画面.png) |

---

## 🛠 技术架构

```
┌─────────────┐   ws:///ratel    ┌──────────────┐   事件反射派发   ┌────────────────────┐
│  浏览器前端  │ ◄──────────────► │ Netty 后端    │ ─────────────► │ ServerEventListener │
│ TS + Vite   │  TextFrame JSON  │ 8080/8085    │                │  CODE_XXX 监听器族    │
│ 零运行时依赖 │                  │ WebSocket    │                │ PokerHelper 规则引擎  │
└─────────────┘                  └──────────────┘                └────────────────────┘
      ▲                                │
      │ /ratel 代理（开发态）            │ 房间/玩家状态全内存
      ▼                                ▼
┌─────────────┐                  ┌──────────────┐
│ vite dev    │                  │ ServerContext │  Room ←→ ClientSide 环形链表
│ 5173        │                  │ 房间·玩家·牌堆 │  静态牌堆 54 张 · 并发加锁
└─────────────┘                  └──────────────┘
```

| 层 | 选型 | 说明 |
|---|---|---|
| 网络 | ![Netty](https://img.shields.io/badge/Netty-red?logo=netty&logoColor=white) `4.1.89` | NioEventLoopGroup + WebSocketServerProtocolHandler，1800s 读空闲心跳 |
| 协议 | JSON 信封 `{code, data, info}` | 枚举名反射定位监听器类，事件即类 |
| 规则 | `PokerHelper` | 洗牌/发牌/17 种牌型识别/比牌/春天与翻倍 |
| 前端 | ![TypeScript](https://img.shields.io/badge/TS-3178C6?logo=typescript&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white) | 手写 hyperscript 渲染，宽容解析后端三种 data 格式 |
| 测试 | ![Node.js](https://img.shields.io/badge/Node-339933?logo=nodedotjs&logoColor=white) | tsx 驱动真实 Store/Transport 端到端跑局，无需浏览器 |

> 协议细节、后端已知缺陷与修复记录，全部写在
> **[frontend/PROTOCOL.md](frontend/PROTOCOL.md)** —— 对接第三方客户端前先读它。

---

## 🎴 玩法规则

**牌型**（17 种，分值递增）

- 💣 特殊：`火箭（王炸）` `炸弹`
- 🎴 基础：`单牌` `对子` `三张`
- 📈 顺子：`单顺(≥5)` `双顺(≥3对)` `三顺(≥2组)` `四顺(≥2组)`
- 🔗 三带：`三带一` `三带对` `飞机带单` `飞机带对`
- 📦 四带：`四带二单` `四带二对` `四顺带单` `四顺带对`

**比牌**：同牌型且同张数时，比最大牌（结束索引）；炸弹压一切非火箭，火箭通吃。

**翻倍**：每出一个炸弹/火箭 ×2；农民一张未出（地主春天）或地主只出一手（农民反春）再 ×2。

**叫分**：随机首发，0/1/2/3 分依次竞叫，叫 3 立即当地主；一圈最高分者成地主并收 3 张底牌；全 0 重新发牌。

---

## 🚀 快速开始

### 一键启动（推荐）

```bash
./start.sh          # 后端 :8085 + 前端 :5173，日志与 PID 在 .run/
./stop.sh           # 全部停止
```

打开 **http://127.0.0.1:5173/** 即玩 —— vite 已把 `/ratel` 代理到后端，无需配置。

<details>
<summary>🤖 一个人怎么开局？（真实后端没有机器人）</summary>

浏览器里点「创建房间」，顶栏出现房间号后，另开终端：

```bash
node frontend/scripts/bots.mjs --room <房间号> --count 2
```

两个机器人即刻入座，凑满三人自动发牌。
</details>

<details>
<summary>☕ 手动跑后端（JDK 8 + Maven）</summary>

```bash
mvn compile
java -cp target/classes:<依赖> lonelylang.com.server.ServerStart 8085
# 或 ./frontend/run-backend.sh 8085（含 classpath 自动组装）
```
</details>

<details>
<summary>🧪 没有 Java 环境，纯前端体验</summary>

```bash
cd frontend && npm install
npm run mock     # Node 模拟服务端（复刻协议行为，内置 2 个机器人）
npm run dev      # 另开终端
```
</details>

### 测试与构建

```bash
cd frontend
npm test              # 解析 10 例 + 流程 28 例 + 增强 27 例
npm run test:flow     # 只跑一个套件
npm run ui            # 浏览器冒烟 + 截图到 .shots/
npm run build         # tsc 检查 + 打包
```

---

## 📂 仓库结构

```
├── src/main/java/          # Netty 后端（ServerStart 入口，event/ 下按事件码一监听器）
├── frontend/               # TS + Vite 前端（src/state 状态机 · src/game 规则镜像）
│   ├── PROTOCOL.md         #   协议权威文档 + 缺陷修复记录
│   ├── mock/               #   Node 模拟服务端（无 Java 可跑通全流程）
│   └── scripts/            #   bots / e2e / 测试
├── image/                  # 界面截图与美术素材
├── start.sh · stop.sh      # 一键启停
└── CLAUDE.md               # AI 协作导引
```

## 🙏 致谢

如果这个项目帮到了你，欢迎 **Star ⭐** 收藏。
Issues 与 PR 都欢迎 —— 特别是把机器人做成后端原生 `CODE_ROOM_CREATE_PVE` 的提案。

## 📄 License

[Apache License 2.0](LICENSE)
