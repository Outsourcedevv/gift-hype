// Elytra Rings: 100 levels of flying an elytra through rings, in huge themed canyons Unbound builds
// in its own world (and the minus levels below level 1: ten easy ones that go round and round).
//
// Every level is a canyon of its own with a theme (a jungle, giant mushrooms, a snowy gorge, cherry
// blossom with torii gates, a library, Candy Land, a coral reef, a haunted graveyard, a terracotta town,
// a castle, a desert, an autumn forest, an ice palace, downtown, white cliffs, an alien planet, a crystal
// cave, the End, sky islands, a volcano): its cliffs, its ground, a river (or a road, a carpet...) and
// the things built in it. You start on an emerald pad high up at one end, jump off, open your elytra and
// fly down the canyon through the rings, in order. Through the last one: on to the next level. Fly into
// anything (or miss a ring) and you crash: back to the start of the level.
//
// Everything is designed here from a seed, so the world always comes out the same. Each level is a
// list of boxes ("fill" commands): the world is built from them once, and tools/elytra/preview.mjs
// draws them (with Minecraft's own textures) to check the looks.

import fs from 'node:fs';
import path from 'node:path';
import { SAVES_DIR } from './singleplayer.js';
import { knockFiles, knockCommand, MAX_PUNCHES_PER_GIFT } from './knock.js';

// "2": the flight paths were redone so every ring can really be reached with Minecraft's elytra (the first
// ones had rings you'd have to climb to, or too little drop), so a fresh world; "1" is left as it was.
export const ELYTRA_WORLD = 'Unbound Elytra Rings 2';
export const ELYTRA_MC = '26.2';
export const ELYTRA_BUILD = 1;                    // bump when the levels change, to rebuild them
export const LEVELS = 100;
export const MINUS = 10;                          // the minus levels' own designs (-1 to -10, then round again)

export const ELYTRA_PROPS = [
    'level-type=minecraft\\:flat',
    'generator-settings={"layers":[{"block":"minecraft:air","height":1}],"biome":"minecraft:plains"}',
    'generate-structures=false', 'difficulty=peaceful', 'gamemode=adventure', 'allow-flight=true',
];

// ---------- where things are ----------
export const GY = 64;                     // you stand on the canyon floor at y=64 (its top blocks are at 63)
const TOP = GY + 104;                     // the cliffs' tops
const JAIL = [-3000, GY + 40, -3000], WIN = [-3000, GY + 40, -2900];
// each level has its own spot: ten across, ten down (and the minus levels on a row of their own)
const levelOrigin = n => n > 0 ? [20000 + ((n - 1) % 10) * 360, 20000 + Math.floor((n - 1) / 10) * 640]
    : [20000 + ((-n - 1) % MINUS) * 360, 20000 - 1400];
const J = o => JSON.stringify(o);

// ---------- a seeded random, and smooth noise ----------
function rngFor(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), range: (lo, hi) => lo + next() * (hi - lo), pick: list => list[Math.floor(next() * list.length)], chance: p => next() < p,
        weighted: list => { let t = 0; for (const [, w] of list) t += w; let v = next() * t; for (const [b, w] of list) { if ((v -= w) < 0) return b; } return list[0][0]; } };
}
function hash(x, y, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const smooth = t => t * t * (3 - 2 * t);
function noise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = smooth(x - xi), yf = smooth(y - yi);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}
const fbm = (x, y, s, o = 3) => { let v = 0, amp = 0.5, f = 1, t = 0; for (let i = 0; i < o; i++) { v += noise(x * f, y * f, s + i * 97) * amp; t += amp; amp *= 0.5; f *= 2; } return v / t; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------- building: boxes in the level's own coordinates (x across, z along, y as in the world) ----------
class Build {
    constructor() { this.ops = []; }
    fill(x1, y1, z1, x2, y2, z2, b) {
        if (!b) return;
        x1 = Math.round(x1); x2 = Math.round(x2); y1 = Math.round(y1); y2 = Math.round(y2); z1 = Math.round(z1); z2 = Math.round(z2);
        this.ops.push([Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2), Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2), b]);
    }
    set(x, y, z, b) { this.fill(x, y, z, x, y, z, b); }
}
const leaf = k => `${k}_leaves[persistent=true]`;

// ---- shapes ----
// an ellipsoid, as rows of fills (pick(y, dz, dx-edge) can change the block)
function ellipsoid(B, cx, cy, cz, rx, ry, rz, block, { yMin = -1e9, yMax = 1e9, pick = null } = {}) {
    cx = Math.round(cx); cy = Math.round(cy); cz = Math.round(cz);
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
        const y = cy + dy; if (y < yMin || y > yMax) continue;
        const fy = 1 - (dy / (ry + 0.3)) ** 2; if (fy < 0) continue;
        for (let dz = -Math.ceil(rz); dz <= Math.ceil(rz); dz++) {
            const f = fy - (dz / (rz + 0.3)) ** 2; if (f < 0) continue;
            const w = Math.floor(rx * Math.sqrt(f) + 0.3);
            B.fill(cx - w, y, cz + dz, cx + w, y, cz + dz, pick ? pick(y, dz) : block);
        }
    }
}
const sphere = (B, x, y, z, r, b, o) => ellipsoid(B, x, y, z, r, r, r, b, o);
// an upright cylinder (one fill per row)
function cylinder(B, cx, cz, y1, y2, r, block) {
    cx = Math.round(cx); cz = Math.round(cz);
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) {
        const f = (r + 0.3) ** 2 - dz * dz; if (f < 0) continue;
        const w = Math.floor(Math.sqrt(f));
        B.fill(cx - w, y1, cz + dz, cx + w, y2, cz + dz, block);
    }
}
// a flat disc (a ring if inner > 0)
function disc(B, cx, y, cz, r, block, inner = 0) {
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) {
        const f = (r + 0.3) ** 2 - dz * dz; if (f < 0) continue;
        const w = Math.floor(Math.sqrt(f));
        if (inner > 0 && dz * dz < inner * inner) {
            const wi = Math.ceil(Math.sqrt(inner * inner - dz * dz));
            if (wi <= w) { B.fill(cx - w, y, cz + dz, cx - wi, y, cz + dz, block); B.fill(cx + wi, y, cz + dz, cx + w, y, cz + dz, block); }
        } else B.fill(cx - w, y, cz + dz, cx + w, y, cz + dz, block);
    }
}
// a cone (r at the bottom down to tip at the top)
function cone(B, cx, cz, y1, h, r, block, pickY = null) {
    for (let k = 0; k < h; k++) { const rr = r * (1 - k / h); if (rr < 0.2) { B.set(cx, y1 + k, cz, pickY ? pickY(k) : block); continue; } disc(B, cx, y1 + k, cz, rr, pickY ? pickY(k) : block); }
}
// a thick line of blocks from a to b
function line(B, a, b, block, t = 0) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2]))));
    let last = '';
    for (let i = 0; i <= n; i++) {
        const x = Math.round(a[0] + (b[0] - a[0]) * i / n), y = Math.round(a[1] + (b[1] - a[1]) * i / n), z = Math.round(a[2] + (b[2] - a[2]) * i / n);
        const k = `${x},${y},${z}`; if (k === last) continue; last = k;
        B.fill(x - t, y - t, z - t, x + t, y + t, z + t, block);
    }
}

// ---------- the things built in the levels ----------
// a leafy tree: a trunk, a few branches and round blobs of leaves
function roundTree(B, r, x, y, z, { wood, leaves, h = 10, size = 4, thick = 0, blobs = 3, flat = 0.75, extra = null }) {
    B.fill(x, y, z, x + thick, y + h, z + thick, wood);
    const top = [x + thick / 2, y + h, z + thick / 2];
    ellipsoid(B, top[0], top[1], top[2], size, size * flat, size, leaves);
    for (let i = 0; i < blobs; i++) {
        const a = r.next() * Math.PI * 2, d = size * r.range(0.6, 1.0), by = y + h * r.range(0.62, 0.95);
        const bx = top[0] + Math.cos(a) * d, bz = top[2] + Math.sin(a) * d;
        line(B, [x + thick / 2, by - 2, z + thick / 2], [bx, by, bz], wood);
        ellipsoid(B, bx, by + 1, bz, size * 0.7, size * 0.55, size * 0.7, leaves);
    }
    if (extra) extra(top);
}
// a cherry tree: a dark leaning trunk, then big flat pink clouds with blossom hanging down
function cherryTree(B, r, x, y, z, size = 7) {
    const h = Math.round(size * 1.3), lean = r.pick([-1, 1]) * r.int(1, 3);
    line(B, [x, y, z], [x + lean, y + h, z + r.int(-1, 1)], 'cherry_wood', 0);
    line(B, [x + 1, y, z], [x + lean + 1, y + h - 2, z], 'cherry_wood', 0);
    const cx = x + lean, cy = y + h, cz = z;
    const blobs = [[0, 0, 0, 1], [size * 0.8, -1, size * 0.3, 0.75], [-size * 0.7, -1, -size * 0.4, 0.75], [size * 0.2, 1, -size * 0.8, 0.7], [-size * 0.3, 0, size * 0.8, 0.7]];
    for (const [dx, dy, dz, s] of blobs) {
        line(B, [cx, cy - 2, cz], [cx + dx * 0.7, cy + dy - 1, cz + dz * 0.7], 'cherry_wood');
        ellipsoid(B, cx + dx, cy + dy, cz + dz, size * s, size * s * 0.5, size * s, leaf('cherry'));
        // blossom hanging under the edge
        for (let k = 0; k < 5; k++) {
            const a = r.next() * Math.PI * 2, rr = size * s * r.range(0.6, 0.95);
            const hx = Math.round(cx + dx + Math.cos(a) * rr), hz = Math.round(cz + dz + Math.sin(a) * rr);
            B.fill(hx, cy + dy - r.int(2, 4), hz, hx, cy + dy - 1, hz, leaf('cherry'));
        }
    }
}
// a spruce, with snow on it (or not)
function spruce(B, r, x, y, z, h = 14, snow = true) {
    B.fill(x, y, z, x, y + h, z, 'spruce_wood');
    const layers = Math.floor(h * 0.8);
    for (let k = 0; k < layers; k++) {
        const t = k / layers, rr = (1 - t) * (h * 0.3) + 0.6 + ((k % 3 === 0) ? 0.8 : 0);
        const yy = y + Math.floor(h * 0.25) + k;
        disc(B, x, yy, z, rr, leaf('spruce'));
        if (snow && k % 3 === 0) disc(B, x, yy + 1, z, rr * 0.75, 'snow_block', Math.max(0, rr * 0.75 - 1.2));
    }
    B.set(x, y + h + 1, z, snow ? 'snow_block' : leaf('spruce'));
}
// a giant jungle tree (2x2 trunk, buttress roots, blobs all the way up)
function jungleTree(B, r, x, y, z, h = 32) {
    B.fill(x, y, z, x + 1, y + h, z + 1, 'jungle_wood');
    for (const [dx, dz] of [[-1, 0], [2, 1], [0, -1], [1, 2]]) B.fill(x + dx, y, z + dz, x + dx, y + r.int(2, 5), z + dz, 'jungle_wood');
    ellipsoid(B, x + 0.5, y + h, z + 0.5, 8, 4, 8, leaf('jungle'));
    for (let i = 0; i < 4; i++) {
        const by = y + Math.round(h * r.range(0.4, 0.85)), a = r.next() * Math.PI * 2, d = r.range(4, 7);
        const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
        line(B, [x, by - 2, z], [bx, by, bz], 'jungle_wood');
        ellipsoid(B, bx, by + 1, bz, 4, 2.5, 4, leaf('jungle'));
    }
    // hanging leaves like vines
    for (let i = 0; i < 10; i++) { const a = r.next() * Math.PI * 2, d = r.range(5, 8); const vx = Math.round(x + Math.cos(a) * d), vz = Math.round(z + Math.sin(a) * d); B.fill(vx, y + h - r.int(6, 12), vz, vx, y + h - 3, vz, leaf('jungle')); }
}
// a dead, twisted tree (the graveyard's)
function deadTree(B, r, x, y, z, h = 12) {
    line(B, [x, y, z], [x + r.int(-1, 1), y + h, z + r.int(-1, 1)], 'dark_oak_wood', 0);
    B.fill(x - 1, y, z, x + 1, y + 1, z, 'dark_oak_wood'); B.fill(x, y, z - 1, x, y + 1, z + 1, 'dark_oak_wood');
    for (let i = 0; i < 6; i++) {
        const by = y + Math.round(h * r.range(0.45, 0.95)), a = r.next() * Math.PI * 2, d = r.range(3, 7);
        const ex = x + Math.cos(a) * d, ez = z + Math.sin(a) * d, ey = by + r.int(1, 4);
        line(B, [x, by, z], [ex, ey, ez], 'dark_oak_wood');
        line(B, [ex, ey, ez], [ex + Math.cos(a + 0.8) * 2, ey + 2, ez + Math.sin(a + 0.8) * 2], 'dark_oak_fence');
    }
}
// a giant mushroom: a pale stem and a big spotty dome
function mushroom(B, r, x, y, z, h = 14, red = true) {
    const cap = red ? 'red_mushroom_block' : 'brown_mushroom_block', R = Math.round(h * 0.55);
    const bend = r.int(-2, 2);
    line(B, [x, y, z], [x + bend, y + h, z], 'mushroom_stem', 1);
    ellipsoid(B, x + bend, y + h, z, R, R * 0.55, R, cap, { yMin: y + h - 1 });
    B.fill(x + bend - R + 2, y + h - 1, z - R + 2, x + bend + R - 2, y + h - 1, z + R - 2, 'mushroom_stem');     // the gills underneath
    ellipsoid(B, x + bend, y + h - 1, z, R - 1, 0.5, R - 1, 'mushroom_stem', { yMin: y + h - 1, yMax: y + h - 1 });
    if (red) for (let i = 0; i < R * 2; i++) {                          // white spots
        const a = r.next() * Math.PI * 2, t = r.range(0.1, 0.8);
        const sx = Math.round(x + bend + Math.cos(a) * R * t), sz = Math.round(z + Math.sin(a) * R * t);
        const sy = Math.round(y + h + R * 0.55 * Math.sqrt(Math.max(0, 1 - t * t)));
        B.fill(sx, sy, sz, sx + 1, sy, sz + 1, 'white_concrete');
    }
}
// a building: a box with rows of windows, a roof edge, and maybe something on the roof
function building(B, r, x1, z1, x2, z2, y, h, { wall, inner = 'gray_concrete', window = 'light_blue_stained_glass', floor = 4, pitch = 3, trim = null, faces = 'all', roof = null, winH = 2 }) {
    B.fill(x1, y, z1, x2, y + h, z2, inner);
    const faceList = faces === 'all' ? ['n', 's', 'e', 'w'] : faces;
    // window rows, the walls between them, the columns between windows
    for (let fy = y + 1; fy + winH <= y + h - 1; fy += floor) {
        for (const f of faceList) {
            if (f === 'n') B.fill(x1, fy, z1, x2, fy + winH - 1, z1, window);
            if (f === 's') B.fill(x1, fy, z2, x2, fy + winH - 1, z2, window);
            if (f === 'w') B.fill(x1, fy, z1, x1, fy + winH - 1, z2, window);
            if (f === 'e') B.fill(x2, fy, z1, x2, fy + winH - 1, z2, window);
        }
        for (const f of faceList) {
            if (f === 'n' || f === 's') { const zz = f === 'n' ? z1 : z2; B.fill(x1, fy + winH, zz, x2, Math.min(y + h, fy + floor - 1), zz, wall); for (let xx = x1; xx <= x2; xx += pitch) B.fill(xx, fy, zz, xx, fy + winH - 1, zz, wall); }
            else { const xx = f === 'w' ? x1 : x2; B.fill(xx, fy + winH, z1, xx, Math.min(y + h, fy + floor - 1), z2, wall); for (let zz = z1; zz <= z2; zz += pitch) B.fill(xx, fy, zz, xx, fy + winH - 1, zz, wall); }
        }
    }
    for (const f of faceList) {             // the bottom row and the corners in the wall's colour
        if (f === 'n') B.fill(x1, y, z1, x2, y, z1, wall); if (f === 's') B.fill(x1, y, z2, x2, y, z2, wall);
        if (f === 'w') B.fill(x1, y, z1, x1, y, z2, wall); if (f === 'e') B.fill(x2, y, z1, x2, y, z2, wall);
    }
    B.fill(x1, y, z1, x1, y + h, z1, wall); B.fill(x2, y, z1, x2, y + h, z1, wall); B.fill(x1, y, z2, x1, y + h, z2, wall); B.fill(x2, y, z2, x2, y + h, z2, wall);
    if (trim) { B.fill(x1 - 1, y + h + 1, z1 - 1, x2 + 1, y + h + 1, z2 + 1, trim); B.fill(x1, y + h + 1, z1, x2, y + h + 1, z2, roof || trim); }
    if (roof && !trim) B.fill(x1, y + h + 1, z1, x2, y + h + 1, z2, roof);
}
// a pitched roof over x1..x2 (ridge along z)
function gableRoof(B, x1, z1, x2, z2, y, block, gableBlock = null) {
    const w = x2 - x1, steps = Math.ceil(w / 2) + 1;
    for (let k = 0; k < steps; k++) {
        const a = x1 - 1 + k, b = x2 + 1 - k; if (a > b) break;
        B.fill(a, y + k, z1 - 1, b, y + k, z2 + 1, block);
        if (gableBlock && b - a > 1) { B.fill(a + 1, y + k, z1, b - 1, y + k, z1, gableBlock); B.fill(a + 1, y + k, z2, b - 1, y + k, z2, gableBlock); }
    }
}
// a torii gate across x (pillars at x1 and x2), facing along z
function torii(B, x1, x2, y, z, h) {
    for (const x of [x1, x2]) { B.fill(x, y, z, x, y + h, z, 'red_concrete'); B.fill(x - 1, y, z - 1, x + 1, y + 1, z + 1, 'black_concrete'); }
    B.fill(x1 - 2, y + h - 2, z, x2 + 2, y + h - 2, z, 'red_concrete');
    B.fill(x1 - 3, y + h + 1, z, x2 + 3, y + h + 1, z, 'red_concrete');
    B.fill(x1 - 3, y + h + 2, z, x2 + 3, y + h + 2, z, 'black_concrete');
    B.fill(Math.round((x1 + x2) / 2), y + h - 1, z, Math.round((x1 + x2) / 2), y + h, z, 'red_concrete');
}
// an arch round a ring: two pillars and a curved top (above the ring), facing along z. pick(x, y) can
// stripe it (candy canes...)
function arch(B, x1, x2, y, z, h, block, { accent = null, pick = null, depth = 1 } = {}) {
    const mid = (x1 + x2) / 2, R0 = (x2 - x1) / 2, top = y + h;
    const bl = (x, yy) => pick ? pick(x, yy) : block;
    for (const px of [x1 - 1, x2]) for (let yy = y; yy <= top; yy += 1) B.fill(px, yy, z - depth, px + 1, yy, z + depth, bl(px, yy));
    for (let x = x1 + 1; x < x2; x++) {
        const dx = x - mid, under = Math.round(top - 2 - (R0 - Math.sqrt(Math.max(0, R0 * R0 - dx * dx))));
        for (let yy = under; yy <= top + 1; yy++) B.fill(x, yy, z - depth, x, yy, z + depth, bl(x, yy));
    }
    if (accent) { B.fill(x1 - 2, top + 2, z - depth - 1, x2 + 2, top + 2, z + depth + 1, accent); B.fill(x1 - 1, y, z - depth - 1, x1, y + 1, z + depth + 1, accent); B.fill(x2, y, z - depth - 1, x2 + 1, y + 1, z + depth + 1, accent); }
}
// a stepped temple (the jungle's): mossy stone, a shrine on top
function temple(B, r, x, y, z, R) {
    for (let k = 0; k < R; k += 2) B.fill(x - R + k, y + k, z - R + k, x + R - k, y + k + 1, z + R - k, k % 4 ? 'mossy_stone_bricks' : 'cracked_stone_bricks');
    const t = y + R + (R % 2);
    B.fill(x - 2, t, z - 2, x + 2, t + 4, z + 2, 'chiseled_stone_bricks'); B.fill(x - 1, t, z - 2, x + 1, t + 2, z - 2, 'black_concrete');
    B.fill(x - 3, t + 5, z - 3, x + 3, t + 5, z + 3, 'mossy_stone_bricks');
    for (let i = 0; i < 8; i++) { const a = r.next() * Math.PI * 2, d = r.range(R * 0.4, R); const vx = Math.round(x + Math.cos(a) * d), vz = Math.round(z + Math.sin(a) * d); B.fill(vx, y + 1, vz, vx, y + Math.round(R - d) + 2, vz, leaf('jungle')); }
}
// an igloo
function igloo(B, x, y, z, R) {
    ellipsoid(B, x, y, z, R, R * 0.8, R, 'snow_block', { yMin: y });
    ellipsoid(B, x, y, z, R - 1, R * 0.8 - 1, R - 1, 'air', { yMin: y });
    B.fill(x - 1, y, z - R - 2, x + 1, y + 2, z - R + 1, 'snow_block'); B.fill(x, y, z - R - 2, x, y + 1, z - R + 1, 'air');
    B.set(x, y + Math.round(R * 0.8) - 1, z, 'sea_lantern');
}
// a wrecked ship on its side (the coral reef's)
function shipwreck(B, r, x, y, z) {
    const L = r.int(14, 20), lean = 1;
    for (let k = 0; k < L; k++) { const w = Math.round(3.5 * Math.sin(Math.PI * (k + 1) / (L + 1))) + 1; B.fill(x - w, y, z + k, x + w, y + 2 + lean, z + k, k % 5 === 2 ? 'dark_oak_planks' : 'spruce_planks'); B.fill(x - w + 1, y + 1, z + k, x + w - 1, y + 3, z + k, 'air'); }
    B.fill(x, y + 2, z + 3, x, y + 14, z + 3, 'spruce_log'); B.fill(x - 4, y + 10, z + 3, x + 4, y + 10, z + 3, 'spruce_log');
    B.fill(x - 3, y + 6, z + 3, x + 3, y + 9, z + 3, 'white_wool');
    B.fill(x, y + 2, z + L - 5, x, y + 11, z + L - 5, 'spruce_log');
}
// a flying saucer
function ufo(B, x, y, z, R) {
    ellipsoid(B, x, y, z, R, 1.2, R, 'iron_block');
    ellipsoid(B, x, y + 1, z, R * 0.45, R * 0.35, R * 0.45, 'light_blue_stained_glass', { yMin: y + 1 });
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; B.set(Math.round(x + Math.cos(a) * (R - 1)), y - 1, Math.round(z + Math.sin(a) * (R - 1)), 'sea_lantern'); }
}
// a lollipop: a stick and a round sweet facing along z, in stripes
function lollipop(B, r, x, y, z, h, R, colors) {
    B.fill(x, y, z, x, y + h, z, 'white_concrete');
    const cy = y + h + R;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const d = Math.hypot(dx, dy); if (d > R + 0.3) continue;
        const a = Math.atan2(dy, dx), k = Math.floor(((a / (Math.PI * 2) + 1) * 6 + d * 0.55)) % colors.length;
        B.set(x + dx, cy + dy, z, colors[k]);
    }
}
// a doughnut lying flat (or standing up when stand=true)
function donut(B, r, x, y, z, R, dough, icing, stand = false) {
    const rt = R * 0.42, Rc = R - rt;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
        const d = Math.hypot(a, b) - Rc; if (Math.abs(d) > rt + 0.3) continue;
        const half = Math.sqrt(Math.max(0, (rt + 0.3) ** 2 - d * d)), lo = Math.round(-half), hi = Math.round(half);
        if (stand) { B.fill(x + a, y + R + b, z + lo, x + a, y + R + b, z + hi, dough); B.fill(x + a, y + R + b, z + lo, x + a, y + R + b, z + lo, icing); }
        else { B.fill(x + a, y + rt + lo, z + b, x + a, y + rt + hi, z + b, dough); B.set(x + a, y + rt + hi, z + b, icing); }
    }
    if (!stand) for (let i = 0; i < R * 3; i++) { const a = r.next() * Math.PI * 2, rr = Rc + r.range(-rt * 0.6, rt * 0.6); B.set(Math.round(x + Math.cos(a) * rr), Math.round(y + rt * 2 + 0.4), Math.round(z + Math.sin(a) * rr), r.pick(['red_concrete', 'yellow_concrete', 'lime_concrete', 'light_blue_concrete', 'white_concrete'])); }
}
// a layer cake with candles
function cake(B, r, x, y, z, R, tiers = 3) {
    let yy = y;
    for (let t = 0; t < tiers; t++) {
        const rr = R - t * Math.max(2, Math.round(R / 3)), hh = 4;
        cylinder(B, x, z, yy, yy + hh - 1, rr, r.pick(['brown_terracotta', 'pink_terracotta', 'white_terracotta']));
        cylinder(B, x, z, yy + 1, yy + 1, rr, r.pick(['pink_concrete', 'white_concrete', 'light_blue_concrete']));
        disc(B, x, yy + hh, z, rr, 'white_concrete');
        for (let k = 0; k < rr * 2; k++) { const a = k / (rr * 2) * Math.PI * 2; B.set(Math.round(x + Math.cos(a) * rr), yy + hh - 1, Math.round(z + Math.sin(a) * rr), 'white_concrete'); }
        yy += hh + 1;
    }
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2, rr = Math.max(1, R - (tiers - 1) * Math.max(2, Math.round(R / 3)) - 1); const cx = Math.round(x + Math.cos(a) * rr), cz = Math.round(z + Math.sin(a) * rr); B.fill(cx, yy, cz, cx, yy + 2, cz, r.pick(['light_blue_concrete', 'yellow_concrete', 'pink_concrete'])); B.set(cx, yy + 3, cz, 'shroomlight'); }
}
// a candy cane
function candyCane(B, x, y, z, h) {
    for (let k = 0; k <= h; k++) B.set(x, y + k, z, (k >> 1) % 2 ? 'red_concrete' : 'white_concrete');
    const R = 3;
    for (let a = 0; a <= 180; a += 12) { const t = a * Math.PI / 180; B.fill(Math.round(x + R - Math.cos(t) * R), Math.round(y + h + Math.sin(t) * R), z, Math.round(x + R - Math.cos(t) * R), Math.round(y + h + Math.sin(t) * R), z, (a / 12 >> 1) % 2 ? 'red_concrete' : 'white_concrete'); }
}
// a gravestone
function grave(B, r, x, y, z) {
    const t = r.int(0, 2);
    if (t === 0) { B.fill(x, y, z, x + 1, y + 2, z, 'stone_bricks'); B.set(x, y + 3, z, 'stone_brick_wall'); }
    else if (t === 1) { B.fill(x, y, z, x, y + 3, z, 'cobblestone'); B.fill(x - 1, y + 2, z, x + 1, y + 2, z, 'cobblestone'); }
    else { B.fill(x, y, z, x + 1, y + 1, z, 'mossy_stone_bricks'); B.set(x, y + 2, z, 'mossy_cobblestone'); }
    B.fill(x - 1, y - 1, z + 1, x + 2, y - 1, z + 3, 'coarse_dirt');
}
// a palm tree
function palm(B, r, x, y, z, h = 12) {
    const lx = r.pick([-1, 1]) * r.int(2, 4), lz = r.int(-2, 2);
    line(B, [x, y, z], [x + lx * 0.5, y + h * 0.55, z + lz * 0.5], 'jungle_wood');
    line(B, [x + lx * 0.5, y + h * 0.55, z + lz * 0.5], [x + lx, y + h, z + lz], 'jungle_wood');
    const tx = x + lx, ty = y + h, tz = z + lz;
    for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2 + r.next() * 0.3, L = r.range(4, 6);
        line(B, [tx, ty + 1, tz], [tx + Math.cos(a) * L * 0.6, ty + 2, tz + Math.sin(a) * L * 0.6], leaf('jungle'));
        line(B, [tx + Math.cos(a) * L * 0.6, ty + 2, tz + Math.sin(a) * L * 0.6], [tx + Math.cos(a) * L, ty - 1, tz + Math.sin(a) * L], leaf('jungle'));
    }
    B.fill(tx, ty, tz, tx, ty + 1, tz, 'jungle_wood');
}
// a crystal: a tall leaning prism, shiny
function crystal(B, r, x, y, z, h, col) {
    const lean = [r.range(-0.3, 0.3), r.range(-0.3, 0.3)], R = Math.max(1, h / 7);
    for (let k = 0; k < h; k++) { const rr = R * (1 - (k / h) ** 1.5) + 0.2; disc(B, Math.round(x + lean[0] * k), y + k, Math.round(z + lean[1] * k), rr, k < h * 0.25 ? 'amethyst_block' : col); }
}
// a floating island: grass on top, rock hanging under it
function island(B, r, x, y, z, R, top = 'grass_block', dirt = 'dirt', rock = 'stone') {
    disc(B, x, y, z, R, top);
    for (let k = 1; k < R * 1.4; k++) { const rr = R * (1 - k / (R * 1.4)) ** 0.8 + r.range(-0.5, 0.5); if (rr < 0.6) break; disc(B, x + Math.round(r.range(-0.6, 0.6)), y - k, z + Math.round(r.range(-0.6, 0.6)), rr, k < 3 ? dirt : rock); }
}

