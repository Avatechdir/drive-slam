#!/bin/sh
# Проверка детерминизма физики: одни и те же партии в Node (V8), Chromium (V8) и JavaScriptCore (Safari).
# Запускать после любых правок src/sim и обновления planck.
set -e
cd "$(dirname "$0")"
out=.build
mkdir -p $out
../../node_modules/.bin/rolldown run.ts --file $out/run.js --format iife --platform browser --minify --log-level silent >/dev/null
node -e "require('./$out/run.js'); require('fs').writeFileSync('$out/node.json', JSON.stringify(globalThis.__run()))"
node browser.cjs $out/run.js $out/chromium.json
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
if [ -x "$JSC" ]; then
  { echo 'var performance = { now: function () { return 0; } };'; cat $out/run.js; echo 'print(JSON.stringify(globalThis.__run()));'; } > $out/jsc.js
  "$JSC" $out/jsc.js > $out/jsc.json
  node compare.cjs $out/node.json $out/chromium.json $out/jsc.json
else
  echo "JavaScriptCore не найден (не macOS): сравниваю только Node и Chromium"
  node compare.cjs $out/node.json $out/chromium.json
fi
