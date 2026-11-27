#!/usr/bin/env bash
# 停止斗地主全部服务：后端(Netty) + 前端(vite) + 机器人。
#
# 顺序：先杀 .run/*.pid 记录的进程，再按命令行特征清残留。
# 特征一律带「本项目绝对路径」或独有类名，不会误杀其他项目的 vite（如 MeetFlow）。
set -o pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
RUN="$ROOT/.run"

kill_pid() { # 进程存在则杀掉
  local pid="$1"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && kill "$pid" 2>/dev/null
}

stop_by() { # $1=名称 $2=pid文件 $3=pgrep -f 特征
  local name="$1" file="$RUN/$2" pattern="$3"
  local pid="" hit=0
  [ -f "$file" ] && pid=$(cat "$file" 2>/dev/null)

  kill_pid "$pid" && { echo "🛑 $name 已停止（pid ${pid}）"; hit=1; }

  local p
  for p in $(pgrep -f "$pattern" 2>/dev/null); do
    [ "$p" = "$pid" ] && continue
    kill_pid "$p" && { echo "🛑 $name 残留进程已清理（pid ${p}）"; hit=1; }
  done

  [ "$hit" = "0" ] && echo "· $name 未在运行"
  rm -f "$file"
  return 0
}

stop_by "Java 后端" backend.pid "lonelylang.com.server.ServerStart"
stop_by "vite 前端" vite.pid    "$ROOT/frontend/node_modules"
stop_by "机器人"    bots.pid    "$ROOT/frontend/scripts/bots.mjs"

sleep 1  # 等端口真正释放，方便脚本化连续 start/stop
echo "✅ 已停止全部服务"