// ---------- the themes ----------
// each: its names, the biome (grass, leaf and water colours), the cliffs (blocks picked by a pattern),
// the ground, the river (or road, carpet...), the rings' colours, the ambient particles, and what's built
const W = (...a) => a;            // a weighted list: W(['stone', 3], ['andesite', 1])
const THEMES = {
    jungle: {
        names: ['Jungle Run', 'Vine Valley', 'Canopy Dive', 'Temple Falls', 'Wild Jungle'],
        biome: 'jungle', ring: ['red_concrete', 'honeycomb_block'], glow: 'red', particle: 'minecraft:spore_blossom_air',
        wall: { trunks: 'jungle_wood', fillers: W([leaf('jungle'), 5], ['moss_block', 3], ['mossy_cobblestone', 1], [leaf('azalea'), 1]), ledge: 'moss_block', top: 'grass_block', flare: 0.1, hang: leaf('jungle') },
        floor: { base: 'grass_block', mix: [['moss_block', 0.22], ['podzol', 0.1], ['coarse_dirt', 0.05]], dots: ['short_grass', 'short_grass', 'fern', 'bush', 'firefly_bush'], dotCount: 420 },
        river: { block: 'water', w: 2, edge: 'mud' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'mossy_stone_bricks', { accent: 'moss_block', pick: (x, yy) => hash(x, yy, 3) < 0.25 ? 'mossy_cobblestone' : hash(x, yy, 5) < 0.2 ? leaf('jungle') : 'mossy_stone_bricks' }), 3);
            for (let i = 0; i < 2; i++) put.ground(10, 24, (x, y, z) => temple(B, r, x, y, z, r.int(7, 10)), { r: 11, h: 16 });
            for (let i = 0; i < 14; i++) put.ground(5, 26, (x, y, z) => jungleTree(B, r, x, y, z, r.int(26, 40)), { r: 9, h: 40 });
            for (let i = 0; i < 30; i++) put.ground(2, 8, (x, y, z) => roundTree(B, r, x, y, z, { wood: 'jungle_wood', leaves: leaf('jungle'), h: r.int(3, 6), size: r.int(2, 3), blobs: 1 }), { r: 4, h: 9 });
            for (let i = 0; i < 40; i++) put.ground(1, 2, (x, y, z) => ellipsoid(B, x, y, z, r.int(1, 2), 1, r.int(1, 2), r.pick([leaf('jungle'), leaf('azalea'), 'moss_block'])), { r: 3, h: 3 });
            put.rim((x, y, z) => jungleTree(B, r, x, y, z, r.int(14, 22)), 18);
            put.canopy(leaf('jungle'), 'jungle_wood', 14);
            put.wallTrees((x, y, z) => roundTree(B, r, x, y, z, { wood: 'jungle_wood', leaves: leaf('jungle'), h: 3, size: 3, blobs: 1 }), 30);
        },
    },
    cherry: {
        names: ['Cherry Blossom', 'Sakura Gate', 'Petal Drift', 'Pink Valley', 'Blossom Way'],
        biome: 'cherry_grove', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:cherry_leaves',
        wall: { layers: ['stone', 'stone', 'andesite', 'stone', 'calcite', 'stone', 'tuff'], bandH: 4, tilt: 0.12, patches: [['moss_block', 0.12], ['calcite', 0.1]], ledge: 'grass_block', top: 'grass_block', flare: 0.16, hang: leaf('cherry') },
        floor: { base: 'grass_block', mix: [['moss_block', 0.08]], dots: ['pink_petals', 'pink_petals', 'pink_petals', 'short_grass', 'wildflowers'], dotCount: 520 },
        river: { block: 'water', w: 1, edge: 'stone' },
        decor(L, B, r, put) {
            for (let i = 0; i < 26; i++) put.ground(4, 24, (x, y, z) => cherryTree(B, r, x, y, z, r.int(5, 8)), { r: 8, h: 14 });
            put.gates((x1, x2, y, z, h) => torii(B, x1, x2, y, z, h), 3);
            for (let i = 0; i < 2; i++) put.ground(8, 24, (x, y, z) => { for (let k = 0; k < 4; k++) { const w = 5 - k; B.fill(x - w, y + k * 4, z - w, x + w, y + k * 4 + 2, z + w, 'stripped_cherry_wood'); B.fill(x - w - 1, y + k * 4 + 3, z - w - 1, x + w + 1, y + k * 4 + 3, z + w + 1, 'dark_oak_planks'); } }, { r: 7, h: 18 });
            put.rim((x, y, z) => cherryTree(B, r, x, y, z, r.int(5, 7)), 14);
            put.canopy(leaf('cherry'), 'cherry_wood', 6);
            put.wallTrees((x, y, z) => cherryTree(B, r, x, y, z, 4), 14);
        },
    },
    mushroom: {
        names: ['Mushroom Forest', 'Spore Canyon', 'Toadstool Drop', 'Fungi Falls', 'Red Cap Run'],
        biome: 'mushroom_fields', ring: ['blue_concrete', 'sea_lantern'], glow: 'blue', particle: 'minecraft:mycelium',
        wall: { layers: ['stone', 'granite', 'stone', 'red_terracotta', 'stone', 'brown_terracotta'], bandH: 5, tilt: 0.05, patches: [['red_mushroom_block', 0.18], ['mushroom_stem', 0.1]], ledge: 'mycelium', top: 'mycelium', flare: 0.14, hang: 'red_mushroom_block' },
        floor: { base: 'mycelium', mix: [['podzol', 0.12], ['coarse_dirt', 0.04]], dots: ['red_mushroom', 'brown_mushroom', 'red_mushroom'], dotCount: 260 },
        river: { block: 'water', w: 1, edge: 'stone' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => { arch(B, x1, x2, y, z, h, 'mushroom_stem'); ellipsoid(B, (x1 + x2) / 2, y + h + 2, z, (x2 - x1) / 2 + 3, 3, 4, 'red_mushroom_block', { yMin: y + h + 1 }); }, 2);
            for (let i = 0; i < 18; i++) put.ground(5, 24, (x, y, z) => mushroom(B, r, x, y, z, r.int(14, 26), r.chance(0.75)), { r: 12, h: 30 });
            for (let i = 0; i < 30; i++) put.ground(2, 6, (x, y, z) => mushroom(B, r, x, y, z, r.int(4, 7), r.chance(0.6)), { r: 4, h: 8 });
            put.rim((x, y, z) => mushroom(B, r, x, y, z, r.int(10, 16), true), 12);
            // shelf mushrooms growing out of the cliffs
            put.wallTrees((x, y, z) => { const side = Math.sign(x - L.cx(z)) || 1; ellipsoid(B, x - side * 2, y + 1, z, r.int(3, 5), 1.2, r.int(3, 5), r.chance(0.7) ? 'red_mushroom_block' : 'brown_mushroom_block', { yMin: y }); }, 40);
        },
    },
    snowy: {
        names: ['Frozen Peaks', 'Snowy Canyon', 'Pine Pass', 'Blizzard Gorge', 'Winter Drop'],
        biome: 'snowy_slopes', ring: ['magenta_concrete', 'sea_lantern'], glow: 'light_purple', particle: 'minecraft:white_ash',
        wall: { layers: ['stone', 'stone', 'calcite', 'stone', 'andesite', 'snow_block', 'stone', 'calcite', 'stone', 'tuff'], bandH: 3, tilt: 0.22, patches: [['packed_ice', 0.06], ['snow_block', 0.1]], ledge: 'snow_block', top: 'snow_block', flare: 0.14 },
        floor: { base: 'snow_block', mix: [['packed_ice', 0.04], ['powder_snow_base', 0]], dots: ['snow'], dotCount: 120 },
        river: { block: 'ice', w: 2, edge: 'packed_ice' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'packed_ice', { accent: 'snow_block', pick: (x, yy) => yy % 4 === 0 ? 'blue_ice' : 'packed_ice' }), 2);
            for (let i = 0; i < 3; i++) put.ground(5, 24, (x, y, z) => igloo(B, x, y, z, r.int(4, 5)), { r: 6, h: 5 });
            for (let i = 0; i < 40; i++) put.ground(3, 20, (x, y, z) => spruce(B, r, x, y, z, r.int(10, 22)), { r: 6, h: 22 });
            for (let i = 0; i < 6; i++) put.ground(3, 20, (x, y, z) => cone(B, x, z, y, r.int(12, 22), r.int(2, 3), 'packed_ice', k => k > 14 ? 'ice' : 'packed_ice'), { r: 4, h: 22 });
            put.rim((x, y, z) => spruce(B, r, x, y, z, r.int(10, 18)), 28);
            put.wallTrees((x, y, z) => spruce(B, r, x, y, z, r.int(6, 9)), 30);
        },
    },
    lava: {
        names: ['Lava Cavern', 'Magma Gorge', 'Fire Pit', 'Volcano Run', 'Ember Valley'],
        biome: 'basalt_deltas', ring: ['cyan_concrete', 'sea_lantern'], glow: 'aqua', particle: 'minecraft:ash', time: 13000,
        wall: { layers: ['blackstone', 'basalt', 'blackstone', 'smooth_basalt', 'blackstone', 'orange_terracotta', 'blackstone', 'tuff'], bandH: 4, tilt: 0.1, patches: [['magma_block', 0.12], ['obsidian', 0.04]], ledge: 'magma_block', top: 'blackstone', flare: 0.14 },
        floor: { base: 'blackstone', mix: [['basalt', 0.2], ['magma_block', 0.12], ['smooth_basalt', 0.06]], dots: [], dotCount: 0 },
        river: { block: 'lava', w: 3, edge: 'magma_block' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'blackstone', { accent: 'magma_block', pick: (x, yy) => hash(x, yy, 7) < 0.2 ? 'magma_block' : hash(x, yy, 9) < 0.3 ? 'basalt' : 'polished_blackstone_bricks' }), 3);
            for (let i = 0; i < 16; i++) put.ground(3, 24, (x, y, z) => { const h = r.int(10, 30); cone(B, x, z, y, h, r.int(2, 5), 'blackstone', k => k % 5 === 0 ? 'magma_block' : r.next() < 0.3 ? 'basalt' : 'blackstone'); }, { r: 6, h: 30 });
            for (let i = 0; i < 10; i++) put.ground(4, 20, (x, y, z) => { disc(B, x, y - 1, z, r.int(3, 5), 'lava'); disc(B, x, y - 2, z, 6, 'blackstone'); }, { r: 6, h: 2, low: true });
            put.lavafalls(6);
        },
    },
    library: {
        names: ['The Great Library', 'Book Canyon', 'Reading Room', 'Shelf Dive', 'Archive Run'],
        biome: 'plains', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:enchant',
        wall: { style: 'library' },
        floor: { checker: ['birch_planks', 'dark_oak_planks'], dots: [], dotCount: 0 },
        river: { block: 'red_wool', w: 2, edge: 'gold_block', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'dark_oak_planks', { accent: 'gold_block', pick: (x, yy) => (x === x1 - 1 || x === x2 + 1) ? 'dark_oak_log' : 'dark_oak_planks' }), 3);
            for (let i = 0; i < 10; i++) put.ground(4, 24, (x, y, z) => {          // a free-standing shelf tower
                const h = r.int(16, 36); B.fill(x - 2, y, z - 2, x + 2, y + h, z + 2, 'bookshelf'); for (const [a, b] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) B.fill(x + a, y, z + b, x + a, y + h, z + b, 'dark_oak_log');
                for (let k = 0; k <= h; k += 5) B.fill(x - 2, y + k, z - 2, x + 2, y + k, z + 2, 'dark_oak_planks'); B.fill(x - 3, y + h + 1, z - 3, x + 3, y + h + 1, z + 3, 'dark_oak_slab');
            }, { r: 5, h: 38 });
            for (let i = 0; i < 12; i++) put.ground(2, 24, (x, y, z) => { B.fill(x - 1, y, z, x + 1, y, z + 1, 'dark_oak_planks'); B.set(x, y + 1, z, 'lectern'); }, { r: 3, h: 3 });
            put.beams('dark_oak_log', 'lantern[hanging=true]', 5);
        },
    },
    candy: {
        names: ['Candy Land', 'Sugar Rush', 'Lollipop Lane', 'Frosting Falls', 'Gumdrop Gorge'],
        biome: 'plains', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:end_rod',
        wall: { style: 'cake' },
        floor: { base: 'pink_concrete', mix: [['white_concrete', 0.18], ['magenta_concrete', 0.04]], sprinkles: true, dots: [], dotCount: 0 },
        river: { block: 'brown_concrete', w: 3, edge: 'white_concrete', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'red_concrete', { pick: (x, yy) => ((x + yy) >> 1) % 2 ? 'red_concrete' : 'white_concrete' }), 3);
            const swirls = [['red_concrete', 'white_concrete'], ['light_blue_concrete', 'white_concrete', 'blue_concrete'], ['purple_concrete', 'white_concrete'], ['orange_concrete', 'yellow_concrete']];
            for (let i = 0; i < 14; i++) put.ground(4, 24, (x, y, z) => lollipop(B, r, x, y, z, r.int(10, 20), r.int(3, 6), r.pick(swirls)), { r: 7, h: 26 });
            for (let i = 0; i < 10; i++) put.ground(4, 24, (x, y, z) => donut(B, r, x, y, z, r.int(4, 6), 'orange_terracotta', r.pick(['pink_concrete', 'brown_concrete', 'light_blue_concrete', 'white_concrete'])), { r: 7, h: 5 });
            for (let i = 0; i < 7; i++) put.ground(4, 24, (x, y, z) => cake(B, r, x, y, z, r.int(5, 7), r.int(2, 3)), { r: 8, h: 18 });
            for (let i = 0; i < 10; i++) put.ground(2, 24, (x, y, z) => candyCane(B, x, y, z, r.int(8, 14)), { r: 4, h: 18 });
            for (let i = 0; i < 30; i++) put.ground(1, 24, (x, y, z) => ellipsoid(B, x, y, z, 1.5, 1.2, 1.5, r.pick(['lime_stained_glass', 'red_stained_glass', 'purple_stained_glass', 'yellow_stained_glass'])), { r: 2, h: 3 });
            put.rim((x, y, z) => lollipop(B, r, x, y, z, r.int(6, 10), r.int(3, 4), r.pick(swirls)), 16);
        },
    },
    coral: {
        names: ['Coral Reef', 'Sunken Garden', 'Reef Rider', 'Tide Pool', 'Lagoon Loop'],
        biome: 'warm_ocean', ring: ['yellow_concrete', 'glowstone'], glow: 'gold', particle: 'minecraft:bubble_pop',
        wall: { layers: ['sandstone', 'smooth_sandstone', 'sandstone', 'cut_sandstone', 'smooth_sandstone'], bandH: 3, tilt: 0.0, warp: 14, patches: [['moss_block', 0.14], ['green_terracotta', 0.05]], ledge: 'moss_block', top: 'moss_block', flare: 0.14, hang: 'pink_concrete' },
        floor: { base: 'light_blue_concrete', mix: [['blue_concrete', 0.1], ['purple_concrete', 0.05], ['light_blue_terracotta', 0.08]], dots: ['sea_pickle'], dotCount: 80 },
        river: null,
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'pink_concrete', { pick: (x, yy) => hash(x, yy, 4) < 0.3 ? 'magenta_concrete' : hash(x, yy, 6) < 0.2 ? 'white_concrete' : 'pink_concrete' }), 2);
            put.ground(10, 24, (x, y, z) => shipwreck(B, r, x, y, z), { r: 10, h: 15 });
            const cols = ['orange_concrete', 'pink_concrete', 'purple_concrete', 'magenta_concrete', 'yellow_concrete', 'red_terracotta', 'pink_terracotta'];
            for (let i = 0; i < 26; i++) put.ground(4, 24, (x, y, z) => {            // branching coral
                const c = r.pick(cols), h = r.int(8, 22);
                B.fill(x, y, z, x + 1, y + h, z + 1, c);
                for (let k = 0; k < 4; k++) { const by = y + r.int(3, h - 2), dx = r.pick([-1, 1]) * r.int(2, 4), dz = r.pick([-1, 1]) * r.int(1, 3); B.fill(Math.min(x, x + dx), by, z, Math.max(x, x + dx), by + 1, z + 1, c); B.fill(x + dx, by, z + dz, x + dx + 1, by + r.int(3, 6), z + dz + 1, c); }
            }, { r: 6, h: 24 });
            for (let i = 0; i < 18; i++) put.ground(2, 24, (x, y, z) => { const c = r.pick(cols); ellipsoid(B, x, y + 1, z, r.int(2, 3), 2, r.int(2, 3), c); for (let k = 0; k < 5; k++) B.set(x + r.int(-2, 2), y + 3, z + r.int(-2, 2), 'white_concrete'); }, { r: 4, h: 4 });
            for (let i = 0; i < 20; i++) put.ground(2, 24, (x, y, z) => B.fill(x, y, z, x + r.int(0, 1), y + r.int(4, 12), z, r.pick(['green_concrete', 'lime_terracotta', 'green_terracotta'])), { r: 3, h: 12 });
            for (let i = 0; i < 12; i++) put.ground(3, 24, (x, y, z) => ellipsoid(B, x, y, z, 2, 1, 2, r.pick(['white_terracotta', 'pink_terracotta'])), { r: 3, h: 2 });
            put.rim((x, y, z) => palm(B, r, x, y, z, r.int(8, 12)), 18);
        },
    },
    graveyard: {
        names: ['Haunted Graveyard', 'Ghost Gorge', 'Crypt Canyon', 'Spooky Hollow', 'Tomb Drop'],
        biome: 'pale_garden', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:soul', time: 13500,
        wall: { layers: ['deepslate', 'cobbled_deepslate', 'deepslate', 'tuff', 'deepslate', 'cobbled_deepslate'], bandH: 4, tilt: 0.1, patches: [['gray_terracotta', 0.1], ['pale_moss_block', 0.08]], ledge: 'coarse_dirt', top: 'podzol', flare: 0.14, hang: 'pale_hanging_moss' },
        floor: { base: 'coarse_dirt', mix: [['podzol', 0.25], ['rooted_dirt', 0.1], ['pale_moss_block', 0.12]], dots: ['short_dry_grass', 'dead_bush', 'cobweb', 'short_dry_grass'], dotCount: 300 },
        river: { block: 'gravel', w: 1, edge: 'cobblestone', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => { arch(B, x1, x2, y, z, h, 'deepslate_bricks', { accent: 'polished_deepslate' }); B.set(Math.round((x1 + x2) / 2), y + h - 3, z, 'soul_lantern[hanging=true]'); }, 3);
            for (let i = 0; i < 18; i++) put.ground(4, 24, (x, y, z) => deadTree(B, r, x, y, z, r.int(10, 20)), { r: 8, h: 22 });
            for (let i = 0; i < 60; i++) put.ground(1, 24, (x, y, z) => grave(B, r, x, y, z), { r: 2, h: 4 });
            for (let i = 0; i < 14; i++) put.ground(1, 24, (x, y, z) => B.set(x, y, z, r.chance(0.5) ? 'jack_o_lantern' : 'carved_pumpkin'), { r: 1, h: 1 });
            for (let i = 0; i < 3; i++) put.ground(6, 24, (x, y, z) => { B.fill(x - 3, y, z - 4, x + 3, y + 5, z + 4, 'deepslate_bricks'); gableRoof(B, x - 3, z - 4, x + 3, z + 4, y + 6, 'deepslate_tiles'); B.fill(x - 1, y, z - 4, x + 1, y + 3, z - 4, 'black_concrete'); }, { r: 7, h: 12 });
            for (let i = 0; i < 10; i++) put.air((x, y, z) => { ellipsoid(B, x, y, z, 1, 1.6, 1, 'white_stained_glass'); B.fill(x - 1, y - 2, z, x + 1, y - 2, z, 'white_stained_glass'); }, 3);
            put.rim((x, y, z) => deadTree(B, r, x, y, z, r.int(8, 12)), 14);
        },
    },
    terracotta: {
        names: ['Terracotta Town', 'Clay Canyon', 'Rust Alley', 'Sunset Streets', 'Brick Drop'],
        biome: 'badlands', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:falling_dust{block_state:"minecraft:red_sand"}',
        wall: { style: 'town', wall: ['orange_terracotta', 'terracotta', 'red_terracotta', 'brown_terracotta'], window: 'yellow_stained_glass', roof: 'oxidized_cut_copper' },
        floor: { base: 'polished_andesite', mix: [['andesite', 0.2], ['stone_bricks', 0.1]], dots: [], dotCount: 0 },
        river: { block: 'lava', w: 1, edge: 'blackstone' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'orange_terracotta', { accent: 'oxidized_cut_copper', pick: (x, yy) => yy % 3 === 0 ? 'terracotta' : 'orange_terracotta' }), 3);
            for (let i = 0; i < 8; i++) put.ground(5, 24, (x, y, z) => { const w = r.int(3, 5), h = r.int(14, 34); building(B, r, x - w, z - w, x + w, z + w, y, h, { wall: r.pick(['orange_terracotta', 'terracotta', 'red_terracotta']), inner: 'brown_terracotta', window: 'yellow_stained_glass', floor: 5, pitch: 3 }); cone(B, x, z, y + h + 1, Math.round(w * 1.4), w + 1, 'oxidized_cut_copper'); }, { r: 7, h: 40 });
            for (let i = 0; i < 10; i++) put.ground(4, 24, (x, y, z) => { disc(B, x, y - 1, z, r.int(2, 3), 'lava'); disc(B, x, y - 2, z, 4, 'blackstone'); }, { r: 4, h: 1, low: true });
            put.beams('stripped_spruce_wood', 'lantern[hanging=true]', 6);
        },
    },
    castle: {
        names: ['Castle Keep', 'Royal Courtyard', 'Tower Run', 'Kingdom Gate', 'Knight Flight'],
        biome: 'plains', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:happy_villager',
        wall: { style: 'castle' },
        floor: { base: 'grass_block', mix: [['moss_block', 0.1], ['coarse_dirt', 0.04]], dots: ['short_grass', 'short_grass', 'poppy', 'dandelion', 'oxeye_daisy'], dotCount: 380 },
        river: { block: 'cobblestone', w: 2, edge: 'gravel', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'stone_bricks', { accent: 'stone_bricks', pick: (x, yy) => hash(x, yy, 2) < 0.2 ? 'mossy_stone_bricks' : 'stone_bricks', depth: 2 }), 3);
            for (let i = 0; i < 7; i++) put.ground(6, 24, (x, y, z) => { const R = r.int(3, 5), h = r.int(18, 36); cylinder(B, x, z, y, y + h, R, 'stone_bricks'); for (let k = 4; k < h; k += 6) B.fill(x - R, y + k, z, x + R, y + k + 1, z, 'black_concrete'); cylinder(B, x, z, y + h + 1, y + h + 1, R + 1, 'stone_bricks'); cone(B, x, z, y + h + 2, R * 3, R + 1, r.pick(['dark_oak_planks', 'deepslate_tiles', 'blue_terracotta'])); B.fill(x, y + h + 2 + R * 3, z, x, y + h + 6 + R * 3, z, 'dark_oak_fence'); B.fill(x + 1, y + h + 4 + R * 3, z, x + 3, y + h + 5 + R * 3, z, r.pick(['red_wool', 'blue_wool', 'yellow_wool'])); }, { r: 7, h: 50 });
            for (let i = 0; i < 5; i++) put.ground(3, 24, (x, y, z) => { B.fill(x - 3, y, z - 2, x + 3, y + 3, z + 2, 'white_wool'); for (let k = -3; k <= 3; k += 2) B.fill(x + k, y + 4, z - 2, x + k, y + 4, z + 2, r.pick(['red_wool', 'blue_wool'])); B.fill(x - 3, y + 4, z - 2, x + 3, y + 4, z - 2, 'red_wool'); }, { r: 5, h: 6 });
            for (let i = 0; i < 8; i++) put.ground(2, 24, (x, y, z) => B.fill(x, y, z, x + r.int(1, 2), y, z + r.int(1, 2), 'hay_block'), { r: 3, h: 2 });
        },
    },
    desert: {
        names: ['Desert Temple', 'Pyramid Pass', 'Sand Dunes', 'Oasis Run', 'Pharaoh Flight'],
        biome: 'desert', ring: ['blue_concrete', 'sea_lantern'], glow: 'blue', particle: 'minecraft:falling_dust{block_state:"minecraft:sand"}',
        wall: { layers: ['sandstone', 'sandstone', 'smooth_sandstone', 'orange_terracotta', 'sandstone', 'cut_sandstone', 'yellow_terracotta', 'sandstone'], bandH: 3, tilt: 0.0, warp: 5, patches: [['chiseled_sandstone', 0.02]], ledge: 'sandstone', top: 'smooth_sandstone', flare: 0.16 },
        floor: { base: 'sand', mix: [['sandstone', 0.12], ['smooth_sandstone', 0.08]], dots: ['dead_bush', 'short_dry_grass'], dotCount: 120 },
        river: { block: 'water', w: 3, edge: 'grass_block' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'sandstone', { accent: 'chiseled_sandstone', pick: (x, yy) => yy % 4 === 0 ? 'cut_sandstone' : 'smooth_sandstone', depth: 2 }), 3);
            for (let i = 0; i < 3; i++) put.ground(10, 24, (x, y, z) => { const R = r.int(10, 16); for (let k = 0; k <= R; k++) B.fill(x - R + k, y + k, z - R + k, x + R - k, y + k, z + R - k, k % 4 === 3 ? 'cut_sandstone' : 'sandstone'); B.fill(x - 1, y + R, z - 1, x + 1, y + R + 1, z + 1, 'gold_block'); }, { r: 16, h: 18 });
            for (let i = 0; i < 18; i++) put.ground(3, 24, (x, y, z) => palm(B, r, x, y, z, r.int(9, 15)), { r: 6, h: 16 });
            for (let i = 0; i < 6; i++) put.ground(3, 24, (x, y, z) => { const h = r.int(12, 22); B.fill(x - 1, y, z - 1, x + 1, y + h, z + 1, 'cut_sandstone'); B.fill(x - 2, y + h + 1, z - 2, x + 2, y + h + 1, z + 2, 'chiseled_sandstone'); }, { r: 3, h: 24 });
            for (let i = 0; i < 12; i++) put.ground(1, 24, (x, y, z) => B.fill(x, y, z, x, y + r.int(2, 4), z, 'cactus'), { r: 1, h: 4, sand: true });
        },
    },
    autumn: {
        names: ['Autumn Woods', 'Maple Valley', 'Pumpkin Patch', 'Falling Leaves', 'Harvest Hollow'],
        biome: 'forest', ring: ['purple_concrete', 'sea_lantern'], glow: 'dark_purple', particle: 'minecraft:tinted_leaves{color:-3381504}',
        wall: { layers: ['stone', 'granite', 'stone', 'andesite', 'stone', 'tuff'], bandH: 4, tilt: 0.12, patches: [['mossy_cobblestone', 0.12], ['moss_block', 0.08]], ledge: 'grass_block', top: 'grass_block', flare: 0.16, hang: 'orange_wool' },
        floor: { base: 'grass_block', mix: [['podzol', 0.16], ['coarse_dirt', 0.05]], dots: ['leaf_litter', 'leaf_litter', 'leaf_litter', 'short_grass', 'fern'], dotCount: 600 },
        river: { block: 'water', w: 2, edge: 'mud' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => { arch(B, x1, x2, y, z, h, 'spruce_log'); ellipsoid(B, (x1 + x2) / 2, y + h + 2, z, (x2 - x1) / 2 + 3, 3, 3, 'orange_wool', { yMin: y + h }); }, 3);
            const cols = [['orange_wool', 'orange_terracotta'], ['red_wool', 'red_terracotta'], ['yellow_wool', 'yellow_terracotta'], ['orange_wool', 'red_wool']];
            for (let i = 0; i < 34; i++) put.ground(3, 24, (x, y, z) => { const c = r.pick(cols); roundTree(B, r, x, y, z, { wood: r.chance(0.3) ? 'birch_wood' : 'oak_wood', leaves: c[0], h: r.int(6, 12), size: r.int(4, 6), blobs: 3, extra: t => ellipsoid(B, t[0] + 1, t[1] - 1, t[2] + 1, 3, 2, 3, c[1]) }); }, { r: 8, h: 18 });
            for (let i = 0; i < 18; i++) put.ground(1, 24, (x, y, z) => B.set(x, y, z, 'pumpkin'), { r: 1, h: 1 });
            for (let i = 0; i < 2; i++) put.ground(6, 24, (x, y, z) => { B.fill(x - 4, y, z - 3, x + 4, y + 4, z + 3, 'spruce_planks'); B.fill(x - 4, y, z - 3, x - 4, y + 4, z - 3, 'spruce_log'); B.fill(x + 4, y, z + 3, x + 4, y + 4, z + 3, 'spruce_log'); gableRoof(B, x - 4, z - 3, x + 4, z + 3, y + 5, 'dark_oak_planks', 'spruce_planks'); B.fill(x - 1, y + 1, z - 3, x, y + 2, z - 3, 'glass'); }, { r: 7, h: 11 });
            put.rim((x, y, z) => { const c = r.pick(cols); roundTree(B, r, x, y, z, { wood: 'oak_wood', leaves: c[0], h: r.int(5, 8), size: 4, blobs: 2 }); }, 22);
        },
    },
    ice: {
        names: ['Ice Palace', 'Frost Spires', 'Crystal Ice', 'Glacier Glide', 'Frozen Throne'],
        biome: 'ice_spikes', ring: ['orange_concrete', 'glowstone'], glow: 'gold', particle: 'minecraft:snowflake',
        wall: { layers: ['packed_ice', 'packed_ice', 'blue_ice', 'snow_block', 'packed_ice', 'ice', 'packed_ice'], bandH: 4, tilt: 0.15, patches: [['snow_block', 0.1]], ledge: 'snow_block', top: 'snow_block', flare: 0.12 },
        floor: { base: 'snow_block', mix: [['packed_ice', 0.2], ['blue_ice', 0.05]], dots: [], dotCount: 0 },
        river: { block: 'blue_ice', w: 2, edge: 'packed_ice', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'packed_ice', { accent: 'blue_ice', pick: (x, yy) => yy % 3 === 0 ? 'blue_ice' : 'packed_ice', depth: 2 }), 4);
            for (let i = 0; i < 20; i++) put.ground(3, 24, (x, y, z) => cone(B, x, z, y, r.int(14, 34), r.int(2, 4), 'packed_ice', k => k > 20 ? 'ice' : k % 7 === 0 ? 'blue_ice' : 'packed_ice'), { r: 5, h: 36 });
            for (let i = 0; i < 4; i++) put.ground(6, 24, (x, y, z) => { const R = r.int(3, 4), h = r.int(20, 32); cylinder(B, x, z, y, y + h, R, 'packed_ice'); for (let k = 3; k < h; k += 5) disc(B, x, y + k, z, R + 0.2, 'blue_ice', R - 0.8); cone(B, x, z, y + h + 1, R * 3, R + 1, 'light_blue_concrete', k => k % 2 ? 'light_blue_concrete' : 'white_concrete'); }, { r: 7, h: 46 });
            put.rim((x, y, z) => cone(B, x, z, y, r.int(8, 14), 2, 'packed_ice'), 20);
        },
    },
    downtown: {
        names: ['Downtown Day', 'Skyline Dive', 'Rush Hour', 'City Lights', 'Rooftop Run'],
        biome: 'plains', ring: ['red_concrete', 'honeycomb_block'], glow: 'red', particle: 'minecraft:cloud',
        wall: { style: 'city' },
        floor: { base: 'gray_concrete', mix: [['light_gray_concrete', 0.08]], dots: [], dotCount: 0 },
        river: { block: 'black_concrete', w: 4, edge: 'light_gray_concrete', flat: true, dashes: 'white_concrete' },
        decor(L, B, r, put) {
            for (let i = 0; i < 10; i++) put.ground(5, 24, (x, y, z) => { const w = r.int(3, 6), d = r.int(3, 6), h = r.int(18, 50); building(B, r, x - w, z - d, x + w, z + d, y, h, { wall: r.pick(['white_concrete', 'light_gray_concrete', 'quartz_block', 'smooth_stone']), inner: 'blue_concrete', window: r.pick(['light_blue_stained_glass', 'cyan_stained_glass', 'blue_stained_glass']), floor: 4, pitch: 3, trim: 'white_concrete', roof: 'gray_concrete' }); if (r.chance(0.5)) { ellipsoid(B, x - 1, y + h + 3, z, 2, 2, 2, leaf('oak')); B.fill(x + 1, y + h + 2, z + 1, x + 2, y + h + 2, z + 2, 'yellow_concrete'); } }, { r: 8, h: 54 });
            for (let i = 0; i < 12; i++) put.ground(2, 24, (x, y, z) => { B.fill(x, y, z, x + 1, y + 1, z + 3, 'yellow_concrete'); B.fill(x, y + 1, z + 1, x + 1, y + 1, z + 2, 'black_stained_glass'); }, { r: 3, h: 2, road: true });
            for (let i = 0; i < 16; i++) put.ground(2, 24, (x, y, z) => roundTree(B, r, x, y, z, { wood: 'oak_wood', leaves: leaf('oak'), h: 4, size: 2, blobs: 1 }), { r: 3, h: 7 });
            put.bridges('white_concrete', 'light_blue_stained_glass', 3);
        },
    },
    cliffs: {
        names: ['White Cliffs', 'Seaside Village', 'Chalk Canyon', 'Harbour Heights', 'Sunny Coast'],
        biome: 'meadow', ring: ['magenta_concrete', 'sea_lantern'], glow: 'light_purple', particle: 'minecraft:happy_villager',
        wall: { layers: ['calcite', 'calcite', 'diorite', 'calcite', 'smooth_quartz', 'calcite'], bandH: 4, tilt: 0.05, patches: [['stone', 0.06], ['moss_block', 0.06]], ledge: 'grass_block', top: 'grass_block', flare: 0.18, houses: true },
        floor: { base: 'grass_block', mix: [['moss_block', 0.08]], dots: ['short_grass', 'poppy', 'cornflower', 'oxeye_daisy', 'dandelion', 'allium'], dotCount: 520 },
        river: { block: 'water', w: 3, edge: 'calcite' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'white_concrete', { accent: 'blue_concrete' }), 2);
            for (let i = 0; i < 16; i++) put.ground(3, 24, (x, y, z) => roundTree(B, r, x, y, z, { wood: 'oak_wood', leaves: leaf(r.chance(0.5) ? 'oak' : 'azalea'), h: r.int(5, 9), size: r.int(3, 4), blobs: 2 }), { r: 6, h: 14 });
            for (let i = 0; i < 6; i++) put.ground(5, 24, (x, y, z) => { const w = r.int(3, 4), h = r.int(6, 10); B.fill(x - w, y, z - w, x + w, y + h, z + w, 'white_concrete'); for (let k = -w + 1; k < w; k += 3) B.fill(x + k, y + 2, z - w, x + k, y + 3, z - w, 'light_blue_stained_glass'); if (r.chance(0.5)) ellipsoid(B, x, y + h + 1, z, w, w * 0.8, w, 'blue_concrete', { yMin: y + h + 1 }); else gableRoof(B, x - w, z - w, x + w, z + w, y + h + 1, 'red_terracotta'); }, { r: 6, h: 16 });
            put.rim((x, y, z) => roundTree(B, r, x, y, z, { wood: 'spruce_wood', leaves: leaf('spruce'), h: r.int(6, 10), size: 2, blobs: 1, flat: 1.4 }), 20);
        },
    },
    alien: {
        names: ['Alien Planet', 'Zorb World', 'Weird Spires', 'Space Jungle', 'Martian Maze'],
        biome: 'warped_forest', ring: ['yellow_concrete', 'glowstone'], glow: 'gold', particle: 'minecraft:warped_spore',
        wall: { layers: ['purple_terracotta', 'cyan_terracotta', 'magenta_terracotta', 'light_blue_terracotta', 'pink_terracotta', 'cyan_terracotta', 'purple_concrete'], bandH: 3, tilt: 0.05, warp: 18, patches: [['warped_wart_block', 0.06]], ledge: 'warped_nylium', top: 'warped_nylium', flare: 0.14 },
        floor: { base: 'cyan_terracotta', mix: [['light_blue_terracotta', 0.2], ['purple_terracotta', 0.08], ['warped_nylium', 0.12]], dots: ['warped_roots', 'crimson_roots'], dotCount: 260 },
        river: { block: 'purple_concrete', w: 2, edge: 'white_terracotta', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'purple_terracotta', { pick: (x, yy) => ['purple_terracotta', 'cyan_terracotta', 'magenta_terracotta'][((yy >> 1) % 3 + 3) % 3] }), 3);
            for (let i = 0; i < 2; i++) put.air((x, y, z) => ufo(B, x, y, z, r.int(5, 7)), 8);
            for (let i = 0; i < 18; i++) put.ground(4, 24, (x, y, z) => {               // a twisted striped spire with a cap
                const h = r.int(18, 40), cols = r.pick([['cyan_terracotta', 'purple_terracotta'], ['pink_terracotta', 'cyan_concrete'], ['magenta_terracotta', 'light_blue_terracotta']]);
                for (let k = 0; k < h; k++) { const a = k * 0.25, ox = Math.round(Math.cos(a) * 1.5), oz = Math.round(Math.sin(a) * 1.5); B.fill(x + ox - 1, y + k, z + oz - 1, x + ox + 1, y + k, z + oz + 1, cols[Math.floor(k / 3) % 2]); }
                ellipsoid(B, x, y + h, z, r.int(4, 6), 2, r.int(4, 6), r.pick(['warped_wart_block', 'purple_concrete', 'light_blue_terracotta']), { yMin: y + h - 1 });
                for (let k = 0; k < 6; k++) B.set(x + r.int(-4, 4), y + h + 1, z + r.int(-4, 4), 'shroomlight');
            }, { r: 8, h: 44 });
            for (let i = 0; i < 12; i++) put.air((x, y, z) => sphere(B, x, y, z, r.int(2, 3), r.pick(['purple_stained_glass', 'magenta_stained_glass', 'light_blue_stained_glass'])), 5);
            for (let i = 0; i < 20; i++) put.ground(2, 24, (x, y, z) => ellipsoid(B, x, y, z, 2, 1, 2, r.pick(['white_terracotta', 'warped_wart_block', 'purple_terracotta'])), { r: 3, h: 2 });
        },
    },
    crystal: {
        names: ['Crystal Cave', 'Amethyst Abyss', 'Geode Gorge', 'Gem Mine', 'Shimmer Shaft'],
        biome: 'lush_caves', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:glow', time: 15000,
        wall: { layers: ['smooth_basalt', 'calcite', 'smooth_basalt', 'deepslate', 'smooth_basalt', 'tuff'], bandH: 3, tilt: 0.08, patches: [['amethyst_block', 0.2], ['purple_stained_glass', 0.04]], ledge: 'calcite', top: 'smooth_basalt', flare: 0.1 },
        floor: { base: 'calcite', mix: [['smooth_basalt', 0.2], ['amethyst_block', 0.1]], dots: ['amethyst_cluster'], dotCount: 200 },
        river: { block: 'water', w: 2, edge: 'calcite' },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'amethyst_block', { accent: 'calcite', pick: (x, yy) => hash(x, yy, 8) < 0.3 ? 'purple_stained_glass' : 'amethyst_block' }), 3);
            for (let i = 0; i < 30; i++) put.ground(3, 24, (x, y, z) => crystal(B, r, x, y, z, r.int(8, 26), r.pick(['purple_stained_glass', 'magenta_stained_glass', 'pink_stained_glass', 'light_blue_stained_glass'])), { r: 5, h: 26 });
            for (let i = 0; i < 20; i++) put.ground(1, 24, (x, y, z) => B.set(x, y, z, r.pick(['pearlescent_froglight', 'verdant_froglight', 'ochre_froglight'])), { r: 1, h: 1 });
            put.wallTrees((x, y, z) => crystal(B, r, x, y, z, r.int(5, 9), 'purple_stained_glass'), 26);
        },
    },
    end: {
        names: ['The End', 'Void Voyage', 'Purpur Peaks', 'Chorus Canyon', 'Ender Edge'],
        biome: 'end_highlands', ring: ['lime_concrete', 'sea_lantern'], glow: 'green', particle: 'minecraft:portal', time: 18000,
        wall: { layers: ['end_stone', 'end_stone', 'end_stone_bricks', 'end_stone', 'end_stone'], bandH: 4, tilt: 0.06, patches: [['purpur_block', 0.06], ['obsidian', 0.05]], ledge: 'end_stone', top: 'end_stone', flare: 0.18 },
        floor: { base: 'end_stone', mix: [['end_stone_bricks', 0.1]], dots: [], dotCount: 0 },
        river: { block: 'obsidian', w: 2, edge: 'purpur_block', flat: true },
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'purpur_block', { accent: 'end_stone_bricks', pick: (x, yy) => yy % 4 === 0 ? 'purpur_pillar' : 'purpur_block' }), 3);
            for (let i = 0; i < 6; i++) put.ground(4, 24, (x, y, z) => { const h = r.int(26, 50); B.fill(x - 2, y, z - 2, x + 2, y + h, z + 2, 'obsidian'); B.fill(x - 1, y + h + 1, z - 1, x + 1, y + h + 1, z + 1, 'bedrock'); B.set(x, y + h + 2, z, 'end_rod'); }, { r: 4, h: 54 });
            for (let i = 0; i < 6; i++) put.ground(5, 24, (x, y, z) => { const h = r.int(16, 30); building(B, r, x - 3, z - 3, x + 3, z + 3, y, h, { wall: 'purpur_block', inner: 'purpur_pillar', window: 'magenta_stained_glass', floor: 5, pitch: 3 }); cone(B, x, z, y + h + 1, 6, 4, 'purpur_block'); }, { r: 6, h: 38 });
            for (let i = 0; i < 18; i++) put.ground(2, 24, (x, y, z) => { let px = x, py = y, pz = z; for (let k = 0; k < 6; k++) { const nx = px + r.int(-1, 1), nz = pz + r.int(-1, 1), ny = py + r.int(2, 4); line(B, [px, py, pz], [nx, ny, nz], 'purple_terracotta'); px = nx; py = ny; pz = nz; } B.set(px, py + 1, pz, 'magenta_glazed_terracotta'); }, { r: 4, h: 20 });
            for (let i = 0; i < 8; i++) put.air((x, y, z) => island(B, r, x, y, z, r.int(3, 5), 'end_stone', 'end_stone', 'end_stone'), 8);
        },
    },
    skyislands: {
        names: ['Sky Islands', 'Cloud Kingdom', 'Floating Gardens', 'Heaven\'s Gate', 'The Summit'],
        biome: 'meadow', ring: ['red_concrete', 'honeycomb_block'], glow: 'red', particle: 'minecraft:cloud',
        wall: { style: 'clouds' },
        floor: { base: 'white_wool', mix: [['white_concrete', 0.1], ['light_gray_wool', 0.04]], dots: [], dotCount: 0 },
        river: null,
        decor(L, B, r, put) {
            put.gates((x1, x2, y, z, h) => arch(B, x1, x2, y, z, h, 'quartz_block', { accent: 'gold_block' }), 3);
            for (let i = 0; i < 16; i++) put.air((x, y, z) => { const R = r.int(5, 9); island(B, r, x, y, z, R); for (let k = 0; k < 2; k++) roundTree(B, r, x + r.int(-R + 3, R - 3), y + 1, z + r.int(-R + 3, R - 3), { wood: 'oak_wood', leaves: leaf(r.chance(0.5) ? 'oak' : 'birch'), h: r.int(4, 6), size: 3, blobs: 1 }); }, 14);
            for (let i = 0; i < 24; i++) put.ground(3, 24, (x, y, z) => ellipsoid(B, x, y, z, r.int(4, 8), r.int(2, 3), r.int(3, 6), 'white_wool'), { r: 8, h: 4 });
        },
    },
};
// placeholders in the floor lists ("…_base") are only there to be skipped
const THEME_ORDER = ['jungle', 'cherry', 'mushroom', 'snowy', 'lava', 'library', 'candy', 'coral', 'graveyard', 'terracotta',
    'castle', 'desert', 'autumn', 'ice', 'downtown', 'cliffs', 'alien', 'crystal', 'end', 'skyislands'];
