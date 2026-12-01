#!/bin/zsh -l
# 在访达里双击即可：检查 Memory-Catch 能否连上你配置的模型。
cd "$(dirname "$0")"
pnpm --silent check-model
echo
read -k1 "?按任意键关闭窗口…"
