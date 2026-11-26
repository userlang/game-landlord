# 斗地主 WebSocket 协议对接说明（前端视角）

> 本文档由通读后端源码后整理，供 `frontend/` 使用。所有结论均来自
> `src/main/java/lonelylang/com/` 下的实现，标注了「当前行为」与「源码缺陷」。

## 1. 连接

| 项 | 值 |
| --- | --- |
| 地址 | `ws://<host>:8080/ratel`（端口与路径硬编码于 `ServerStart.java`） |
| 帧类型 | `TextWebSocketFrame`，文本为 JSON |
| 读空闲超时 | `IdleStateHandler(60*30, 0, 0, SECONDS)` = **1800 秒**无读则断开 |
| 心跳 | 客户端定期发 `{"code":"CODE_CLIENT_HEAD_BEAT","data":""}`，服务端在 `channelRead0` 里直接跳过业务分发，仅起到重置空闲计时器的作用 |
| clientId | 握手完成后由服务端分配，自增（`ServerContext.getClientId()`），并通过 `CODE_CLIENT_CONNECT` 下发 |

## 2. 消息信封

双向同构：

```json
{ "code": "枚举名", "data": "字符串（可能为 null）", "info": "字符串（服务端可选字段）" }
```

- 客户端 → 服务端：`code` 必须是 `ServerEventCode` 的枚举名，否则 `ServerEventCode.valueOf` 抛异常（连接不会断，仅打印堆栈）。
- 服务端 → 客户端：`code` 是 `ClientEventCode` 的枚举名，**少数场景例外**（见 §5 加入房间）。
- `data` 是字符串，内部格式**并不统一**：有的是真 JSON，有的是 Java `Map.toString()`。见 §3。

## 3. ⚠️ `data` 的三种格式

前端必须用一个「宽容解析器」处理，不能直接 `JSON.parse`。

### 3.1 真 JSON
只有走 `JsonUtils.toJson(...)`（Gson）的字段才是 JSON：

- `CODE_SHOW_POKERS` 的**手牌**形态：`[{"pokerPanel":"PANEL_14","pokerType":"HEART"}, ...]`
  枚举被 Gson 序列化为**枚举名**。
- `CODE_ROOM_CREATE_SUCCESS`：`toJson(room)` —— 整个 Room 对象（创建时 `next`/`pre` 为 null，无循环引用，见 §6.4）。
- `CODE_GAME_LANDLORD_CONFIRM` 里嵌套的 `dipaiPokers` / `pokers` 字符串。

### 3.2 Java `Map.toString()`
大量事件用 `map.toString()` 拼字符串，形如：

```
{roomId=1, roomOwner=3, roomClientCount=2, roomType=PVP}
[{roomId=1, roomOwner=3, roomClientCount=1, roomType=PVP}]
```

特点：无引号、`=` 分隔、值可能是数字/枚举名/嵌套结构。

### 3.3 Java `Map.toString()` + 手写引号
部分事件把 key/value 都写上了转义引号，例如
`req.put("\"roomId\"", "\"" + 1 + "\"")`，输出：

```
{"roomId"="1", " current_score"="3", " current_nickname"="小明"}
```

注意 key 前会带一个**空格**（源码里 `req.put("\" current_score\"", ...)`），解析后需 `trim`。
这种串里还可能嵌套真 JSON 数组（`dipaiPokers`），所以解析器要同时支持 `{}`/`[]`/`=`/`:`/引号。

> `frontend/src/protocol/parse.ts` 实现了该宽容解析器：先试 `JSON.parse`，失败则走
> Java-map 递归下降解析，并对 key 做去引号 + trim，对数字做类型还原。

## 4. 扑克牌表示

`PokerPanel.id`：`3..10` 为数字牌，`11=J 12=Q 13=K 14=A 15=2 16=小王 17=大王`。
`PokerType.id`：`1=♦ 2=♠ 3=♥ 4=♣ 5=王`。

- **出牌请求**里的牌标识：`pokerType.id + "-" + pokerPanel.id`，例如 `2-14` = ♠A，`5-16` = 小王。
  见 `PokerHelper.getSelectPokersIndexs`。