const MINUS_THEMES = ['cherry', 'jungle', 'candy', 'coral', 'autumn', 'cliffs', 'snowy', 'mushroom', 'desert', 'skyislands'];
export const THEME_KEYS = Object.keys(THEMES);

// ---------- the flight path: where the rings are ----------
// d: 0 (level 1) to 1 (level 100), below 0 for the easy minus levels. The canyon itself winds (cx: its
// middle at each z) and the path weaves about inside it.
function ringCount(n) { return n < 0 ? 6 : n < 14 ? 9 : n < 30 ? 10 : n < 39 ? 11 : n < 61 ? 12 : n < 81 ? 13 : 14; }
function flightPath(n, d, r) {
    const count = ringCount(n), spacing = n < 0 ? 30 : Math.round(30 - 5 * d);
    const R = n < 0 ? 6 : +(4.6 - 1.3 * d).toFixed(2);                 // the rings' inside radius
    const ampX = n < 0 ? 2 : 3 + 11 * d, ampY = n < 0 ? 0 : 1 + 6 * d;
    const z1 = 40, zLast = z1 + (count - 1) * spacing;
    const yEnd = GY + 7 + (n < 0 ? 4 : 0);
    const f1 = r.range(0.035, 0.06), f2 = r.range(0.09, 0.13), p1 = r.range(0, 6.28), p2 = r.range(0, 6.28), p3 = r.range(0, 6.28);
    // the weave across: a long sway and a quicker wiggle, the wiggle kept small enough that its bends
    // can be flown at speed (an elytra turns towards where you look a tenth at a time, so at gliding
    // speed it can't turn much tighter than 12-14 blocks)
    const k2 = 0.2 + 0.35 * Math.max(0, d), A1 = Math.min(ampX * (1 - k2), 0.06 / (f1 * f1)), A2 = Math.min(ampX * k2, 0.06 / (f2 * f2));
    // the canyon's bends: gentle on the first levels, bigger later (none near the start)
    const bendA = n < 0 ? 10 : 12 + 16 * d, bf = r.range(0.011, 0.016), bp = r.range(0, 6.28);
    const cx = z => bendA * (Math.sin(z * bf + bp) - Math.sin(bp)) * clamp(z / 60, 0, 1);
    const fade = z => clamp((z - 12) / 30, 0, 1);
    const x = z => cx(z) + fade(z) * (A1 * Math.sin(z * f1 + p1) + A2 * Math.sin(z * f2 + p2));
    // Height: an elytra can't climb (without rockets) and glides at best about 10 blocks forward for each
    // block down, so the path only ever goes down, at least a block for every 6 flown (6.5 by level 100;
    // the weave across counted too), with dips and steeper drops on top. From standing on the pad you need
    // to dive first to get going: the first ring is 20 below the pad. The pad is as high as that needs.
    const SLOPE = n < 0 ? 1 / 5.5 : 1 / (6 + .5 * d), STEP = 0.5, zEndPath = zLast + 30, DIVE = 20;
    // the shape it would like: the dive off the pad, then a steady glide down to the end, with gentle dips
    const rawShape = z => -DIVE * clamp((z - 8) / (z1 - 8), 0, 1) - (yStart + 1 - DIVE - yEnd) * clamp((z - z1) / (zEndPath - z1), 0, 1) + fade(z) * ampY * 0.5 * Math.sin(z * 0.07 + p3);
    let need = 0;
    for (let z = z1; z < zEndPath; z += STEP) need += Math.hypot(STEP, x(z + STEP) - x(z)) * SLOPE;
    const yStart = Math.min(TOP - 4, Math.max(GY + 60, Math.ceil(yEnd + DIVE + need + 4)));
    const Y = new Float64Array(Math.ceil(zEndPath / STEP) + 4);
    for (let i = 0; i < Y.length; i++) {
        const z = i * STEP;
        let want = yStart + 1 + rawShape(z);
        if (z <= 8) want = yStart + 1;
        else {
            const prev = Y[i - 1], dz = Math.hypot(STEP, x(z) - x(z - STEP));
            const lim = z < z1 ? prev - (DIVE / (z1 - 8)) * STEP : prev - dz * SLOPE;       // the dive off the pad, then never climbing
            want = Math.min(want, lim);
        }
        Y[i] = Math.max(yEnd - 4, want);
    }
    const y = z => { const f = clamp(z, 0, (Y.length - 2) * STEP) / STEP, i = Math.floor(f); return Y[i] + (Y[i + 1] - Y[i]) * (f - i); };
    const rings = [];
    for (let k = 0; k < count; k++) {
        const z = z1 + k * spacing, dx = (x(z + 1) - x(z - 1)) / 2, dy = (y(z + 1) - y(z - 1)) / 2, m = Math.hypot(dx, dy, 1);
        rings.push({ x: +x(z).toFixed(2), y: +y(z).toFixed(2), z, nx: dx / m, ny: dy / m, nz: 1 / m, r: R });
    }
    return { x, y, cx, rings, R, z1, zLast, yStart, len: zLast + 34, ampX };
}

