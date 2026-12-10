const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:5310/src/style.css');
  console.log(await p.evaluate(new Function('return (async () => {' + process.argv[2] + '})()')));
  await b.close();
})();
