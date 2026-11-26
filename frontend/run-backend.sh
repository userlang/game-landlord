#!/usr/bin/env bash
# 启动真实 Java 后端（Netty WebSocket）。
#
#   ./run-backend.sh            # 端口 8085
#   ./run-backend.sh 8080       # 指定端口
#
# 依赖：系统里的 JDK 8。编译优先用 mvn；mvn 拉不到插件时退回 javac（依赖 jar
# 已在 ~/.m2 缓存）。
set -euo pipefail

PORT="${1:-8085}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# 定位 JDK 8
if [ -z "${JAVA_HOME:-}" ] && [ -d /Library/Java/JavaVirtualMachines/zulu-8.jdk/Contents/Home ]; then
  export JAVA_HOME=/Library/Java/JavaVirtualMachines/zulu-8.jdk/Contents/Home
fi
JAVA_BIN="${JAVA_HOME:-/usr}/bin/java"
JAVAC_BIN="${JAVA_HOME:-/usr}/bin/javac"
[ -x "$JAVA_BIN" ] || { echo "❌ 找不到 java，请设置 JAVA_HOME" >&2; exit 1; }

CP_FILE=/tmp/landlord-cp.txt

# 依赖 classpath：mvn 能跑就用它生成，否则从 ~/.m2 直接拼
build_cp_with_mvn() {
  command -v mvn >/dev/null 2>&1 || mvn -v >/dev/null 2>&1 || [ -x /opt/maven/latest/bin/mvn ] || return 1
  local MVN="mvn"; command -v mvn >/dev/null 2>&1 || MVN=/opt/maven/latest/bin/mvn
  "$MVN" -q -B dependency:build-classpath -Dmdep.outputFile="$CP_FILE" >/dev/null 2>&1
}

if [ ! -s "$CP_FILE" ]; then
  echo "→ 解析依赖…"
  build_cp_with_mvn || {
    echo "→ mvn 不可用，从 ~/.m2 拼 classpath…"
    find "$HOME/.m2/repository/io/netty" "$HOME/.m2/repository/com/google/code/gson" \
         -name "*.jar" ! -name "*-sources.jar" ! -name "*-tests.jar" 2>/dev/null | paste -sd: - > "$CP_FILE"
  }
fi
CP="target/classes:$(cat "$CP_FILE")"

echo "→ 编译…"
mkdir -p target/classes
"$JAVAC_BIN" -encoding UTF-8 -nowarn -cp "$(cat "$CP_FILE")" -d target/classes \
  $(find src/main/java -name "*.java")

echo "→ 启动 ws://0.0.0.0:${PORT}/ratel （Ctrl-C 停止）"
exec "$JAVA_BIN" -cp "$CP" lonelylang.com.server.ServerStart "$PORT"