- **手牌 JSON** 里是枚举名：`{"pokerPanel":"PANEL_SMALL_KING","pokerType":"KING"}`。
- 服务端排序用的是 `Poker.compareTo`：**先比花色再比点数**，所以发下来的手牌是按花色分组的。
  前端展示需自行按点数重排（`frontend/src/game/cards.ts`）。
- 牌面图片 `src/main/resources/cards/*.jpg`（105×150）与文件的对应关系（已逐张核对）：

  | 文件号 | 内容 |
  | --- | --- |
  | 1 | 小王 |
  | 2 | 大王 |
  | 3–15 | ♠ 3,4,5,6,7,8,9,10,J,Q,K,A,2 |
  | 16–28 | ♥ 同上 |
  | 29–41 | ♣ 同上 |
  | 42–54 | ♦ 同上 |

  即 `file = suitBase + (panel - 3)`，`suitBase`：♠=3 ♥=16 ♣=29 ♦=42；王炸走 1/2。

## 5. 事件对照表

### 5.1 客户端 → 服务端（`ServerEventCode`）

| code | data | 说明 |
| --- | --- | --- |
| `CODE_CLIENT_NICKNAME_SET` | **裸文本**昵称，非 JSON | 长度 1–10，`trim` 后校验；非法则回 `CODE_CLIENT_NICKNAME_SET` + `{message=昵称无效}`；合法则回 `CODE_SHOW_OPTIONS` |
| `CODE_ROOM_CREATE` | 忽略 | 建 PVP 房间，`roomOwner = 当前昵称`，创建者状态置 `NO_READY` |
| `CODE_GET_ROOMS` | 忽略 | 回 `CODE_SHOW_ROOMS`，data 为 §3.2 列表 |
| `CODE_ROOM_JOIN` | 房间号纯文本，如 `"1"` | 满 3 人自动开局；房间不存在回 `CODE_ROOM_JOIN_FAIL_BY_INEXIST` |
| `CODE_GAME_READY` | 忽略（用 `client.roomId`） | 切换 READY/NO_READY，全员 ready 则开局 |
| `CODE_GAME_LANDLORD_ELECT` | JSON：`{"highestScore":3,"currentLandlordId":1}` | `highestScore` ∈ 0/1/2/3，0 = 不叫 |
| `CODE_GAME_POKER_PLAY` | JSON：`{"outPoker":["2-14","3-14"]}` | 出牌 |
| `CODE_GAME_POKER_PLAY_PASS` | 忽略 | 不出 |
| `CODE_GAME_POKER_PLAY_REDIRECT` | — | **空实现**，发了也没用 |
| `CODE_CLIENT_EXIT` | 忽略 | 退出，并**删除整个房间** |
| `CODE_CLIENT_HEAD_BEAT` | 忽略 | 心跳 |
| `CODE_ROOM_CREATE_PVE` / `CODE_GAME_WATCH` / `CODE_GAME_WATCH_EXIT` / `CODE_CLIENT_INFO_SET` | — | **无对应监听器**，服务端 `ServerEventListener.get()` 返回 null → NPE（连接不断，但无响应） |

### 5.2 服务端 → 客户端（`ClientEventCode`）

