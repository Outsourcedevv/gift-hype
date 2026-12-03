// Turns Santa's Workshop levels (xmas.js) into a mesh for preview.html: runs the levels' fill/setblock
// commands into a voxel grid, works out Minecraft-style light (block light from the glowing blocks, sky
// light from above) and keeps only the faces you can see. The obstacles (block displays) and signs (text
// displays) go in as they're first spawned.
//   node tools/xmas/voxelize.mjs <from level> <to level> <out dir> <minecraft assets dir (assets/minecraft)>
// Writes <out>/faces.bin, <out>/scene.json, <out>/atlas.png.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const X = await import(path.join(here, '..', '..', 'xmas.js'));
const [fromArg, toArg, outDir, assets, extraPath] = process.argv.slice(2);
const from = +fromArg, to = +toArg;
fs.mkdirSync(outDir, { recursive: true });

// ---- the commands ----
const cmds = [], spawns = [];
for (let n = from; n <= to; n++) { cmds.push(...X.levelBuildCommands(n)); spawns.push(...X.levelSpawnCommands(n)); }
const a1 = X.levelAreaOf(from), a2 = X.levelAreaOf(to);
const x1 = a1[0], x2 = a1[1], z1 = a1[2], z2 = a2[3], y1 = X.G - 6, y2 = X.F + 110;
const NX = x2 - x1 + 1, NY = y2 - y1 + 1, NZ = z2 - z1 + 1, NXY = NX * NY;
const grid = new Uint16Array(NX * NY * NZ);
const idx = (x, y, z) => (z - z1) * NXY + (y - y1) * NX + (x - x1);
const palette = ['minecraft:air'], pid = new Map([['minecraft:air', 0]]);
const idOf = b => { if (!b.includes(':')) b = 'minecraft:' + b; let id = pid.get(b); if (id === undefined) { id = palette.length; palette.push(b); pid.set(b, id); } return id; };
const clampBox = (a, b, c, d, e, f) => [Math.max(Math.min(a, d), x1), Math.max(Math.min(b, e), y1), Math.max(Math.min(c, f), z1), Math.min(Math.max(a, d), x2), Math.min(Math.max(b, e), y2), Math.min(Math.max(c, f), z2), Math.min(a, d), Math.min(b, e), Math.min(c, f), Math.max(a, d), Math.max(b, e), Math.max(c, f)];
let nFill = 0;
for (const l of cmds) {
    let m = /^fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (\S+)(?: (\S+)(?: (\S+))?)?/.exec(l);
    if (m) {
        const [xa, ya, za, xb, yb, zb, ox1, oy1, oz1, ox2, oy2, oz2] = clampBox(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6]);
        if (xa > xb || ya > yb || za > zb) continue;
        const id = idOf(m[7]), mode = m[8] || 'replace', filter = mode === 'replace' && m[9] ? idOf(m[9]) : mode === 'keep' ? 0 : -1;
        nFill++;
        for (let z = za; z <= zb; z++) for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
            const edge = x === ox1 || x === ox2 || y === oy1 || y === oy2 || z === oz1 || z === oz2;
            const i = idx(x, y, z);
            if (mode === 'hollow') grid[i] = edge ? id : 0;
            else if (mode === 'outline') { if (edge) grid[i] = id; }
            else if (filter >= 0) { if (grid[i] === filter) grid[i] = id; }
            else grid[i] = id;
        }
        continue;
    }
    m = /^setblock (-?\d+) (-?\d+) (-?\d+) (\S+)/.exec(l);
    if (m) { const x = +m[1], y = +m[2], z = +m[3]; if (x < x1 || x > x2 || y < y1 || y > y2 || z < z1 || z > z2) continue; grid[idx(x, y, z)] = idOf(m[4]); }
}

