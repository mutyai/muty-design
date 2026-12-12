#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
usable() {
 "$1" -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  const securityBaseline = {22: 24, 24: 24, 26: 15};
  process.exit(major > 26 || minor >= securityBaseline[major] ? 0 : 1);
 ' >/dev/null 2>&1
}
NODE=""
if [ -n "${MUTY_NODE_BIN:-}" ] && usable "$MUTY_NODE_BIN"; then NODE=$MUTY_NODE_BIN; fi
if [ -z "$NODE" ] && command -v node >/dev/null 2>&1 && usable "$(command -v node)"; then NODE=$(command -v node); fi
ARCH=$(uname -m); case "$ARCH" in arm64) ARCH=arm64;; x86_64) ARCH=x64;; *) echo 'Muty Design does not support this processor yet.' >&2; exit 1;; esac
[ "$(uname -s)" = Darwin ] || { echo 'This release requires macOS.' >&2; exit 1; }
# Keep the bootstrap cache in the existing default workspace.
LEGACY_WORKSPACE_FOLDER=$(printf '%b' '\0345\0206\0205\0345\0256\0271\0345\0267\0245\0344\0275\0234\0345\0217\0260')
CACHE="${CONTENT_STUDIO_HOME:-$HOME/Documents/$LEGACY_WORKSPACE_FOLDER}/runtime/node/$ARCH"
if [ -z "$NODE" ]; then
 for candidate in "$ROOT/runtime/node/bin/node" "$CACHE/bin/node"; do
  if [ -x "$candidate" ] && usable "$candidate"; then NODE=$candidate; break; fi
 done
fi
if [ -z "$NODE" ]; then
 echo 'Preparing Muty Design for its first launch…' >&2
 mkdir -p "$(dirname "$CACHE")"
 LOCK="$CACHE.lock"
 count=0
 while ! mkdir "$LOCK" 2>/dev/null; do
  count=$((count+1)); [ "$count" -lt 180 ] || { echo 'Setup is already in progress. Try again shortly.' >&2; exit 1; }; sleep 1
 done
 TMP=$(mktemp -d "$(dirname "$CACHE")/node-setup.XXXXXX")
 trap 'rm -rf "$TMP"; rmdir "$LOCK" 2>/dev/null || true' EXIT HUP INT TERM
 if [ -x "$CACHE/bin/node" ] && usable "$CACHE/bin/node"; then NODE="$CACHE/bin/node"; else
  URL=$(awk -v a="$ARCH" '$1==a{print $2}' "$ROOT/config/node-runtime.tsv")
  SHA=$(awk -v a="$ARCH" '$1==a{print $3}' "$ROOT/config/node-runtime.tsv")
  [ -n "$URL" ] && [ -n "$SHA" ] || exit 1
  /usr/bin/curl --fail --location --connect-timeout 15 --max-time 600 --retry 2 "$URL" -o "$TMP/node.tar.gz" >&2
  GOT=$(/usr/bin/shasum -a 256 "$TMP/node.tar.gz" | /usr/bin/awk '{print $1}')
  [ "$GOT" = "$SHA" ] || { echo 'The runtime checksum did not match. Try again.' >&2; exit 1; }
  mkdir "$TMP/node"; /usr/bin/tar -xzf "$TMP/node.tar.gz" --strip-components=1 -C "$TMP/node"
  usable "$TMP/node/bin/node"
  rm -rf "$CACHE"; mv "$TMP/node" "$CACHE"; NODE="$CACHE/bin/node"
 fi
 rm -rf "$TMP"; rmdir "$LOCK"; trap - EXIT HUP INT TERM
fi
PATH="$(dirname "$NODE"):$PATH"; export PATH
if [ "${1:-}" = --script ]; then shift; SCRIPT=$1; shift; else SCRIPT=server/mcp.js; fi
exec "$NODE" --env-file-if-exists="$ROOT/.env.local" "$ROOT/$SCRIPT" "$@"
