const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  page.on('console', msg => console.log('BROWSER LOG:', msg.text()));
  await page.goto('http://localhost:3000/editor');

  const info = await page.evaluate(async () => {
    const initialList = [];
    document.fonts.forEach(f => initialList.push({ family: f.family, weight: f.weight, status: f.status }));
    
    try {
      const loaded = await document.fonts.load('700 40px "Noto Sans Sinhala"');
      const loadedInter = await document.fonts.load('600 16px "Inter"');
      const afterList = [];
      document.fonts.forEach(f => afterList.push({ family: f.family, weight: f.weight, status: f.status }));
      return {
        initialList,
        loadedLength: loaded.length,
        loadedItems: loaded.map(f => ({ family: f.family, status: f.status, weight: f.weight })),
        interItems: loadedInter.map(f => ({ family: f.family, status: f.status, weight: f.weight })),
        afterList,
        checkSinhala: document.fonts.check('700 40px "Noto Sans Sinhala"'),
        checkInter: document.fonts.check('600 16px "Inter"')
      };
    } catch(e) {
      return { error: e.message, initialList };
    }
  });

  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();