// ---- what each block is ----
const base = b => b.replace(/^minecraft:/, '').replace(/\[.*$/, '');
const prop = (b, k) => { const m = new RegExp(`[\\[,]${k}=([a-z0-9_]+)`).exec(b); return m ? m[1] : null; };
const EMIT = { glowstone: 15, sea_lantern: 15, ochre_froglight: 15, verdant_froglight: 15, pearlescent_froglight: 15, shroomlight: 15, lantern: 15, end_rod: 14, jack_o_lantern: 15, beacon: 15, campfire: 15, redstone_lamp: 15, soul_lantern: 10, torch: 14, magma_block: 3 };
const info = palette.map(b => {
    const n = base(b);
    let emit = EMIT[n] || 0;
    if (n === 'redstone_lamp' && prop(b, 'lit') !== 'true') emit = 0;
    if (n === 'light') emit = +(prop(b, 'level') ?? 15);
    // shape: null (nothing drawn), 'full', or boxes in the block (0..16)
    let shape = 'full';
    if (n === 'air' || n === 'light' || n === 'barrier' || n === 'structure_void') shape = null;
    else if (n === 'snow') shape = [[0, 0, 0, 16, 2 * +(prop(b, 'layers') || 1), 16]];
    else if (n === 'end_rod') { const f = prop(b, 'facing') || 'up'; shape = [f === 'east' || f === 'west' ? [0, 7, 7, 16, 9, 9] : f === 'north' || f === 'south' ? [7, 7, 0, 9, 9, 16] : [7, 0, 7, 9, 16, 9]]; }
    else if (n === 'lantern' || n === 'soul_lantern') shape = prop(b, 'hanging') === 'true' ? [[5, 1, 5, 11, 8, 11], [6, 8, 6, 10, 10, 10]] : [[5, 0, 5, 11, 7, 11], [6, 7, 6, 10, 9, 10]];
    else if (/_fence$/.test(n)) shape = [[6, 0, 6, 10, 16, 10]];
    else if (/_wall$/.test(n)) shape = [[4, 0, 4, 12, 16, 12]];
    else if (n === 'iron_chain' || n === 'chain') { const a = prop(b, 'axis') || 'y'; shape = [a === 'x' ? [0, 7, 7, 16, 9, 9] : a === 'z' ? [7, 7, 0, 9, 9, 16] : [7, 0, 7, 9, 16, 9]]; }
    else if (n === 'iron_bars' || /glass_pane$/.test(n)) shape = [[7, 0, 0, 9, 16, 16], [0, 0, 7, 16, 16, 9]];
    else if (/rail$/.test(n) || /carpet$/.test(n)) shape = [[0, 0, 0, 16, 1, 16]];
    else if (n === 'campfire') shape = [[0, 0, 0, 16, 7, 16]];
    else if (/_slab$/.test(n)) shape = prop(b, 'type') === 'top' ? [[0, 8, 0, 16, 16, 16]] : prop(b, 'type') === 'double' ? 'full' : [[0, 0, 0, 16, 8, 16]];
    else if (/_stairs$/.test(n)) { const f = prop(b, 'facing') || 'north'; const back = { north: [0, 8, 0, 16, 16, 8], south: [0, 8, 8, 16, 16, 16], east: [8, 8, 0, 16, 16, 16], west: [0, 8, 0, 8, 16, 16] }[f]; shape = [[0, 0, 0, 16, 8, 16], back]; }
    else if (/_door$/.test(n)) { const f = prop(b, 'facing') || 'north'; shape = [{ north: [0, 0, 13, 16, 16, 16], south: [0, 0, 0, 16, 16, 3], east: [0, 0, 0, 3, 16, 16], west: [13, 0, 0, 16, 16, 16] }[f]]; }
    else if (/_button$|_pressure_plate$|torch|_sign$|flower|sapling|short_grass|fern|candle/.test(n)) shape = null;
    else if (/_trapdoor$/.test(n)) shape = [[0, 13, 0, 16, 16, 16]];
    else if (n === 'bell') shape = [[4, 4, 4, 12, 13, 12]];
    const clear = shape !== 'full' || /glass|leaves|^ice$|^water$/.test(n);          // light (and sight) goes through
    return { n, emit, shape, clear };
});
const opaqueId = new Uint8Array(palette.length).map((_, i) => info[i].shape === 'full' && !info[i].clear ? 1 : 0);

// ---- light: block light from the glowing blocks, sky light from above (Minecraft's flood: -1 a block) ----
const blk = new Uint8Array(grid.length), sky = new Uint8Array(grid.length);
const Q = new Int32Array(grid.length);
function flood(L, seedFn) {
    let qh = 0, qt = 0;
    seedFn((i, v) => { if (v > L[i]) { L[i] = v; Q[qt++] = i; } });
    while (qh < qt) {
        const i = Q[qh++], v = L[i] - 1; if (v <= 0) continue;
        const z = Math.floor(i / NXY), r = i - z * NXY, y = Math.floor(r / NX), x = r - y * NX;
        const go = j => { if (opaqueId[grid[j]] || L[j] >= v) return; L[j] = v; if (qt >= Q.length) qt = 0; Q[qt++] = j; };
        if (x > 0) go(i - 1); if (x < NX - 1) go(i + 1); if (y > 0) go(i - NX); if (y < NY - 1) go(i + NX); if (z > 0) go(i - NXY); if (z < NZ - 1) go(i + NXY);
    }
}
flood(blk, put => { for (let i = 0; i < grid.length; i++) { const e = info[grid[i]].emit; if (e) put(i, e); } });
flood(sky, put => {
    for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) for (let y = NY - 1; y >= 0; y--) { const i = z * NXY + y * NX + x; if (opaqueId[grid[i]]) break; put(i, 15); }
});