// ---------- a level ----------
const designs = new Map();
export function levelKey(n) { return n > 0 ? n : -(((-n - 1) % MINUS) + 1); }      // the minus levels go round: -11 is -1 again
export function elytraLevel(n) {
    n = levelKey(n);
    if (designs.has(n)) return designs.get(n);
    const r = rngFor(n > 0 ? n * 7919 + 101 : 50000 - n * 131);
    const d = n > 0 ? (n - 1) / (LEVELS - 1) : -0.4;
    const key = n > 0 ? THEME_ORDER[(n - 1) % THEME_ORDER.length] : MINUS_THEMES[-n - 1];
    const T = THEMES[key], round = n > 0 ? Math.floor((n - 1) / THEME_ORDER.length) : 0;
    const p = flightPath(n, d, r);
    const [ox, oz] = levelOrigin(n);
    const name = n === LEVELS ? 'The Final Flight' : T.names[round % T.names.length];
    const L = { n, key, theme: key, name, ox, oz, len: p.len, path: p, rings: p.rings, start: [0, p.yStart, 6], biome: T.biome, time: T.time ?? 6000, particle: T.particle,
        ringBlocks: T.ring, glow: T.glow, d, cx: p.cx };
    // how far each cliff is from the canyon's middle: wide enough for the flight path all the way (plus room),
    // with big bays, bulges and overhangs, a little wider further up
    const base = Math.max(22, Math.ceil(p.ampX + p.R + 11));
    const flare = T.wall?.flare ?? 0;
    L.hw = (z, y, side) => {
        const s = n * 13 + side * 7;
        const bays = 9 * fbm(z / 55, side * 3.1, s), bulge = 5 * fbm(z / 16, y / 13, s + 5), fine = 1.4 * noise(z / 4, y / 5, s + 9);
        return base + bays + bulge + fine + Math.max(0, y - GY) * flare - 2;
    };
    L.top = (z, side) => Math.round(TOP - 8 + 16 * fbm(z / 26, side * 5.3, n * 17 + side));       // a jagged skyline
    L.base = base;
    designs.set(n, L);
    return L;
}
export const elytraLevels = () => Array.from({ length: LEVELS }, (_, i) => elytraLevel(i + 1));
export const minusLevels = () => Array.from({ length: MINUS }, (_, i) => elytraLevel(-(i + 1)));

