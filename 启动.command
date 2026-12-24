#!/bin/zsh
set -eu
cd "${0:A:h}"
runtime="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin"
if [[ -x "$runtime/node" ]]; then export PATH="$runtime:$PATH"; fi
if ! command -v node >/dev/null; then echo '请安装 Node.js 24'; exit 1; fi
mkdir -p .local
if [[ ! -d node_modules ]]; then
  if command -v npm >/dev/null; then npm ci
  elif [[ -f .local/package/bin/npm-cli.js ]]; then node .local/package/bin/npm-cli.js ci
  else echo '请安装带 npm 的 Node.js 24'; exit 1; fi
fi
if [[ ! -x .local/vision || server/vision.swift -nt .local/vision ]]; then
 swiftc server/vision.swift -o .local/vision || echo '本机无法编译 OCR，仍可导入字幕文件。'
fi
if [[ ! -x .local/book || server/book.swift -nt .local/book ]]; then
 swiftc -O server/book.swift -o .local/book || echo "无法批量识别扫描版教材"
fi
if [[ ! -x .local/timetable || server/timetable.swift -nt .local/timetable ]]; then
 swiftc server/timetable.swift -o .local/timetable || echo '无法读取课表，仍可手动选择日期。'
fi
if [[ ! -x .local/media || server/media.swift -nt .local/media ]]; then
 swiftc -O server/media.swift -o .local/media || echo '无法编译本地媒体处理器，仍可导入字幕。'
fi
node node_modules/vite/bin/vite.js build
url="http://127.0.0.1:${PORT:-4317}"
if curl -fsS "$url/api/spaces" >/dev/null 2>&1; then open "$url"; exit 0; fi
(sleep 1; open "$url") &
exec node server/index.js
