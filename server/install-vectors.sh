#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p .local/bge
py="${PYTHON:-python3}"
bundled="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"
if [ -z "${PYTHON:-}" ] && [ -x "$bundled" ]; then py="$bundled"; fi
"$py" -m venv .local/vector-env
.local/vector-env/bin/python -m pip install onnxruntime==1.22.1 tokenizers==0.21.4 numpy==2.2.6
fetch_model_file(){
  dest=.local/bge/${1##*/}
  if ! echo "$2  $dest" | shasum -a 256 -c - >/dev/null 2>&1; then
    curl -fLS --retry 3 "https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/$1" -o "$dest.tmp"
    echo "$2  $dest.tmp" | shasum -a 256 -c -
    mv "$dest.tmp" "$dest"
  fi
}
fetch_model_file tokenizer.json 48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26
fetch_model_file onnx/model_quantized.onnx 15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc
