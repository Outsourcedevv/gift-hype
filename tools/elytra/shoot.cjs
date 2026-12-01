// Screenshots of Elytra Rings levels from preview.html (run from the repository's folder, with a static
// server on port 8790 serving it):   node tools/elytra/shoot.cjs <dir under the server> <out.png> [camera...]
const { chromium } = require('playwright');
(async () => {
    const [dir, out, ...cams] = process.argv.slice(2);
    const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const p = await b.newPage({ viewport: { width: 900, height: 1200 } });
    p.setDefaultTimeout(600000);
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    for (const cam of cams.length ? cams : ['start']) {
        await p.goto(`http://127.0.0.1:8790/tools/elytra/preview.html?dir=${encodeURIComponent(dir)}&cam=${cam}`);
        await p.waitForFunction(() => window.ready === true, null, { timeout: 240000 }).catch(e => errs.push('timeout'));
        await p.screenshot({ path: out.replace('.png', `_${cam}.png`) });
    }
    if (errs.length) console.log('errors', errs.slice(0, 5));
    await b.close();
})();
