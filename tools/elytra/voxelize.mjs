// Turns an Elytra Rings level (elytra.js) into a mesh for preview.html: its boxes are put in a voxel
// grid, the air you can fly through is found from the flight path (a flood fill), and only the faces
// that air can see are kept. Writes <out>/level.bin and <out>/level.json (textures to use, rings, cameras).
//   node tools/elytra/voxelize.mjs <level> <out dir> <minecraft assets dir (assets/minecraft)>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const E = await import(path.join(here, '..', '..', 'elytra.js'));
const [nArg, outDir, assets] = process.argv.slice(2);
const n = +nArg;
fs.mkdirSync(outDir, { recursive: true });

const L = E.elytraLevel(n), ops = E.levelOps(n);
// the grid
let x1 = 1e9, y1 = 1e9, z1 = 1e9, x2 = -1e9, y2 = -1e9, z2 = -1e9;
for (const o of ops) { x1 = Math.min(x1, o[0]); y1 = Math.min(y1, o[1]); z1 = Math.min(z1, o[2]); x2 = Math.max(x2, o[3]); y2 = Math.max(y2, o[4]); z2 = Math.max(z2, o[5]); }
x1 = Math.max(x1, -160); x2 = Math.min(x2, 160); y2 += 2; x1 -= 1; y1 -= 1; z1 -= 1; x2 += 1; z2 += 1;
const NX = x2 - x1 + 1, NY = y2 - y1 + 1, NZ = z2 - z1 + 1;
const grid = new Uint16Array(NX * NY * NZ);
const idx = (x, y, z) => ((z - z1) * NY + (y - y1)) * NX + (x - x1);
const palette = ['air'], pid = new Map([['air', 0]]);
const nameOf = b => b.replace(/\[.*$/, '').replace(/_base$/, '');
for (const [a, b, c, d, e, f, blk] of ops) {
    if (blk.startsWith('dots:')) continue;           // (small plants: not drawn)
    const nm = nameOf(blk);
    let id = pid.get(nm); if (id === undefined) { id = palette.length; palette.push(nm); pid.set(nm, id); }
    const xa = Math.max(a, x1), xb = Math.min(d, x2);
    if (xa > xb) continue;
    for (let z = c; z <= f; z++) for (let y = b; y <= e; y++) { const base = idx(xa, y, z); grid.fill(id, base, base + (xb - xa) + 1); }
}
// see-through blocks (their neighbours' faces show; they get a face of their own where they meet air)
const CLEAR = new Set(['air', 'glass', 'water', 'lava', 'iron_chain', 'lantern', 'end_rod', 'iron_bars', 'dark_oak_fence', 'cactus', 'lectern', 'stone_brick_wall', 'dark_oak_slab', 'stone_brick_stairs', 'short_grass']);
const clearId = new Uint8Array(palette.length).map((_, i) => CLEAR.has(palette[i]) || /glass|leaves|ice$/.test(palette[i]) && palette[i] !== 'packed_ice' && palette[i] !== 'blue_ice' ? 1 : 0);
// the air reached from the flight path
const seen = new Uint8Array(NX * NY * NZ), queue = new Int32Array(NX * NY * NZ);
let qh = 0, qt = 0;
const push = (x, y, z) => { if (x < x1 || x > x2 || y < y1 || y > y2 || z < z1 || z > z2) return; const i = idx(x, y, z); if (seen[i]) return; if (grid[i] !== 0) return; seen[i] = 1; queue[qt++] = i; };
for (const rg of L.rings) push(Math.round(rg.x), Math.round(rg.y), rg.z);
push(L.start[0], L.start[1] + 2, L.start[2]);
while (qh < qt) {
    const i = queue[qh++], x = i % NX + x1, y = Math.floor(i / NX) % NY + y1, z = Math.floor(i / (NX * NY)) + z1;
    push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1);
}
// faces
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const verts = [], counts = new Map();
let faces = 0;
const out = { pos: [], blk: [], dir: [] };
for (let z = z1; z <= z2; z++) for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) {
    const id = grid[idx(x, y, z)]; if (!id) continue;
    for (let d = 0; d < 6; d++) {
        const [dx, dy, dz] = DIRS[d], X = x + dx, Y = y + dy, Z = z + dz;
        if (X < x1 || X > x2 || Y < y1 || Y > y2 || Z < z1 || Z > z2) continue;
        const j = idx(X, Y, Z), nb = grid[j];
        const air = nb === 0 ? seen[j] : (clearId[nb] && nb !== id);
        if (!air) continue;
        if (nb !== 0 && !seen[j]) { // looking through glass/leaves: only if that's next to open air
            let open = false; for (const [ex, ey, ez] of DIRS) { const k = X + ex, l = Y + ey, m = Z + ez; if (k < x1 || k > x2 || l < y1 || l > y2 || m < z1 || m > z2) continue; if (seen[idx(k, l, m)]) { open = true; break; } }
            if (!open) continue;
        }
        out.pos.push(x, y, z); out.blk.push(id); out.dir.push(d); faces++;
    }
}
const buf = Buffer.alloc(faces * 10);
for (let i = 0; i < faces; i++) { buf.writeInt16LE(out.pos[i * 3], i * 10); buf.writeInt16LE(out.pos[i * 3 + 1], i * 10 + 2); buf.writeInt16LE(out.pos[i * 3 + 2], i * 10 + 4); buf.writeUInt16LE(out.blk[i], i * 10 + 6); buf.writeUInt8(out.dir[i], i * 10 + 8); }
fs.writeFileSync(path.join(outDir, 'level.bin'), buf);

