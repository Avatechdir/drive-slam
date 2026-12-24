// Сравнивает результаты Node, Chromium и JavaScriptCore (движок Safari). Аргументы: файл сборки, файлы результатов.
const fs = require('fs');
const [ref, ...others] = process.argv.slice(2).map((f) => ({ f, r: JSON.parse(fs.readFileSync(f, 'utf8')) }));
let bad = 0;
// Откат внутри одного движка: партия с копиями и возвратами совпадает с обычной.
for (const k of Object.keys(ref.r).filter((k) => k.startsWith('откат: '))) {
  if (ref.r[k] !== ref.r[k.slice(7)]) { bad++; console.log(`  откат расходится: «${k.slice(7)}»`); }
}
for (const o of others) {
  let same = 0;
  for (const k of Object.keys(ref.r)) {
    const a = ref.r[k].split(' '), b = (o.r[k] ?? '').split(' ');
    if (ref.r[k] === o.r[k]) { same++; continue; }
    bad++;
    const ma = a[3].split('.'), mb = (b[3] ?? '').split('.');
    const first = ma.findIndex((x, i) => x !== mb[i]);
    console.log(`  ${o.f}: «${k}» расходится с тика ~${(first + 1) * 50} (счёт ${a[0]} против ${b[0]})`);
  }
  console.log(`${o.f}: совпало ${same} из ${Object.keys(ref.r).length}`);
}
process.exit(bad ? 1 : 0);
