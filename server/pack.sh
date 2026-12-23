#!/bin/sh
# Packs the server with the built screens. Run from the project folder after `npx vite build`.
set -e
out="$PWD/$1"
tmp=$(mktemp -d)
mkdir "$tmp/amparo"
cp server/server.mjs server/compose.yml server/README.txt "$tmp/amparo/"
cp -r dist "$tmp/amparo/www"
rm -f "$out"
(cd "$tmp" && zip -qr "$out" amparo)
rm -rf "$tmp"