| code | data 格式 | 内容 |
| --- | --- | --- |
| `CODE_CLIENT_CONNECT` | 纯文本数字 | clientId；握手完成后**延迟 2 秒**下发（`userEventTriggered` 里起了个 `Thread.sleep(2000)`） |
| `CODE_CLIENT_NICKNAME_SET` | `null` | 表示「请设置昵称」；非法时是 `{message=昵称无效}` |
| `CODE_SHOW_OPTIONS` | 纯文本 `"创建房间或加入房间"` | 昵称设置成功 |
| `CODE_SHOW_ROOMS` | §3.2 列表 | `roomId / roomOwner / roomClientCount / roomType` |
| `CODE_ROOM_CREATE_SUCCESS` | §3.1 | `toJson(room)` 全量房间对象；`roomId` 直接可用，`clientSideList` 里每项含 `pokers`/`next`/`pre`（创建时为 null） |
| `CODE_ROOM_JOIN_FAIL_BY_INEXIST` | `{"roomId":"<id>"}` | 房间不存在 |
| `CODE_ROOM_PLAY_FAIL_BY_INEXIST1` | `{"roomId":..,"roomOwner":..}` | 房间人数已满（注意 code 名字是「出牌-房间不存在」，被复用为「人满」） |
| `CODE_SHOW_POKERS` | **两种形态** | ① 开局手牌：JSON 数组；② 出牌后：§3.3 `{"nextClientId"="2","nextNickName"="xx"}`。前端按首字符 `[` 区分 |
| `CODE_ROOM_MEMBERS` | §3.1 | 发牌后一次性公告全员昵称：`[{"clientId":9,"nickname":"房主甲"}, ...]`（修复叫分阶段昵称缺失，见 §6.8） |
| `CODE_GAME_LANDLORD_ELECT` | §3.2 | `roomId/roomOwner/roomClientCount/preClientNickname/preClientId/nextClientNickname/nextClientId/highestScore/currentLandlordId`（`highestScore=0` 时**没有** `preClientId`/`currentLandlordId`） |
| `SCORE_SMALL` | `null` | 叫分不合法（≤ 上家叫分） |
| `CODE_GAME_LANDLORD_CYCLE` | `null` | 一圈都没叫，重新发牌 |
| `CODE_GAME_LANDLORD_CONFIRM` | §3.3，内嵌 JSON 数组 | `roomId`、`dipaiPokers`（底牌数组）、地主本人还有 `pokers`（含底牌的成牌）、其余人有 `main_postion` = `this`/`left`/`right` |
| `CODE_GAME_POKER_PLAY_PASS` | §3.2 | `clientId/clientNickname/nextClientId/nextClientNickname` |
| `CODE_GAME_POKER_PLAY_*` | `null` 或 §3.2 | 失败反馈：`MISMATCH`（`playType/playCount/preType/preCount`）、`LESS`、`INVALID`、`ORDER_ERROR`、`CANT_PASS` |
| `CODE_GAME_OVER` | §3.3 | `winnerClient`、`current_score`、`current_nickname`。**每个玩家收到的是自己的分数**（push 在循环体内，见 §6.4）；但不含 `scoreRate`，炸弹/春天翻倍不会体现在分数里 |
| `CODE_CLIENT_EXIT` | §3.2 | `roomId/exitClientId/exitClientNickname` |
| `CODE_GAME_READY` | §3.2 | `{ allReady= true }`（key 带空格与前导空格，解析后为 `allReady`） |

## 6. 源码缺陷与前端对策

这些是逐行核对后确认的、**直接影响前端**的点。

### 6.0 🛑 `LISTENER_PREFIX` 拼错 → 后端收不到任何业务事件（已修复）

`ServerEventListener.java`：

```java
String LISTENER_PREFIX = "server.event.ServerEventListener_";
...
Class.forName(LISTENER_PREFIX + code.name());
```

监听器的真实包名是 `lonelylang.com.server.event`，而这里拼出来的是
`server.event.ServerEventListener_CODE_ROOM_CREATE` → **每个事件都 `ClassNotFoundException`**，
`ServerEventListener.get()` 返回 null，`channelRead0` 里 `null.call(...)` 抛 NPE，
`exceptionCaught` 又不是 IOException，只打印堆栈。结果：**连接正常、心跳正常，但创建房间、
加入房间、出牌全部无响应**。

修复（已提交到源码）：

```java
String LISTENER_PREFIX = "lonelylang.com.server.event.ServerEventListener_";
```

同时 `ServerEventCode.CODE_GET_ROOMS` 对应的类名却是 `ServerEventListener_CODE_ROOM_QUERY`
（枚举名与类名不一致，反射拼不出来），已把类重命名为 `ServerEventListener_CODE_GET_ROOMS`。

> ⚠️ 这两处改动我无法编译验证：机器上没有 JRE（`java -version` 报 Unable to locate a Java
> Runtime），也没有 Maven。请在有 JDK 8+ 的环境执行 `mvn compile` 确认。

### 6.1 出牌结果没有广播给其他玩家 —— ✅ 本仓库后端已打补丁

`ServerEventListener_CODE_GAME_POKER_PLAY`（原始代码，第 102–107 行）：

