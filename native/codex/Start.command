#!/bin/sh
cd "$(dirname "$0")" || exit 1
./muty-codex || { echo 'Press Return to close'; read -r answer; }
