// Santa's Workshop's scenery (xmas.js builds the course; this is everything round it). Looking out
// from the course on a snowy night:
//  - straight down, sixteen blocks below: the village street. A frozen canal right under the course
//    with lamp posts and little bridges, snowy streets with snowmen, presents, benches and market stalls
//    (in the Train Yard: railway tracks with a toy train at the station instead);
//  - both sides: the workshop's buildings, a different style in each part of the workshop (giant
//    presents in the Wrapping Room, candy-striped houses in the Candy Factory, brick barracks, cosy
//    cottages, glass houses, gingerbread houses, red barns, warehouses, Santa's office). Snowy roofs,
//    windows glowing warm yellow, garlands of lights along the eaves, icicle lights, wreaths, chimneys
//    with smoke, decorated Christmas trees in the gaps between them;
//  - strings of coloured lights hung across over the course on candy cane poles;
//  - behind the buildings: snowy hills with pine forests and the odd cottage, then mountains all
//    round (they close off both ends of the valley too), and each part's landmarks (giant candy canes and
//    lollipops, nutcracker statues, teddy bears, giant baubles, gumdrops, reindeer, cranes, a clock tower).
// Everything is designed (from the level's number), nothing scattered at random.

const B = b => `minecraft:${b}`;
export const AREA_W = 176;                      // the world's built out this far either side of the course

// ---------- smooth noise (for the hills and mountains) ----------
const hash = (x, z, s) => { let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, z, sc, s) {
    const fx = x / sc, fz = z / sc, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
    const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
    return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
}
const fbm = (x, z, sc, s) => 0.55 * vnoise(x, z, sc, s) + 0.3 * vnoise(x, z, sc / 2, s + 1) + 0.15 * vnoise(x, z, sc / 4, s + 2);
const ridged = (x, z, sc, s) => { const v = 1 - Math.abs(2 * fbm(x, z, sc, s) - 1); return v * v; };

// ---------- trees ----------
// a Christmas tree (x y z: the bottom of its trunk), h tall; lit: lights and a star on top
export function xmasTree(x, y, z, h, lit, seed = x * 31 + z * 17) {
    const out = [`fill ${x} ${y} ${z} ${x} ${y + h - 2} ${z} ${B('spruce_log')}`];
    let s = seed >>> 0;
    const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
    const top = y + h, R = Math.max(2, Math.round(h / 3.2));
    const LIGHTS = ['ochre_froglight', 'verdant_froglight', 'pearlescent_froglight', 'redstone_lamp[lit=true]', 'sea_lantern', 'shroomlight'];
    for (let yy = y + 2; yy <= top - 1; yy++) {
        const f = (top - yy) / (top - y - 2), rad = Math.max(0, Math.round(R * f + ((yy - y) % 2 ? 0.45 : -0.35)));
        out.push(...crossFill(x, yy, z, rad, 'spruce_leaves[persistent=true]'));
        if ((yy - y) % 2 === 0 || !lit) out.push(...crossFill(x, yy + 1, z, rad, 'snow[layers=1]'));
        if (lit && rad >= 1) for (let k = 0; k <= rad; k++) {
            const a = rnd() * Math.PI * 2, dx = Math.round(Math.cos(a) * rad), dz = Math.round(Math.sin(a) * rad);
            out.push(`setblock ${x + dx} ${yy} ${z + dz} ${B(LIGHTS[Math.floor(rnd() * LIGHTS.length)])}`);
        }
    }
    out.push(`setblock ${x} ${top} ${z} ${B('spruce_leaves[persistent=true]')}`);
    if (lit) out.push(`setblock ${x} ${top + 1} ${z} ${B('glowstone')}`, `setblock ${x} ${top + 2} ${z} ${B('end_rod[facing=up]')}`,
        `setblock ${x + 1} ${top + 1} ${z} ${B('end_rod[facing=east]')}`, `setblock ${x - 1} ${top + 1} ${z} ${B('end_rod[facing=west]')}`,
        `setblock ${x} ${top + 1} ${z + 1} ${B('end_rod[facing=south]')}`, `setblock ${x} ${top + 1} ${z - 1} ${B('end_rod[facing=north]')}`);
    else out.push(`setblock ${x} ${top + 1} ${z} ${B('snow[layers=2]')}`);
    return out;
}
// a round-ish layer: a plus of two fills (rad 0: one block)
export function crossFill(x, y, z, rad, b) {
    if (rad <= 0) return [`setblock ${x} ${y} ${z} ${B(b)}`];
    return [`fill ${x - rad} ${y} ${z - rad + 1} ${x + rad} ${y} ${z + rad - 1} ${B(b)}`, `fill ${x - rad + 1} ${y} ${z - rad} ${x + rad - 1} ${y} ${z + rad} ${B(b)}`];
}

// ---------- each part of the workshop's buildings ----------
// wall, frame (corners and beams), glass, roof: 'gable' (snowy), 'gift' (a wrapped present), 'icing' (gingerbread)
const STYLE = {
    wrap: { roof: 'gift', walls: ['red_wool', 'green_wool', 'blue_wool', 'purple_wool', 'white_wool'], frame: 'yellow_wool', glass: 'yellow_stained_glass' },
    candy: { roof: 'gable', walls: ['white_concrete'], band: 'red_concrete', frame: 'red_concrete', glass: 'yellow_stained_glass', roofTrim: 'pink_concrete' },
    soldier: { roof: 'gable', walls: ['bricks', 'stone_bricks'], frame: 'blue_concrete', glass: 'yellow_stained_glass', roofTrim: 'red_concrete' },
    teddy: { roof: 'gable', walls: ['birch_planks', 'pink_terracotta'], frame: 'stripped_dark_oak_log', glass: 'orange_stained_glass', roofTrim: 'pink_concrete' },
    train: { roof: 'gable', walls: ['bricks'], frame: 'dark_oak_log', glass: 'yellow_stained_glass', roofTrim: 'dark_oak_planks' },
    glass: { roof: 'gable', walls: ['white_concrete', 'light_blue_terracotta'], frame: 'quartz_pillar', glass: 'light_blue_stained_glass', roofTrim: 'cyan_concrete', bigWindows: true },
    ginger: { roof: 'icing', walls: ['orange_terracotta'], frame: 'white_concrete', glass: 'yellow_stained_glass' },
    reindeer: { roof: 'gable', walls: ['red_terracotta'], frame: 'white_concrete', glass: 'yellow_stained_glass', roofTrim: 'spruce_planks', barn: true },
    dock: { roof: 'gable', walls: ['spruce_planks', 'dark_oak_planks'], frame: 'dark_oak_log', glass: 'yellow_stained_glass', roofTrim: 'dark_oak_planks', bigDoors: true },
    office: { roof: 'gable', walls: ['white_concrete', 'red_concrete'], frame: 'gold_block', glass: 'yellow_stained_glass', roofTrim: 'red_concrete' },
};
const BULBS = ['ochre_froglight', 'verdant_froglight', 'redstone_lamp[lit=true]', 'pearlescent_froglight', 'sea_lantern'];

