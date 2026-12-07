#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
if ! /bin/sh scripts/launch.sh --script scripts/install.mjs; then
 print '安装未完成，请查看上方提示。'; read 'reply?按回车关闭'; exit 1
fi
read 'reply?按回车关闭'
