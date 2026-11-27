#!/usr/bin/env bash
# 斗地主一键启动：Java 后端(Netty) + 前端(vite)。
#
#   ./start.sh                 # 后端 8085 + 前端 5173
#   ./start.sh 8080            # 指定后端端口
#   WEB_PORT=5180 ./start.sh   # 指定前端端口
#
# 日志/PID 在 .run/ 下；停止用 ./stop.sh。重复执行安全（已在运行则沿用）。
set -o pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
BACKEND_PORT="${1:-8085}"
WEB_PORT="${WEB_PORT:-5173}"
RUN="$ROOT/.run"
mkdir -p "$RUN"

info() { echo "· $*"; }
die()  { echo "❌ $*"; exit 1; }

port_pid() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | head -1; }

# ── JDK 8：优先用环境 JAVA_HOME，否则找系统的 zulu-8 ──
if [ -z "${JAVA_HOME:-}" ] || ! "$JAVA_HOME/bin/java" -version >/dev/null 2>&1; then
  for c in /Library/Java/JavaVirtualMachines/zulu-8.jdk/Contents/Home \
           "$(/usr/libexec/java_home -v 1.8 2>/dev/null || true)"; do
    [ -n "$c" ] && [ -x "$c/bin/java" ] && export JAVA_HOME="$c" && break
  done
fi
[ -n "${JAVA_HOME:-}" ] || die "找不到 JDK 8（设置 JAVA_HOME 或安装 zulu-8）"
JAVA_BIN="$JAVA_HOME/bin/java"; JAVAC_BIN="$JAVA_HOME/bin/javac"

# ── 1. 后端 ──
BPID=$(port_pid "$BACKEND_PORT")
if [ -n "$BPID" ] && ps -p "$BPID" -o command= | grep -q "lonelylang.com.server.ServerStart"; then
  info "后端已在运行（pid $BPID, :${BACKEND_PORT}），沿用"
  echo "$BPID" > "$RUN/backend.pid"
elif [ -n "$BPID" ]; then
  die "端口 $BACKEND_PORT 被 $(ps -p "$BPID" -o comm=) 占用。换端口：./start.sh 8086"
else
  # 依赖 classpath：缓存于 .run/cp.txt，缺失时 mvn 生成、失败退回 ~/.m2 拼装
  CP_FILE="$RUN/cp.txt"
  if [ ! -s "$CP_FILE" ]; then
    info "解析依赖…"
    MVN="$(command -v mvn 2>/dev/null || echo /opt/maven/latest/bin/mvn)"
    if "$MVN" -q -B dependency:build-classpath -Dmdep.outputFile="$CP_FILE" >/dev/null 2>&1 && [ -s "$CP_FILE" ]; then
      info "mvn 解析完成（$(tr ':' '\n' < "$CP_FILE" | grep -c jar) 个 jar）"
    else
      info "mvn 不可用，从 ~/.m2 缓存拼装…"
      find "$HOME/.m2/repository/io/netty" "$HOME/.m2/repository/com/google/code/gson" \
           -name "*.jar" ! -name "*-sources.jar" ! -name "*-tests.jar" 2>/dev/null \
        | paste -sd: - > "$CP_FILE"
      [ -s "$CP_FILE" ] || die "既没有 mvn 也没有 ~/.m2 缓存，无法组装 classpath"
    fi
  fi

  info "编译后端…"
  mkdir -p "$ROOT/target/classes"
  "$JAVAC_BIN" -encoding UTF-8 -nowarn -cp "$(cat "$CP_FILE")" -d "$ROOT/target/classes" \
    $(find "$ROOT/src/main/java" -name "*.java") 2>&1 | grep -v "^注:" || true
  [ -f "$ROOT/target/classes/lonelylang/com/server/ServerStart.class" ] || die "编译失败（详见上方 javac 输出）"

  info "启动后端 :$BACKEND_PORT …"
  nohup "$JAVA_BIN" -cp "$ROOT/target/classes:$(cat "$CP_FILE")" \
    lonelylang.com.server.ServerStart "$BACKEND_PORT" > "$RUN/backend.log" 2>&1 &
  for _ in $(seq 40); do
    BPID=$(port_pid "$BACKEND_PORT")
    [ -n "$BPID" ] && break
    sleep 0.5
  done
  [ -n "$BPID" ] || { tail -5 "$RUN/backend.log"; die "后端启动失败（日志 .run/backend.log）"; }
  echo "$BPID" > "$RUN/backend.pid"
  info "后端 OK（pid ${BPID}）"
fi

# ── 2. 前端 ──
cd "$ROOT/frontend"
[ -d node_modules ] || { info "安装前端依赖…"; npm install --no-audit --no-fund >/dev/null || die "npm install 失败"; }

VPID=$(port_pid "$WEB_PORT")
if [ -n "$VPID" ] && ps -p "$VPID" -o command= | grep -q "vite"; then
  info "vite 已在运行（pid $VPID, :${WEB_PORT}），沿用"
  echo "$VPID" > "$RUN/vite.pid"
elif [ -n "$VPID" ]; then
  die "端口 $WEB_PORT 被 $(ps -p "$VPID" -o comm=) 占用。换端口：WEB_PORT=5180 ./start.sh"
else
  # vite 的 /ratel 代理目标 = 本次后端端口
  LANDLORD_WS="http://127.0.0.1:$BACKEND_PORT" \
  nohup npx vite --port "$WEB_PORT" --strictPort > "$RUN/vite.log" 2>&1 &
  for _ in $(seq 40); do
    VPID=$(port_pid "$WEB_PORT")
    [ -n "$VPID" ] && break
    sleep 0.5
  done
  [ -n "$VPID" ] || { tail -5 "$RUN/vite.log"; die "vite 启动失败（日志 .run/vite.log）"; }
  echo "$VPID" > "$RUN/vite.pid"   # 记监听进程，而不是 npx 外壳
  info "前端 OK（pid ${VPID}）"
fi

echo
echo "🃏 斗地主已启动"
echo "   游戏入口   http://127.0.0.1:$WEB_PORT/        （直接打开即可，/ratel 自动代理到后端）"
echo "   WebSocket  ws://127.0.0.1:$BACKEND_PORT/ratel"
echo "   日志       .run/backend.log  .run/vite.log"
echo "   停止       ./stop.sh"
echo
echo "   单人凑局（真实后端没有机器人，浏览器建房拿到 roomId 后）："
echo "     node frontend/scripts/bots.mjs --room <roomId> --count 2"
