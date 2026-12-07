#!/bin/sh
cd "$(dirname "$0")" || exit 1
./muty-codex || { echo 'Press Return to close / 按回车关闭'; read -r answer; }
