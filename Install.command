#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
if ! /bin/sh scripts/launch.sh --script scripts/install.mjs; then
 print 'Installation did not complete. Review the messages above.'; read 'reply?Press Return to close'; exit 1
fi
read 'reply?Press Return to close'
