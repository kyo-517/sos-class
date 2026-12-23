#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
dest=.local/sensevoice
mkdir -p "$dest"
repo=csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17
fetch_file() {
  file="$1"
  expected="$2"
  for host in huggingface.co hf-mirror.com; do
    if curl --connect-timeout 12 -fL "https://$host/$repo/resolve/main/$file" -o "$dest/$file.part" && echo "$expected  $dest/$file.part" | shasum -a 256 -c -; then
      mv "$dest/$file.part" "$dest/$file"
      return 0
    fi
  done
  return 1
}
fetch_file tokens.txt f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc
fetch_file model.int8.onnx c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51