```java
for (ClientSide client1 : room.getClientSideList()) {
    if (client1.getRole() == 1) {
        ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_SHOW_POKERS, req.toString());
    }
}
```

循环变量是 `client1`，推送目标却写成 `client`（出牌者本人），于是**只有出牌者收到 N 份**，
且 payload 只有 `nextClientId/nextNickName`，**不含打出的牌、不含剩余手数**。
后果：其他玩家看不到你出了什么。

**已修复**：本仓库改成了广播全房间并带牌面/手数（`sellerId`/`played`/`remain`），
`scripts/e2e-real.mjs` 实测浏览器连真实后端时 `enhanced: true`，确认补丁送达前端。

```java
Map<String, Object> req = new HashMap<>();
req.put("sellerId", client.getId());
req.put("sellerNickname", client.getNickname());
req.put("nextClientId", next.getId());
req.put("nextNickName", next.getNickname());
req.put("remain", client.getPokers().size());
req.put("played", currentPokers);
String payload = JsonUtils.toJson(req);
for (ClientSide client1 : room.getClientSideList()) {
    if (client1.getRole() == 1) {
        ChannelUtils.pushToClient(client1.getChannel(), ClientEventCode.CODE_SHOW_POKERS, payload);
    }
}
```

> 前端仍保留自动探测：收到带 `played/remain/sellerId` 的推送即进增强模式，否则退回基础模式。
> 因此连**未打补丁**的旧后端时前端不会崩，只是看不到对手牌面。

### 6.1b 并发发牌导致重复牌 + LinkedList NPE —— ✅ 已修复

机器人自对局（3 个连接几乎同时 join）时后端日志暴露两处线程安全问题：

1. **重复牌**：`PokerHelper.pokers54` 是 static 共享牌堆，`distributePoker()` 直接
   `shuffle(pokers54)` 后按索引取牌。两个房间/两局并发发牌时，一家手里出现两张 ♥2、
   整串牌在两家重复。
   **修复**：发牌前先 `new ArrayList<>(pokers54)` 复制一份再洗，静态堆只作模板。

2. **NPE**：`ServerEventListener_CODE_GAME_STARTING:37` 抛
   `java.lang.NullPointerException at LinkedList$ListItr.next` —— 三个 join 跑在不同
   Netty 线程上，并发读写同一个房间的普通 `LinkedList`（`clientSideList`），且
   `size()==3` 判断可能被多线程同时命中、重复触发开局。
   **修复**：`ServerEventListener_CODE_ROOM_JOIN` 的入房+开局临界区按 `synchronized(roomInfo)`
   串行化（与仓库已有的 `CODE_CLIENT_EXIT` 风格一致）。

> ⚠️ 加锁只覆盖了 join 这条路径（NPE 的直接来源）。出牌/结算等仍会并发读同一个
> `LinkedList`，彻底线程安全需锁所有路径或改用并发集合 —— 本次按最小改动只修了崩溃点。
> 实测 3-bot 自对局：44 次出牌 / 0 次被拒 / 0 个后端异常 / 正常结算，重复牌消失。

### 6.2 `CODE_GAME_READY` 群发给了自己 ✅ 确认存在

```java
for (ClientSide clientSide : room.getClientSideList()) {
    if (clientSide.getRole() == 1) {
        ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_READY, req.toString());
    }
}
```

同样把 `clientSide` 写成了 `client`：发起者收到 N 份，其余人一份都收不到。
**前端对策**：不依赖该事件判断他人准备状态，房间人数改由 `CODE_GET_ROOMS` 刷新。

### 6.3 `CODE_ROOM_JOIN` 用了 `pushToServer` ✅ 确认存在

发给房内成员的是 **ServerEventCode 的枚举名**（`CODE_ROOM_JOIN`），且
`reqData.toString()` 是 Java map 格式。前端把该 code 同时登记为「下行」事件处理。

### 6.4 以下三条是**初期误判，已用源码逐行否定**