// ---- faces ----
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const faces = [], small = [];
for (let z = z1; z <= z2; z++) for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) {
    const i = idx(x, y, z), id = grid[i]; if (!id) continue;
    const I = info[id]; if (!I.shape) continue;
    if (I.shape !== 'full') { small.push([x, y, z, id, (blk[i] << 4) | sky[i]]); continue; }
    for (let d = 0; d < 6; d++) {
        const [dx, dy, dz] = DIRS[d], xx = x + dx, yy = y + dy, zz = z + dz;
        if (xx < x1 || xx > x2 || yy < y1 || yy > y2 || zz < z1 || zz > z2) continue;
        const j = idx(xx, yy, zz), nb = grid[j];
        if (opaqueId[nb] || (nb === id && I.clear)) continue;
        if (nb && info[nb].shape === 'full' && I.clear && info[nb].clear && /leaves/.test(I.n) && /leaves/.test(info[nb].n)) continue;
        faces.push(x, y, z, id, d, (blk[j] << 4) | sky[j]);
    }
}
const nf = faces.length / 6;
const buf = Buffer.alloc(nf * 10);
for (let k = 0; k < nf; k++) { const o = k * 6, b = k * 10; buf.writeInt16LE(faces[o] - x1, b); buf.writeInt16LE(faces[o + 1], b + 2); buf.writeInt16LE(faces[o + 2] - z1, b + 4); buf.writeUInt16LE(faces[o + 3], b + 6); buf.writeUInt8(faces[o + 4], b + 8); buf.writeUInt8(faces[o + 5], b + 9); }
fs.writeFileSync(path.join(outDir, 'faces.bin'), buf);

// ---- the displays as they're spawned ----
const lightAt = (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (x < x1 || x > x2 || y < y1 || y > y2 || z < z1 || z > z2) return 15; const i = idx(x, y, z); return (blk[i] << 4) | sky[i]; };
const num = s => s.split(',').map(v => parseFloat(v));
const displays = [], texts = [];
for (const l of [...cmds, ...spawns]) {
    const m = /^summon minecraft:(block_display|text_display) (\S+) (\S+) (\S+) (\{.*\})$/.exec(l);
    if (!m || m[2].startsWith('~')) continue;
    const [px, py, pz] = [+m[2], +m[3], +m[4]], nbt = m[5];
    const rot = /Rotation:\[([-\d.]+)f,([-\d.]+)f\]/.exec(nbt);
    const yaw = rot ? +rot[1] : 0, pitch = rot ? +rot[2] : 0;
    const tr = /translation:\[([^\]]*)\]/.exec(nbt), sc = /scale:\[([^\]]*)\]/.exec(nbt), lr = /left_rotation:\[([^\]]*)\]/.exec(nbt);
    const T = tr ? num(tr[1].replace(/f/g, '')) : [0, 0, 0], S = sc ? num(sc[1].replace(/f/g, '')) : [1, 1, 1], LR = lr ? num(lr[1].replace(/f/g, '')) : [0, 0, 0, 1];
    const br = /brightness:\{sky:(\d+),block:(\d+)\}/.exec(nbt);
    const light = br ? (+br[2] << 4) | +br[1] : lightAt(px, py, pz);
    if (m[1] === 'block_display') {
        const name = /Name:"([^"]+)"/.exec(nbt)?.[1] || 'minecraft:stone';
        const props = /Properties:\{([^}]*)\}/.exec(nbt)?.[1];
        const full = props ? `${name}[${props.replace(/:"?([a-z0-9_]+)"?/g, '=$1')}]` : name;
        displays.push({ p: [px, py, pz], yaw, pitch, T, S, LR, id: idOf(full), light });
    } else {
        const bg = /background:(-?\d+)/.exec(nbt), bill = /billboard:"(\w+)"/.exec(nbt)?.[1] || 'fixed';
        const txt = []; for (const t of nbt.matchAll(/text:"((?:[^"\\]|\\.)*)"(?:,color:"(\w+)")?/g)) txt.push([t[1].replace(/\\n/g, '\n'), t[2] || 'white']);
        texts.push({ p: [px, py, pz], yaw, pitch, T, S, LR, bg: bg ? +bg[1] : 0x40000000, bill, txt, light });
    }
}
// extra displays (e.g. the slot machine as it was on a real server): {kind, p, yaw, pitch, T, S, LR, block, bg, txt, bill}
if (extraPath) for (const e of JSON.parse(fs.readFileSync(extraPath, 'utf8'))) {
    const light = e.light ?? 0xff;
    if (e.kind === 'block') displays.push({ p: e.p, yaw: e.yaw, pitch: e.pitch, T: e.T, S: e.S, LR: e.LR, id: idOf(e.block), light });
    else texts.push({ p: e.p, yaw: e.yaw, pitch: e.pitch, T: e.T, S: e.S, LR: e.LR, bg: e.bg, bill: e.bill || 'fixed', txt: e.txt, light });
}
// (palette entries added by displays need their info too)
while (info.length < palette.length) { const b = palette[info.length]; info.push({ n: base(b), emit: EMIT[base(b)] || 0, shape: 'full', clear: false }); }

