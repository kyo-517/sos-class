#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec ./runtime/node launch.mjs