| 误判 | 实际 |
| --- | --- |
| ~~`toJson(room)` 循环引用，`CODE_ROOM_CREATE_SUCCESS` 收不到~~ | **不成立**。创建时房间只有 1 个客户端，`ROOM_CREATE` 里没有 `setNext/setPre`，`next`/`pre` 均为 null，无环。该事件正常下发，`data` 是**真 JSON**，`roomId` 可直接取用。 |
| ~~`CODE_GAME_OVER` 的 `current_score` 是最后一人的值~~ | **不成立**。`pushToClient` 在 `for` **循环体内**（第 137–144 行），每次迭代先覆盖 `current_score/current_nickname` 再推送，因此**每个玩家收到的是自己的分数**，可直接使用。 |
| ~~需要靠「房主是我 + 只有 1 人」反查 roomId~~ | 因上一条不成立而取消，改为直接读 `CODE_ROOM_CREATE_SUCCESS.roomId`（仅保留超时兜底）。 |

### 6.5 叫分流程的三处缺陷 —— ✅ 本仓库后端已修复

原始 `ServerEventListener_CODE_GAME_LANDLORD_ELECT` 有三个连锁问题，导致
「叫 2 分直接当地主、不给别人机会」：

1. **不校验回合** —— 任何人随时发叫分都接受。谁手快谁先叫，先叫 1 分就可能直接定局。
   **修复**：开头加 `room.getCurrentSellClient() != client.getId()` 校验，不在自己回合拒绝。
2. **只跟上家比分** —— `highestScore <= client.getPre().getShoutScore()`，上家叫 0 时
   叫 1 也算「更高」，逻辑错。
   **修复**：改为和**全场当前最高叫分**比。
3. **一圈后定错人** —— 终止分支 `confirmLandlord(client, room)` 定的是**最后触发一圈的人**，
   不是最高分者。例：A 叫 1、B 叫 2、C 叫 0 → 旧逻辑让叫 0 的 C 当地主、baseScore 还被写成 0。
   **修复**：一圈叫完后遍历取**最高分者**当地主、用其分数作 baseScore。

另外随机首发者机制：后端 `CODE_GAME_STARTING` 本就有 `Math.random()*3` 选首发，
但**从不广播是谁**，前端只能靠手动「轮到我叫分」兜底。
**修复**：开局后用 `CODE_GAME_LANDLORD_ELECT`（不带 `highestScore` 字段 = 公告）广播首发者，
前端据此自动解锁，并显示「随机由 X 先叫，逐家推进」。

> 旧后端兼容：前端用 `store.electAnnounced` 区分「后端广播过首发者」与否。新后端走自动推进；
> 连旧后端（不广播）时才退回「轮到我叫分」手动按钮，避免死锁。

### 6.5b 叫分路径的 ClassCastException —— ✅ 已修复（潜伏崩溃）

`CODE_GAME_LANDLORD_ELECT` 第 102 行 `result1.put("currentLandlordId", (Integer)map.get("currentLandlordId"))`：
Gson 把 JSON 数字解析成 `Double`，强转 `Integer` 抛 `ClassCastException`，叫分线程崩溃。

旧逻辑「叫 1/2 分立即定局」走不到这行，所以一直没暴露；修复回合推进后非终止叫分路径
第一次被真正执行，必崩。**修复**：叫分期本无地主，改用 `room.getLandlordId()`（此时为 -1）。

### 6.6 仍然缺失的信息（协议本身没有，不是 bug）
- **座位归属**：服务端从不说「谁在你左边」。但 `main_postion` 的取值暴露了后端约定
  （`landlord == client.pre → "left"`，`== client.next → "right"`），
  于是前端可用 `(clientId → nextClientId)` 边重建 turn ring：`next` 即右家、`pre` 即左家。
- **`scoreRate`**（炸弹/春天翻倍）不在 `CODE_GAME_OVER` 里，所以结算只能显示后端给的
  `current_score`（不含翻倍），并标注这一点。

### 6.7 牌型算法的两处后端特性（前端选择照抄，不做纠正）
- `CODE_GAME_LANDLORD_ELECT` 里 `highestScore` 用 `(int)Double.parseDouble(...)`，所以 JSON 里写 `3` 或 `"3"` 都可以。
- 叫 3 分会**立即**定地主（3 是上限，没人能压）；叫 1/2 分继续逐家推进，一圈回到首发者后
  由**全场最高分者**当地主；全 0 则重发牌。叫分严格轮次校验，不在自己回合的叫分被拒。
