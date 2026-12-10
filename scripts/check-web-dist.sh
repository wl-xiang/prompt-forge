#!/bin/sh
# 校验仓库中的 web/dist/index.html 与当前源码构建结果一致。
set -e

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  echo "skip artifact check (not a git repository)"
  exit 0
fi

if ! git diff --exit-code -- web/dist/index.html; then
  echo "web/dist/index.html is out of date: run "make web" and commit the artifact" >&2
  exit 1
fi

echo "web/dist/index.html matches source"

