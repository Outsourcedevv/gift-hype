// Screenshots of Santa's Workshop levels from preview.html (run from the repository's folder, with a
// static server on port 8790 serving it):   node tools/xmas/shoot.cjs <dir under the server> <out.png> [camera...]
// A camera is a name from scene.json, or x,y,z@x,y,z (where from @ what to look at).
const { chromium } = require('playwright');
(async () => {
    const [dir, out, ...cams] = process.argv.slice(2);
    const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const p = await b.newPage({ viewport: { width: +(process.env.W || 1280), height: +(process.env.H || 720) } });
    p.setDefaultTimeout(600000);
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    for (const cam of cams.length ? cams : ['start']) {
        const qs = cam.includes('@') ? `pos=${cam.split('@')[0]}&look=${cam.split('@')[1]}` : `cam=${cam}`;
        await p.goto(`http://127.0.0.1:8790/tools/xmas/preview.html?dir=${encodeURIComponent(dir.startsWith("/") ? dir : "/" + dir)}&${qs}${process.env.FOV ? '&fov=' + process.env.FOV : ''}${process.env.CLEAN ? '&clean=1' : ''}`);
        await p.waitForFunction(() => window.ready === true, null, { timeout: 240000 }).catch(() => errs.push('timeout'));
        await p.screenshot({ path: out.replace('.png', `_${cam.includes('@') ? cams.indexOf(cam) : cam}.png`) });
    }
    if (errs.length) console.log('errors', errs.slice(0, 5));
    await b.close();
})();