// is a point far enough from the flight path (the path at nearby z) to put something of size rad there?
function pathClear(L, x, y, z, rad) {
    const p = L.path;
    if (z > -4 && z < p.z1 + 4 && y > p.yStart - 30 && Math.abs(x - p.x(Math.max(8, z))) < rad + 7) return false;   // the jump off the pad
    let best = 1e9;
    for (let dz = -rad - 2; dz <= rad + 2; dz += 2) {
        const zz = z + dz; if (zz < 4 || zz > p.zLast + 6) continue;
        const dd = Math.hypot(x - p.x(zz), y - p.y(zz), dz);
        if (dd < best) best = dd;
    }
    return best > rad + p.R + 3.5;
}
// does a box come within reach of the flight path (or into a ring)?
function nearPath(L, [x1, y1, z1, x2, y2, z2]) {
    const p = L.path, za = Math.max(z1 - 1, p.z1 - 30), zb = Math.min(z2 + 1, p.zLast + 3);
    for (let z = za; z <= zb; z += 0.5) {
        const cx = p.x(z), cy = p.y(z) + 0.3;
        const dx = Math.max(x1 - 0.5 - cx, 0, cx - (x2 + 0.5)), dy = Math.max(y1 - cy, 0, cy - (y2 + 1));
        let clear = 2.4;
        for (const g of L.rings) if (Math.abs(z - g.z) < 1.6) clear = Math.max(clear, g.r + 0.5);
        if (Math.hypot(dx, dy) < clear) return true;
    }
    return false;
}
// the river (or road, carpet...): where it is across, at each z
const riverX = (L, z) => L.cx(z) + (L.base - 9) * 0.7 * Math.sin(z * 0.021 + L.n) * Math.min(1, (z + 20) / 60);

// ---------- making the boxes ----------
export function levelOps(n) {
    const L = elytraLevel(n), T = THEMES[L.theme], r = rngFor(L.n * 31 + 7);
    const B = new Build(), len = L.len, z0 = -8, z1 = len + 6;
    const style = T.wall.style || 'cliff', cx = L.cx;
    const W2 = T.wall;
    // the cliff's block at a spot: strata (diagonal layers), patches of other blocks, or trunks and leaves
    const wallBlock = (side, y, z) => {
        if (W2.trunks) {
            const tz = Math.floor((z + 1000) / 6), ph = hash(tz, side, L.n) * 6;
            if (((z + 1000) % 6) < 2 && noise(z / 7, y / 30 + side, L.n) > 0.25) return W2.trunks;
            const v = fbm(z / 6, y / 5, L.n * 3 + side); let t = 0; for (const [, w] of W2.fillers) t += w;
            let acc = 0; for (const [b, w] of W2.fillers) { acc += w / t; if (v < acc) return b; } return W2.fillers[0][0];
        }
        const warp = (W2.warp ?? 9) * fbm(z / 40, side * 2.3 + y / 60, L.n * 7) + 5 * fbm(z / 13, y / 17 + side * 9, L.n * 19);
        const band = Math.floor((y + warp + z * (W2.tilt ?? 0) * side) / (W2.bandH ?? 4));
        let b = W2.layers[((band % W2.layers.length) + W2.layers.length) % W2.layers.length];
        for (const [pb, frac] of W2.patches || []) if (fbm(z / 11 + side * 50, y / 9, L.n * 11 + pb.length) > 1 - frac * 1.05) { b = pb; break; }
        return b;
    };
    const floorHalf = z => Math.ceil(Math.max(L.hw(z, GY, -1), L.hw(z, GY, 1))) + 4;
    // -- the ground: a base, then the top blocks in patches --
    const FL = T.floor;
    for (let z = z0; z <= z1; z += 8) {
        let a = 1e9, b = -1e9; for (let k = 0; k <= 8; k += 2) { const zz = Math.min(z1, z + k); a = Math.min(a, cx(zz) - floorHalf(zz)); b = Math.max(b, cx(zz) + floorHalf(zz)); }
        B.fill(a, GY - 3, z, b, GY - 2, Math.min(z1, z + 7), FL.checker ? 'dark_oak_planks' : 'stone');
        if (!FL.checker) B.fill(a, GY - 1, z, b, GY - 1, Math.min(z1, z + 7), FL.base);
    }
    if (FL.checker) for (let z = z0; z <= z1; z += 3) {
        const c = cx(z), w = Math.max(floorHalf(z), floorHalf(Math.min(z1, z + 2))) + 2;
        for (let x = Math.floor((c - w) / 3) * 3; x <= c + w; x += 3) B.fill(x, GY - 1, z, x + 2, GY - 1, Math.min(z + 2, z1), (Math.floor(x / 3) + Math.floor(z / 3)) % 2 ? FL.checker[0] : FL.checker[1]);
    } else for (let z = z0; z <= z1; z += 2) {          // patches of the other blocks, soft-edged (2x2 cells)
        const c = cx(z), w = Math.max(floorHalf(z), floorHalf(Math.min(z1, z + 1))) + 2;
        for (let x = Math.floor((c - w) / 2) * 2; x <= c + w; x += 2) {
            let acc = 0;
            for (const [b, frac] of FL.mix || []) {
                if (frac <= 0) continue;
                const v = fbm(x / 13 + acc * 31, z / 13, L.n * 7 + b.length) + (hash(x, z, L.n) - 0.5) * 0.18;
                if (v > 1 - frac * 1.25) { B.fill(x, GY - 1, z, x + 1, GY - 1, Math.min(z + 1, z1), b); break; }
                acc++;
            }
        }
    }
    if (FL.sprinkles) for (let i = 0; i < 700; i++) { const z = r.int(z0, z1), x = Math.round(cx(z) + r.range(-floorHalf(z), floorHalf(z))); B.set(x, GY - 1, z, r.pick(['red_concrete', 'yellow_concrete', 'lime_concrete', 'light_blue_concrete', 'purple_concrete', 'orange_concrete', 'white_concrete'])); }
    // -- the river / road / carpet --
    if (T.river) {
        const rv = T.river;
        for (let z = z0 + 2; z <= z1 - 2; z++) {
            const c = Math.round(riverX(L, z)), w = rv.w;
            if (rv.edge) B.fill(c - w - 1, GY - 2, z, c + w + 1, GY - 1, z, rv.edge);
            B.fill(c - w, rv.flat ? GY - 1 : GY - 2, z, c + w, GY - 1, z, rv.block);
            if (!rv.flat) B.fill(c - w, GY - 3, z, c + w, GY - 3, z, rv.block === 'lava' ? 'blackstone' : 'clay');
            if (rv.dashes && z % 6 < 3) B.set(c, GY - 1, z, rv.dashes);
        }
    }
    // -- the cliffs (or shelves, buildings, cake...) on both sides --
    const wallCells = (fn) => {
        for (const side of [-1, 1]) for (let z = z0; z <= z1; z++) {
            const c = cx(z), top = L.top(z, side);
            for (let y = GY - 4; y <= top; y += 3) {
                const inner = Math.round(L.hw(z, y, side)), up = Math.round(L.hw(z, y + 3, side));
                fn(side, z, y, inner, Math.max(inner + 3, up + 1), up, c, top);
            }
        }
    };
    const X = (c, side, d) => Math.round(c + side * d);
    if (style === 'cliff') {
        wallCells((side, z, y, inner, outer, up, c, top) => {
            const y2 = Math.min(y + 2, top);
            B.fill(X(c, side, inner), y, z, X(c, side, outer), y2, z, wallBlock(side, y, z));
            if (up - inner >= 2 && y + 3 <= top) B.fill(X(c, side, inner), y2, z, X(c, side, up - 1), y2, z, W2.ledge);    // a ledge with grass (snow...) on it (only a proper one)
            if (y + 3 > top) B.fill(X(c, side, inner), y2, z, X(c, side, inner + 16), y2, z, W2.top);                  // the top
        });
        // plants hanging off the ledges and the rim
        if (W2.hang) for (let i = 0; i < 140; i++) {
            const side = r.pick([-1, 1]), z = r.int(z0 + 2, z1 - 2), y = GY + 3 * r.int(3, 32) - 2, c = cx(z);
            const inner = Math.round(L.hw(z, y, side)), below = Math.round(L.hw(z, y - 3, side));
            if (below <= inner) continue;            // only where the cliff above sticks out
            const x = X(c, side, inner), drop = r.int(3, 12);
            if (!pathClear(L, x, y - drop / 2, z, 3)) continue;
            B.fill(x, y - drop, z, x, y - 1, z, W2.hang);
            if (r.chance(0.5)) B.fill(x, y - Math.round(drop * 0.6), z + 1, x, y - 1, z + 1, W2.hang);
        }
        if (W2.houses) for (const side of [-1, 1]) for (let z = 20; z < len; z += r.int(14, 22)) {        // houses on the cliffs
            const y = GY + r.int(14, 70), inner = Math.round(L.hw(z, y, side)), w = r.int(2, 4), h = r.int(4, 7), c = cx(z);
            if (!pathClear(L, X(c, side, inner - 3), y + 3, z, 6)) continue;
            B.fill(X(c, side, inner - 4), y, z - w, X(c, side, inner + 2), y + h, z + w, 'white_concrete');
            B.fill(X(c, side, inner - 4), y + 2, z - w + 1, X(c, side, inner - 4), y + 3, z + w - 1, 'light_blue_stained_glass');
            for (let k = -w + 2; k < w; k += 2) B.fill(X(c, side, inner - 4), y + 2, z + k, X(c, side, inner - 4), y + 3, z + k, 'white_concrete');
            B.fill(X(c, side, inner - 5), y + h + 1, z - w - 1, X(c, side, inner + 2), y + h + 1, z + w + 1, r.chance(0.5) ? 'red_terracotta' : 'blue_concrete');
            B.fill(X(c, side, inner - 5), y - 1, z - w - 1, X(c, side, inner - 4), y - 1, z + w + 1, 'calcite');
        }
    } else if (style === 'library') {
        // tall shelves: bookshelf walls in dark oak frames, a gallery every few rows, banners
        for (const side of [-1, 1]) for (let z = z0; z <= z1; z++) {
            const c = cx(z), f = L.base + 8, x = X(c, side, f), top = TOP;
            B.fill(x, GY - 4, z, X(c, side, f + 4), top, z, 'dark_oak_planks');
            B.fill(x, GY, z, x, top, z, 'bookshelf');
            if ((z + 1000) % 8 === 0) B.fill(x - side, GY, z, x - side, top, z, 'dark_oak_log');
            for (let y = GY + 7; y < top; y += 8) { B.set(x - side, y, z, 'dark_oak_planks'); B.set(x - 2 * side, y, z, 'dark_oak_fence'); }
            if ((z + 1000) % 16 === 4) for (let y = GY + 12; y < top - 8; y += 24) B.fill(x - side, y, z - 1, x - side, y + 5, z + 1, side < 0 ? 'red_wool' : 'blue_wool');
            if ((z + 1000) % 8 === 4) for (let y = GY + 6; y < top; y += 16) B.set(x - side, y, z, 'lantern');
        }
    } else if (style === 'cake') {
        // the canyon walls are a giant layer cake: sponge, cream, chocolate, frosting dripping down, sprinkles
        const layers = ['white_terracotta', 'pink_concrete', 'white_concrete', 'brown_terracotta', 'white_concrete', 'yellow_terracotta', 'pink_concrete', 'brown_concrete'];
        wallCells((side, z, y, inner, outer, up, c, top) => {
            const band = Math.floor((y - GY + 4) / 6), b = layers[((band % layers.length) + layers.length) % layers.length];
            B.fill(X(c, side, inner), y, z, X(c, side, outer), Math.min(y + 2, top), z, b);
            if (y + 3 > top) { B.fill(X(c, side, inner), top, z, X(c, side, inner + 16), top, z, 'white_concrete'); const drip = Math.round(2 + 5 * noise(z / 3, side, 9)); B.fill(X(c, side, Math.round(L.hw(z, top - drip, side))), top - drip, z, X(c, side, Math.round(L.hw(z, top - drip, side))), top, z, 'white_concrete'); }
        });
        for (let i = 0; i < 400; i++) {                    // sprinkles
            const side = r.pick([-1, 1]), z = r.int(z0, z1), y = r.int(GY, TOP - 10), inner = Math.round(L.hw(z, y, side));
            B.set(X(cx(z), side, inner), y, z, r.pick(['red_concrete', 'yellow_concrete', 'lime_concrete', 'light_blue_concrete', 'purple_concrete', 'orange_concrete']));
        }
    } else if (style === 'town' || style === 'city' || style === 'castle') {
        // the sides are buildings shoulder to shoulder (straight up, different heights), or castle walls.
        // (each section is straight; it follows the canyon's bend from one to the next)
        for (const side of [-1, 1]) {
            let z = z0;
            while (z <= z1) {
                const w = style === 'castle' ? 24 : r.int(10, 18), zz = Math.min(z1, z + w - 1), c = Math.round(cx((z + zz) / 2));
                const inner = L.base + 4 + r.int(0, style === 'city' ? 6 : 3), h = style === 'castle' ? TOP - GY - 30 : r.int(40, TOP - GY - 6);
                const x1 = X(c, side, inner), x2 = X(c, side, inner + 16);
                if (style === 'castle') {
                    B.fill(x1, GY - 4, z, x2, GY + h, zz, 'stone_bricks');
                    for (let y = GY; y < GY + h; y += 3) for (let k = z; k <= zz; k += r.int(2, 5)) B.set(x1, y + r.int(0, 2), k, r.pick(['mossy_stone_bricks', 'cracked_stone_bricks', 'andesite']));
                    for (let k = z; k <= zz; k += 2) B.fill(x1, GY + h + 1, k, x1, GY + h + 2, k, 'stone_bricks');
                    B.fill(x1 + side, GY + h + 1, z, x2, GY + h + 1, zz, 'stone_bricks');
                    for (let y = GY + 10; y < GY + h - 8; y += 14) for (let k = z + 4; k < zz - 2; k += 8) { B.fill(x1, y, k, x1, y + 4, k + 1, 'black_concrete'); B.fill(x1, y + 5, k, x1, y + 5, k + 1, 'stone_brick_stairs'); }
                    cylinder(B, X(c, side, inner + 2), zz, GY - 4, GY + h + 14, 5, 'stone_bricks');
                    cone(B, X(c, side, inner + 2), zz, GY + h + 15, 14, 6, r.pick(['dark_oak_planks', 'deepslate_tiles', 'blue_terracotta']));
                    B.fill(x1 - side, GY + h - 18, z + 10, x1 - side, GY + h - 4, z + 12, r.pick(['red_wool', 'blue_wool', 'purple_wool']));
                    B.fill(x1 - side, GY + h - 18, z + 11, x1 - side, GY + h - 4, z + 11, 'yellow_wool');
                } else {
                    const city = style === 'city';
                    building(B, r, Math.min(x1, x2), z, Math.max(x1, x2), zz, GY - 4, h, {
                        wall: city ? r.pick(['white_concrete', 'light_gray_concrete', 'quartz_block', 'smooth_stone', 'white_terracotta']) : r.pick(W2.wall),
                        inner: city ? 'blue_concrete' : 'brown_terracotta', window: city ? r.pick(['light_blue_stained_glass', 'cyan_stained_glass', 'blue_stained_glass', 'light_gray_stained_glass']) : W2.window,
                        floor: city ? 4 : 6, pitch: city ? 3 : 4, faces: [side < 0 ? 'e' : 'w'], winH: city ? 2 : 3, trim: city ? 'white_concrete' : null, roof: city ? 'gray_concrete' : W2.roof });
                    if (!city) {          // balconies and awnings on the town houses
                        for (let y = GY + 8; y < GY + h - 4; y += 12) B.fill(x1 - side, y, z + 2, x1 - side, y, zz - 2, r.pick(['oxidized_copper', 'stripped_spruce_wood', 'red_wool']));
                        gableRoof(B, Math.min(x1, x2), z, Math.max(x1, x2), zz, GY + h + 1, W2.roof);
                    } else if (r.chance(0.4)) ellipsoid(B, X(c, side, inner + 6), GY + h + 3, (z + zz) / 2, 3, 2, 3, leaf('oak'));
                }
                z = zz + 1;
            }
        }
    } else if (style === 'clouds') {
        // sky islands: no cliffs, just a sea of clouds far below and big clouds round the edges
        for (const side of [-1, 1]) for (let z = z0; z <= z1; z += r.int(10, 18)) ellipsoid(B, X(cx(z), side, L.base + r.int(6, 14)), GY + r.int(8, 40), z, r.int(6, 10), r.int(3, 5), r.int(6, 12), 'white_wool');
    }
    // -- the ends: the cliffs close in behind the start and past the finish --
    const capBlock = style === 'library' ? 'bookshelf' : style === 'cake' ? 'pink_concrete' : style === 'city' ? 'light_gray_concrete' : style === 'town' ? 'terracotta' : style === 'castle' ? 'stone_bricks' : null;
    // (the far end, for cliffs: a cliff of its own that curves round, not a flat wall)
    if (style === 'cliff') {
        const zc = z1 - 6, c = cx(zc);
        for (let y = GY - 4; y < TOP + 8; y += 3) {
            const w = Math.ceil(Math.max(L.hw(zc, y + 2, -1), L.hw(zc, y + 2, 1))) + 4;
            for (let x = Math.floor(c - w); x <= c + w; x++) {
                const t = (x - c) / w, bulge = 9 * (1 - t * t) * 0 + 7 * fbm(x / 17, y / 23, L.n * 3) + 5 * t * t;
                const zf = Math.round(zc - 10 + bulge + (y - GY) * 0.06);
                B.fill(x, y, zf, x, Math.min(TOP + 8, y + 2), z1 + 3, wallBlock(1, y, zf + x));
            }
        }
    }
    if (style !== 'clouds') for (const [za, zb] of style === 'cliff' ? [[z0 - 3, z0]] : [[z0 - 3, z0], [z1, z1 + 3]]) {
        const c = cx(za);
        for (let y = GY - 4; y < TOP + 8; y += 3) {
            const w = Math.ceil(Math.max(L.hw(za, y + 2, -1), L.hw(za, y + 2, 1), L.hw(zb, y + 2, -1), L.hw(zb, y + 2, 1))) + 3;
            B.fill(c - w, y, za, c + w, Math.min(TOP + 8, y + 2), zb, capBlock || wallBlock(1, y, za));
        }
    }
    // -- the start: an emerald pad on a platform sticking out of the cliff, a pillar of the theme's blocks under it --
    const [sx, sy, sz] = L.start, trimB = style === 'library' ? 'dark_oak_planks' : style === 'cake' ? 'white_concrete' : style === 'city' ? 'white_concrete' : style === 'clouds' ? 'quartz_block' : 'polished_andesite';
    B.fill(sx - 4, sy - 2, z0, sx + 4, sy - 1, sz + 3, trimB);
    B.fill(sx - 2, sy - 1, sz - 2, sx + 2, sy - 1, sz + 2, 'emerald_block');
    B.fill(sx - 4, sy, z0, sx - 4, sy, sz + 3, trimB); B.fill(sx + 4, sy, z0, sx + 4, sy, sz + 3, trimB);
    B.fill(sx - 3, GY - 2, sz + 1, sx + 3, sy - 3, sz + 3, style === 'clouds' ? 'quartz_pillar' : trimB);
    B.fill(sx - 4, sy - 3, sz + 3, sx + 4, sy - 3, sz + 3, 'sea_lantern');
    // -- the theme's own things --
    const put = makePlacer(L, B, r);
    const decorFrom = B.ops.length;
    T.decor(L, B, r, put);
    // (a safety net: anything of theirs that came too near the flight path, or into a ring, is taken out)
    const keep = B.ops.slice(0, decorFrom);
    for (let i = decorFrom; i < B.ops.length; i++) if (!nearPath(L, B.ops[i])) keep.push(B.ops[i]);
    B.ops = keep;
    // -- small things on the ground: grass, flowers, mushrooms, petals... (not on the river) --
    for (let i = 0; i < (T.floor.dotCount || 0); i++) {
        const z = r.int(z0 + 2, z1 - 2), half = Math.min(L.hw(z, GY, -1), L.hw(z, GY, 1)) - 1, x = Math.round(cx(z) + r.range(-half, half));
        if (T.river && Math.abs(x - riverX(L, z)) < T.river.w + 2) continue;
        if (!pathClear(L, x, GY + 1, z, 1)) continue;
        B.ops.push([x, GY, z, x, GY, z, 'dots:' + r.pick(T.floor.dots)]);
    }
    // -- the finish: a big glowing frame round the last ring --
    const last = L.rings[L.rings.length - 1], fr = Math.ceil(last.r) + 3;
    const fx = Math.round(last.x), fy = Math.round(last.y), fz = Math.round(last.z) + 2;
    for (const a of [-fr, fr]) B.fill(fx + a, GY, fz, fx + a, fy + fr, fz, 'gold_block');
    B.fill(fx - fr, fy + fr, fz, fx + fr, fy + fr, fz, 'gold_block');
    B.fill(fx - fr, fy + fr + 1, fz, fx + fr, fy + fr + 1, fz, 'emerald_block');
    // -- the biome (grass, leaves and water colours) --
    const span = L.base + 30 + Math.ceil(L.path.ampX) + 30;
    L.biomeBox = [-span - 30, GY - 8, z0 - 8, span + 30, TOP + 16, z1 + 8];
    return B.ops;
}
// where the theme's things go: on the ground (clear of the flight path and the river), on the cliffs' tops,
// in the air, on ledges, as gates over the path, beams and bridges across the canyon high up
function makePlacer(L, B, r) {
    const p = L.path, len = L.len, cx = L.cx;
    const tries = 40;
    return {
        ground(minR, maxR, make, { r: rad = 4, h = 10, low = false, road = false, sand = false } = {}) {
            for (let t = 0; t < tries; t++) {
                const z = r.int(8, len - 4), side = r.pick([-1, 1]), half = Math.min(L.hw(z, GY, -1), L.hw(z, GY, 1)) - 2;
                const x = Math.round(road ? riverX(L, z) + r.int(-2, 2) : cx(z) + r.range(-half + rad * 0.5, half - rad * 0.5));
                if (!road && THEMES[L.theme].river && Math.abs(x - riverX(L, z)) < THEMES[L.theme].river.w + 2 + Math.min(rad, 3)) continue;
                let ok = true;
                for (const yy of [GY + 1, GY + h * 0.5, GY + h]) if (!pathClear(L, x, yy, z, low ? 2 : rad)) { ok = false; break; }
                if (!ok) continue;
                if (sand) B.fill(x - 1, GY - 1, z - 1, x + 1, GY - 1, z + 1, 'sand');
                make(x, GY, z);
                return true;
            }
            return false;
        },
        air(make, rad = 5) {
            for (let t = 0; t < tries; t++) {
                const z = r.int(30, len - 10), y = r.int(GY + 14, GY + 80), half = Math.min(L.hw(z, y, -1), L.hw(z, y, 1)) - rad - 2;
                const x = Math.round(cx(z) + r.range(-half, half));
                if (!pathClear(L, x, y, z, rad + 2)) continue;
                make(x, y, z); return true;
            }
            return false;
        },
        rim(make, count) {
            for (let i = 0; i < count; i++) { const side = r.pick([-1, 1]), z = r.int(-4, len), x = Math.round(L.hw(z, L.top(z, side), side)) + r.int(2, 9); make(Math.round(cx(z) + side * x), L.top(z, side) + 1, z); }
        },
        wallTrees(make, count) {
            for (let i = 0; i < count; i++) {
                const side = r.pick([-1, 1]), z = r.int(10, len), y = GY + 3 * r.int(4, 28) - 2;
                const inner = Math.round(L.hw(z, y - 1, side)), up = Math.round(L.hw(z, y + 2, side));
                if (up - inner < 2 || y > L.top(z, side) - 3) continue;                     // a ledge wide enough
                const x = Math.round(cx(z) + side * (inner + 1));
                if (!pathClear(L, x, y + 3, z, 5)) continue;
                make(x, y, z);
            }
        },
        // gates the flight path goes through (centred on rings)
        gates(make, count) {
            const picks = p.rings.filter((_, k) => k > 0 && k < p.rings.length - 1);
            for (let i = 0; i < count && picks.length; i++) {
                const g = picks.splice(r.int(0, picks.length - 1), 1)[0], w = Math.ceil(g.r) + 3;
                const h = Math.round(g.y - GY + g.r + 3);
                make(Math.round(g.x - w), Math.round(g.x + w), GY, Math.round(g.z), h);
            }
        },
        // beams across the canyon (high above the path), lanterns hanging off them
        beams(block, hang, count) {
            for (let i = 0; i < count; i++) {
                const z = r.int(20, len - 10), y = GY + r.int(74, 92), c = Math.round(cx(z)), hw = Math.round(Math.max(L.hw(z, y, -1), L.hw(z, y, 1)));
                if (!pathClear(L, c, y, z, 6)) continue;
                B.fill(c - hw - 4, y, z, c + hw + 4, y, z, block);
                for (let x = c - hw + 4; x < c + hw - 3; x += r.int(6, 10)) { const drop = r.int(3, 10); if (!pathClear(L, x, y - drop, z, 3)) continue; B.fill(x, y - drop + 1, z, x, y - 1, z, 'iron_chain'); B.set(x, y - drop, z, hang); }
            }
        },
        // a leafy (or blossom) canopy over the top of the canyon, in patches
        canopy(leaves, wood, count) {
            for (let i = 0; i < count; i++) {
                const z = r.int(10, len), c = Math.round(cx(z)), hw = Math.round(Math.max(L.hw(z, TOP - 10, -1), L.hw(z, TOP - 10, 1))), y = TOP - r.int(2, 14);
                const from = r.pick([-1, 1]), reach = r.range(0.45, 0.95) * hw * 2;
                const a = [c + from * (hw + 4), y, z], b = [c + from * (hw + 4 - reach), y - r.int(0, 6), z + r.int(-6, 6)];
                if (!pathClear(L, b[0], b[1], b[2], 6) || !pathClear(L, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z, 6)) continue;
                line(B, a, b, wood, 0);
                for (let k = 0; k <= 4; k++) { const t = 0.3 + k * 0.175, px = a[0] + (b[0] - a[0]) * t, py = a[1] + (b[1] - a[1]) * t, pz = a[2] + (b[2] - a[2]) * t; if (pathClear(L, px, py - 2, pz, 6)) ellipsoid(B, px, py + 1, pz, r.int(3, 5), 2, r.int(3, 5), leaves); }
            }
        },
        // glass sky bridges between the buildings
        bridges(block, glass, count) {
            for (let i = 0; i < count; i++) {
                const z = r.int(30, len - 10), y = GY + r.int(50, 86), c = Math.round(cx(z)), hw = L.base + 6;
                if (!pathClear(L, c, y + 1, z, 6) || !pathClear(L, c + hw * 0.5, y + 1, z, 6) || !pathClear(L, c - hw * 0.5, y + 1, z, 6)) continue;
                B.fill(c - hw, y - 1, z - 2, c + hw, y + 3, z + 2, block);
                B.fill(c - hw, y, z - 2, c + hw, y + 2, z - 2, glass); B.fill(c - hw, y, z + 2, c + hw, y + 2, z + 2, glass);
            }
        },
        // lava falling down the cliffs
        lavafalls(count) {
            for (let i = 0; i < count; i++) {
                const side = r.pick([-1, 1]), z = r.int(20, len - 10), c = cx(z);
                for (let y = GY; y < L.top(z, side) - 4; y += 3) { const inner = Math.round(L.hw(z, y, side)); B.fill(Math.round(c + side * inner), y, z, Math.round(c + side * inner), y + 2, z + 1, 'magma_block'); }
            }
        },
    };
}