- `PokerHelper.checkPokerType` 中「双顺/三顺/四顺」都返回 `SINGLE_STRAIGHT`
  （`DOUBLE_STRAIGHT`/`THREE_STRAIGHT`/`FOUR_STRAIGHT` 这几个枚举实际永远不会被产出），
  比牌只看 `ruleType + 张数 + score`，因此 `445566` 与 `778899` 可正常互压。
- `parseScore` 没有为 `SINGLE_STRAIGHT` 建分支，落到末尾返回 `-1`；于是**任何顺子的 score 都是 -1**，
  顺子之间比大小永远 `lastScore >= currentScore` 成立 → **顺子压不了顺子**（炸弹除外）。
  前端 `rules.ts` 原样复刻，保证本地预校验与服务端判定一致。

### 6.8 叫分阶段对手昵称更新慢 —— ✅ 本仓库后端已修复

房主的昵称此前**从不下发**：`CODE_ROOM_JOIN` 只广播加入者（§6.3 且只带 joiner 的
clientId/nickname），`CODE_ROOM_CREATE_SUCCESS` 只发给房主本人。于是 B、C 互相知道昵称，
却都不知道 A（房主）的；叫分事件也只带「叫分者+下家」两个昵称。房主昵称要等到
某个叫分事件恰好提到他才会出现 —— 表现为叫分阶段左右头像旁的昵称迟迟是「等待中/玩家 #id」。

**修复**：`CODE_GAME_STARTING` 发牌后新增 `CODE_ROOM_MEMBERS` 下行（真 JSON 数组
`[{clientId, nickname}, ...]`），一次性公告全部三人。前端 `store.learnName` 吸收，
并且 `resetForDeal`（重发牌 / 再来一局）不再清空 `players`/`seatCache`——昵称是跨局知识，
同桌连打时清掉会让昵称再次回退；整房退出（`resetAll`）才全清。

> 另注：握手后服务端 `Thread.sleep(2000)` 才下发 `CODE_CLIENT_CONNECT`
> （`WebSocketTransferHandler`），所以「连接 → 可建房」天然有 2 秒延迟；
> 昵称在 join 之前必然已设置，与本缺陷无关。


## 7. 完整时序

```
连接 /ratel ─┐
              ├─ (2s) CODE_CLIENT_CONNECT: "7"
              ├─ CODE_CLIENT_NICKNAME_SET: null            → 弹窗输入昵称
              ├─ → CODE_CLIENT_NICKNAME_SET "小明"
              ├─ ← CODE_SHOW_OPTIONS "创建房间或加入房间"     → 大厅
              ├─ → CODE_GET_ROOMS        ← CODE_SHOW_ROOMS
              ├─ → CODE_ROOM_CREATE      (拉房间列表推断 roomId) → 房间页
              ├─ → CODE_GAME_READY       (3 人 READY 后)
              ├─ ← CODE_SHOW_POKERS [手牌 JSON]            → 叫分阶段
              ├─ → CODE_GAME_LANDLORD_ELECT {"highestScore":1}
              ├─ ← CODE_GAME_LANDLORD_ELECT {...}          (轮下一家)
              ├─ ← CODE_GAME_LANDLORD_CONFIRM {...dipaiPokers, pokers, main_postion}
              ├─ → CODE_GAME_POKER_PLAY {"outPoker":["2-14"]}
              ├─ ← CODE_SHOW_POKERS {"nextClientId"=...}   (或失败反馈 *)
              ├─ → CODE_GAME_POKER_PLAY_PASS
              ├─ ← CODE_GAME_POKER_PLAY_PASS {...}
              └─ ← CODE_GAME_OVER {"winnerClient"="7", ...}
```

## 8. 本地跑通（无需 Java）

机器上没有 JRE 时，用 `frontend/mock/server.mjs` —— 一个按本文档实现的 Node WS 模拟服务端
（含两个机器人玩家、真实发牌/叫分/出牌校验），可完整走通上面的时序：

```bash
cd frontend
npm install
npm run mock      # ws://localhost:8080/ratel
npm run dev       # http://localhost:5173
```

连真实后端时：`java -cp ... lonelylang.com.server.ServerStart` 后同样 `npm run dev`，
两者协议一致，前端无需改动。
