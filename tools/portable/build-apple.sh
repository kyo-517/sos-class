#!/bin/bash
set -eu
for arch in arm64 x86_64; do
  out=".local/release/media/darwin-${arch/x86_64/x64}"
  mkdir -p "$out"
  for tool in media vision book timetable; do
    swiftc -target "$arch-apple-macos12.0" -O -file-prefix-map "$PWD=." "server/$tool.swift" -o "$out/$tool"
    codesign -f -s - "$out/$tool"
  done
done