// ---------- the world's commands ----------
const MAX_FILL = 32768;
function splitBox([x1, y1, z1, x2, y2, z2, b], out) {
    const vol = (x2 - x1 + 1) * (y2 - y1 + 1) * (z2 - z1 + 1);
    if (vol <= MAX_FILL) { out.push([x1, y1, z1, x2, y2, z2, b]); return; }
    const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
    if (dx >= dy && dx >= dz) { const m = x1 + (dx >> 1); splitBox([x1, y1, z1, m, y2, z2, b], out); splitBox([m + 1, y1, z1, x2, y2, z2, b], out); }
    else if (dz >= dy) { const m = z1 + (dz >> 1); splitBox([x1, y1, z1, x2, y2, m, b], out); splitBox([x1, y1, m + 1, x2, y2, z2, b], out); }
    else { const m = y1 + (dy >> 1); splitBox([x1, y1, z1, x2, m, z2, b], out); splitBox([x1, m + 1, z1, x2, y2, z2, b], out); }
}
const realBlock = b => b.replace(/_base$/, '');
export function levelCommands(n) {
    const L = elytraLevel(n), ops = levelOps(n), out = [];
    const boxes = []; for (const op of ops) splitBox(op, boxes);
    for (const [x1, y1, z1, x2, y2, z2, b] of boxes) {
        const X1 = x1 + L.ox, X2 = x2 + L.ox, Z1 = z1 + L.oz, Z2 = z2 + L.oz;
        if (b.startsWith('dots:')) { out.push(`setblock ${X1} ${y1} ${Z1} minecraft:${b.slice(5)} keep`); continue; }
        const blk = `minecraft:${realBlock(b)}`;
        out.push(x1 === x2 && y1 === y2 && z1 === z2 ? `setblock ${X1} ${y1} ${Z1} ${blk}` : `fill ${X1} ${y1} ${Z1} ${X2} ${y2} ${Z2} ${blk}`);
    }
    // the biome, in boxes the game allows
    const [bx1, by1, bz1, bx2, by2, bz2] = L.biomeBox;
    for (let x = bx1; x <= bx2; x += 32) for (let z = bz1; z <= bz2; z += 32) for (let y = by1; y <= by2; y += 32)
        out.push(`fillbiome ${x + L.ox} ${y} ${z + L.oz} ${Math.min(bx2, x + 31) + L.ox} ${Math.min(by2, y + 31)} ${Math.min(bz2, z + 31) + L.oz} minecraft:${L.biome}`);
    return out;
}

// ---------- building the world (the same way as the Dropper and Wipeout) ----------
// The levels in build order: 1 to 100, then the minus levels' ten designs
export const BUILD_ORDER = [...Array.from({ length: LEVELS }, (_, i) => i + 1), ...Array.from({ length: MINUS }, (_, i) => -(i + 1))];
export const BUILD_COUNT = BUILD_ORDER.length;
const keyOf = n => n > 0 ? `${n}` : `m${-n}`;
// a level's commands in strips along it (each strip's area is loaded while it's built)
const stripCache = new Map();
function levelStrips(n) {
    if (stripCache.has(n)) return stripCache.get(n);
    const L = elytraLevel(n), strips = new Map();
    for (const c of levelCommands(n)) {
        const m = /^(?:fill|setblock|fillbiome) (-?\d+) (-?\d+) (-?\d+)(?: (-?\d+) (-?\d+) (-?\d+))?/.exec(c);
        const zA = +m[3], zB = m[6] !== undefined ? +m[6] : zA, xA = +m[1], xB = m[4] !== undefined ? +m[4] : xA;
        const k = Math.floor((zA - L.oz + 64) / 96);
        let s = strips.get(k); if (!s) strips.set(k, s = { cmds: [], x1: 1e9, z1: 1e9, x2: -1e9, z2: -1e9, work: 0 });
        s.cmds.push(c); s.x1 = Math.min(s.x1, xA, xB); s.x2 = Math.max(s.x2, xA, xB); s.z1 = Math.min(s.z1, zA, zB); s.z2 = Math.max(s.z2, zA, zB);
    }
    const out = [];
    for (const k of [...strips.keys()].sort((a, b) => a - b)) {
        const s = strips.get(k), parts = [[]]; let work = 0;
        for (const c of s.cmds) {
            const m = /^fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+)/.exec(c);
            const wk = m ? (Math.abs(m[4] - m[1]) + 1) * (Math.abs(m[5] - m[2]) + 1) * (Math.abs(m[6] - m[3]) + 1) : 1;
            if (parts[parts.length - 1].length && (work + wk > 250000 || parts[parts.length - 1].length >= 1500)) { parts.push([]); work = 0; }
            parts[parts.length - 1].push(c); work += wk;
        }
        out.push({ area: [s.x1 - 1, s.z1 - 1, s.x2 + 1, s.z2 + 1], parts });
    }
    stripCache.set(n, out);
    return out;
}
async function patient(mc, command) {
    try { return await mc(command); } catch (e) {
        if (!/timeout/i.test(e.message)) throw e;
        for (let i = 0; i < 60; i++) { try { await mc('list'); return ''; } catch (e2) { if (!/timeout/i.test(e2.message)) throw e2; } }
        throw e;
    }
}
const progressFile = world => path.join(SAVES_DIR, world, 'unbound-elytra.json');
function saveProgress(done, world = ELYTRA_WORLD) {
    try { fs.writeFileSync(progressFile(world), JSON.stringify({ build: ELYTRA_BUILD, levels: BUILD_COUNT, done, saved: new Date().toISOString() }, null, 2)); } catch { }
}
export function elytraProgress(world = ELYTRA_WORLD) {
    try { const p = JSON.parse(fs.readFileSync(progressFile(world), 'utf8')); return p.build === ELYTRA_BUILD ? Math.min(BUILD_COUNT, p.done ?? 0) : 0; } catch { return 0; }
}
export function elytraBuilt(world = ELYTRA_WORLD) {
    try { const p = JSON.parse(fs.readFileSync(progressFile(world), 'utf8')); return p.build === ELYTRA_BUILD && !!p.built && (p.done ?? 0) >= BUILD_COUNT; } catch { return false; }
}
export function markElytraBuilt(world = ELYTRA_WORLD) {
    fs.writeFileSync(progressFile(world), JSON.stringify({ build: ELYTRA_BUILD, levels: BUILD_COUNT, done: BUILD_COUNT, built: new Date().toISOString() }, null, 2));
}
// from/to: places in BUILD_ORDER (1 = level 1 ... 101 = level -1)
export async function buildElytra(mc, { log = () => {}, progress = () => {}, from = 1, to = BUILD_COUNT } = {}) {
    const area = async ([x1, z1, x2, z2], fns) => {
        await mc(`forceload add ${x1} ${z1} ${x2} ${z2}`);
        for (let i = 0; i < 600; i++) {
            if (/passed/i.test(await mc(`execute if loaded ${x1} 0 ${z1} if loaded ${x2} 0 ${z2} if loaded ${x1} 0 ${z2} if loaded ${x2} 0 ${z1}`))) break;
            await new Promise(r => setTimeout(r, 100));
        }
        for (const part of fns) {
            const res = await patient(mc, `function elytra:${part}`);
            if (/Unknown|Incorrect|Expected|Invalid|not loaded|Too many|Can't find/i.test(res)) log(`Elytra Rings build (${part}): ${res.trim().slice(0, 200)}`);
        }
        await mc(`forceload remove ${x1} ${z1} ${x2} ${z2}`);
    };
    await mc('gamerule max_block_modifications 1000000').catch(() => {});
    if (from === 1) await area([Math.min(JAIL[0], WIN[0]) - 8, Math.min(JAIL[2], WIN[2]) - 8, Math.max(JAIL[0], WIN[0]) + 8, Math.max(JAIL[2], WIN[2]) + 8], ['build/extra']);
    for (let i = from; i <= to; i++) {
        const n = BUILD_ORDER[i - 1], k = keyOf(n);
        const strips = levelStrips(n);
        for (let s = 0; s < strips.length; s++) await area(strips[s].area, strips[s].parts.map((_, j) => `build/${k}/${s}_${j}`));
        saveProgress(i);
        progress(i);
    }
    const L = elytraLevel(1);
    if (to >= BUILD_COUNT) await mc(`setworldspawn ${L.ox + L.start[0]} ${L.start[1]} ${L.oz + L.start[2]}`);
}
function extraCommands() {
    const [jx, jy, jz] = JAIL, [wx, wy, wz] = WIN;
    return [
        `fill ${wx - 8} ${wy - 2} ${wz - 8} ${wx + 8} ${wy - 1} ${wz + 8} minecraft:emerald_block`,
        `fill ${wx - 8} ${wy} ${wz - 8} ${wx + 8} ${wy} ${wz + 8} minecraft:gold_block hollow`,
        `fill ${wx - 7} ${wy} ${wz - 7} ${wx + 7} ${wy} ${wz + 7} minecraft:air`,
        `kill @e[type=minecraft:text_display,tag=el_sign,x=${wx},y=${wy + 4},z=${wz},distance=..5]`,
        `summon minecraft:text_display ${wx + 0.5} ${wy + 4} ${wz + 0.5} {Tags:["el_sign"],billboard:"center",scale:[3f,3f,3f],text:{text:"YOU BEAT ALL 100 LEVELS",color:"gold",bold:true},background:0}`,
        `fill ${jx - 3} ${jy - 1} ${jz - 3} ${jx + 3} ${jy - 1} ${jz + 3} minecraft:polished_andesite`,
    ];
}
export function buildPackFiles(from, to) {
    const f = { 'pack.mcmeta': JSON.stringify({ pack: { description: 'Unbound Elytra Rings: building the levels', min_format: 94, max_format: 999 } }, null, 2) };
    if (from === 1) f['data/elytra/function/build/extra.mcfunction'] = extraCommands().join('\n') + '\n';
    for (let i = from; i <= to; i++) {
        const n = BUILD_ORDER[i - 1], k = keyOf(n);
        levelStrips(n).forEach((s, si) => s.parts.forEach((p, j) => { f[`data/elytra/function/build/${k}/${si}_${j}.mcfunction`] = p.join('\n') + '\n'; }));
    }
    return f;
}
const BUILD_PACK = 'unbound_elytra_build';
export function installElytraBuildPack(world = ELYTRA_WORLD, from = 1, to = BUILD_COUNT) {
    const root = path.join(SAVES_DIR, world, 'datapacks', BUILD_PACK);
    fs.rmSync(root, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(buildPackFiles(from, to))) { const q = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(q), { recursive: true }); fs.writeFileSync(q, text); }
    return `file/${BUILD_PACK}`;
}
export function removeElytraBuildPack(world = ELYTRA_WORLD) { fs.rmSync(path.join(SAVES_DIR, world, 'datapacks', BUILD_PACK), { recursive: true, force: true }); }

