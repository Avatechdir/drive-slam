// Прогон сборки в Chromium (Playwright из qa/node_modules).
const pw = require('../../qa/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await pw.chromium.launch();
  const p = await b.newPage();
  await p.addScriptTag({ content: fs.readFileSync(process.argv[2], 'utf8') });
  fs.writeFileSync(process.argv[3], JSON.stringify(await p.evaluate(() => globalThis.__run())));
  await b.close();
})();
