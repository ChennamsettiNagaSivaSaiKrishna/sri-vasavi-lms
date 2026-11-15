#!/bin/sh
# Runs as root just long enough to hand the upload folder to the "node" user (a mounted disk is created owned by root),
# then replaces itself with the real command running as "node". The app never keeps root.
set -e
if [ "$(id -u)" = "0" ]; then
  dir="${STORAGE_DIR:-/app/server/storage}"
  mkdir -p "$dir"
  chown node:node "$dir" 2>/dev/null || true   # the folder itself only: files inside were written by "node" already
  exec su-exec node "$@"
fi
exec "$@"
