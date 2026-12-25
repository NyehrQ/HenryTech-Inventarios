#!/bin/sh
# Run from repository root.
set -eu
tmp=$(mktemp -d)
npm install --prefix "$tmp" --no-audit --no-fund jsbarcode@3.12.1 @zxing/library@0.21.3 esbuild@0.28.2
cp scripts/barcodes/entry.js "$tmp"
lib="$tmp/node_modules"
"$lib/.bin/esbuild" "$tmp/entry.js" --bundle --format=esm --minify --outfile=web/vendor/barcodes.mjs
cp "$lib/jsbarcode/MIT-LICENSE.txt" web/vendor/JsBarcode-LICENSE.txt
cp "$lib/@zxing/library/LICENSE" web/vendor/ZXing-LICENSE.txt
cp "$lib/ts-custom-error/LICENSE" web/vendor/ts-custom-error-LICENSE.txt