// each block's textures (top, bottom, side) from Minecraft's own models
const A = assets;
const readJ = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
function modelTextures(model, depth = 0) {
    const j = readJ(path.join(A, 'models', (model.replace('minecraft:', '')) + '.json'));
    if (!j || depth > 8) return {};
    const parent = j.parent ? modelTextures(j.parent, depth + 1) : {};
    return { ...parent, ...(j.textures || {}), __parent: j.parent || parent.__parent };
}
function texturesOf(name) {
    const bs = readJ(path.join(A, 'blockstates', name + '.json'));
    let model = null;
    if (bs?.variants) { const v = Object.values(bs.variants)[0]; model = (Array.isArray(v) ? v[0] : v).model; }
    else if (bs?.multipart) { const m = bs.multipart[0].apply; model = (Array.isArray(m) ? m[0] : m).model; }
    const t = model ? modelTextures(model) : {};
    const str = v => v && typeof v === 'object' ? v.sprite : v;
    const res = k => { let v = str(t[k]); for (let i = 0; i < 5 && typeof v === 'string' && v.startsWith('#'); i++) v = str(t[v.slice(1)]); return typeof v === 'string' ? v.replace('minecraft:', '') : null; };
    const all = res('all'), side = res('side') || res('north') || res('texture') || res('particle') || all, top = res('top') || res('end') || res('up') || all || side, bottom = res('bottom') || res('end') || res('down') || all || side;
    const f = v => v ? v.replace(/^block\//, '') : name;
    return { top: f(top), bottom: f(bottom), side: f(side) };
}
const tex = {}; const need = new Set();
palette.forEach((nm, i) => { if (!i) return; const t = texturesOf(nm); tex[nm] = t; need.add(t.top); need.add(t.bottom); need.add(t.side); });
// the atlas (Python + Pillow)
const list = [...need];
fs.writeFileSync(path.join(outDir, 'textures.json'), JSON.stringify(list));
execFileSync('python3', [path.join(here, 'atlas.py'), path.join(A, 'textures', 'block'), path.join(outDir, 'textures.json'), path.join(outDir, 'atlas.png')], { stdio: 'inherit' });
const p = L.path;
const cams = {
    start: { pos: [L.start[0], L.start[1] + 1.6, L.start[2] - 1], look: [p.x(60), p.y(60), 60] },
    over: { pos: [0, E.GY + 150, -60], look: [0, E.GY, L.len * 0.5] },
};
L.rings.forEach((g, k) => { if (k % 3 === 1) cams['ring' + k] = { pos: [p.x(g.z - 20), p.y(g.z - 20) + 0.6, g.z - 20], look: [g.x, g.y, g.z] }; });
fs.writeFileSync(path.join(outDir, 'level.json'), JSON.stringify({ n, name: L.name, theme: L.theme, biome: L.biome, palette, tex, faces, rings: L.rings, ringBlocks: L.ringBlocks, cams, time: L.time }));
console.log(`level ${n} (${L.theme}, ${L.name}): ${ops.length} boxes, ${faces} faces, grid ${NX}x${NY}x${NZ}, ${palette.length - 1} blocks`);