// ---------- the rings: block displays round each ring's middle ----------
// Each segment is a box (the tube's thickness across and along the ring's axis, a bit longer than its
// share of the ring), turned to follow the ring: one matrix per segment, so a ring can face any way.
const SEGS = 28;
function ringSummons(L, g, k) {
    const n = [g.nx, g.ny, g.nz], up = [0, 1, 0];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = a => { const m = Math.hypot(...a); return a.map(v => v / m); };
    const u = norm(cross(up, n)), v = cross(n, u);
    const Rm = g.r + 0.5, seg = 2 * Math.PI * Rm / SEGS * 1.1, th = 0.9;
    const cx = L.ox + g.x, cy = g.y, cz = L.oz + g.z;
    const out = [];
    for (let i = 0; i < SEGS; i++) {
        const a = (i + 0.5) / SEGS * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const e = [0, 1, 2].map(j => u[j] * ca + v[j] * sa), t = [0, 1, 2].map(j => -u[j] * sa + v[j] * ca);
        const p = [0, 1, 2].map(j => e[j] * Rm);
        // M = [e*th | t*seg | n*th | p - half of each]
        const T = [0, 1, 2].map(j => p[j] - 0.5 * (e[j] * th + t[j] * seg + n[j] * th));
        const m = [e[0] * th, t[0] * seg, n[0] * th, T[0], e[1] * th, t[1] * seg, n[1] * th, T[1], e[2] * th, t[2] * seg, n[2] * th, T[2], 0, 0, 0, 1];
        const blk = L.ringBlocks[Math.floor(i / 4) % 2];
        out.push(`summon minecraft:block_display ${cx.toFixed(2)} ${cy.toFixed(2)} ${cz.toFixed(2)} {Tags:["el_ring","el_r${k + 1}"],brightness:{sky:15,block:15},view_range:2.0f,block_state:{Name:"minecraft:${blk}"},transformation:[${m.map(x => x.toFixed(4) + 'f').join(',')}]}`);
    }
    return out;
}

