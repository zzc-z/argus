#!/bin/bash
# Plannotator 安装（绕过慢/抖的 GitHub clone）
# 原理：用 --depth 1 --sparse --filter=blob:none 把传输量从 248MB 降到 2MB，
#       再让 Claude Code 复用这个已有 clone，不触发全量拉取。
# 网络步骤逐个重试，因为代理会间歇性返回 502 / HTTP2 framing 错误。

set -u

MARKET="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins/marketplaces/plannotator"
REPO="https://github.com/backnotprop/plannotator.git"
MAX=10

retry() {
  # retry <描述> <命令...>
  local desc="$1"; shift
  local i
  for i in $(seq 1 "$MAX"); do
    printf '%s [try %d/%d] ' "$desc" "$i" "$MAX"
    if "$@" >/dev/null 2>&1; then
      echo "OK"
      return 0
    fi
    echo "fail, retry..."
    sleep 2
  done
  echo "$desc FAILED after $MAX attempts" >&2
  return 1
}

echo "=== 1/4 清理旧目录 ==="
rm -rf "$MARKET"

echo "=== 2/4 sparse clone (2MB, 不是 248MB) ==="
ok=0
for i in $(seq 1 "$MAX"); do
  printf 'clone [try %d/%d] ' "$i" "$MAX"
  if git -c http.version=HTTP/1.1 clone --depth 1 --sparse --filter=blob:none \
       "$REPO" "$MARKET" >/dev/null 2>&1; then
    echo "OK"
    ok=1
    break
  fi
  echo "fail, retry..."
  rm -rf "$MARKET"
  sleep 2
done
[ "$ok" = 1 ] || { echo "clone 失败" >&2; exit 1; }

echo "=== 3/4 展开 sparse-checkout (拉 .claude-plugin + apps/hook) ==="
cd "$MARKET" || exit 1
ok=0
for i in $(seq 1 "$MAX"); do
  printf 'sparse-checkout [try %d/%d] ' "$i" "$MAX"
  if git sparse-checkout set .claude-plugin apps/hook >/dev/null 2>&1 \
     && [ -f .claude-plugin/marketplace.json ] \
     && [ -f apps/hook/.claude-plugin/plugin.json ]; then
    echo "OK"
    ok=1
    break
  fi
  echo "fail, retry..."
  sleep 2
done
[ "$ok" = 1 ] || { echo "sparse-checkout 失败" >&2; exit 1; }

echo "=== 4/4 注册 marketplace + 安装 plugin ==="
retry "marketplace add" claude plugin marketplace add backnotprop/plannotator || exit 1
retry "plugin install" claude plugin install plannotator@plannotator || exit 1

echo
echo "=== 安装结果 ==="
claude plugin list 2>&1 | tail -8
echo
echo "接下来："
echo "  1) 重启 Claude Code（hook 才生效）"
echo "  2) 装二进制: curl -fsSL https://plannotator.ai/install.sh | bash"