export function sceneryCommands(L, env) {
    const { F, G, ORIGIN_X: X, ORIGIN_Z, LEVELS, rngFor, zone, levels } = env;
    const zA = L.n === 1 ? L.z0 - 110 : L.z0, zB = L.n === LEVELS ? L.z0 + L.length + 110 : L.z0 + L.length - 1;
    const last = levels[levels.length - 1], END = last.z0 + last.length;
    const r = rngFor(L.n * 4241 + 7);
    const st = STYLE[zone.key];
    const c = [];
    // every fill and setblock goes through these: kept inside this level's stretch (that's what's loaded)
    const fill = (x1, y1, z1, x2, y2, z2, b, mode = '') => {
        const za = Math.max(Math.min(z1, z2), zA), zb = Math.min(Math.max(z1, z2), zB);
        if (za > zb) return;
        c.push(`fill ${Math.min(x1, x2)} ${Math.min(y1, y2)} ${za} ${Math.max(x1, x2)} ${Math.max(y1, y2)} ${zb} ${B(b)}${mode ? ' ' + mode : ''}`);
    };
    const set = (x, y, z, b) => { if (z >= zA && z <= zB) c.push(`setblock ${x} ${y} ${z} ${B(b)}`); };
    const raw = lines => { for (const l of lines) { const m = /^(?:fill|setblock) -?\d+ -?\d+ (-?\d+)(?: -?\d+ -?\d+ (-?\d+))?/.exec(l); if (!m || (+m[1] >= zA && +m[1] <= zB && (m[2] === undefined || (+m[2] >= zA && +m[2] <= zB)))) c.push(l); } };
    const inside = (z1, z2, margin = 1) => z1 >= zA + margin && z2 <= zB - margin;
    const tooFar = z => z < ORIGIN_Z - 24 || z > END + 24;          // the ends of the valley (mountains)

    // ---- the ground: the valley floor, hills, mountains ----
    const ground = (x, z) => {
        const ax = Math.abs(x - X - 0.5);
        let h = 0;
        if (ax > 36) { const t = Math.min(1, (ax - 36) / 40); h += t * t * (3 + 15 * fbm(x, z, 46, 3)); }
        if (ax > 82) { const t = Math.min(1, (ax - 82) / 70); h += Math.pow(t, 1.3) * (34 + 60 * ridged(x, z, 70, 9)); }
        // the valley's ends: mountains right across it
        const before = (ORIGIN_Z - 30) - z, after = z - (END + 30);
        const e = Math.max(before, after);
        if (e > 0) h = Math.max(h, Math.min(95, e * 1.1 + 18 * fbm(x, z, 30, 5) + (e > 10 ? 10 * ridged(x, z, 40, 12) : 0)));
        return Math.round(h);
    };
    const vz1 = Math.max(zA, ORIGIN_Z - 30), vz2 = Math.min(zB, END + 30);
    if (vz1 <= vz2) for (let z = vz1; z <= vz2; z += 64) {
        const z2 = Math.min(vz2, z + 63);
        fill(X - 36, G - 5, z, X + 36, G - 2, z2, 'stone');
        fill(X - 36, G - 1, z, X + 36, G - 1, z2, 'snow_block');
    }
    const heights = new Map();
    const column = (x1, x2, z1, z2) => {
        const h = ground(Math.round((x1 + x2) / 2), Math.round((z1 + z2) / 2)), ax = Math.abs((x1 + x2) / 2 - X);
        heights.set(`${x1},${z1}`, h);
        if (h <= 0 && ax <= 36) return;
        if (ax < 84 && h < 30) fill(x1, G - 5, z1, x2, G + h - 1, z2, 'snow_block');
        else {
            // rock under a thick coat of snow (the rock shows only where it's steep)
            const cx = Math.round((x1 + x2) / 2), cz = Math.round((z1 + z2) / 2);
            const steep = Math.max(Math.abs(ground(cx + 3, cz) - h), Math.abs(ground(cx - 3, cz) - h), Math.abs(ground(cx, cz + 3) - h), Math.abs(ground(cx, cz - 3) - h));
            const coat = Math.min(h + 5, steep > 5 ? 2 : 6);
            if (h - coat - 1 >= -5) fill(x1, G - 5, z1, x2, G + h - coat - 1, z2, 'stone');
            fill(x1, G + h - coat, z1, x2, G + h - 1, z2, 'snow_block');
        }
    };
    for (const side of [-1, 1]) {
        // hills: 2-block columns from the valley's edge out; mountains: 3-block columns
        for (let ax = 37; ax < AREA_W; ) {
            const step = ax < 84 ? 2 : 3;
            const xa = side > 0 ? X + ax : X - ax - step + 1, xb = xa + step - 1;
            const g = step;
            for (let z = Math.floor(zA / g) * g; z <= zB; z += g) column(xa, xb, Math.max(z, zA), Math.min(z + g - 1, zB));
            ax += step;
        }
    }
    // the valley's ends (under the course too): columns all the way across
    for (let z = Math.floor(zA / 3) * 3; z <= zB; z += 3) {
        const zc = Math.max(z, zA), zd = Math.min(z + 2, zB);
        if (!tooFar(zc) && !tooFar(zd)) continue;
        for (let x = X - 36; x <= X + 36; x += 3) column(x, x + 2, zc, zd);
    }

    // ---- the forest on the hills (snowy pines), and cottages ----
    for (let gx = -AREA_W + 4; gx < AREA_W - 4; gx += 8) for (let gz = Math.floor(zA / 8) * 8; gz <= zB; gz += 8) {
        const ax = Math.abs(gx);
        if (ax < 38) continue;
        const hr = hash(gx, gz, 77);
        const tx = X + gx + Math.floor(hash(gx, gz, 78) * 5), tz = gz + Math.floor(hash(gx, gz, 79) * 5);
        if (tz - 4 < zA || tz + 4 > zB) continue;
        const h = ground(tx, tz);
        if (h > 42) continue;
        if (hr < 0.035 && ax > 48 && ax < 76 && h < 16 && !tooFar(tz)) { cottage(tx, G + h, tz, gx > 0 ? -1 : 1, hash(gx, gz, 80)); continue; }
        if (hr > (ax < 90 ? 0.62 : 0.5)) continue;
        raw(xmasTree(tx, G + h, tz, 6 + Math.floor(hash(gx, gz, 81) * 7), hash(gx, gz, 82) < 0.08, gx * 13 + gz));
    }

    // ---- the valley floor: the canal (or the railway) right under the course, streets, lamps ----
    if (vz1 <= vz2) {
        const zs = Math.max(vz1, ORIGIN_Z - 24), ze = Math.min(vz2, END + 24);
        if (zone.key === 'train') {
            fill(X - 6, G - 1, zs, X + 6, G - 1, ze, 'gravel');
            for (const tx of [X - 3, X + 3]) { fill(tx - 1, G - 1, zs, tx + 1, G - 1, ze, 'spruce_planks'); fill(tx, G, zs, tx, G, ze, 'rail[shape=north_south]'); }
        } else {
            fill(X - 4, G - 2, zs, X + 4, G - 2, ze, 'packed_ice');
            fill(X - 4, G - 1, zs, X + 4, G - 1, ze, 'air');
            fill(X, G - 2, zs, X, G - 2, ze, 'blue_ice');
            for (const s of [-1, 1]) { fill(X + s * 5, G - 1, zs, X + s * 5, G - 1, ze, 'stone_bricks'); fill(X + s * 5, G, zs, X + s * 5, G, ze, 'snow[layers=1]'); }
        }
        // the streets: a stone path each side
        for (const s of [-1, 1]) fill(X + s * 9, G - 1, zs, X + s * 10, G - 1, ze, 'stone_bricks');
        // lamp posts along the canal (and light along the streets)
        for (let z = Math.ceil(zs / 10) * 10; z <= ze; z += 10) for (const s of [-1, 1]) {
            const lx = X + s * 7;
            fill(lx, G, z, lx, G + 2, z, 'spruce_fence'); set(lx, G + 3, z, 'lantern');
            set(X + s * 12, G + 2, z + 5, 'light[level=13]');
        }
        // little bridges over the canal
        if (zone.key !== 'train') for (let z = Math.ceil(zs / 46) * 46 + 20; z + 2 <= ze; z += 46) {
            fill(X - 5, G, z, X + 5, G, z + 2, 'spruce_planks'); fill(X - 3, G + 1, z, X + 3, G + 1, z + 2, 'spruce_planks');
            fill(X - 3, G, z, X + 3, G, z + 2, 'air'); fill(X - 4, G, z, X - 4, G, z + 2, 'spruce_planks'); fill(X + 4, G, z, X + 4, G, z + 2, 'spruce_planks');
            for (const zz of [z, z + 2]) { fill(X - 3, G + 2, zz, X + 3, G + 2, zz, 'spruce_fence'); set(X - 3, G + 3, zz, 'lantern'); set(X + 3, G + 3, zz, 'lantern'); }
            fill(X - 3, G + 2, z + 1, X + 3, G + 2, z + 1, 'snow[layers=1]');
        }
        // the street's things: snowmen, presents, benches, stalls (one every so often, either side)
        const things = ['snowman', 'presents', 'bench', 'stall', 'tree', 'sled', 'presents', 'snowman'];
        for (let z = Math.ceil(zs / 9) * 9 + 4; z + 3 <= ze; z += 9) for (const s of [-1, 1]) {
            const k = Math.floor(hash(z, s, 31) * things.length);
            if (hash(z, s, 32) < 0.35) continue;
            streetThing(things[k], X + s * 13, G, z, s, hash(z, s, 33));
        }
        if (zone.key === 'train') trainAtStation(X - 3, G, zs, ze);
    }

    // ---- the workshop's buildings, both sides ----
    if (vz1 <= vz2) for (const s of [-1, 1]) {
        let z = zA + 2 + r.int(0, 3);
        while (true) {
            const len = r.int(12, 22), D = r.int(12, 17), z2 = z + len - 1;
            if (z2 > zB - 2) break;
            if (!tooFar(z) && !tooFar(z2)) {
                const eave = F - G - r.int(2, 5);              // (the roofs come up to about the course: you look out over them)
                building(s, z, len, D, eave, r);
                // the gap after it: a Christmas tree, a lamp, a snowman
                const gap = r.int(4, 7);
                if (z2 + gap < zB - 2) {
                    const gz = z2 + Math.ceil(gap / 2), gx = X + s * (17 + r.int(0, 6));
                    if (gap >= 5) raw(xmasTree(gx, G, gz, r.int(9, 14), true, gx * 7 + gz));
                    else { fill(gx, G, gz, gx, G + 3, gz, 'dark_oak_fence'); set(gx, G + 4, gz, 'lantern'); }
                }
                z = z2 + 1 + gap;
            } else z = z2 + 6;
        }
    }

    // ---- strings of lights across over the course, on candy cane poles ----
    const clear = zz => !(L.tall || []).some(([a, b]) => zz >= a - 2 && zz <= b + 2) && zz > L.z0 + 6;
    for (let zz = L.z0 + 9; zz <= L.z0 + L.length - 4; zz += 13) {
        if (!clear(zz) || !inside(zz, zz)) continue;
        for (const s of [-1, 1]) { for (let y = G; y <= F + 11; y++) set(X + s * 15, y, zz, (y % 2) ? 'red_concrete' : 'white_concrete'); set(X + s * 15, F + 12, zz, 'gold_block'); }
        for (let dx = -14; dx <= 14; dx++) {
            const y = Math.round(F + 11 - 3.2 * (1 - (dx / 15) ** 2));
            set(X + dx, y, zz, dx % 2 ? 'iron_chain[axis=x]' : BULBS[((dx + 14) / 2 + L.n) % BULBS.length]);
        }
    }
    // the first level of each part: a great arch over the course with the part's name on it
    if ((L.n - 1) % 10 === 0 && L.n < LEVELS && inside(L.z0 + 2, L.z0 + 5)) zoneArch(L.z0 + 3);

    // ---- this part's landmarks, out on the hills and along the streets ----
    landmarks();

    return c;

    // ======== the pieces ========
    function building(s, za, len, D, eave, rr) {
        const xi = X + s * 16, xo = X + s * (16 + D - 1), xa = Math.min(xi, xo), xb = Math.max(xi, xo), z2 = za + len - 1;
        const wall = rr.pick(st.walls), y0 = G, yt = G + eave;
        // the walls (hollow inside, so the windows show the light inside)
        fill(xa, y0, za, xb, yt - 1, z2, wall, 'hollow');
        if (st.band) for (let y = y0 + 2; y < yt; y += 3) fill(xa, y, za, xb, y, z2, st.band, 'outline');
        // the corners and the beams between the floors (on the course's side and the ends)
        for (const [px, pz] of [[xa, za], [xa, z2], [xb, za], [xb, z2]]) fill(px, y0, pz, px, yt - 1, pz, st.frame);
        for (let y = y0 + 5; y < yt - 1; y += 5) { fill(xi, y, za, xi, y, z2, st.frame); fill(xa, y, za, xb, y, za, st.frame); fill(xa, y, z2, xb, y, z2, st.frame); }
        // windows: glowing (a light inside behind each), on the course's side and the far side
        const ww = st.bigWindows ? 3 : 2;
        for (let y = y0 + 1; y + 1 < yt - 1; y += 5) for (let wz = za + 2; wz + ww - 1 <= z2 - 2; wz += ww + 2) {
            if (y === y0 + 1 && Math.abs(wz - (za + len / 2)) < 3) continue;          // (the door's there)
            for (const fx of [xi, xo]) {
                fill(fx, y + 1, wz, fx, y + 2, wz + ww - 1, st.glass);
                fill(fx - (fx === xi ? -s : s), y + 1, wz, fx - (fx === xi ? -s : s), y + 2, wz + ww - 1, rr.chance(0.5) ? 'glowstone' : 'shroomlight');
                fill(fx + (fx === xi ? -s : s), y, wz, fx + (fx === xi ? -s : s), y, wz + ww - 1, 'snow[layers=2]');
            }
        }
        // the door (in the middle of the course's side), with a wreath over it and a lantern each side
        const dz = za + Math.floor(len / 2) - 1, out = xi - s;
        if (st.bigDoors || st.barn) {
            fill(xi, y0, dz - 1, xi, y0 + 3, dz + 2, st.barn ? 'white_concrete' : 'spruce_planks');
            fill(xi, y0, dz, xi, y0 + 2, dz + 1, st.barn ? 'red_terracotta' : 'dark_oak_planks');
        } else {
            fill(xi, y0, dz, xi, y0 + 2, dz + 1, 'air');
            const facing = s > 0 ? 'west' : 'east';
            set(xi, y0, dz, `spruce_door[half=lower,facing=${facing},hinge=left]`); set(xi, y0 + 1, dz, `spruce_door[half=upper,facing=${facing},hinge=left]`);
            set(xi, y0, dz + 1, `spruce_door[half=lower,facing=${facing},hinge=right]`); set(xi, y0 + 1, dz + 1, `spruce_door[half=upper,facing=${facing},hinge=right]`);
            fill(xi, y0 + 2, dz, xi, y0 + 2, dz + 1, st.frame);
        }
        for (const lz of [dz - 1, dz + 2]) { set(out, y0, lz, 'spruce_fence'); set(out, y0 + 1, lz, 'lantern'); }
        // the wreath: a ring of pine with a red bow
        const wy = y0 + 4;
        fill(out, wy, dz, out, wy + 2, dz + 1, 'spruce_leaves[persistent=true]'); fill(out, wy + 1, dz, out, wy + 1, dz + 1, 'air');
        set(out, wy, dz, 'red_wool'); set(out, wy + 2, dz + 1, 'ochre_froglight');
        // the roof
        if (st.roof === 'gift') giftTop(xa, xb, za, z2, yt, rr);
        else gable(xa, xb, za, z2, yt, wall, rr);
        // a garland of lights under the eaves on the course's side, icicle lights hanging from it
        fill(out, yt - 1, za - 1, out, yt - 1, z2 + 1, 'spruce_leaves[persistent=true]');
        for (let k = za - 1; k <= z2 + 1; k += 2) set(out, yt - 1, k, BULBS[(k + L.n) % BULBS.length]);
        for (let k = za; k <= z2; k += 3) set(out, yt - 2, k, 'end_rod[facing=down]');
        // light on the street in front
        set(X + s * 14, y0 + 2, dz, 'light[level=14]');
    }
    // a snowy gable roof, the ridge along the course; a chimney with smoke on the far side
    function gable(xa, xb, za, z2, yt, wall, rr) {
        const W = xb - xa + 3, kmax = Math.floor((W - 1) / 2), icing = st.roof === 'icing';
        for (let k = 0; k <= kmax; k++) {
            const p1 = xa - 1 + k, p2 = xb + 1 - k, y = yt + k;
            const rb = icing ? 'white_concrete' : 'snow_block';
            fill(p1, y, za - 1, p1, y, z2 + 1, rb); fill(p2, y, za - 1, p2, y, z2 + 1, rb);
            if (st.roofTrim) { set(p1, y, za - 1, st.roofTrim); set(p2, y, za - 1, st.roofTrim); set(p1, y, z2 + 1, st.roofTrim); set(p2, y, z2 + 1, st.roofTrim); }
            if (p2 - p1 > 1) { fill(p1 + 1, y, za, p2 - 1, y, za, wall); fill(p1 + 1, y, z2, p2 - 1, y, z2, wall); }
            // sweets stuck in the icing: a few in a row, every other row
            if (icing && k % 2 === 1) for (let zz = za + 1 + (k % 4 === 1 ? 0 : 2); zz <= z2 - 1; zz += 4) { const cc = ['red_concrete', 'lime_concrete', 'yellow_concrete', 'pink_concrete'][((zz - za) / 4 + k) & 3]; set(p1, y, zz, cc); set(p2, y, zz, cc); }
        }
        // a round window in each gable end, lit
        const mx = Math.round((xa + xb) / 2), gy = yt + Math.max(1, Math.floor(kmax / 2));
        if (kmax >= 3) for (const gz of [za, z2]) { set(mx, gy, gz, st.glass); set(mx, gy, gz + (gz === za ? 1 : -1), 'glowstone'); }
        if (icing) for (let zz = za - 1; zz <= z2 + 1; zz += 3) set(mx, yt + kmax + 1, zz, ['red_wool', 'lime_wool', 'yellow_wool', 'pink_wool'][zz % 4 < 0 ? 0 : zz % 4]);
        // the chimney (bricks, a fire inside so it smokes)
        if (rr.chance(0.75)) {
            const far = xi(xa, xb), cz = za + 2 + rr.int(0, Math.max(0, z2 - za - 6)), top = yt + kmax + 3;
            fill(far - 1, yt, cz, far + 1, top, cz + 2, 'bricks');
            set(far, top, cz + 1, 'air'); set(far, top - 1, cz + 1, 'campfire[lit=true]');
            fill(far - 1, top + 1, cz, far + 1, top + 1, cz + 2, 'snow[layers=1]'); set(far, top + 1, cz + 1, 'air');
        }
    }
    // (the far side of a building, for its chimney)
    function xi(xa, xb) { return Math.abs(xa - X) > Math.abs(xb - X) ? xa + 2 : xb - 2; }
    // a wrapped present's top: a gold ribbon round it both ways, a big bow on top, snow
    function giftTop(xa, xb, za, z2, yt, rr) {
        const mz = Math.floor((za + z2) / 2), mx = Math.floor((xa + xb) / 2);
        fill(xa, G, mz, xb, yt, mz + 1, 'yellow_wool', 'outline');
        fill(xa, yt, za, xb, yt, z2, rr.pick(st.walls)); fill(xa, yt, mz, xb, yt, mz + 1, 'yellow_wool'); fill(mx, yt, za, mx + 1, yt, z2, 'yellow_wool');
        fill(xa, yt - 6, za, xb, yt - 6, z2, 'yellow_wool', 'outline');
        fill(xa + 1, yt + 1, za + 1, xb - 1, yt + 1, z2 - 1, 'snow[layers=1]');
        // the bow: a knot and two loops
        fill(mx, yt + 1, mz, mx + 1, yt + 2, mz + 1, 'red_wool');
        for (const dz of [-1, 1]) {
            const z0 = dz < 0 ? mz - 1 : mz + 2;
            fill(mx, yt + 1, z0, mx + 1, yt + 4, z0 + dz * 3, 'red_wool', 'hollow');
        }
        set(mx, yt + 3, mz, 'ochre_froglight');
    }
    function cottage(x, y, z, face, h) {
        const w = 7, d = 6, wall = h < 0.5 ? 'spruce_planks' : 'stripped_spruce_wood';
        fill(x - 3, y - 2, z - 3, x + 3, y - 1, z + 2, 'snow_block');
        fill(x - 3, y, z - 3, x + 3, y + 3, z + 2, wall, 'hollow');
        for (const [px, pz] of [[x - 3, z - 3], [x + 3, z - 3], [x - 3, z + 2], [x + 3, z + 2]]) fill(px, y, pz, px, y + 3, pz, 'spruce_log');
        for (let k = 0; k <= 4; k++) { fill(x - 4 + k, y + 4 + k, z - 4, x - 4 + k, y + 4 + k, z + 3, 'snow_block'); fill(x + 4 - k, y + 4 + k, z - 4, x + 4 - k, y + 4 + k, z + 3, 'snow_block'); if (k < 4) { fill(x - 3 + k, y + 4 + k, z - 3, x + 3 - k, y + 4 + k, z - 3, wall); fill(x - 3 + k, y + 4 + k, z + 2, x + 3 - k, y + 4 + k, z + 2, wall); } }
        const fx = x + face * 3;
        fill(fx, y + 1, z - 2, fx, y + 2, z - 1, 'yellow_stained_glass'); fill(fx, y + 1, z + 1, fx, y + 2, z + 1, 'yellow_stained_glass');
        fill(fx - face, y + 1, z - 2, fx - face, y + 2, z + 1, 'glowstone');
        set(fx, y, z, 'air'); set(fx, y + 1, z, 'air');
        fill(x + 1, y + 5, z, x + 2, y + 9, z + 1, 'bricks'); set(x + 1, y + 9, z, 'campfire[lit=true]');
        set(fx + face, y, z - 1, 'lantern');
        void w; void d;
    }
    function streetThing(kind, x, y, z, s, h) {
        if (kind === 'snowman') { fill(x, y, z, x, y + 1, z, 'snow_block'); set(x, y + 2, z, `carved_pumpkin[facing=${s > 0 ? 'west' : 'east'}]`); set(x - s, y + 1, z, 'red_wool'); }
        else if (kind === 'presents') { const cols = ['red_wool', 'lime_wool', 'blue_wool', 'white_wool', 'purple_wool']; set(x, y, z, cols[Math.floor(h * 5)]); set(x, y, z + 1, cols[(Math.floor(h * 5) + 2) % 5]); set(x + s, y, z, cols[(Math.floor(h * 5) + 3) % 5]); set(x, y + 1, z, 'yellow_wool'); }
        else if (kind === 'bench') { fill(x, y, z, x, y, z + 2, `spruce_stairs[facing=${s > 0 ? 'east' : 'west'}]`); set(x, y, z + 3, 'lantern'); }
        else if (kind === 'stall') {
            fill(x - 1, y, z, x + 1, y, z + 2, 'spruce_planks'); fill(x - 1, y + 1, z, x - 1, y + 2, z, 'spruce_fence'); fill(x - 1, y + 1, z + 2, x - 1, y + 2, z + 2, 'spruce_fence');
            fill(x + 1, y + 1, z, x + 1, y + 2, z, 'spruce_fence'); fill(x + 1, y + 1, z + 2, x + 1, y + 2, z + 2, 'spruce_fence');
            for (let k = 0; k < 3; k++) fill(x - 1, y + 3, z + k, x + 1, y + 3, z + k, k % 2 ? 'white_wool' : 'red_wool');
            set(x, y + 1, z + 1, 'lantern'); set(x - 1, y + 1, z + 1, 'red_wool'); set(x + 1, y + 1, z + 1, 'lime_wool');
        }
        else if (kind === 'tree') raw(xmasTree(x, y, z, 6 + Math.floor(h * 3), true, x + z * 7));
        else if (kind === 'sled') { fill(x, y, z, x, y, z + 2, 'red_concrete'); set(x, y + 1, z + 2, 'red_concrete'); set(x, y + 1, z, 'blue_wool'); }
    }
    // the Train Yard's toy train, waiting at the station (blocks, its windows lit)
    function trainAtStation(tx, y, zs, ze) {
        const tz = Math.max(zs + 4, Math.min(ze - 30, zs + 10));
        if (tz + 26 > ze) return;
        // the engine
        fill(tx - 1, y, tz, tx + 1, y, tz + 24, 'black_concrete');
        fill(tx - 1, y + 1, tz + 17, tx + 1, y + 2, tz + 23, 'red_concrete'); fill(tx - 1, y + 1, tz + 19, tx + 1, y + 2, tz + 19, 'gold_block');
        fill(tx - 1, y + 1, tz + 13, tx + 1, y + 4, tz + 16, 'green_concrete'); fill(tx - 1, y + 3, tz + 14, tx + 1, y + 3, tz + 15, 'yellow_stained_glass');
        set(tx, y + 3, tz + 14, 'glowstone'); fill(tx - 1, y + 5, tz + 13, tx + 1, y + 5, tz + 16, 'red_concrete');
        fill(tx, y + 3, tz + 22, tx, y + 4, tz + 22, 'black_concrete'); set(tx, y + 5, tz + 22, 'campfire[lit=true]'); set(tx, y + 2, tz + 24, 'ochre_froglight');
        // the carriages
        for (const cz of [tz, tz + 7]) {
            fill(tx - 1, y + 1, cz, tx + 1, y + 3, cz + 5, 'blue_concrete'); fill(tx - 1, y + 2, cz + 1, tx + 1, y + 2, cz + 4, 'yellow_stained_glass');
            fill(tx, y + 2, cz + 1, tx, y + 2, cz + 4, 'glowstone'); fill(tx - 1, y + 4, cz, tx + 1, y + 4, cz + 5, 'snow_block');
        }
        // the platform with its lamps
        fill(tx - 4, y - 1, tz - 2, tx - 2, y, tz + 26, 'stone_bricks');
        for (let k = tz; k <= tz + 24; k += 6) { fill(tx - 4, y + 1, k, tx - 4, y + 3, k, 'dark_oak_fence'); set(tx - 4, y + 4, k, 'lantern'); }
    }
    function zoneArch(z) {
        for (const s of [-1, 1]) {
            const px = X + s * 15;
            fill(px - 1, G, z - 1, px + 1, F + 14, z + 1, zone.key === 'ginger' ? 'orange_terracotta' : 'stone_bricks');
            for (let y = G + 2; y <= F + 14; y += 4) fill(px - 1, y, z - 1, px + 1, y, z + 1, 'spruce_leaves[persistent=true]');
            fill(px - 1, F + 15, z - 1, px + 1, F + 16, z + 1, 'snow_block'); set(px, F + 17, z, 'gold_block');
        }
        fill(X - 14, F + 12, z - 1, X + 14, F + 14, z + 1, 'dark_oak_planks');
        fill(X - 14, F + 15, z - 1, X + 14, F + 15, z + 1, 'snow_block');
        fill(X - 14, F + 11, z - 1, X + 14, F + 11, z - 1, 'spruce_leaves[persistent=true]');
        for (let dx = -14; dx <= 14; dx += 2) set(X + dx, F + 11, z - 1, BULBS[(dx + 14) / 2 % BULBS.length]);
        c.push(`kill @e[type=minecraft:text_display,tag=xm_zsign,x=${X},y=${F + 13},z=${z},distance=..4]`,
            `summon minecraft:text_display ${X + 0.5} ${F + 12.4} ${z - 1.05} {Tags:["xm_sign","xm_zsign"],Rotation:[180f,0f],scale:[3.4f,3.4f,3.4f],background:0,shadow:1b,brightness:{sky:15,block:15},text:{text:${JSON.stringify(zone.name.toUpperCase())},color:"gold",bold:true}}`);
    }
    function landmarks() {
        const spots = [];
        for (let z = Math.ceil(zA / 24) * 24 + 8; z + 8 <= zB; z += 24) for (const s of [-1, 1]) {
            if (tooFar(z)) continue;
            const ax = 42 + Math.floor(hash(z, s, 41) * 20), x = X + s * ax;
            spots.push([x, G + ground(x, z), z, s, hash(z, s, 42)]);
        }
        for (const [x, y, z, s, h] of spots) {
            switch (zone.key) {
                case 'candy': h < 0.5 ? giantCane(x, y, z, 14 + Math.floor(h * 10), s) : lollipop(x, y, z, 10 + Math.floor(h * 8), ['red', 'lime', 'pink', 'purple', 'orange'][Math.floor(h * 10) % 5]); break;
                case 'soldier': nutcracker(x, y, z, s); break;
                case 'teddy': teddyStatue(x, y, z, s, h); break;
                case 'glass': bigBauble(x, y, z, ['red', 'blue', 'purple', 'lime', 'cyan', 'yellow'][Math.floor(h * 6)]); break;
                case 'ginger': gumdrop(x, y, z, ['red', 'lime', 'yellow', 'pink', 'purple', 'orange'][Math.floor(h * 6)], 3 + Math.floor(h * 3)); break;
                case 'reindeer': reindeer(x, y, z, s, h < 0.3); break;
                case 'dock': h < 0.5 ? crane(x, y, z, s) : sacks(x, y, z); break;
                case 'office': if (h < 0.35) clockTower(x, y, z); else raw(xmasTree(x, y, z, 14 + Math.floor(h * 6), true, x + z)); break;
                case 'wrap': bigPresent(x, y, z, h); break;
                case 'train': waterTower(x, y, z); break;
            }
        }
        // the street in the Toy Soldier Hall: nutcrackers standing guard along it
        if (zone.key === 'soldier') for (let z = Math.ceil(zA / 20) * 20 + 10; z + 3 <= zB; z += 20) if (!tooFar(z)) for (const s of [-1, 1]) nutcracker(X + s * 11, G, z, -s, true);
    }
    function giantCane(x, y, z, h, s) {
        for (let k = 0; k < h; k++) fill(x, y + k, z, x + 1, y + k, z + 1, (Math.floor(k / 2)) % 2 ? 'red_concrete' : 'white_concrete');
        for (let k = 1; k <= 4; k++) { const dx = s * k; fill(x + dx, y + h + (k < 4 ? 1 : 0), z, x + dx + 1, y + h + (k < 4 ? 1 : 0), z + 1, k % 2 ? 'red_concrete' : 'white_concrete'); }
        fill(x + s * 4, y + h - 3, z, x + s * 4 + 1, y + h - 1, z + 1, 'white_concrete'); set(x + s * 4, y + h - 2, z, 'red_concrete');
    }
    function lollipop(x, y, z, h, col) {
        fill(x, y, z, x, y + h, z, 'white_concrete');
        for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) { const rr = Math.hypot(dx, dy); if (rr > 3.4) continue; set(x + dx, y + h + dy + 3, z, rr < 1.2 || (Math.floor(Math.atan2(dy, dx) * 3 / Math.PI + rr) % 2) ? `${col}_concrete` : 'white_concrete'); }
    }
    function nutcracker(x, y, z, s, small = false) {
        const k = small ? 1 : 2;
        fill(x, y, z, x + k - 1, y + k - 1, z + k - 1, 'black_concrete');                            // boots
        fill(x, y + k, z, x + k - 1, y + 3 * k - 1, z + k - 1, 'blue_concrete');                      // trousers
        fill(x, y + 3 * k, z, x + k - 1, y + 5 * k - 1, z + k - 1, 'red_concrete');                   // coat
        fill(x, y + 4 * k - 1, z, x + k - 1, y + 4 * k - 1, z + k - 1, 'white_concrete');             // belt
        fill(x, y + 5 * k, z, x + k - 1, y + 6 * k - 1, z + k - 1, 'white_terracotta');               // face
        fill(x, y + 6 * k, z, x + k - 1, y + 7 * k + (small ? 0 : 1), z + k - 1, 'black_wool');       // hat
        set(x + (k - 1), y + 7 * k + (small ? 1 : 2), z, 'gold_block');
        if (!small) { set(x + (s > 0 ? 2 : -1), y + 7, z, 'gold_block'); fill(x + (s > 0 ? 2 : -1), y + 6, z + 1, x + (s > 0 ? 2 : -1), y + 9, z + 1, 'white_concrete'); }
    }
    function teddyStatue(x, y, z, s, h) {
        const fur = h < 0.5 ? 'brown_wool' : 'orange_wool';
        fill(x - 1, y, z - 1, x + 1, y + 3, z + 1, fur); set(x + s * 2, y + 1, z, fur); set(x - s * 2, y + 1, z, fur);
        fill(x - 2, y + 4, z - 2, x + 2, y + 6, z + 2, fur); fill(x - 2, y + 7, z - 2, x - 2, y + 7, z - 1, fur); fill(x + 2, y + 7, z - 2, x + 2, y + 7, z - 1, fur);
        const fx = x - s * 3;
        set(fx, y + 5, z - 1, 'black_wool'); set(fx, y + 5, z + 1, 'black_wool'); set(fx, y + 4, z, 'white_wool'); set(fx - s, y + 4, z, 'black_wool');
        fill(x - 1, y + 3, z - 2, x + 1, y + 3, z - 2, 'red_wool');
        fill(x - 2, y - 1, z - 2, x + 2, y - 1, z + 2, 'snow_block');
    }
    function bigBauble(x, y, z, col) {
        const cy = y + 9;
        for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++) { if (dx * dx + dy * dy + dz * dz > 11) continue; set(x + dx, cy + dy, z + dz, dy === 0 ? 'gold_block' : `${col}_stained_glass`); }
        fill(x, cy - 2, z, x, cy + 2, z, 'sea_lantern');
        fill(x - 1, cy + 4, z - 1, x + 1, cy + 4, z + 1, 'gold_block'); fill(x, cy + 5, z, x, cy + 8, z, 'iron_chain');
        fill(x - 5, y, z, x - 5, cy + 9, z, 'spruce_log'); fill(x + 5, y, z, x + 5, cy + 9, z, 'spruce_log'); fill(x - 5, cy + 9, z, x + 5, cy + 9, z, 'spruce_log');
    }
    function gumdrop(x, y, z, col, rad) {
        for (let k = 0; k <= rad; k++) raw(crossFill(x, y + k, z, rad - k, `${col}_wool`));
        set(x, y + rad + 1, z, 'snow[layers=2]');
    }
    function reindeer(x, y, z, s, rudolph) {
        fill(x - 1, y, z, x - 1, y + 1, z, 'brown_terracotta'); fill(x + 1, y, z, x + 1, y + 1, z, 'brown_terracotta'); fill(x - 1, y, z + 3, x - 1, y + 1, z + 3, 'brown_terracotta'); fill(x + 1, y, z + 3, x + 1, y + 1, z + 3, 'brown_terracotta');
        fill(x - 1, y + 2, z, x + 1, y + 3, z + 3, 'brown_terracotta'); fill(x, y + 4, z - 1, x, y + 5, z - 1, 'brown_terracotta'); set(x, y + 4, z - 2, 'brown_terracotta');
        set(x, y + 4, z - 3, rudolph ? 'redstone_lamp[lit=true]' : 'black_concrete');
        for (const dx of [-1, 1]) { fill(x + dx, y + 6, z - 1, x + dx, y + 7, z - 1, 'stripped_oak_log'); set(x + 2 * dx, y + 7, z - 1, 'stripped_oak_log'); set(x + dx, y + 8, z, 'stripped_oak_log'); }
        set(x, y + 3, z + 4, 'white_wool');
        fill(x - 2, y - 1, z - 3, x + 2, y - 1, z + 4, 'snow_block');
        set(x + s * 3, y, z + 1, 'hay_block'); set(x + s * 3, y + 1, z + 1, 'snow[layers=2]');
    }
    function crane(x, y, z, s) {
        fill(x, y, z, x + 1, y + 22, z + 1, 'yellow_concrete');
        for (let k = 3; k < 22; k += 4) fill(x, y + k, z, x + 1, y + k, z + 1, 'black_concrete');
        fill(x - s * 12, y + 23, z, x + s * 4, y + 23, z + 1, 'yellow_concrete');
        fill(x - s * 12, y + 13, z, x - s * 12, y + 22, z, 'iron_chain');
        fill(x - s * 13, y + 10, z - 1, x - s * 11, y + 12, z + 1, 'red_wool'); fill(x - s * 12, y + 10, z - 1, x - s * 12, y + 12, z + 1, 'yellow_wool');
        set(x, y + 24, z, 'redstone_lamp[lit=true]');
    }
    function sacks(x, y, z) {
        fill(x - 2, y, z - 1, x + 2, y + 1, z + 1, 'brown_wool'); fill(x - 1, y + 2, z, x + 1, y + 2, z, 'brown_wool'); set(x, y + 3, z, 'red_wool');
        set(x - 2, y + 2, z, 'lime_wool'); set(x + 2, y + 2, z - 1, 'blue_wool');
    }
    function clockTower(x, y, z) {
        fill(x - 3, y, z - 3, x + 3, y + 26, z + 3, 'red_concrete', 'hollow');
        for (const [px, pz] of [[x - 3, z - 3], [x + 3, z - 3], [x - 3, z + 3], [x + 3, z + 3]]) fill(px, y, pz, px, y + 26, pz, 'white_concrete');
        for (const fx of [x - 3, x + 3]) { fill(fx, y + 19, z - 2, fx, y + 23, z + 2, 'white_concrete'); fill(fx, y + 21, z, fx, y + 23, z, 'black_concrete'); fill(fx, y + 21, z, fx, y + 21, z + 2, 'black_concrete'); }
        for (let k = 0; k <= 4; k++) fill(x - 4 + k, y + 27 + k, z - 4 + k, x + 4 - k, y + 27 + k, z + 4 - k, k === 4 ? 'gold_block' : 'snow_block');
        fill(x - 2, y + 4, z - 3, x + 2, y + 16, z - 3, 'yellow_stained_glass');
        fill(x - 2, y + 4, z - 2, x + 2, y + 16, z - 2, 'glowstone');
    }
    function bigPresent(x, y, z, h) {
        const s = 3 + Math.floor(h * 3), col = ['red_wool', 'green_wool', 'blue_wool', 'purple_wool', 'white_wool'][Math.floor(h * 5)];
        fill(x - s, y, z - s, x + s, y + 2 * s, z + s, col);
        fill(x, y, z - s, x, y + 2 * s, z + s, 'yellow_wool'); fill(x - s, y, z, x + s, y + 2 * s, z, 'yellow_wool');
        fill(x - 1, y + 2 * s + 1, z - 1, x + 1, y + 2 * s + 3, z + 1, 'yellow_wool', 'hollow'); set(x, y + 2 * s + 1, z, 'ochre_froglight');
        fill(x - s, y + 2 * s + 1, z - s, x + s, y + 2 * s + 1, z + s, 'snow[layers=1]', 'replace air');
    }
    function waterTower(x, y, z) {
        for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) fill(x + dx, y, z + dz, x + dx, y + 9, z + dz, 'dark_oak_fence');
        fill(x - 3, y + 10, z - 3, x + 3, y + 15, z + 3, 'spruce_planks', 'hollow'); fill(x - 3, y + 12, z - 3, x + 3, y + 12, z + 3, 'iron_block', 'outline');
        for (let k = 0; k <= 3; k++) fill(x - 3 + k, y + 16 + k, z - 3 + k, x + 3 - k, y + 16 + k, z + 3 - k, 'snow_block');
    }
}