// ---------- the data pack: the game ----------
export function packFiles() {
    const all = [...elytraLevels(), ...minusLevels()];
    const f = {
        'pack.mcmeta': JSON.stringify({ pack: { description: 'Unbound Elytra Rings: 100 levels', min_format: 94, max_format: 999 } }, null, 2),
        'data/minecraft/tags/function/load.json': J({ values: ['elytra:load'] }),
        'data/minecraft/tags/function/tick.json': J({ values: ['elytra:tick'] }),
        'data/elytra/predicate/on_ground.json': J({ condition: 'minecraft:entity_properties', entity: 'this', predicate: { flags: { is_on_ground: true } } }),
        'data/elytra/predicate/gliding.json': J({ condition: 'minecraft:entity_properties', entity: 'this', predicate: { flags: { is_fall_flying: true } } }),
        // the only things you can fly through
        'data/elytra/tags/block/open.json': J({ values: ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air', 'minecraft:light', 'minecraft:structure_void'] }),
    };
    const fn = (name, lines) => { f[`data/elytra/function/${name}.mcfunction`] = lines.join('\n') + '\n'; };
    const title = (who, text, sub, color = 'gold', subColor = 'white') => [
        `title ${who} times 3 30 8`, `title ${who} title ${J({ text, color, bold: true })}`, ...(sub ? [`title ${who} subtitle ${J({ text: sub, color: subColor })}`] : []),
    ];
    const knock = knockFiles('elytra', 'el_');
    Object.assign(f, knock.files);
    const OBJ = ['el_level', 'el_fails', 'el_lf', 'el_jail', 'el_js', 'el_v', 'el_cd', 'el_ring', 'el_rn', 'el_s', 'el_px', 'el_py', 'el_pz', 'el_mk', 'el_msg', 'el_sy', 'el_air', 'el_t'];

    fn('load', [
        ...[...OBJ, ...knock.objectives].map(o => `scoreboard objectives add ${o} dummy`),
        'scoreboard players set #20 el_v 20', 'scoreboard players set #10 el_v 10', 'scoreboard players set #1000 el_v 1000',
        'execute unless score #punch el_v matches 0..1 run scoreboard players set #punch el_v 1',
        'execute unless score #shield el_v matches 0.. run scoreboard players set #shield el_v 0',
        'execute unless score #reset el_v matches 0.. run scoreboard players set #reset el_v 0',
        'scoreboard players set #pend el_v 0',
        'execute unless data storage elytra:s save run data modify storage elytra:s save set value "Glowing Jellyfish"',
        `bossbar add elytra:reset ${J({ text: 'Reset' })}`, 'bossbar set elytra:reset color red', 'bossbar set elytra:reset style notched_10',
        ...['immediate_respawn true', 'keep_inventory true', 'advance_time false', 'advance_weather false', 'spawn_mobs false', 'spawn_monsters false',
            'show_death_messages false', 'spawn_phantoms false', 'spawn_wandering_traders false', 'fall_damage false', 'mob_griefing false', 'drowning_damage false',
            'command_block_output false', 'respawn_radius 0', 'locator_bar false', 'random_tick_speed 0', 'fire_spread_radius_around_player 0', 'spread_vines false',
            'elytra_movement_check false', 'player_movement_check false', 'fire_damage false', 'freeze_damage false'].map(g => `gamerule ${g}`),
        'weather clear',
    ]);
    fn('tick', [
        'execute as @a[tag=!el_in] run function elytra:join',
        'scoreboard players add #t el_v 1',
        'execute if score #pend el_v matches 1 run function elytra:pending with storage elytra:c',
        'execute as @a[tag=el_in] unless score @s el_jail matches 1.. at @s run function elytra:fly',
        'scoreboard players remove @a[scores={el_cd=1..}] el_cd 1',
        'scoreboard players remove @a[scores={el_msg=1..}] el_msg 1',
        'execute as @a[scores={el_jail=1..}] run function elytra:jail/tick',
        'execute as @e[tag=el_alert] run function elytra:alert/tick',
        ...knock.tick,
        'execute if score #reset el_v matches 1.. run function elytra:reset/tick',
        'scoreboard players add #hud el_v 1',
        // the info line (the Unbound HUD mod shows it its own way) and, a tick later, the ring count or a message
        'execute if score #hud el_v matches 10 as @a[tag=el_in] run function elytra:hud',
        'execute if score #hud el_v matches 11.. as @a[tag=el_in] run function elytra:hud_ring with storage elytra:c',
        'execute if score #hud el_v matches 11.. run scoreboard players set #hud el_v 0',
        'execute if score #hud el_v matches 5 as @a[tag=el_in] at @s run function elytra:ambient with storage elytra:c',
    ]);
    fn('join', [
        'tag @s add el_in', 'gamemode adventure @s', 'clear @s',
        'execute unless score @s el_level matches -2147483648.. run scoreboard players set @s el_level 1',
        'execute if score @s el_level matches 0 run scoreboard players set @s el_level 1',
        'function elytra:goto',
        ...title('@s', 'ELYTRA RINGS', 'Fly through every ring. Don\'t crash!', 'aqua'),
    ]);
    fn('gear', [
        'item replace entity @s armor.chest with minecraft:elytra[minecraft:unbreakable={}]',
        'effect give @s minecraft:resistance infinite 4 true', 'effect give @s minecraft:saturation infinite 0 true', 'effect give @s minecraft:night_vision infinite 0 true',
    ]);
    // ---- flying: the next ring, crashes ----
    fn('fly', [
        'execute if score @s el_level matches 101.. run return 0',
        'execute if score @s el_cd matches 1.. run return 0',
        // took off: from now on, touching anything is a crash
        'execute if predicate elytra:gliding run scoreboard players set @s el_air 1',
        'execute store result score @s el_px run data get entity @s Pos[0] 10',
        'execute store result score @s el_py run data get entity @s Pos[1] 10',
        'execute store result score @s el_pz run data get entity @s Pos[2] 10',
        // fell off the pad without opening the elytra, and landed
        'execute unless score @s el_air matches 1 if predicate elytra:on_ground if score @s el_py < @s el_sy run return run function elytra:crash',
        'execute if score @s el_air matches 1 run function elytra:air',
        // the next ring
        'execute if score @s el_ring <= @s el_rn run function elytra:ring with storage elytra:c',
    ]);
    // in the air: anything round you that isn't open air is a crash (a little round your middle, which is
    // 0.3 above your feet while you glide)
    fn('air', [
        'execute if predicate elytra:on_ground run return run function elytra:crash',
        `execute if score @s el_py matches ..${(GY - 1) * 10} run return run function elytra:crash`,
        ...[['0.5', '0.3', '0'], ['-0.5', '0.3', '0'], ['0', '0.3', '0.5'], ['0', '0.3', '-0.5'], ['0', '0.95', '0'], ['0', '-0.2', '0'], ['0.35', '0.3', '0.35'], ['-0.35', '0.3', '-0.35'], ['0.35', '0.3', '-0.35'], ['-0.35', '0.3', '0.35']]
            .map(([x, y, z]) => `execute unless block ~${x} ~${y} ~${z} #elytra:open run return run function elytra:crash`),
        // standing up (not gliding any more): your head too
        'execute unless predicate elytra:gliding unless block ~ ~1.5 ~ #elytra:open run return run function elytra:crash',
    ]);
    // the ring you're going for: its middle, its axis and its size (from the level's function), then
    // did you go through its middle's plane, and inside it?
    fn('ring', ['$function elytra:lvl/$(key)/ring']);
    fn('ring_check', [
        'scoreboard players operation #dx el_v = @s el_px', 'scoreboard players operation #dx el_v -= #cx el_v',
        'scoreboard players operation #dy el_v = @s el_py', 'scoreboard players add #dy el_v 3', 'scoreboard players operation #dy el_v -= #cy el_v',
        'scoreboard players operation #dz el_v = @s el_pz', 'scoreboard players operation #dz el_v -= #cz el_v',
        // s: how far past the ring's plane (in 1/10000 blocks)
        'scoreboard players operation #s el_v = #dx el_v', 'scoreboard players operation #s el_v *= #nx el_v',
        'scoreboard players operation #t el_v = #dy el_v', 'scoreboard players operation #t el_v *= #ny el_v', 'scoreboard players operation #s el_v += #t el_v',
        'scoreboard players operation #t el_v = #dz el_v', 'scoreboard players operation #t el_v *= #nz el_v', 'scoreboard players operation #s el_v += #t el_v',
        // crossed it since last tick (from at most 5 blocks before it): through the ring or past it?
        'execute if score @s el_s matches -50000..-1 if score #s el_v matches 0.. run function elytra:ring_cross',
        // more than 8 blocks past it without crossing (you were never in front of it): missed
        'execute if score @s el_s matches 80000.. if score #s el_v matches 80000.. run function elytra:miss',
        'scoreboard players operation @s el_s = #s el_v',
    ]);
    fn('ring_cross', [
        // the distance from the ring's middle, minus the part along its axis: how far out from the middle
        'scoreboard players operation #d2 el_v = #dx el_v', 'scoreboard players operation #d2 el_v *= #dx el_v',
        'scoreboard players operation #t el_v = #dy el_v', 'scoreboard players operation #t el_v *= #dy el_v', 'scoreboard players operation #d2 el_v += #t el_v',
        'scoreboard players operation #t el_v = #dz el_v', 'scoreboard players operation #t el_v *= #dz el_v', 'scoreboard players operation #d2 el_v += #t el_v',
        'scoreboard players operation #sa el_v = #s el_v', 'scoreboard players operation #sa el_v /= #1000 el_v',
        'scoreboard players operation #sa el_v *= #sa el_v', 'scoreboard players operation #d2 el_v -= #sa el_v',
        'execute if score #d2 el_v <= #r2 el_v run return run function elytra:pass with storage elytra:c',
        'function elytra:miss',
    ]);
    fn('pass', [
        'scoreboard players set @s el_s -999999',
        '$function elytra:lvl/$(key)/pass',
        'scoreboard players add @s el_ring 1',
        'execute if score @s el_ring > @s el_rn run return run function elytra:finish',
    ]);
    fn('miss', [
        'scoreboard players set @s el_mk 2',
        'function elytra:fail',
    ]);
    fn('crash', [
        'execute if score @s el_cd matches 1.. run return 0',
        'scoreboard players set @s el_mk 1',
        'particle minecraft:explosion ~ ~0.5 ~ 0.3 0.3 0.3 0 3 force',
        'function elytra:fail',
    ]);
    fn('fail', [
        'playsound minecraft:entity.generic.explode master @s ~ ~ ~ 0.5 1.4', 'playsound minecraft:entity.player.hurt master @s ~ ~ ~ 0.8 0.9',
        'scoreboard players add @s el_fails 1', 'scoreboard players add @s el_lf 1',
        'scoreboard players set @s el_msg 50',
        'function elytra:respawn',
    ]);
    // the level's done: on to the next
    fn('finish', [
        'playsound minecraft:ui.toast.challenge_complete master @s ~ ~ ~ 0.8 1.3',
        'playsound minecraft:entity.player.levelup master @s ~ ~ ~ 1 1',
        'particle minecraft:totem_of_undying ~ ~1 ~ 1 1 1 0.5 60 force',
        'scoreboard players add @s el_level 1',
        'execute if score @s el_level matches 0 run scoreboard players set @s el_level 1',
        'execute if score @s el_level matches 101.. run return run function elytra:win',
        'scoreboard players set @s el_mk 3', 'scoreboard players set @s el_msg 70',
        // every 10 levels: a big message
        'scoreboard players operation #m el_v = @s el_level', 'scoreboard players remove #m el_v 1', 'scoreboard players operation #m el_v %= #10 el_v',
        'execute if score #m el_v matches 0 if score @s el_level matches 11.. run scoreboard players set @s el_mk 4',
        'function elytra:goto',
    ]);
    // ---- the lines at the bottom ----
    fn('hud', [
        'execute store result storage elytra:h level int 1 run scoreboard players get @s el_level',
        'execute if score @s el_level matches 101.. run data modify storage elytra:h level set value "DONE"',
        'scoreboard players operation @s el_js = @s el_jail', 'scoreboard players add @s el_js 19', 'scoreboard players operation @s el_js /= #20 el_v',
        'execute store result storage elytra:h shield int 1 run scoreboard players get #shield el_v',
        'execute store result storage elytra:h fails int 1 run scoreboard players get @s el_fails',
        'data modify storage elytra:h punch set value "ON"', 'execute if score #punch el_v matches 0 run data modify storage elytra:h punch set value "OFF"',
        'data modify storage elytra:h pc set value "red"', 'execute if score #punch el_v matches 0 run data modify storage elytra:h pc set value "green"',
        'execute if score #shield el_v matches 1.. run return run function elytra:hud_shield with storage elytra:h',
        'function elytra:hud_line with storage elytra:h',
    ]);
    const line = shield => `$title @s actionbar [${J({ text: 'Level ', color: 'aqua' })},{"text":"$(level)","color":"white","bold":true},${J({ text: '     Fails ', color: 'aqua' })},${J({ text: '$(fails)', color: 'white' })},${J({ text: '     Punches ', color: 'aqua' })},{"text":"$(punch)","color":"$(pc)","bold":true}${shield ? `,${J({ text: '     Shield ', color: 'aqua' })},{"text":"x$(shield)","color":"white","bold":true}` : ''}]`;
    fn('hud_line', [line(false)]);
    fn('hud_shield', [line(true)]);
    fn('hud_ring', [
        `execute if score @s el_jail matches 1.. run return run title @s actionbar ${J([{ text: 'IN JAIL  ', color: 'red', bold: true }, { score: { name: '@s', objective: 'el_js' }, color: 'white', bold: true }, { text: 's', color: 'red', bold: true }])}`,
        `execute if score @s el_msg matches 1.. if score @s el_mk matches 1 run return run title @s actionbar ${J([{ text: 'CRASHED! ', color: 'red', bold: true }, { text: 'fails here: ', color: 'gray' }, { score: { name: '@s', objective: 'el_lf' }, color: 'white' }])}`,
        `execute if score @s el_msg matches 1.. if score @s el_mk matches 2 run return run title @s actionbar ${J([{ text: 'MISSED A RING! ', color: 'red', bold: true }, { text: 'fails here: ', color: 'gray' }, { score: { name: '@s', objective: 'el_lf' }, color: 'white' }])}`,
        '$execute if score @s el_msg matches 1.. if score @s el_mk matches 3 run return run function elytra:lvl/$(key)/done_msg',
        '$execute if score @s el_msg matches 1.. if score @s el_mk matches 4 run return run function elytra:lvl/$(key)/milestone',
        'execute if score @s el_level matches 101.. run return 0',
        `execute if score @s el_ring <= @s el_rn run title @s actionbar ${J([{ text: 'RING ', color: 'aqua', bold: true }, { score: { name: '@s', objective: 'el_ring' }, color: 'aqua', bold: true }, { text: ' / ', color: 'gray' }, { score: { name: '@s', objective: 'el_rn' }, color: 'gray' }])}`,
    ]);
    fn('ambient', ['$particle $(particle) ~ ~4 ~ 14 6 14 0 10 normal @s']);
    // a gift's alert in front of you (the same as the Dropper's)
    fn('alert', [
        'kill @e[tag=el_alert]',
        '$execute at @s anchored eyes positioned ^ ^0.4 ^5 run summon minecraft:text_display ~ ~ ~ {Tags:["el_alert","el_anew"],billboard:"center",teleport_duration:2,shadow:1b,background:0,scale:[1.3f,1.3f,1.3f],text:[{text:"$(who)",color:"gold",bold:true},{text:"\\n$(what)",color:"white"}]}',
        'scoreboard players set @e[tag=el_anew] el_t 70', 'tag @e[tag=el_anew] remove el_anew',
    ]);
    fn('alert/tick', ['scoreboard players remove @s el_t 1', 'execute if score @s el_t matches ..0 run return run kill @s', 'execute at @p[tag=el_in] anchored eyes positioned ^ ^0.4 ^5 run tp @s ~ ~ ~']);

    // ---- levels ----
    // which level design: 1 to 100, or (below 1) one of the ten minus ones, round and round
    fn('goto', [
        'execute if score @s el_jail matches 1.. run return run function elytra:goto_jailed',
        'execute if score @s el_level matches 0 run scoreboard players set @s el_level 1',
        'execute if score @s el_level matches 101.. run return run function elytra:win_tp',
        ...Array.from({ length: 10 }, (_, k) => `execute if score @s el_level matches ${k * 10 + 1}..${k * 10 + 10} run return run function elytra:goto/${k}`),
        // minus: -1 is design m1 ... -10 is m10, -11 is m1 again
        'scoreboard players operation #k el_v = @s el_level', 'scoreboard players operation #k el_v *= #-1 el_v', 'scoreboard players remove #k el_v 1',
        'scoreboard players operation #k el_v %= #10 el_v', 'scoreboard players add #k el_v 1',
        ...Array.from({ length: MINUS }, (_, k) => `execute if score #k el_v matches ${k + 1} run return run function elytra:lvl/m${k + 1}`),
    ]);
    f['data/elytra/function/load.mcfunction'] = f['data/elytra/function/load.mcfunction'].replace('scoreboard players set #20 el_v 20', 'scoreboard players set #20 el_v 20\nscoreboard players set #-1 el_v -1');
    for (let k = 0; k < 10; k++) fn(`goto/${k}`, Array.from({ length: 10 }, (_, i) => `execute if score @s el_level matches ${k * 10 + i + 1} run return run function elytra:lvl/${k * 10 + i + 1}`));
    for (const L of all) {
        const k = keyOf(L.n), [sx, sy, sz] = L.start, X = L.ox + sx, Z = L.oz + sz;
        // the area kept loaded: along the flight path
        let xa = 1e9, xb = -1e9; for (let z = 0; z <= L.len; z += 4) { xa = Math.min(xa, L.path.x(z)); xb = Math.max(xb, L.path.x(z)); }
        const lo = Math.floor(L.ox + xa - 12), hi = Math.ceil(L.ox + xb + 12), za = L.oz - 8, zb = L.oz + L.len + 8;
        fn(`lvl/${k}`, [
            'scoreboard players set @s el_lf 0',
            `data modify storage elytra:c key set value "${k}"`,
            `data modify storage elytra:c particle set value ${J(L.particle)}`,
            `scoreboard players set @s el_rn ${L.rings.length}`,
            `scoreboard players set @s el_sy ${(sy - 3) * 10}`,
            `time set ${L.time}`,
            'forceload remove all', `forceload add ${lo} ${za} ${hi} ${zb}`,
            'function elytra:respawn',
            'title @s times 3 40 10',
            `title @s title ${J({ text: L.n > 0 ? `Level ${L.n}` : 'Level ', color: L.n > 0 ? 'aqua' : 'light_purple', bold: true })}`,
            ...(L.n < 0 ? [`title @s title [${J({ text: 'Level ', color: 'light_purple', bold: true })},${J({ score: { name: '@s', objective: 'el_level' }, color: 'light_purple', bold: true })}]`] : []),
            `title @s subtitle ${J({ text: L.name, color: 'white' })}`,
        ]);
        // (the rings are summoned once the level's area is loaded)
        fn(`lvl/${k}/ready`, [`execute if loaded ${lo} 0 ${za} if loaded ${hi} 0 ${zb} if loaded ${lo} 0 ${zb} if loaded ${hi} 0 ${za} run function elytra:lvl/${k}/make`]);
        fn(`lvl/${k}/make`, [
            'scoreboard players set #pend el_v 0',
            'kill @e[type=minecraft:block_display,tag=el_ring]',
            ...L.rings.flatMap((g, i) => ringSummons(L, g, i)),
            'execute as @e[type=minecraft:block_display,tag=el_r1] run data merge entity @s {Glowing:1b,glow_color_override:16777215}',
        ]);
        // the ring you're going for: its middle (x10), its axis (x1000) and its size (radius plus a little, x10, squared)
        fn(`lvl/${k}/ring`, L.rings.map((g, i) => {
            const rr = Math.round((g.r + 0.45) * 10);
            return `execute if score @s el_ring matches ${i + 1} run return run function elytra:lvl/${k}/r${i + 1}`;
        }));
        L.rings.forEach((g, i) => {
            const rr = Math.round((g.r + 0.45) * 10);
            fn(`lvl/${k}/r${i + 1}`, [
                `scoreboard players set #cx el_v ${Math.round((L.ox + g.x) * 10)}`, `scoreboard players set #cy el_v ${Math.round(g.y * 10)}`, `scoreboard players set #cz el_v ${Math.round((L.oz + g.z) * 10)}`,
                `scoreboard players set #nx el_v ${Math.round(g.nx * 1000)}`, `scoreboard players set #ny el_v ${Math.round(g.ny * 1000)}`, `scoreboard players set #nz el_v ${Math.round(g.nz * 1000)}`,
                `scoreboard players set #r2 el_v ${rr * rr}`,
                'function elytra:ring_check',
            ]);
        });
        fn(`lvl/${k}/pass`, L.rings.map((g, i) => `execute if score @s el_ring matches ${i + 1} run return run function elytra:lvl/${k}/p${i + 1}`));
        L.rings.forEach((g, i) => {
            const at = `${(L.ox + g.x).toFixed(1)} ${g.y.toFixed(1)} ${(L.oz + g.z).toFixed(1)}`;
            fn(`lvl/${k}/p${i + 1}`, [
                `kill @e[type=minecraft:block_display,tag=el_r${i + 1}]`,
                `particle minecraft:firework ${at} ${(g.r * 0.5).toFixed(1)} ${(g.r * 0.5).toFixed(1)} 0.5 0.15 40 force`,
                `particle minecraft:end_rod ${at} ${(g.r * 0.4).toFixed(1)} ${(g.r * 0.4).toFixed(1)} 0.3 0.05 20 force`,
                `playsound minecraft:entity.experience_orb.pickup master @s ~ ~ ~ 1 ${(0.7 + i * 0.09).toFixed(2)}`,
                ...(i === L.rings.length - 1 ? ['playsound minecraft:block.note_block.chime master @s ~ ~ ~ 1 2'] : [`execute as @e[type=minecraft:block_display,tag=el_r${i + 2}] run data merge entity @s {Glowing:1b,glow_color_override:16777215}`]),
            ]);
        });
        // the message once you get here from the level before
        const prev = L.n > 0 ? L.n - 1 : null;
        fn(`lvl/${k}/done_msg`, [`title @s actionbar ${J([{ text: L.n === 1 ? 'MINUS LEVELS DONE! ' : prev ? `LEVEL ${prev} DONE! ` : 'LEVEL DONE! ', color: 'green', bold: true }, { text: `next: ${L.name}`, color: 'gray' }])}`]);
        fn(`lvl/${k}/milestone`, [`title @s actionbar ${J([{ text: `${prev} LEVELS DONE! `, color: 'gold', bold: true }, { text: `${LEVELS - (prev || 0)} to go`, color: 'yellow' }])}`]);
    }
    // to the level's start, everything fresh
    fn('respawn', [
        'ride @s dismount',
        'function elytra:gear',
        'scoreboard players set @s el_ring 1', 'scoreboard players set @s el_s -999999', 'scoreboard players set @s el_air 0', 'scoreboard players set @s el_cd 6',
        'function elytra:respawn_tp with storage elytra:c',
        'scoreboard players set #pend el_v 1',
    ]);
    fn('respawn_tp', ['$function elytra:lvl/$(key)/tp']);
    for (const L of all) {
        const k = keyOf(L.n), [sx, sy, sz] = L.start;
        fn(`lvl/${k}/tp`, [`tp @s ${L.ox + sx + 0.5} ${sy} ${L.oz + sz + 0.5} 0 8`, `spawnpoint @s ${L.ox + sx} ${sy} ${L.oz + sz} 0 0`]);
    }
    fn('pending', ['$function elytra:lvl/$(key)/ready']);
    const [wx, wy, wz] = WIN;
    fn('win_tp', ['forceload remove all', 'kill @e[type=minecraft:block_display,tag=el_ring]', `tp @s ${wx + 0.5} ${wy} ${wz + 0.5}`, `spawnpoint @s ${wx} ${wy} ${wz}`, 'item replace entity @s armor.chest with minecraft:air', 'scoreboard players set #pend el_v 0']);
    fn('win', [
        'scoreboard players set @s el_level 101', 'function elytra:win_tp',
        ...title('@s', 'YOU BEAT ELYTRA RINGS', 'All 100 levels!'),
        'playsound minecraft:ui.toast.challenge_complete master @s ~ ~ ~ 1 1',
        ...[[3, 0, 16711680], [-3, 2, 65280], [0, -3, 3447003], [2, 3, 16766720]].map(([dx, dz, col]) =>
            `summon minecraft:firework_rocket ~${dx} ~1 ~${dz} {LifeTime:30,FireworksItem:{id:"minecraft:firework_rocket",count:1,components:{"minecraft:fireworks":{flight_duration:2,explosions:[{shape:"large_ball",colors:[I;${col}],has_trail:1b,has_twinkle:1b}]}}}}`),
    ]);

    // ---- gifts (the same as the Dropper's and Wipeout's) ----
    // levels up and down go past 0: 1 down is -1, -1 up is 1
    fn('up', [
        `execute if score @s el_level matches 100.. run return run title @s actionbar ${J({ text: 'Already on the last level', color: 'gold', bold: true })}`,
        'scoreboard players operation #was el_v = @s el_level',
        '$scoreboard players add @s el_level $(n)',
        'execute if score #was el_v matches ..-1 if score @s el_level matches 0.. run scoreboard players add @s el_level 1',
        'execute if score @s el_level matches 101.. run scoreboard players set @s el_level 100',
        'function elytra:goto',
        'title @s times 4 60 14',
        `title @s title ${J({ text: '⬆ LEVEL UP ⬆', color: 'green', bold: true })}`,
        '$title @s subtitle [{"text":"+$(n)   ","color":"green","bold":true},{"text":"now Level ","color":"white"},{"score":{"name":"@s","objective":"el_level"},"color":"white","bold":true}]',
        'playsound minecraft:entity.player.levelup master @s ~ ~ ~ 1 1.2', 'playsound minecraft:block.beacon.activate master @s ~ ~ ~ 0.8 1.6',
        'execute at @s run particle minecraft:totem_of_undying ~ ~1 ~ 0.5 0.7 0.5 0.3 40 force @s',
    ]);
    fn('down', [
        'scoreboard players operation #was el_v = @s el_level',
        '$scoreboard players remove @s el_level $(n)',
        'execute if score #was el_v matches 1.. if score @s el_level matches ..0 run scoreboard players remove @s el_level 1',
        'function elytra:goto',
        'title @s times 4 60 14',
        `title @s title ${J({ text: '⬇ LEVEL DOWN ⬇', color: 'red', bold: true })}`,
        '$title @s subtitle [{"text":"-$(n)   ","color":"red","bold":true},{"text":"now Level ","color":"white"},{"score":{"name":"@s","objective":"el_level"},"color":"white","bold":true}]',
        'playsound minecraft:entity.villager.no master @s ~ ~ ~ 1 0.8', 'playsound minecraft:block.beacon.deactivate master @s ~ ~ ~ 0.8 0.8',
        'execute at @s run particle minecraft:large_smoke ~ ~1 ~ 0.4 0.6 0.4 0.02 20 force @s',
    ]);
    // jail: back on the start pad, caged, until the time's up
    fn('jail', [
        'execute unless score @s el_jail matches 1.. run function elytra:jail/enter',
        '$scoreboard players add @s el_jail $(ticks)',
        'execute if score @s el_jail matches 7200.. run scoreboard players set @s el_jail 7200',
    ]);
    fn('jail/enter', [
        'function elytra:jail/clear', 'function elytra:respawn',
        'execute at @s run function elytra:jail/cage',
        'playsound minecraft:block.iron_door.close master @s ~ ~ ~ 1 0.8', ...title('@s', 'JAILED', '', 'red'),
    ]);
    fn('jail/tick', ['scoreboard players remove @s el_jail 1', 'execute if score @s el_jail matches ..0 run function elytra:jail/free']);
    fn('jail/cage', [
        'kill @e[type=minecraft:marker,tag=el_jailpos]',
        'execute align xyz run summon minecraft:marker ~ ~ ~ {Tags:["el_jailpos"]}',
        'execute align xyz run fill ~-1 ~ ~-1 ~1 ~2 ~1 minecraft:iron_bars replace minecraft:air',
        'execute align xyz run fill ~ ~ ~ ~ ~1 ~ minecraft:air replace minecraft:iron_bars',
        'execute align xyz run fill ~-1 ~3 ~-1 ~1 ~3 ~1 minecraft:iron_bars replace minecraft:air',
    ]);
    fn('goto_jailed', [
        'function elytra:jail/clear',
        'scoreboard players operation #jt el_v = @s el_jail', 'scoreboard players set @s el_jail 0',
        'function elytra:goto',
        'scoreboard players operation @s el_jail = #jt el_v',
        'execute at @s run function elytra:jail/cage',
    ]);
    fn('jail/clear', ['execute at @e[type=minecraft:marker,tag=el_jailpos] run fill ~-1 ~ ~-1 ~1 ~3 ~1 minecraft:air replace minecraft:iron_bars', 'kill @e[type=minecraft:marker,tag=el_jailpos]']);
    fn('jail/free', ['scoreboard players set @s el_jail 0', 'function elytra:jail/clear', 'scoreboard players set @s el_cd 6', 'playsound minecraft:block.iron_door.open master @s ~ ~ ~ 1 1', ...title('@s', 'FREE!', 'Go go go', 'green')]);
    fn('punch_toggle', [
        'execute store success score #was el_v if score #punch el_v matches 1',
        'execute if score #was el_v matches 1 run scoreboard players set #punch el_v 0',
        'execute if score #was el_v matches 0 run scoreboard players set #punch el_v 1',
        ...title('@a', 'PUNCHES ON', 'Arrows and swords can knock you off course', 'red').map(l => `execute if score #punch el_v matches 1 run ${l}`),
        ...title('@a', 'PUNCHES OFF', 'No more arrows or swords', 'green').map(l => `execute if score #punch el_v matches 0 run ${l}`),
        'execute as @a at @s run playsound minecraft:block.lever.click master @s ~ ~ ~ 1 1',
    ]);
    // the reset countdown and the save
    fn('reset/start', [
        '$data modify storage elytra:s save set value "$(save)"',
        'execute if score #shield el_v matches 1.. run return run function elytra:reset/blocked',
        'execute if score #reset el_v matches 1.. run return 0',
        '$scoreboard players set #reset el_v $(ticks)',
        '$bossbar set elytra:reset max $(secs)',
        'bossbar set elytra:reset players @a', 'bossbar set elytra:reset visible true',
        'function elytra:reset/second',
        ...title('@a', 'RESET INCOMING', '').slice(0, 2),
        '$title @a subtitle {"text":"$(save) saves you","color":"aqua"}',
        'execute as @a at @s run playsound minecraft:block.bell.use master @s ~ ~ ~ 1 0.6',
    ]);
    fn('reset/blocked', ['scoreboard players remove #shield el_v 1', ...title('@a', 'RESET BLOCKED', 'Your shield took it', 'aqua'), 'execute as @a at @s run playsound minecraft:item.shield.block master @s ~ ~ ~ 1 1']);
    fn('reset/tick', [
        'scoreboard players remove #reset el_v 1',
        'scoreboard players operation #m el_v = #reset el_v', 'scoreboard players operation #m el_v %= #20 el_v',
        'execute if score #m el_v matches 0 run function elytra:reset/second',
        'execute if score #reset el_v matches ..0 run function elytra:reset/boom',
    ]);
    fn('reset/second', [
        'scoreboard players operation #secs el_v = #reset el_v', 'scoreboard players add #secs el_v 19', 'scoreboard players operation #secs el_v /= #20 el_v',
        'execute store result bossbar elytra:reset value run scoreboard players get #secs el_v',
        'execute store result storage elytra:s secs int 1 run scoreboard players get #secs el_v',
        'function elytra:reset/name with storage elytra:s',
        'execute if score #secs el_v matches 1..10 run function elytra:reset/flash with storage elytra:s',
    ]);
    fn('reset/name', [`$bossbar set elytra:reset name [${J({ text: 'RESET IN $(secs)s', color: 'red', bold: true })},${J({ text: '   $(save) saves you', color: 'aqua' })}]`]);
    fn('reset/flash', ['title @a times 0 14 4', '$title @a title {"text":"$(secs)","color":"red","bold":true}', 'title @a subtitle ""', 'execute as @a at @s run playsound minecraft:block.note_block.pling master @s ~ ~ ~ 1 0.8']);
    fn('reset/boom', [
        'scoreboard players set #reset el_v 0', 'bossbar set elytra:reset visible false',
        'execute as @a[tag=el_in] run scoreboard players set @s el_level 1',
        'execute as @a[tag=el_in] run function elytra:goto',
        ...title('@a', 'RESET!', 'Back to level 1', 'red'),
        'execute as @a at @s run playsound minecraft:entity.wither.death master @s ~ ~ ~ 0.6 1',
    ]);
    fn('save', [
        'execute if score #reset el_v matches 1.. run return run function elytra:save/stop',
        'scoreboard players add #shield el_v 1', 'execute if score #shield el_v matches 4.. run scoreboard players set #shield el_v 3',
        ...title('@a', 'SHIELD READY', 'The next reset gets blocked', 'aqua'),
        'execute as @a at @s run playsound minecraft:item.armor.equip_diamond master @s ~ ~ ~ 1 1',
    ]);
    fn('save/stop', [
        'scoreboard players set #reset el_v 0', 'bossbar set elytra:reset visible false',
        ...title('@a', 'SAVED!', 'The reset is stopped', 'green'),
        'execute as @a at @s run playsound minecraft:ui.toast.challenge_complete master @s ~ ~ ~ 1 1.2',
    ]);
    return f;
}

// Writes the pack into the world (making its folder if the world isn't made yet).
export function installElytraPack(world = ELYTRA_WORLD) {
    const root = path.join(SAVES_DIR, world, 'datapacks', 'unbound_elytra');
    const files = packFiles();
    let changed = false;
    for (const [rel, text] of Object.entries(files)) {
        const p = path.join(root, ...rel.split('/'));
        if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === text) continue;
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, text);
        changed = true;
    }
    const prune = (dir, rel) => {
        for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
            const q = path.join(dir, e.name), r = `${rel}/${e.name}`;
            if (e.isDirectory()) { prune(q, r); if (!fs.readdirSync(q).length) fs.rmdirSync(q); }
            else if (!files[r]) { fs.rmSync(q); changed = true; }
        }
    };
    prune(path.join(root, 'data'), 'data');
    return changed;
}

// The commands for a gift action (run as you, at you): the same actions as the Dropper's and Wipeout's
export const ELYTRA_ACTIONS = new Set(['punch', 'punchToggle', 'levelUp', 'levelDown', 'resetTimer', 'saveReset', 'jail', 'levelWheel']);
export function elytraCommands(a, times, { saveGift = 'Glowing Jellyfish' } = {}) {
    const n = (v, lo, hi, def) => Math.max(lo, Math.min(hi, Number.isFinite(+v) && +v > 0 ? Math.round(+v) : def));
    switch (a.type) {
        case 'punch': return [knockCommand('elytra', a, Math.min(n(a.amount, 1, 10, 1) * times, MAX_PUNCHES_PER_GIFT))];
        case 'punchToggle': return ['function elytra:punch_toggle'];
        case 'levelUp': return [`function elytra:up {n:${Math.min(99, n(a.amount, 1, 99, 1) * times)}}`];
        case 'levelDown': return [`function elytra:down {n:${Math.min(999, n(a.amount, 1, 999, 1) * times)}}`];
        case 'resetTimer': { const s = n(a.seconds, 5, 600, 60); return [`function elytra:reset/start {ticks:${s * 20},secs:${s},save:"${String(saveGift).replace(/[^\w ]/g, '').slice(0, 30) || 'a save gift'}"}`]; }
        case 'saveReset': return ['function elytra:save'];
        case 'jail': return [`function elytra:jail {ticks:${Math.min(7200, n(a.seconds, 1, 360, 5) * times * 20)}}`];
        default: return [];
    }
}