// ---- textures from Minecraft's own models ----
const readJ = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
function modelTextures(model, depth = 0) {
    const j = readJ(path.join(assets, 'models', model.replace('minecraft:', '') + '.json'));
    if (!j || depth > 8) return {};
    const parent = j.parent ? modelTextures(j.parent, depth + 1) : {};
    return { ...parent, ...(j.textures || {}) };
}
function texturesOf(b) {
    const name = base(b);
    const bs = readJ(path.join(assets, 'blockstates', name + '.json'));
    let model = null;
    if (bs?.variants) { const vs = Object.entries(bs.variants); const want = (b.match(/\[(.*)\]/)?.[1] || '').split(','); const hit = vs.find(([k]) => k.split(',').every(kv => !kv || want.includes(kv))) || vs[0]; const v = hit[1]; model = (Array.isArray(v) ? v[0] : v).model; }
    else if (bs?.multipart) { const mm = bs.multipart[0].apply; model = (Array.isArray(mm) ? mm[0] : mm).model; }
    const t = model ? modelTextures(model) : {};
    const str = v => v && typeof v === 'object' ? v.sprite : v;
    const res = k => { let v = str(t[k]); for (let i = 0; i < 5 && typeof v === 'string' && v.startsWith('#'); i++) v = str(t[v.slice(1)]); return typeof v === 'string' ? v.replace('minecraft:', '') : null; };
    const all = res('all'), side = res('side') || res('north') || res('texture') || res('lantern') || res('chain') || res('rod') || res('fire') || res('log') || res('rail') || res('particle') || all,
        top = res('top') || res('end') || res('up') || all || side, bottom = res('bottom') || res('end') || res('down') || all || side;
    const f = v => v ? v.replace(/^block\//, '') : name;
    return { top: f(top), bottom: f(bottom), side: f(side) };
}
const tex = palette.map((b, i) => i ? texturesOf(b) : null);
const need = [...new Set(tex.filter(Boolean).flatMap(t => [t.top, t.bottom, t.side]))];
fs.writeFileSync(path.join(outDir, 'textures.json'), JSON.stringify(need));
execFileSync('python3', [path.join(here, '..', 'elytra', 'atlas.py'), path.join(assets, 'textures', 'block'), path.join(outDir, 'textures.json'), path.join(outDir, 'atlas.png')], { stdio: 'inherit' });

// ---- cameras ----
const levels = []; for (let n = from; n <= to; n++) { const L = X.xmasLevel(n); levels.push({ n, name: L.name, zone: L.zone.name, x: L.x, z0: L.z0, length: L.length, start: X.levelSpawnCommands ? null : null }); }
const L0 = levels[0], cx = L0.x + 0.5;
const cams = {
    start: { pos: [cx, X.F + 1.62, L0.z0 + 1], look: [cx, X.F + 0.5, L0.z0 + 25] },
    high: { pos: [cx, X.F + 5, L0.z0 - 6], look: [cx, X.F - 2, L0.z0 + 40] },
    side: { pos: [cx + 34, X.F + 18, L0.z0 + 10], look: [cx, X.F - 2, L0.z0 + 45] },
    wide: { pos: [cx - 70, X.F + 45, L0.z0 - 30], look: [cx, X.F - 6, L0.z0 + 70] },
    down: { pos: [cx + 4, X.F + 1.6, L0.z0 + 14], look: [cx + 22, X.G + 2, L0.z0 + 30] },
};
levels.forEach(L => { cams['L' + L.n] = { pos: [L.x + 0.5, X.F + 1.62, L.z0 + 1], look: [L.x + 0.5, X.F + 0.5, L.z0 + 25] }; cams['M' + L.n] = { pos: [L.x + 0.5, X.F + 1.62, L.z0 + Math.round(L.length / 2) - 10], look: [L.x + 0.5, X.F + 0.5, L.z0 + Math.round(L.length / 2) + 15] }; });
const shapes = info.map(I => I.shape);
fs.writeFileSync(path.join(outDir, 'scene.json'), JSON.stringify({ from, to, origin: [x1, 0, z1], F: X.F, G: X.G, palette, tex, shapes, emit: info.map(I => I.emit), faces: nf, small, displays, texts, cams, levels, aurora: X.AURORA }));
console.log(`levels ${from}-${to}: ${cmds.length} commands (${nFill} fills), ${nf} faces, ${small.length} small blocks, ${displays.length} displays, ${texts.length} texts, grid ${NX}x${NY}x${NZ}, ${palette.length - 1} blocks`);
