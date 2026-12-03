// Santa's Workshop: a 100-level Christmas obstacle course (Wipeout and Parkour Paradise in one) that
// Unbound builds in its own world.
//
// The course runs through Santa's Workshop on a snowy night, high over a Christmas village (the
// workshop's buildings below, snowy hills and forests behind them, mountains all round, northern lights
// in the sky and snow falling). It's one continuous course, no teleports: each level ends on a wrapped
// present pad and the next starts right after it. Every ten levels is a different part of the workshop
// (the Wrapping Room, the Candy Factory, the Toy Soldier Hall, the Teddy Bear Plant, the Train Yard, the
// Ornament Glassworks, the Gingerbread Bakery, the Reindeer Stables, the Sleigh Loading Dock and
// Santa's Office), each with its own look and its own favourites. A level goes along the course past
// Wipeout toys (a swinging Yule log, candy cane sweepers, present punchers, toy trains, mallets,
// snowball cannons, gingerbread men...), then turns at a corner and goes across with parkour to the
// next corner (hops over chimneys, presents and candy poles, Christmas lights that go out, a sleigh
// ferry), so the course zig-zags; some go on with sleighs sliding across the course to ride and hop
// between. There are no railings anywhere: punches (harder than Wipeout's), arrows and the obstacles
// knock you off. Fall off and you're back at the start of the level. Level 100 is the Great Tree: climb
// it to Santa's sleigh.
//
// The game runs from a data pack in the world (the same way as Wipeout's: wipeout.js), with the same
// gifts, and the level slots are a real slot machine in the world (slots.js). The scenery is made in
// xmas-scenery.js.

import fs from 'node:fs';
import path from 'node:path';
import { SAVES_DIR } from './singleplayer.js';
import { knockFiles, knockCommand, MAX_PUNCHES_PER_GIFT } from './knock.js';
import { slotFiles } from './slots.js';
import { sceneryCommands, AREA_W } from './xmas-scenery.js';

export const XMAS_WORLD = 'Unbound Santas Workshop 1';
export const XMAS_MC = '26.2';
export const XMAS_BUILD = 3;                     // bump when the levels change, to rebuild them
export const LEVELS = 100;

// Settings for making the world the first time: nothing but what Unbound builds, in a snowy biome
export const XMAS_PROPS = [
    'level-type=minecraft\\:flat',
    'generator-settings={"layers":[{"block":"minecraft:air","height":1}],"biome":"minecraft:snowy_plains"}',
    'generate-structures=false', 'difficulty=peaceful', 'gamemode=adventure', 'allow-flight=true',
];

// ---------- where things are ----------
export const F = 150;                     // your feet on the course (the floor is at F-1)
export const G = F - 26;                  // the village's ground (feet), far below
export const ORIGIN_X = 1000, ORIGIN_Z = 1000;
const JAIL = [700, F, 700], WIN = [700, F, 800];
const B = b => `minecraft:${b}`;
const J = o => JSON.stringify(o);

// ---------- a seeded random ----------
export function rngFor(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), pick: list => list[Math.floor(next() * list.length)], chance: p => next() < p };
}

// ---------- the ten parts of the workshop ----------
// floor: the course's blocks (base, stripe, edge) and what's under it (trim); fav: its favourite obstacles
export const ZONES = [
    { key: 'wrap', name: 'The Wrapping Room', floor: ['white_concrete', 'red_concrete', 'yellow_concrete', 'dark_oak_planks'], fav: ['presents', 'gifthop', 'giftdoors', 'ribbon', 'ferry'] },
    { key: 'candy', name: 'The Candy Factory', floor: ['white_concrete', 'red_concrete', 'pink_concrete', 'red_terracotta'], fav: ['cane', 'rollers', 'canefield', 'candypoles', 'sliders'] },
    { key: 'soldier', name: 'The Toy Soldier Hall', floor: ['white_concrete', 'blue_concrete', 'red_concrete', 'spruce_planks'], fav: ['nutcracker', 'lights', 'hammers', 'mallets', 'yulelog'] },
    { key: 'teddy', name: 'The Teddy Bear Plant', floor: ['white_concrete', 'pink_concrete', 'brown_concrete', 'spruce_planks'], fav: ['teddy', 'jack', 'ornaments', 'cookies', 'lighthop'] },
    { key: 'train', name: 'The Train Yard', floor: ['light_gray_concrete', 'green_concrete', 'yellow_concrete', 'dark_oak_planks'], fav: ['trains', 'conveyor', 'zipline', 'snowballs', 'sliders', 'ferry'] },
    { key: 'glass', name: 'The Ornament Glassworks', floor: ['white_concrete', 'light_blue_concrete', 'cyan_concrete', 'spruce_planks'], fav: ['baubles', 'ornaments', 'snowtiles', 'rink', 'lighthop'] },
    { key: 'ginger', name: 'The Gingerbread Bakery', floor: ['orange_terracotta', 'white_concrete', 'pink_concrete', 'brown_terracotta'], fav: ['cookies', 'rollers', 'mallets', 'chimneys', 'yulelog'] },
    { key: 'reindeer', name: 'The Reindeer Stables', floor: ['spruce_planks', 'red_concrete', 'green_concrete', 'dark_oak_planks'], fav: ['chimneys', 'snowballs', 'zipline', 'avalanche', 'yulelog', 'ferry'] },
    { key: 'dock', name: 'The Sleigh Loading Dock', floor: ['dark_oak_planks', 'yellow_concrete', 'red_concrete', 'spruce_planks'], fav: ['conveyor', 'hammers', 'shelves', 'presents', 'sliders', 'ferry'] },
    { key: 'office', name: "Santa's Office", floor: ['red_concrete', 'white_concrete', 'gold_block', 'dark_oak_planks'], fav: ['hammers', 'canefield', 'nutcracker', 'lights', 'yulelog', 'lighthop'] },
];
export const zoneOf = n => ZONES[Math.min(9, Math.floor((n - 1) / 10))];
const PATTERNS = ['edges', 'candy', 'center', 'checker', 'bands'];

// ---------- the obstacles ----------
// Each makes: the blocks (built once), the moving parts (summoned when you get to the level), what they
// do every tick, what happens each try (the doors' right door), and how long it takes to get past.
// x: the middle of the course, z: where it starts, w: the course's width. Returns { len, secs, ... }.
const SECS = {
    cane: 3.2, canefield: 5.5, rink: 3.5, teddy: 3, jack: 3, trains: 2, snowballs: 2.5, cookies: 2.5, presents: 2, mallets: 2,
    hammers: 3, baubles: 3, zipline: 5.5, giftdoors: 3.2, ribbon: 2.4, snowtiles: 3.6, nutcracker: 4.5, lights: 4, rollers: 4,
    ornaments: 4, gifthop: 4, conveyor: 4, chimneys: 4, shelves: 4, candypoles: 4, avalanche: 6, yulelog: 3.5, lighthop: 4,
    ferry: 6, sliders: 5,
};
// the level each one first turns up on
const FIRST = {
    cane: 1, gifthop: 1, yulelog: 2, presents: 3, ferry: 3, teddy: 4, chimneys: 5, ribbon: 6, sliders: 6, giftdoors: 7, candypoles: 8,
    mallets: 9, lighthop: 10, trains: 11, zipline: 12, ornaments: 13, snowballs: 14, shelves: 15, nutcracker: 16, rollers: 17,
    hammers: 18, snowtiles: 21, avalanche: 22, cookies: 24, conveyor: 26, lights: 28, jack: 31, baubles: 33, canefield: 36, rink: 38,
};
// what goes where: the Wipeout toys along the course (wipe), parkour across from one corner to the next
// (side), and parkour on along the course (fwdp: the moving sleighs and some of the hops)
const POOLS = {
    wipe: ['cane', 'yulelog', 'presents', 'teddy', 'ribbon', 'giftdoors', 'mallets', 'trains', 'zipline', 'snowballs', 'nutcracker', 'rollers',
        'hammers', 'snowtiles', 'avalanche', 'cookies', 'conveyor', 'lights', 'jack', 'baubles', 'canefield', 'rink'],
    side: ['gifthop', 'ferry', 'chimneys', 'candypoles', 'lighthop', 'ornaments', 'shelves'],
    fwdp: ['sliders', 'gifthop', 'candypoles', 'lighthop', 'ornaments'],
};
const PRESENT_COLS = ['red_wool', 'green_wool', 'blue_wool', 'white_wool', 'cyan_wool', 'lime_wool', 'orange_wool'];

let uid = 0;
function obstacle(type, ctx) {
    const { n, d, r, x, z, w } = ctx;            // d: 0 (level 1) to 1 (level 100)
    const id = `o${n}_${++uid}`;
    const o = { id, type, blocks: [], spawn: [], tick: [], reroll: [], fns: {}, len: 0, secs: SECS[type], tall: [] };   // tall: z ranges with things high over the course
    const lo = x - Math.floor((w - 1) / 2), hi = lo + w - 1;     // the course's edges (x)
    const floorRow = (x1, z1, x2, z2) => o.blocks.push(...floorFill(x1, z1, x2, z2, ctx.style));
    const sp = (lo2, hi2) => +(lo2 + (hi2 - lo2) * d).toFixed(3);   // a speed from easy to hard
    const fnPath = name => `xmas:${ctx.fnBase}/${id}_${name}`;
    switch (type) {
        // ---- a peppermint candy with a candy cane (or two) sweeping round at your ankles: jump it ----
        // (rink: the same on ice, and the canes knock you instead of getting you)
        case 'cane': case 'rink': {
            const R = r.int(5, 6) + (d > 0.5 ? 1 : 0), cz = z + R + 1, ice = type === 'rink';
            disc(o, x, cz, R + 1, ice ? 'ice' : ctx.zone.key === 'ginger' ? 'cookie' : 'peppermint');
            o.blocks.push(`setblock ${x} ${F} ${cz} ${B('red_concrete')}`, `setblock ${x} ${F + 1} ${cz} ${B('white_concrete')}`);
            const arms = d > 0.3 && r.chance(0.35 + d * 0.4) ? 2 : 1, deg = sp(4, 7.5) * (r.chance(0.5) ? 1 : -1);
            for (let a = 0; a < arms; a++) o.spawn.push(...caneArm([id, `${id}a${a}`], x + 0.5, F, cz + 0.5, R, a * 90 + r.int(0, 89), `${id}m`));
            o.tick.push(`execute as @e[tag=${id}] at @s run tp @s ~ ~ ~ ~${deg} ~`);
            const back = deg > 0 ? -18 : 18;
            for (let k = -R + 0.4; k <= R - 0.4; k += 0.75) {
                o.tick.push(`execute as @e[tag=${id}m] at @s rotated as @s positioned ^ ^ ^${k.toFixed(2)} positioned ~-0.5 ~-0.3 ~-0.5 if entity @a[tag=xm_in,dx=0,dy=0,dz=0] at @s rotated as @s rotated ~${back} 0 positioned ^ ^ ^${k.toFixed(2)} as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:${ice ? 'hit {p:3}' : 'zap'}`);
            }
            o.len = 2 * R + 3; o.secs += arms === 2 ? 0.8 : 0;
            break;
        }
        // ---- three peppermints with a cane each (later levels) ----
        case 'canefield': {
            const R = 4, cz = z + R + 1, gap = 2 * R + 2;
            const spots = [[x - 3, cz], [x + 3, cz + gap - 2], [x - 3, cz + 2 * gap - 4]];
            for (const [sx, sz] of spots) disc(o, sx, sz, R + 1, 'peppermint');
            floorRow(x - 7, cz + R, x + 7, cz + R);
            floorRow(x - 7, cz + gap + R - 2, x + 7, cz + gap + R - 2);
            spots.forEach(([sx, sz], i) => {
                o.blocks.push(`setblock ${sx} ${F} ${sz} ${B('red_concrete')}`);
                const deg = sp(5, 8) * (i % 2 ? -1 : 1), sid = `${id}s${i}`;
                o.spawn.push(...caneArm([id, sid], sx + 0.5, F, sz + 0.5, R, r.int(0, 179), `${sid}m`));
                o.tick.push(`execute as @e[tag=${sid}] at @s run tp @s ~ ~ ~ ~${deg} ~`);
                for (let k = -R + 0.4; k <= R - 0.4; k += 0.75) o.tick.push(`execute as @e[tag=${sid}m] at @s rotated as @s positioned ^ ^ ^${k.toFixed(2)} positioned ~-0.5 ~-0.3 ~-0.5 if entity @a[tag=xm_in,dx=0,dy=0,dz=0] at @s rotated as @s rotated ~${deg > 0 ? -18 : 18} 0 positioned ^ ^ ^${k.toFixed(2)} as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:zap`);
            });
            o.len = 6 * R + 3;
            break;
        }
        // ---- giant teddy bears lying on their backs over the drop: land on their tummies and they bounce
        // you up and on (jack: jack-in-the-box lids that pop a jack out as you bounce off) ----
        case 'teddy': case 'jack': {
            const count = r.int(2, 3) + (d > 0.5 ? 1 : 0);
            let zc = z + 1;
            floorRow(lo, z, hi, z);
            for (let i = 0; i < count; i++) {
                const gap = r.int(2, 3) + (d > 0.6 ? 1 : 0);
                zc += gap;
                const off = d > 0.4 ? r.int(-1, 1) * Math.min(2, Math.floor(w / 2)) : 0;
                if (type === 'teddy') teddy(o, x + off, zc);
                else jackBox(o, x + off, zc, `${id}j${i}`, ctx);
                zc += 4;
            }
            zc += r.int(2, 3);
            o.len = zc - z; o.secs = 1 + count * 0.9;
            break;
        }
        // ---- toy trains crossing the course on their tracks, out of one tunnel and into the other:
        // run over the track between trains (snowballs: snowballs fired across from a row of cannons,
        // they knock you off; cookies: gingerbread men marching back and forth across) ----
        case 'trains': case 'snowballs': case 'cookies': {
            const kind = type;
            const count = Math.min(4, 2 + Math.floor(d * 2) + (d > 0.3 ? r.int(0, 1) : 0)), safe = kind === 'trains' ? 4 : 3;
            const size = kind === 'trains' ? [3.2, 2.1, 1.8] : kind === 'snowballs' ? [1.0, 1.0, 1.0] : [1.2, 1.8, 0.5];
            const deep = Math.ceil(size[2]), L = count * (deep + safe) + 3;
            floorRow(lo, z, hi, z + L - 1);
            const side = r.chance(0.5) ? 1 : -1;
            for (let i = 0; i < count; i++) {
                const cz = z + 3 + i * (deep + safe), cid = `${id}c${i}`;
                const lz = cz + (deep - size[2]) / 2;
                if (kind === 'cookies') {
                    // back and forth across, waddling
                    const travel = w - size[0], v = sp(0.05, 0.09), t = Math.max(12, Math.round(travel / v));
                    const steps = [];
                    for (const dir of [1, -1]) for (let k = 0; k < t; k += 4) { const tt = Math.min(4, t - k); steps.push({ d: [dir * v, (k / 4) % 2 ? -0.03 : 0.03, 0], t: tt }); }
                    const off = Math.round(i * 2 * t / count + r.int(0, Math.round(t / 4))) % (2 * t);
                    const start = posAt([lo, F, lz], steps, off);
                    o.spawn.push(...gingerbread([id, cid], ...start), `scoreboard players set @e[tag=${cid}] xm_ph ${off}`);
                    o.tick.push(...moveLines(cid, steps), hitBox(`${cid}`, ...size, `tag=${cid},tag=xm_main`, 'hit {p:2}'));
                } else {
                    // one way: out of the tunnel / cannon on one side, across, gone into the other side, then round again
                    const dir = (i % 2 ? -1 : 1) * side;
                    const far = kind === 'trains' ? 8.6 : 4.5;                 // the tunnels' (cannons') insides
                    const from = dir > 0 ? lo - far : hi + 1 + far - size[0], travel = (hi + 1 + far - size[0]) - (lo - far);
                    const v = kind === 'trains' ? sp(0.12, 0.2) : sp(0.25, 0.4), t = Math.max(8, Math.round(travel / v)), pause = kind === 'trains' ? r.int(16, 30) : r.int(10, 22);
                    const steps = [{ d: [dir * travel / t, 0, 0], t }, { d: [-dir * travel, 0, 0], t: 1, snap: true }, { d: [0, 0, 0], t: pause }];
                    const tot = t + pause + 1, off = Math.round(i * tot / count + r.int(0, 8)) % tot;
                    const y0 = kind === 'snowballs' ? F + (r.chance(0.5) ? 0.05 : 0.6) : F;
                    const start = posAt([from, y0, lz], steps, off);
                    o.spawn.push(...(kind === 'trains' ? toyTrain([id, cid], ...start, dir) : snowball([id, cid], ...start)), `scoreboard players set @e[tag=${cid}] xm_ph ${off}`);
                    o.tick.push(...moveLines(cid, steps), hitBox(cid, ...size, `tag=${cid},tag=xm_main`, kind === 'trains' ? 'zap' : 'hit {p:3}'));
                    if (kind === 'trains') {
                        // the track (on the course and on to a tunnel each side), and smoke from the chimney
                        o.blocks.push(...trainTrack(lo, hi, cz, deep));
                        o.tick.push(`execute if score #m4 xm_v matches 0 at @e[tag=${cid},tag=xm_main] run particle minecraft:cloud ~${dir > 0 ? 2.6 : 0.6} ~2.4 ~${(size[2] / 2).toFixed(2)} 0.05 0.05 0.05 0.01 1 force`);
                    } else {
                        // the cannon it comes out of, and a puff when it fires
                        o.blocks.push(...cannon(dir > 0 ? lo - 4 : hi + 4, Math.round(lz), dir, y0 > F + 0.3));
                        o.tick.push(`execute if entity @e[tag=${cid},tag=xm_main,scores={xm_ph=0}] run particle minecraft:snowflake ${dir > 0 ? lo - 2 : hi + 3} ${(y0 + 0.5).toFixed(2)} ${(lz + 0.5).toFixed(2)} 0.2 0.2 0.2 0.05 20 force`,
                            `execute if entity @e[tag=${cid},tag=xm_main,scores={xm_ph=0}] run playsound minecraft:entity.snowball.throw master @a ${dir > 0 ? lo - 2 : hi + 3} ${F} ${lz} 1 0.6`);
                    }
                }
            }
            if (kind === 'trains') ctx.periods.add(4);
            o.len = L; o.secs = 1.2 + count * 1.0;
            break;
        }
        // ---- the snowplow: big walls of snow come down a corridor at you, again and again. The
        // corridor's walls are wrapped presents with gaps: duck into one while a wall goes past ----
        case 'avalanche': {
            const S = 5, holes = 3 + Math.floor(d * 2) + r.int(0, 1), L = (holes + 1) * S + 1;
            floorRow(lo, z, hi, z + L - 1);
            const wrap = r.pick(['red_wool', 'green_wool', 'blue_wool']), ribbon = 'yellow_wool';
            for (const wx of [lo - 1, hi + 1]) o.blocks.push(`fill ${wx} ${F} ${z} ${wx} ${F + 2} ${z + L - 1} ${B(wrap)}`, `fill ${wx} ${F + 1} ${z} ${wx} ${F + 1} ${z + L - 1} ${B(ribbon)}`, `fill ${wx} ${F + 3} ${z} ${wx} ${F + 3} ${z + L - 1} ${B('snow_block')}`);
            let side = r.chance(0.5) ? 1 : -1;
            for (let i = 0; i < holes; i++) {
                const hz = z + S * (i + 1) - 1, open = side > 0 ? hi + 1 : lo - 1, inner = open + side, back = open + 2 * side;
                o.blocks.push(
                    `fill ${Math.min(open, inner)} ${F - 1} ${hz} ${Math.max(open, inner)} ${F - 1} ${hz + 1} ${B(ctx.zone.floor[1])}`,
                    `fill ${open} ${F} ${hz} ${open} ${F + 2} ${hz + 1} ${B('air')}`,
                    `fill ${inner} ${F} ${hz - 1} ${inner} ${F + 2} ${hz - 1} ${B(wrap)}`, `fill ${inner} ${F} ${hz + 2} ${inner} ${F + 2} ${hz + 2} ${B(wrap)}`,
                    `fill ${back} ${F} ${hz - 1} ${back} ${F + 2} ${hz + 2} ${B(wrap)}`, `fill ${back} ${F + 1} ${hz - 1} ${back} ${F + 1} ${hz + 2} ${B(ribbon)}`,
                    `fill ${Math.min(open, back)} ${F + 3} ${hz - 1} ${Math.max(open, back)} ${F + 3} ${hz + 2} ${B('snow_block')}`,
                    `setblock ${inner} ${F + 2} ${hz} ${B('light[level=12]')}`,
                );
                if (r.chance(0.6)) side = -side;
            }
            const travel = L - 1, t = Math.round(travel / sp(0.15, 0.23)), v = travel / t, pause = Math.round(14 - 8 * d);
            const steps = [{ d: [0, 0, -v], t }, { d: [0, 0, travel], t: 1, snap: true }, { d: [0, 0, 0], t: pause }];
            const tot = t + 1 + pause, off = r.int(0, 10) % tot, wid = `${id}w0`;
            o.spawn.push(...snowplow([id, wid], ...posAt([lo, F, z + L - 1], steps, off), w), `scoreboard players set @e[tag=${wid}] xm_ph ${off}`);
            o.tick.push(...moveLines(wid, steps), hitBox(wid, w, 3, 1, `tag=${wid},tag=xm_main`),
                `execute if score #m2 xm_v matches 0 at @e[tag=${wid},tag=xm_main] run particle minecraft:snowflake ~${w / 2} ~3 ~0.5 ${(w / 3).toFixed(1)} 0.2 0.2 0.02 3 force`);
            ctx.periods.add(2);
            o.len = L; o.secs = 1.5 + holes * 1.3;
            break;
        }
        // ---- present punchers: presents on springs shoot out of a wall of big presents and go back in.
        // Wait for a punch, then run past ----
        case 'presents': {
            const count = Math.min(5, 2 + Math.floor(d * 3) + r.int(0, 1)), L = count * 4 + 2, side = r.chance(0.5) ? 1 : -1;
            floorRow(lo, z, hi, z + L - 1);
            const reach = w + 0.4, G2 = 1.6;
            const wallX = side > 0 ? hi + 1 : lo - 1, back = wallX + 2 * side;
            const out = Math.max(3, Math.round(reach / sp(0.55, 0.85))), ret = Math.round(reach / 0.15);
            const wait = Math.round(42 - 22 * d) + r.int(0, 10);
            const vo = +(reach / out).toFixed(3), vb = +(reach / ret).toFixed(3);
            for (let i = 0; i < count; i++) {
                const pz = z + 2 + i * 4, pid = `${id}p${i}`, aid = `${pid}a`;
                const x1 = Math.min(wallX, back), x2 = Math.max(wallX, back), wrap = PRESENT_COLS[(i + n) % 3];
                // each one comes out of a big present (a hole in its side, dark inside)
                o.blocks.push(`fill ${x1} ${F - 1} ${pz - 1} ${x2} ${F + 2} ${pz + 2} ${B(wrap)}`,
                    `fill ${x1} ${F + 2} ${pz - 1} ${x2} ${F + 2} ${pz + 2} ${B(wrap)}`,
                    `fill ${x1} ${F - 1} ${pz} ${x2} ${F + 2} ${pz} ${B('yellow_wool')}`, `fill ${x1} ${F + 2} ${pz - 1} ${x2} ${F + 2} ${pz + 2} ${B('yellow_wool')}`,
                    `fill ${x1} ${F + 2} ${pz - 1} ${x2} ${F + 2} ${pz - 1} ${B(wrap)}`, `fill ${x1} ${F + 2} ${pz + 1} ${x2} ${F + 2} ${pz + 2} ${B(wrap)}`,
                    `setblock ${x1 + (side > 0 ? 1 : 1)} ${F + 3} ${pz} ${B('red_wool')}`, `setblock ${x1 + 1} ${F + 3} ${pz + 1} ${B('red_wool')}`,
                    `fill ${Math.min(wallX, wallX + side)} ${F} ${pz} ${Math.max(wallX, wallX + side)} ${F + 1} ${pz + 1} ${B('air')}`,
                    `fill ${back} ${F} ${pz} ${back} ${F + 1} ${pz + 1} ${B('black_concrete')}`);
                const steps = [{ d: [0, 0, 0], t: wait }, { d: [-side * vo, 0, 0], t: out }, { d: [0, 0, 0], t: 6 }, { d: [side * vb, 0, 0], t: ret }];
                const tot = wait + out + 6 + ret, off = Math.round(i * tot / count + r.int(0, 8)) % tot;
                const gx = side > 0 ? wallX : wallX + 1 - G2, gy = F + 0.2, gz = pz + 0.2;
                const at = (dx, dy, dz) => posAt([gx + dx, gy + dy, gz + dz], steps, off);
                const face = side > 0 ? back : back + 1, now = Math.abs(at(0, 0, 0)[0] - gx);
                const armT = len => `{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[${side > 0 ? -len.toFixed(3) : 0}f,0f,0f],scale:[${Math.max(0.001, len).toFixed(3)}f,0.35f,0.35f]}`;
                o.spawn.push(
                    ...presentBox([id, pid], ...at(0, 0, 0), G2, PRESENT_COLS[(i * 3 + n) % PRESENT_COLS.length]),
                    `summon minecraft:block_display ${face.toFixed(3)} ${(gy + 0.62).toFixed(3)} ${(gz + 0.62).toFixed(3)} {Tags:["xm_mv","xm_new","${id}","${aid}"],block_state:{Name:"minecraft:iron_block"},transformation:${armT(now)}}`,
                    `scoreboard players set @e[tag=${pid}] xm_ph ${off}`);
                o.tick.push(...moveLines(pid, steps), hitBox(pid, G2, G2, G2, `tag=${pid},tag=xm_main`, 'hit {p:3}'),
                    `execute if entity @e[tag=${pid},tag=xm_main,scores={xm_ph=${wait}}] run data merge entity @e[tag=${aid},limit=1] {start_interpolation:0,interpolation_duration:${out},transformation:${armT(reach)}}`,
                    `execute if entity @e[tag=${pid},tag=xm_main,scores={xm_ph=${wait}}] run playsound minecraft:block.piston.extend master @a ${x} ${F} ${pz} 0.6 1.4`,
                    `execute if entity @e[tag=${pid},tag=xm_main,scores={xm_ph=${wait + out + 6}}] run data merge entity @e[tag=${aid},limit=1] {start_interpolation:0,interpolation_duration:${ret},transformation:${armT(0)}}`);
                for (let k = 0; k < Math.ceil(reach); k++) {
                    const sx = side > 0 ? wallX - k - 1 : wallX + k + 1;
                    const past = side > 0 ? `positioned ${sx - 60} ${gy - 0.5} ${gz - 0.5} if entity @e[tag=${pid},tag=xm_main,dx=${(60 - G2 - 1).toFixed(2)},dy=0,dz=0]`
                        : `positioned ${sx + 1} ${gy - 0.5} ${gz - 0.5} if entity @e[tag=${pid},tag=xm_main,dx=59,dy=0,dz=0]`;
                    o.tick.push(`execute ${past} positioned ${sx + 0.1} ${gy + 0.65} ${gz + 0.65} if entity @a[tag=xm_in,dx=-0.2,dy=-0.7,dz=-0.7] positioned ${sx + 0.5} ${gy + 0.8} ${gz + 0.8} as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:hit {p:2}`);
                }
            }
            o.len = L; o.secs = 1.2 + count * 1.0;
            break;
        }
        // ---- toy mallets: big red mallets slamming down onto the course between candy cane posts ----
        case 'mallets': {
            const count = Math.min(5, 2 + Math.floor(d * 3)), L = count * 4 + 2;
            floorRow(lo, z, hi, z + L - 1);
            for (let i = 0; i < count; i++) {
                const cz = z + 2 + i * 4, cid = `${id}k${i}`;
                const drop = 3.6, down = Math.max(3, Math.round(drop / sp(0.5, 0.9))), up = Math.round(drop / 0.12), hold = 10, wait = Math.round(30 - 15 * d) + r.int(0, 8);
                const steps = [{ d: [0, 0, 0], t: wait }, { d: [0, -drop / down, 0], t: down }, { d: [0, 0, 0], t: hold }, { d: [0, drop / up, 0], t: up }];
                const tot = wait + down + hold + up, off = Math.round(i * tot / count + r.int(0, 6)) % tot;
                o.spawn.push(...mallet([id, cid], ...posAt([lo, F + 3.8, cz], steps, off), w), `scoreboard players set @e[tag=${cid}] xm_ph ${off}`);
                o.tick.push(...moveLines(cid, steps), hitBox(cid, w, 2, 2, `tag=${cid},tag=xm_main`),
                    `execute if entity @e[tag=${cid},tag=xm_main,scores={xm_ph=${wait + down}}] run playsound minecraft:block.wood.place master @a ${x} ${F} ${cz} 1 0.5`,
                    `execute if entity @e[tag=${cid},tag=xm_main,scores={xm_ph=${wait + down}}] run particle minecraft:snowflake ${x + 0.5} ${F + 0.2} ${cz + 1} ${(w / 2).toFixed(1)} 0.1 1 0.05 12 force`);
                o.blocks.push(...stripes(lo - 1, F, cz, F + 6, 2), ...stripes(hi + 1, F, cz, F + 6, 2),
                    `fill ${lo - 1} ${F + 7} ${cz} ${hi + 1} ${F + 7} ${cz + 1} ${B('spruce_leaves[persistent=true]')}`,
                    `setblock ${x} ${F + 7} ${cz} ${B('ochre_froglight')}`, `setblock ${lo} ${F + 7} ${cz + 1} ${B('redstone_lamp[lit=true]')}`, `setblock ${hi} ${F + 7} ${cz + 1} ${B('verdant_froglight')}`);
            }
            o.tall.push([z, z + L]);
            o.len = L; o.secs = 1.2 + count * 0.9;
            break;
        }
        // ---- swinging hammers (hammers: big toy hammers; baubles: giant glass baubles on gold chains)
        // swinging from side to side across the course from a beam high up. They knock you off: run
        // through when one's swung away ----
        case 'hammers': case 'baubles': {
            const count = type === 'hammers' ? Math.min(3, 1 + Math.floor(d * 2.5)) : Math.min(4, 2 + Math.floor(d * 2.2));
            const gapz = type === 'hammers' ? 5 : 4, L = count * gapz + 3, arm = 7.5, top = F + 9;
            floorRow(lo, z, hi, z + L - 1);
            const P = Math.round((type === 'hammers' ? 74 : 64) - 14 * d), A = type === 'hammers' ? 58 : 55;
            for (let i = 0; i < count; i++) {
                const pz = z + 2 + i * gapz, hid = `${id}h${i}`, off = Math.round(i * P / count / 2 + (i % 2 ? P / 2 : 0) + r.int(0, 6)) % P;
                const pitch = +(A * Math.sin(2 * Math.PI * off / P)).toFixed(2);
                o.spawn.push(...(type === 'hammers' ? hammer([id, hid], x + 0.5, top, pz + 0.5, arm, pitch) : bauble([id, hid], x + 0.5, top, pz + 0.5, arm, pitch, ['red', 'blue', 'purple', 'lime', 'cyan', 'yellow'][(i + n) % 6])),
                    `scoreboard players set @e[tag=${hid}] xm_ph ${off}`);
                o.tick.push(...swingLines(hid, P, A));
                // hit: round the head (where it is now)
                const hs = type === 'hammers' ? [2.4, 1.6, 1.6] : [1.9, 1.9, 1.9];
                o.tick.push(`execute as @e[tag=${hid},tag=xm_main] at @s rotated as @s positioned ^ ^-${arm} ^ positioned ~-${hs[0] / 2} ~-${hs[1] / 2} ~-${hs[2] / 2} if entity @a[tag=xm_in,dx=${hs[0] - 1},dy=${hs[1] - 1},dz=${hs[2] - 1}] positioned ~${hs[0] / 2} ~${hs[1] / 2} ~${hs[2] / 2} as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:hit {p:3}`,
                    `execute if entity @e[tag=${hid},tag=xm_main,scores={xm_ph=${Math.round(P / 2)}}] run playsound minecraft:entity.player.attack.sweep master @a ${x} ${F + 1} ${pz} 0.7 0.6`,
                    `execute if entity @e[tag=${hid},tag=xm_main,scores={xm_ph=0}] run playsound minecraft:entity.player.attack.sweep master @a ${x} ${F + 1} ${pz} 0.7 0.6`);
                // the beam it hangs from: on tall candy cane pylons, out of reach either side
                o.blocks.push(...stripes(x - 9, G, pz, top + 1, 1), ...stripes(x + 9, G, pz, top + 1, 1),
                    `fill ${x - 9} ${top + 1} ${pz} ${x + 9} ${top + 1} ${pz} ${B('spruce_leaves[persistent=true]')}`,
                    `fill ${x - 1} ${top + 1} ${pz} ${x + 1} ${top + 1} ${pz} ${B('gold_block')}`,
                    ...[-6, -3, 3, 6].map(k => `setblock ${x + k} ${top + 1} ${pz} ${B(k % 2 ? 'ochre_froglight' : 'redstone_lamp[lit=true]')}`));
            }
            o.tall.push([z, z + L]);
            o.len = L; o.secs = 1.5 + count * 1.0;
            break;
        }
        // ---- the stocking zipline: step on the plate and you ride a candy cane hook under the line,
        // past the baubles swinging side to side ----
        case 'zipline': {
            const G2 = r.int(12, 16) + Math.round(d * 6), z1 = z + 3, z2 = z1 + G2;
            floorRow(lo, z, hi, z + 2);
            floorRow(lo, z2 + 1, hi, z2 + 3);
            o.blocks.push(`setblock ${x} ${F} ${z + 1} ${B('light_weighted_pressure_plate')}`,
                `fill ${x} ${F + 4} ${z + 1} ${x} ${F + 4} ${z2 + 1} ${B('iron_bars')}`,
                ...stripes(x - 1, F, z, F + 4, 1), ...stripes(x + 1, F, z, F + 4, 1),
                `fill ${x - 1} ${F + 5} ${z} ${x + 1} ${F + 5} ${z} ${B('spruce_leaves[persistent=true]')}`,
                ...stripes(x - 1, F, z2 + 2, F + 4, 1), ...stripes(x + 1, F, z2 + 2, F + 4, 1),
                `fill ${x - 1} ${F + 5} ${z2 + 2} ${x + 1} ${F + 5} ${z2 + 2} ${B('spruce_leaves[persistent=true]')}`, `setblock ${x} ${F + 6} ${z2 + 2} ${B('gold_block')}`);
            const speed = 0.32, ticks = Math.round((z2 + 1.5 - (z + 1.5)) / speed);
            o.fns.zip = [
                'tag @s add xm_ride',
                `summon minecraft:item_display ${x + 0.5} ${F + 1.05} ${z + 1.5} {Tags:["xm_mv","xm_new","xm_zipv","${id}v"],teleport_duration:1}`,
                display(['xm_new', 'xm_ziph', `${id}v`], x + 0.42, F + 2.85, z + 1.42, 'iron_chain', 0.16, 1.15, 0.16),
                display(['xm_new', 'xm_ziph', `${id}v`], x + 0.38, F + 2.35, z + 1.38, 'red_concrete', 0.24, 0.24, 0.24),
                `scoreboard players set @e[tag=xm_new] xm_gen ${n}`, 'scoreboard players set @e[tag=xm_new] xm_ph 0', 'tag @e[tag=xm_new] remove xm_new',
                `ride @s mount @e[tag=${id}v,tag=xm_zipv,limit=1]`,
                'playsound minecraft:block.chain.place master @s ~ ~ ~ 1 0.8', 'playsound minecraft:block.note_block.chime master @s ~ ~ ~ 0.6 1.6',
            ];
            o.tick.push(
                `execute positioned ${x} ${F} ${z + 1} as @a[tag=xm_in,tag=!xm_ride,dx=0,dy=0,dz=0] unless score @s xm_jail matches 1.. at @s run function ${fnPath('zip')}`,
                `execute as @e[tag=${id}v] at @s run tp @s ~ ~ ~${speed}`,
                `scoreboard players add @e[tag=${id}v,tag=xm_zipv] xm_ph 1`,
                `execute as @e[tag=${id}v,tag=xm_zipv,scores={xm_ph=${ticks}..}] run function xmas:zip_end`,
                `execute as @e[tag=${id}v,tag=xm_zipv] at @s unless entity @a[tag=xm_ride,distance=..1.5] run function xmas:zip_end`,
            );
            const count = Math.min(3, 1 + Math.floor(d * 2.5));
            const travel = 8, t = Math.round(travel / sp(0.1, 0.17)), v = travel / t, per = 2 * t;
            const steps = [{ d: [v, 0, 0], t }, { d: [-v, 0, 0], t }];
            const W = Math.max(5, Math.floor(2.0 / v) - 3);
            let off0 = 0;
            for (let i = 0; i < count; i++) {
                const hz = Math.round(z1 + (i + 1) * G2 / (count + 1)), hid = `${id}h${i}`;
                const ti = Math.round((hz + 0.6 - (z + 1.5)) / speed) + 2, target = i % 2 ? t : 0, off = (((target - ti) % per) + per) % per;
                if (!i) off0 = off;
                o.spawn.push(...ornamentBall([id, hid], ...posAt([x - 4.75, F + 1.2, hz], steps, off), ['red', 'lime', 'blue'][i % 3]), `scoreboard players set @e[tag=${hid}] xm_ph ${off}`);
                o.tick.push(...moveLines(hid, steps), hitBox(hid, 1.5, 1.6, 1.2, `tag=${hid},tag=xm_main`));
            }
            const lo2 = off0 - W, hi2 = off0 + W, range = (a, b) => a < 0 ? [[a + per, per - 1], [0, b]] : b >= per ? [[a, per - 1], [0, b - per]] : [[a, b]];
            o.tick.push(`scoreboard players set #${id}g xm_v 0`,
                ...range(lo2, hi2).map(([a, b]) => `execute if entity @e[tag=${id}h0,tag=xm_main,scores={xm_ph=${a}..${b}}] run scoreboard players set #${id}g xm_v 1`),
                `execute if score #${id}g xm_v matches 1 run setblock ${x} ${F + 6} ${z} ${B('verdant_froglight')}`,
                `execute if score #${id}g xm_v matches 0 run setblock ${x} ${F + 6} ${z} ${B('redstone_block')}`);
            o.tall.push([z, z2 + 3]);
            o.len = G2 + 7; o.secs = 2.5 + G2 / 6.4;
            break;
        }
        // ---- pick the present: a wall of big presents, one of them opens. The others... the floor
        // drops away under you ----
        case 'giftdoors': {
            const N = d < 0.25 ? 3 : r.chance(0.5) ? 4 : 3, DW = N * 3 + 1, dlo = x - Math.floor(DW / 2), gap = 2 + (d > 0.5 ? 1 : 0);
            floorRow(lo, z, hi, z);
            const lz = z + 1 + gap, wz = lz + 2, st = { ...ctx.style, pattern: 'edges' };
            o.blocks.push(...floorFill(dlo, lz, dlo + DW - 1, lz + 1, st, { trim: false }),
                `fill ${dlo} ${F} ${wz} ${dlo + DW - 1} ${F + 3} ${wz} ${B('white_wool')}`,
                `fill ${dlo} ${F + 4} ${wz} ${dlo + DW - 1} ${F + 4} ${wz} ${B('snow_block')}`);
            o.blocks.push(...floorFill(dlo, wz + 1, dlo + DW - 1, wz + 2, st));
            o.reroll.push(`execute store result score #${id} xm_v run random value 1..${N}`);
            o.fns.ledge = floorFill(dlo, lz, dlo + DW - 1, lz + 1, st, { trim: false });
            for (let j = 1; j <= N; j++) {
                const dx = dlo + 1 + (j - 1) * 3, col = PRESENT_COLS[(j + n) % 3];
                const door = c => `fill ${dx} ${F} ${wz} ${dx + 1} ${F + 2} ${wz} ${B(c)}`;
                const shut = [door(col), `fill ${dx} ${F + 1} ${wz} ${dx + 1} ${F + 1} ${wz} ${B('yellow_wool')}`];
                o.blocks.push(...shut, `setblock ${dx} ${F + 3} ${wz} ${B('red_wool')}`, `setblock ${dx + 1} ${F + 3} ${wz} ${B('red_wool')}`);
                o.fns[`door${j}`] = [
                    `execute if score #${id} xm_v matches ${j} run return run function ${fnPath(`open${j}`)}`,
                    'execute if score @s xm_cd matches 1.. run return 0',
                    'scoreboard players set @s xm_cd 20',
                    door('coal_block'), `schedule function ${fnPath(`shut${j}`)} 20t`,
                    `fill ${dlo} ${F - 1} ${lz} ${dlo + DW - 1} ${F - 1} ${lz + 1} ${B('air')}`, `schedule function ${fnPath('ledge')} 30t`,
                    `title @s actionbar ${J({ text: 'COAL! WRONG PRESENT!', color: 'red', bold: true })}`,
                    `playsound minecraft:block.anvil.land master @a ${dx + 1} ${F + 1} ${wz} 0.8 1.4`,
                ];
                o.fns[`open${j}`] = [door('air'), `particle minecraft:totem_of_undying ${dx + 1} ${F + 1.5} ${wz + 0.5} 0.5 0.8 0.2 0.2 30 force`, `playsound minecraft:block.note_block.chime master @a ${dx + 1} ${F + 1} ${wz} 1 1.2`, `playsound minecraft:entity.player.levelup master @s ~ ~ ~ 0.6 1.6`, `schedule function ${fnPath(`shut${j}`)} 50t`];
                o.fns[`shut${j}`] = [
                    `execute positioned ${dx} ${F} ${wz} if entity @a[dx=1,dy=2,dz=0] run return run schedule function ${fnPath(`shut${j}`)} 10t`,
                    ...shut,
                ];
                o.tick.push(`execute positioned ${dx} ${F} ${wz - 0.7} as @a[tag=xm_in,dx=1,dy=1,dz=0] unless score @s xm_jail matches 1.. run function ${fnPath(`door${j}`)}`);
            }
            o.len = wz + 3 - z; o.secs = 3 + (N - 3) * 0.6;
            break;
        }
        // ---- the ribbon bridge: a ribbon over the drop that comes and goes by itself: there, then
        // yellow, then red, then gone, then back. Wait for it, then run across ----
        case 'ribbon': {
            const L = r.int(8, 12) + Math.round(d * 4), bw = d < 0.7 ? 2 : 1;
            floorRow(lo, z, hi, z);
            const bx = d > 0.5 && r.chance(0.5) ? x + r.int(-1, 0) : x;
            const normal = [];
            for (let k = 1; k <= L; k++) normal.push(`fill ${bx} ${F - 1} ${z + k} ${bx + bw - 1} ${F - 1} ${z + k} ${B(k % 2 ? 'lime_concrete' : 'white_concrete')}`);
            const all = c => `fill ${bx} ${F - 1} ${z + 1} ${bx + bw - 1} ${F - 1} ${z + L} ${B(c)}`;
            o.blocks.push(...normal);
            floorRow(lo, z + L + 1, hi, z + L + 1);
            const vis = Math.round(L * 20 / (4.0 + 1.4 * d)) + 24, yellow = Math.round(vis * 0.5), red = Math.round(vis * 0.8), P = vis + 40;
            const ph = r.int(0, P - 1), at = k => (k + ph) % P, m = `#m${P}`, mid = `${bx + bw / 2} ${F} ${z + L / 2}`;
            ctx.periods.add(P);
            o.fns.normal = normal;
            o.tick.push(
                `execute if score ${m} xm_v matches ${at(0)} run function ${fnPath('normal')}`,
                `execute if score ${m} xm_v matches ${at(0)} run playsound minecraft:block.note_block.chime master @a ${mid} 1 1.4`,
                `execute if score ${m} xm_v matches ${at(yellow)} run ${all('yellow_concrete')}`,
                `execute if score ${m} xm_v matches ${at(yellow)} run playsound minecraft:block.note_block.pling master @a ${mid} 1 1.2`,
                `execute if score ${m} xm_v matches ${at(red)} run ${all('red_concrete')}`,
                `execute if score ${m} xm_v matches ${at(red)} run playsound minecraft:block.note_block.pling master @a ${mid} 1 0.7`,
                `execute if score ${m} xm_v matches ${at(vis)} run ${all('air')}`,
                `execute if score ${m} xm_v matches ${at(vis)} run playsound minecraft:block.wool.break master @a ${mid} 1 0.8`,
            );
            const when = (k1, k2, cmd) => {
                const a1 = at(k1), a2 = at(k2 - 1);
                return a1 <= a2 ? [`execute if score ${m} xm_v matches ${a1}..${a2} run ${cmd}`]
                    : [`execute if score ${m} xm_v matches ${a1}..${P - 1} run ${cmd}`, `execute if score ${m} xm_v matches 0..${a2} run ${cmd}`];
            };
            o.spawn.push(...when(0, yellow, `function ${fnPath('normal')}`), ...when(yellow, red, all('yellow_concrete')),
                ...when(red, vis, all('red_concrete')), ...when(vis, P, all('air')));
            o.len = L + 2; o.secs = 1 + L / 4.5 + 1;
            break;
        }
        // ---- snow tiles: stepping tiles that flash red, then fall away, then come back ----
        case 'snowtiles': {
            const count = r.int(4, 6) + Math.round(d * 2), P = 60 - Math.round(d * 20);
            floorRow(lo, z, hi, z);
            let tz = z + 2;
            const lag = r.int(13, 17);
            for (let i = 0; i < count; i++) {
                const tx = x - 1 + (i % 2 ? r.int(0, 1) : -r.int(0, 1)), tile = c => `fill ${tx} ${F - 1} ${tz} ${tx + 2} ${F - 1} ${tz + 1} ${B(c)}`;
                const on = Math.round(P * 0.55), warn = Math.round(P * 0.75), phase = (i * lag) % P;
                const at = k => (k + phase) % P, col = i % 2 ? 'snow_block' : 'light_blue_concrete';
                o.blocks.push(tile(col));
                o.tick.push(
                    `execute if score #m${P} xm_v matches ${at(on)} run ${tile('red_concrete')}`,
                    `execute if score #m${P} xm_v matches ${at(warn)} run ${tile('air')}`,
                    `execute if score #m${P} xm_v matches ${at(warn)} run particle minecraft:snowflake ${tx + 1.5} ${F - 0.5} ${tz + 1} 1 0.2 0.6 0.02 14 force`,
                    `execute if score #m${P} xm_v matches ${at(0)} run ${tile(col)}`,
                );
                o.spawn.push(tile(col));
                ctx.periods.add(P);
                tz += 3;
            }
            floorRow(lo, tz, hi, tz);
            o.len = tz - z + 1; o.secs = 1.5 + count * 0.55;
            break;
        }
        // ---- the nutcracker: a nutcracker soldier stands on a drum in the middle, turning round with
        // his sword out low (jump it) and his rifle out high (crouch under it) ----
        case 'nutcracker': {
            const R = r.int(4, 5), cz = z + R + 1;
            disc(o, x, cz, R + 1, 'drum');
            o.blocks.push(`setblock ${x} ${F} ${cz} ${B('black_concrete')}`, `setblock ${x} ${F + 1} ${cz} ${B('red_concrete')}`,
                `setblock ${x} ${F + 2} ${cz} ${B('white_terracotta')}`, `setblock ${x} ${F + 3} ${cz} ${B('black_wool')}`, `setblock ${x} ${F + 4} ${cz} ${B('gold_block')}`);
            const deg = sp(3, 5) * (r.chance(0.5) ? 1 : -1), yaw = r.int(0, 89);
            o.spawn.push(...caneArm([id, `${id}l`], x + 0.5, F, cz + 0.5, R, yaw, `${id}lm`, ['light_gray_concrete', 'white_concrete'], 0.55, null, false),
                ...caneArm([id, `${id}h`], x + 0.5, F + 1.55, cz + 0.5, R, yaw + 90, `${id}hm`, ['brown_concrete', 'dark_oak_planks'], 0.4, null, false));
            o.tick.push(`execute as @e[tag=${id}] at @s run tp @s ~ ~ ~ ~${deg} ~`);
            for (let k = -R + 0.4; k <= R - 0.4; k += 0.75) {
                o.tick.push(`execute as @e[tag=${id}lm] at @s rotated as @s positioned ^ ^ ^${k.toFixed(2)} positioned ~-0.5 ~-0.3 ~-0.5 if entity @a[tag=xm_in,dx=0,dy=0,dz=0] as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:zap`);
                o.tick.push(`execute as @e[tag=${id}hm] at @s rotated as @s positioned ^ ^ ^${k.toFixed(2)} positioned ~-0.5 ~ ~-0.5 if entity @a[tag=xm_in,dx=0,dy=0,dz=0] as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:zap`);
            }
            o.len = 2 * R + 3;
            break;
        }
        // ---- laser lights: red beams of light across the course between candy cane posts, switching
        // on and off one after another. Go through each while it's off ----
        case 'lights': {
            const count = Math.min(5, 2 + Math.floor(d * 3)), gap = 4, L = count * gap + 2;
            floorRow(lo, z, hi, z + L - 1);
            const P = 50 - Math.round(d * 12), on = Math.round(P * (0.4 + 0.15 * d)), m = `#m${P}`;
            ctx.periods.add(P);
            const when = (k1, k2) => ph => { const a1 = (k1 + ph) % P, a2 = (k2 - 1 + ph) % P; return a1 <= a2 ? [[a1, a2]] : [[a1, P - 1], [0, a2]]; };
            for (let i = 0; i < count; i++) {
                const gz = z + 2 + i * gap, lid = `${id}g${i}`, ph = (i * Math.round(P / count) + r.int(0, 4)) % P;
                for (const px of [lo - 1, hi + 1]) o.blocks.push(...stripes(px, F, gz, F + 1, 1), `setblock ${px} ${F + 2} ${gz} ${B('redstone_lamp[lit=true]')}`);
                const glass = st => `data merge entity @e[tag=${lid},limit=1] {block_state:{Name:"minecraft:${st}"}}`;
                o.spawn.push(display([id, lid], lo, F + 0.1, gz + 0.4, 'red_stained_glass', w, 1.7, 0.2, { glow: true }));
                o.spawn.push(...when(on, P)(ph).map(([a, b]) => `execute if score ${m} xm_v matches ${a}..${b} run ${glass('air')}`));
                o.tick.push(`execute if score ${m} xm_v matches ${ph} run ${glass('red_stained_glass')}`,
                    `execute if score ${m} xm_v matches ${ph} run playsound minecraft:block.beacon.power_select master @a ${x} ${F + 1} ${gz} 0.4 2`,
                    `execute if score ${m} xm_v matches ${(ph + on) % P} run ${glass('air')}`,
                    ...when(0, on)(ph).map(([a, b]) => `execute if score ${m} xm_v matches ${a}..${b} positioned ${lo + 0.1} ${F} ${gz - 0.3} if entity @a[tag=xm_in,dx=${(w - 1.2).toFixed(2)},dy=0.8,dz=0] positioned ${x + 0.5} ${F + 1} ${gz + 0.5} as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:zap`));
            }
            o.len = L; o.secs = 1.5 + count * 1.1;
            break;
        }
        // ---- rolls of wrapping paper rolling down the course at you, one after another: jump them ----
        case 'rollers': {
            const L = r.int(14, 18) + Math.round(d * 6);
            floorRow(lo, z, hi, z + L - 1);
            const travel = L - 1, t = Math.round(travel / sp(0.12, 0.2)), v = travel / t, pause = Math.round(26 - 12 * d);
            const steps = [{ d: [0, 0, -v], t }, { d: [0, 0, travel], t: 1, snap: true }, { d: [0, 0, 0], t: pause }];
            const bars = d < 0.5 ? 1 : 2, tot = t + 1 + pause;
            for (let j = 0; j < bars; j++) {
                const bid = `${id}b${j}`, off = Math.round(j * tot / bars + r.int(0, 8)) % tot;
                o.spawn.push(...paperRoll([id, bid], ...posAt([lo, F, z + L - 1], steps, off), w, ['red', 'green', 'blue', 'purple'][(j + n) % 4]), `scoreboard players set @e[tag=${bid}] xm_ph ${off}`);
                o.tick.push(...moveLines(bid, steps), `execute as @e[tag=${bid},tag=xm_main] at @s positioned ~0.1 ~-0.4 ~-0.1 if entity @a[tag=xm_in,dx=${(w - 1.2).toFixed(2)},dy=0,dz=0] positioned ~${(w / 2).toFixed(2)} ~0.7 ~0.5 as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:zap`);
            }
            o.len = L; o.secs = 2 + L / 5;
            break;
        }
        // ---- conveyor belt: presents ride the belt towards you. Jump the low ones, go round the others ----
        case 'conveyor': {
            const L = r.int(14, 18) + Math.round(d * 4);
            floorRow(lo, z, hi, z);
            const zb = z + 1;                                      // the belt: zb to zb+L-1
            o.blocks.push(`fill ${lo} ${F - 1} ${zb} ${hi} ${F - 1} ${zb + L - 1} ${B('gray_concrete')}`, `fill ${lo} ${F - 2} ${zb} ${hi} ${F - 2} ${zb + L - 1} ${B('iron_block')}`,
                `fill ${lo - 1} ${F - 1} ${zb} ${lo - 1} ${F - 1} ${zb + L - 1} ${B('yellow_concrete')}`, `fill ${hi + 1} ${F - 1} ${zb} ${hi + 1} ${F - 1} ${zb + L - 1} ${B('yellow_concrete')}`,
                ...[zb, zb + L - 1].map(zz => `fill ${lo - 1} ${F - 1} ${zz} ${hi + 1} ${F - 1} ${zz} ${B('black_concrete')}`));
            // the belt's stripes, sliding towards you
            const v = sp(0.06, 0.09), period = Math.round(2 / v);
            for (let k = 0; k < L; k += 2) {
                const sid = `${id}s`, tot = Math.round(period * L / 2), steps = [{ d: [0, 0, -v], t: tot - 1 }, { d: [0, 0, v * (tot - 1)], t: 1, snap: true }];
                const off = Math.round(k / 2 * period) % tot;
                o.spawn.push(display([id, sid, `${sid}${k}`], ...posAt([lo, F + 0.005, zb + L - 0.5], steps, off), 'black_concrete', w, 0.01, 0.5), `scoreboard players set @e[tag=${sid}${k}] xm_ph ${off}`);
                o.tick.push(...moveLines(`${sid}${k}`, steps));
            }
            // presents riding it: low (jump), or half the belt wide (go round)
            const count = 2 + Math.round(d * 2), pv = v * 1.6, pt = Math.round((L - 1) / pv), tot = pt + 1 + 6;
            for (let j = 0; j < count; j++) {
                const pid = `${id}p${j}`, low = j % 2 === 0, half = Math.ceil(w / 2), px = low ? lo : (r.chance(0.5) ? lo : hi - half + 1);
                const size = low ? [w, 0.6, 0.9] : [half, 1.5, 1.2];
                const steps = [{ d: [0, 0, -pv], t: pt }, { d: [0, 0, pt * pv], t: 1, snap: true }, { d: [0, 0, 0], t: 6 }];
                const off = Math.round(j * tot / count) % tot;
                o.spawn.push(...presentBox([id, pid], ...posAt([px, F, zb + L - 1.5], steps, off), size, PRESENT_COLS[(j + n) % PRESENT_COLS.length]), `scoreboard players set @e[tag=${pid}] xm_ph ${off}`);
                o.tick.push(...moveLines(pid, steps), hitBox(pid, ...size, `tag=${pid},tag=xm_main`, 'hit {p:2}'));
            }
            floorRow(lo, zb + L, hi, zb + L);
            o.len = L + 2; o.secs = 2 + L / 4;
            break;
        }
        // ---- parkour (see parkour() below). Along the course: a floor row at each end. Across from one
        // corner to the next (ctx.fr): the corners are the level's ----
        case 'ornaments': case 'gifthop': case 'chimneys': case 'shelves': case 'candypoles': case 'lighthop': case 'ferry': case 'sliders': {
            if (ctx.fr) { o.len = parkour(type, ctx, o); break; }
            floorRow(lo, z, hi, z);
            const len = parkour(type, { ...ctx, fr: { ox: x, oz: z + 1, ux: 0, uz: 1 } }, o);
            floorRow(lo, z + 1 + len, hi, z + 1 + len);
            o.len = len + 2;
            break;
        }
        // ---- the Yule log: a great log (holly and snow on it, red ribbons round it) on two candy cane arms,
        // swinging back and forth along the course from a beam on tall pylons. At the bottom it's right at
        // your feet: jump it. Swung up to either end it's over your head: run under it. It knocks you off ----
        case 'yulelog': {
            const count = d > 0.4 ? 2 : 1, R = 6, A = 56, P = Math.round(84 - 16 * d), gapz = 11;
            const L = count * gapz + 2;
            floorRow(lo, z, hi, z + L - 1);
            const cxw = (lo + hi + 1) / 2, hw = w / 2 + 0.5, py = F + 0.35 + R, beam = F + 7, px = Math.floor(cxw);
            for (let i = 0; i < count; i++) {
                const pz = z + 1 + Math.floor(gapz / 2) + i * gapz, lid = `${id}y${i}`;
                const off = (i ? Math.round(P / 2) + r.int(-5, 5) + P : r.int(0, P - 1)) % P;
                const pitch = +(A * Math.sin(2 * Math.PI * off / P)).toFixed(2);
                o.spawn.push(...yuleLog([id, lid], cxw, py, pz + 0.5, R, hw, pitch), `scoreboard players set @e[tag=${lid}] xm_ph ${off}`);
                o.tick.push(...swingLines(lid, P, A),
                    `execute as @e[tag=${lid},tag=xm_main] at @s rotated as @s positioned ^ ^-${R} ^ positioned ~-${hw} ~-0.65 ~-0.5 if entity @a[tag=xm_in,dx=${2 * hw - 1},dy=0,dz=0] positioned ~${hw} ~0.65 ~0.5 as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:hit {p:3}`,
                    ...[0, Math.round(P / 2)].map(k => `execute if entity @e[tag=${lid},tag=xm_main,scores={xm_ph=${k}}] run playsound minecraft:entity.player.attack.sweep master @a ${cxw} ${F + 1} ${pz} 0.8 0.5`));
                // the beam: across between two candy cane pylons, lights along it
                o.blocks.push(...stripes(px - 9, G, pz, beam, 1), ...stripes(px + 9, G, pz, beam, 1),
                    `fill ${px - 9} ${beam + 1} ${pz} ${px + 9} ${beam + 1} ${pz} ${B('spruce_leaves[persistent=true]')}`,
                    `fill ${px - 1} ${beam + 1} ${pz} ${px + 1} ${beam + 1} ${pz} ${B('gold_block')}`, `setblock ${px - 9} ${beam + 2} ${pz} ${B('gold_block')}`, `setblock ${px + 9} ${beam + 2} ${pz} ${B('gold_block')}`,
                    ...[-7, -4, 4, 7].map(k => `setblock ${px + k} ${beam + 1} ${pz} ${B(k % 2 ? 'ochre_froglight' : 'pearlescent_froglight')}`));
            }
            o.tall.push([z, z + L]);
            o.len = L; o.secs = 1.5 + count * 1.6;
            break;
        }
    }
    return o;
}

// ---------- the legs of the course ----------
// A leg goes one way (ux uz: one of them is ±1) from (ox, oz). In its terms, a: how far along it, b: across.
const at = (fr, a, b) => [fr.ox + fr.ux * a + Math.abs(fr.uz) * b, fr.oz + fr.uz * a + Math.abs(fr.ux) * b];
// a box in the leg's terms (a1..a2 along, b1..b2 across) in the world's: [x1, z1, x2, z2]
function legBox(fr, a1, b1, a2, b2) {
    const [p, q] = at(fr, a1, b1), [u, v] = at(fr, a2, b2);
    return [Math.min(p, u), Math.min(q, v), Math.max(p, u), Math.max(q, v)];
}

// ---------- parkour ----------
// From a = 0 on (where you jump from is just before it) to the landing (returned: where it starts).
// The hops get harder: longer gaps, single-block tops, jumps up and round corners. Never more than you can
// jump: a gap (empty blocks between) of 2 at most going up a block, 3 level, 4 going down (later on).
// ferry: a sleigh that takes you over, and back for the next go; sliders: sleighs sliding from side to
// side across the course, one after another; lighthop: giant Christmas lights that go out and come back
function parkour(type, ctx, o) {
    const { d, r, n, fr } = ctx, across = fr.uz === 0;
    const bmin = across ? -1 : -3, bmax = across ? 1 : 3, room = ctx.room ?? 99;
    const W = (a1, b1, a2, b2) => legBox(fr, a1, b1, a2, b2);
    if (type === 'sliders' && across) type = 'ferry';
    switch (type) {
        case 'ornaments': {
            // giant baubles over the drop: jump from the top of one to the next
            const count = r.int(3, 4) + (d > 0.55 ? 1 : 0);
            let a = -1, cb = 0, k = 0;
            for (let i = 0; i < count; i++) {
                const gap = r.int(1, 2) + (d > 0.6 ? 1 : 0), ca = a + gap + 3;
                if (ca + 4 > room) break;
                const cy = F - 3, col = ['red', 'blue', 'purple', 'lime', 'cyan', 'yellow'][(i + n) % 6];
                if (i && !across) cb = Math.max(-3, Math.min(3, cb + r.int(-2, 2)));
                for (let da = -2; da <= 2; da++) for (let dy = -2; dy <= 2; dy++) for (let db = -2; db <= 2; db++) {
                    if (da * da + dy * dy + db * db > 5.5) continue;
                    const [bx, bz] = at(fr, ca + da, cb + db);
                    o.blocks.push(`setblock ${bx} ${cy + dy} ${bz} ${B(dy === 0 ? 'white_concrete' : `${col}_concrete`)}`);
                }
                const [gx, gz] = at(fr, ca, cb);
                o.blocks.push(`setblock ${gx} ${cy + 2} ${gz} ${B('gold_block')}`, `setblock ${gx} ${cy - 3} ${gz} ${B('gold_block')}`, `fill ${gx} ${cy - 6} ${gz} ${gx} ${cy - 4} ${gz} ${B('iron_chain')}`);
                a = ca + 1; k++;
            }
            o.secs = 1.2 + k * 1.0;
            return a + 1 + (d > 0.6 ? 2 : 1);
        }
        case 'ferry': {
            // a sleigh (or two, with a chimney between) going over and back, resting at each end
            const two = d > 0.45 && r.chance(0.6), size = d > 0.7 ? 2 : 3;
            const legs = two ? [r.int(4, 5) + (d > 0.7 ? 1 : 0), r.int(4, 5) + (d > 0.7 ? 1 : 0)] : [Math.min(room - 6, r.int(8, 10) + (d > 0.5 ? 1 : 0))];
            let a = 0, k = 0;
            for (const dist of legs) {
                const pid = `${o.id}f${k}`, v = +(0.15 + 0.07 * d).toFixed(3), T = Math.round(dist / v), rest = Math.round(24 - 10 * d);
                const [x1, z1] = W(a, -1, a + size - 1, 1);
                platform(o, pid, { x1, z1, sx: across ? size : 3, sz: across ? 3 : size, dir: [fr.ux, fr.uz], dist, T, rest, phase: k ? r.int(0, 2 * (T + rest) - 1) : 0, look: slideLook(ctx.zone.key, k + n) });
                a += size + dist;
                if (k === 0 && two) {
                    // a chimney between them (2 along, the middle of the leg), smoke from it
                    const [cx1, cz1, cx2, cz2] = W(a, 0, a + 1, 1);
                    o.blocks.push(`fill ${cx1} ${F - 6} ${cz1} ${cx2} ${F - 1} ${cz2} ${B('bricks')}`, `fill ${cx1} ${F - 1} ${cz1} ${cx2} ${F - 1} ${cz2} ${B('stone_bricks')}`);
                    a += 2;
                }
                k++;
            }
            o.secs = 2 + k * 3;
            return a;
        }
        case 'sliders': {
            // sleighs going from side to side across the course, one after another: hop from one to the next
            const lanes = 3 + (d > 0.5 ? 1 : 0), K = 3, v = +(0.1 + 0.07 * d).toFixed(3), T = Math.round(2 * K / v), rest = Math.round(12 - 6 * d);
            const lag = d < 0.45 ? 0 : Math.round(T * (0.18 + 0.15 * d));
            let a = 0;
            for (let i = 0; i < lanes; i++) {
                a += i ? 1 + (d > 0.35 && r.chance(0.5) ? 1 : 0) : 1;
                const [x1, z1] = W(a, -1 - K, a + 1, 1 - K);
                platform(o, `${o.id}s${i}`, { x1, z1, sx: 3, sz: 2, dir: [1, 0], dist: 2 * K, T, rest, phase: (i * lag) % (2 * (T + rest)), look: slideLook(ctx.zone.key, i + n) });
                a += 2;
            }
            o.secs = 2 + lanes * 1.2;
            return a + 1;
        }
        default: {
            // hops: presents (gifthop), chimneys up out of a snowy roof, shelves on posts, peppermint sticks
            // (candypoles), and giant Christmas lights going on and off (lighthop)
            const path = hopPath(type, ctx, bmin, bmax, room);
            if (type === 'chimneys') o.blocks.push(...roofUnder(fr, 0, path.end - 1, across ? 2 : 4));
            const P = Math.round(56 - 16 * d), lag = Math.round(P * 0.2);
            path.tops.forEach((p, i) => {
                const [x1, z1, x2, z2] = W(p.a, p.b, p.a + p.s - 1, p.b + p.s - 1), top = F - 1 + p.h;
                o.blocks.push(...hopBlock(type, { x1, z1, x2, z2, top }, i, n));
                if (type === 'chimneys' && i % 3 === 1) {
                    o.tick.push(`execute if score #m10 xm_v matches 0 run particle minecraft:campfire_cosy_smoke ${(x1 + x2 + 1) / 2} ${top + 1.3} ${(z1 + z2 + 1) / 2} 0.1 0.1 0.1 0.01 1 force`);
                    ctx.periods.add(10);
                }
                if (type === 'lighthop') {
                    // on, then off for a moment (the dark lamp), then gone, then back on: one after another down the line
                    const bulb = ['ochre_froglight', 'verdant_froglight', 'pearlescent_froglight', 'redstone_lamp[lit=true]'][(i + n) % 4];
                    const fillTop = b => `fill ${x1} ${top} ${z1} ${x2} ${top} ${z2} ${B(b)}`, ph = (i * lag) % P, tt = k => (Math.round(k) + ph) % P;
                    o.tick.push(`execute if score #m${P} xm_v matches ${tt(P * 0.62)} run ${fillTop('redstone_lamp')}`,
                        `execute if score #m${P} xm_v matches ${tt(P * 0.8)} run ${fillTop('air')}`,
                        `execute if score #m${P} xm_v matches ${tt(P * 0.8)} run particle minecraft:end_rod ${(x1 + x2 + 1) / 2} ${top + 0.5} ${(z1 + z2 + 1) / 2} 0.3 0.2 0.3 0.02 6 force`,
                        `execute if score #m${P} xm_v matches ${tt(0)} run ${fillTop(bulb)}`);
                    o.spawn.push(fillTop(bulb));
                    ctx.periods.add(P);
                }
            });
            o.secs = 1 + path.tops.length * (type === 'lighthop' ? 0.75 : 0.6);
            return path.end;
        }
    }
}
// the tops of a hop path: { a, b, h (up from the course), s (size) }, and where the landing is
function hopPath(type, ctx, bmin, bmax, room) {
    const { d, r } = ctx;
    const count = (type === 'candypoles' ? 6 : 5) + Math.round(d * 2) + r.int(0, 1);
    const tops = [], hard = d > 0.3, harder = d > 0.6;
    let far = -1, pb = 0, ph = 0;
    for (let i = 0; i < count; i++) {
        const size = type === 'candypoles' ? 1 : type === 'shelves' ? 2 : d < 0.2 ? 2 : r.chance(0.35 + d * 0.4) ? 1 : 2;
        let dh = type === 'gifthop' || type === 'lighthop' ? (r.chance(0.35) ? r.pick([-1, 1]) : 0) : r.pick([-1, 0, 1, 1]);
        if (type === 'shelves') dh = i < count / 2 ? 1 : -1;
        if (ph + dh > 3) dh = -1;
        if (ph + dh < 0) dh = r.chance(0.5) ? 1 : 0;
        let gap = dh > 0 ? r.int(1, hard ? 2 : 1) : dh === 0 ? r.int(hard ? 2 : 1, hard ? 3 : 2) : r.int(2, harder && size === 2 ? 4 : 3);
        if (type === 'candypoles') gap = dh > 0 ? r.int(1, hard ? 2 : 1) : r.int(1, hard ? 3 : 2);
        // not two long ones in a row (mostly)
        if (gap >= 3 && tops.length && tops[tops.length - 1].gap >= 3 && r.chance(0.6)) gap = 2;
        const shift = gap >= 4 ? 0 : gap === 3 ? r.int(-1, 1) : r.int(-2, 2);
        const nb = Math.max(bmin, Math.min(bmax - size + 1, pb + shift)), na = far + gap + 1;
        if (na + size + 3 > room && tops.length >= 3) break;
        tops.push({ a: na, b: nb, h: ph + dh, s: size, gap });
        far = na + size - 1; pb = nb; ph += dh;
    }
    // down onto the landing: from up high it's a drop, from low a short hop
    return { tops, end: far + 1 + (ph >= 2 ? 2 : r.int(1, 2)) };
}
function hopBlock(type, p, i, n) {
    const { x1, z1, x2, z2, top } = p;
    const out = [];
    if (type === 'gifthop') {
        const col = PRESENT_COLS[(i + n) % PRESENT_COLS.length];
        out.push(`fill ${x1} ${top - 2} ${z1} ${x2} ${top} ${z2} ${B(col)}`, `fill ${x1} ${top - 1} ${z1} ${x2} ${top - 1} ${z2} ${B('yellow_wool')}`);
        if (x2 > x1) out.push(`setblock ${x1} ${top} ${z1} ${B('yellow_wool')}`, `setblock ${x2} ${top} ${z2} ${B('yellow_wool')}`);
    } else if (type === 'chimneys') {
        out.push(`fill ${x1} ${F - 5} ${z1} ${x2} ${top} ${z2} ${B('bricks')}`, `fill ${x1} ${top} ${z1} ${x2} ${top} ${z2} ${B('stone_bricks')}`,
            `fill ${x1} ${top + 1} ${z1} ${x2} ${top + 1} ${z2} ${B('snow[layers=1]')}`);
    } else if (type === 'shelves') {
        out.push(`fill ${x1} ${top} ${z1} ${x2} ${top} ${z2} ${B('spruce_planks')}`, `fill ${x1} ${top - 1} ${z1} ${x2} ${top - 1} ${z2} ${B('stripped_spruce_wood')}`,
            `fill ${x1} ${F - 6} ${z1} ${x1} ${top - 2} ${z1} ${B('spruce_fence')}`, `fill ${x2} ${F - 6} ${z2} ${x2} ${top - 2} ${z2} ${B('spruce_fence')}`,
            // a toy under each shelf (a little block toy hanging from it)
            `setblock ${x1} ${top - 2} ${z2} ${B(['red_wool', 'lime_wool', 'blue_wool', 'yellow_wool'][i % 4])}`);
    } else if (type === 'lighthop') {
        // a giant Christmas light: the bulb (the top), its cap, a chain up from it and a little lantern under
        const bulb = ['ochre_froglight', 'verdant_froglight', 'pearlescent_froglight', 'redstone_lamp[lit=true]'][(i + n) % 4];
        out.push(`fill ${x1} ${top} ${z1} ${x2} ${top} ${z2} ${B(bulb)}`, `fill ${x1} ${top - 1} ${z1} ${x2} ${top - 1} ${z2} ${B('gold_block')}`,
            `setblock ${x1} ${top - 2} ${z1} ${B('iron_chain')}`, `setblock ${x1} ${top - 3} ${z1} ${B('lantern[hanging=true]')}`);
    } else {
        // a peppermint stick: red and white stripes all the way down, white on top
        for (let y = F - 7; y <= top; y++) out.push(`setblock ${x1} ${y} ${z1} ${B((y - top) % 2 === 0 ? 'white_concrete' : 'red_concrete')}`);
    }
    return out;
}
// a snowy roof under the chimneys (well below the course: landing on it is a fall), on a little house
function roofUnder(fr, a1, a2, half) {
    const out = [];
    for (let k = 0; k <= half; k++) {
        const y = F - 5 - Math.floor(k / 2);
        for (const b of k ? [-k, k] : [0]) {
            const [x1, z1, x2, z2] = legBox(fr, a1, b, a2, b);
            out.push(`fill ${x1} ${y} ${z1} ${x2} ${y} ${z2} ${B('snow_block')}`, `fill ${x1} ${y - 1} ${z1} ${x2} ${y - 1} ${z2} ${B('dark_oak_planks')}`);
        }
    }
    // the house: walls down to the ground, windows lit inside
    const eave = F - 6 - Math.floor(half / 2), [hx1, hz1, hx2, hz2] = legBox(fr, a1, -half + 1, a2, half - 1);
    out.push(`fill ${hx1} ${G} ${hz1} ${hx2} ${eave - 1} ${hz2} ${B('spruce_planks')} hollow`);
    for (let y = G + 2; y < eave - 2; y += 4) for (let a = a1 + 1; a < a2; a += 3) for (const b of [-half + 1, half - 1]) {
        const [wx, wz] = at(fr, a, b), [ix, iz] = at(fr, a, b > 0 ? b - 1 : b + 1);
        out.push(`fill ${wx} ${y} ${wz} ${wx} ${y + 1} ${wz} ${B('yellow_stained_glass')}`, `setblock ${ix} ${y} ${iz} ${B('light[level=13]')}`);
    }
    return out;
}

// ---------- moving platforms ----------
// A sleigh you can stand on: a block display (its corner at x1, z1, its top level with the course), sx by sz,
// going dist blocks one way (dir) in T ticks and back, resting at each end. Invisible barriers under it
// follow it (a block at a time, every block it's over), and it takes you with it while you're on it.
function platform(o, pid, { x1, z1, sx, sz, dir, dist, T, rest, phase, look }) {
    const v = dist / T, dv = [dir[0] * v, 0, dir[1] * v];
    const steps = [{ t: rest, d: [0, 0, 0] }, { t: T, d: dv }, { t: rest, d: [0, 0, 0] }, { t: T, d: dv.map(q => -q) }];
    const tot = 2 * (rest + T), p0 = [x1, F - 1, z1], ax = dir[0] ? 0 : 2, len = ax ? sz : sx;
    // (where it is at the end of the tick its count is k)
    const pos = k => posAt(p0, steps, k + 1);
    const cells = k => { const c = pos(k)[ax]; return [Math.floor(c + 0.01), Math.ceil(c + len - 0.01) - 1]; };
    const row = ([c1, c2], b) => ax ? `fill ${x1} ${F - 1} ${c1} ${x1 + sx - 1} ${F - 1} ${c2} ${B(b)}` : `fill ${c1} ${F - 1} ${z1} ${c2} ${F - 1} ${z1 + sz - 1} ${B(b)}`;
    const span = [Math.min(cells(0)[0], ...Array.from({ length: tot }, (_, k) => cells(k)[0])), Math.max(...Array.from({ length: tot }, (_, k) => cells(k)[1]))];
    const st = pos(phase);
    o.spawn.push(`${row(span, 'air')} replace minecraft:barrier`, row(cells(phase), 'barrier'),
        ...model([o.id, pid], st[0], st[1], st[2], look(sx, sz)), `scoreboard players set @e[tag=${pid}] xm_ph ${phase}`);
    o.tick.push(...moveLines(pid, steps));
    // you ride along
    let a = 0;
    for (const s of steps) {
        if (s.d.some(q => q)) o.tick.push(`execute as @e[tag=${pid},tag=xm_main,scores={xm_ph=${a}..${a + s.t - 1}}] at @s positioned ~-0.3 ~0.9 ~-0.3 as @a[tag=xm_in,dx=${+(sx - 0.4).toFixed(2)},dy=0.2,dz=${+(sz - 0.4).toFixed(2)}] at @s run tp @s ~${+s.d[0].toFixed(4)} ~ ~${+s.d[2].toFixed(4)}`);
        a += s.t;
    }
    // the barriers under it, as it gets to each new block
    for (let k = 0; k < tot; k++) {
        const [a1, a2] = cells((k + tot - 1) % tot), [b1, b2] = cells(k);
        if (a1 === b1 && a2 === b2) continue;
        const when = `execute if entity @e[tag=${pid},tag=xm_main,scores={xm_ph=${k}}] run `;
        if (a1 < b1) o.tick.push(when + `${row([a1, Math.min(a2, b1 - 1)], 'air')} replace minecraft:barrier`);
        if (a2 > b2) o.tick.push(when + `${row([Math.max(a1, b2 + 1), a2], 'air')} replace minecraft:barrier`);
        o.tick.push(when + row([b1, b2], 'barrier'));
    }
    return span;
}
// what the sleighs look like (sx by sz, a block deep): a sleigh, a present, a cookie, a block of ice
function slideLook(zone, i) {
    const kind = { wrap: 'present', dock: 'present', ginger: 'cookie', glass: 'ice', teddy: 'present' }[zone] || 'sleigh';
    return (sx, sz) => {
        if (kind === 'present') {
            const col = PRESENT_COLS[i % PRESENT_COLS.length];
            return [[col, 0, 0, 0, sx, 1, sz], ['yellow_wool', sx / 2 - 0.15, -0.01, -0.01, 0.3, 1.02, sz + 0.02], ['yellow_wool', -0.01, -0.01, sz / 2 - 0.15, sx + 0.02, 1.02, 0.3]];
        }
        if (kind === 'cookie') {
            const out = [['orange_terracotta', 0, 0.1, 0, sx, 0.9, sz], ['brown_terracotta', 0.1, 0, 0.1, sx - 0.2, 0.12, sz - 0.2]];
            for (let x = 0.4; x < sx - 0.2; x += 0.9) for (let z = 0.4; z < sz - 0.2; z += 0.9) out.push(['white_concrete', x, 0.995, z, 0.22, 0.02, 0.22]);
            return out;
        }
        if (kind === 'ice') return [['packed_ice', 0, 0, 0, sx, 1, sz], ['snow_block', -0.01, 0.9, -0.01, sx + 0.02, 0.11, 0.18], ['snow_block', -0.01, 0.9, sz - 0.17, sx + 0.02, 0.11, 0.18], ['light_blue_stained_glass', 0.1, -0.25, 0.1, sx - 0.2, 0.25, sz - 0.2]];
        // a sleigh: red, gold trim round the top, curly gold runners under it
        return [['red_concrete', 0, 0.05, 0, sx, 0.95, sz],
            ['gold_block', -0.02, 0.9, -0.02, sx + 0.04, 0.12, 0.1], ['gold_block', -0.02, 0.9, sz - 0.08, sx + 0.04, 0.12, 0.1],
            ['gold_block', -0.02, 0.9, -0.02, 0.1, 0.12, sz + 0.04], ['gold_block', sx - 0.08, 0.9, -0.02, 0.1, 0.12, sz + 0.04],
            ['gold_block', 0.25, -0.2, 0.25, sx - 0.5, 0.1, 0.1], ['gold_block', 0.25, -0.2, sz - 0.35, sx - 0.5, 0.1, 0.1],
            ['white_concrete', 0.1, 0.4, -0.02, sx - 0.2, 0.1, 0.03], ['white_concrete', 0.1, 0.4, sz - 0.01, sx - 0.2, 0.1, 0.03]];
    };
}
// the Yule log on its arms (the pivot at x y z, R down to the log's middle, hw: half its length)
function yuleLog(tags, x, y, z, R, hw, pitch) {
    const parts = [
        ['spruce_log[axis=x]', -hw, -R - 0.35, -0.35, 2 * hw, 0.7, 0.7],
        ['snow_block', -hw + 0.4, -R + 0.32, -0.24, 2 * hw - 0.8, 0.08, 0.48],
        ['red_wool', -hw / 2 - 0.15, -R - 0.37, -0.37, 0.3, 0.74, 0.74], ['red_wool', hw / 2 - 0.15, -R - 0.37, -0.37, 0.3, 0.74, 0.74],
        // holly with berries on top, in the middle
        ['spruce_leaves[persistent=true]', -0.6, -R + 0.28, -0.25, 1.2, 0.14, 0.5],
        ['red_concrete', -0.25, -R + 0.4, -0.05, 0.12, 0.12, 0.12], ['red_concrete', 0.05, -R + 0.4, 0.08, 0.12, 0.12, 0.12], ['red_concrete', -0.05, -R + 0.4, -0.18, 0.12, 0.12, 0.12],
        // the axle at the top
        ['gold_block', -hw - 0.4, -0.25, -0.25, 2 * hw + 0.8, 0.5, 0.5],
    ];
    // the arms: candy canes down from the axle to the log's ends
    for (const ex of [-hw - 0.3, hw + 0.05]) for (let k = 0, yy = -R - 0.1; yy < -0.2; k++, yy += 0.75)
        parts.push([k % 2 ? 'white_concrete' : 'red_concrete', ex, yy, -0.13, 0.25, Math.min(0.75, -0.2 - yy), 0.26]);
    return model(tags, x, y, z, parts, { yaw: 0, pitch });
}

// ---------- level 100: the Great Tree ----------
// A giant Christmas tree in the middle of the valley: eight tiers of snowy branches, covered in lights,
// glowing baubles and icicles, a star on top. The way up is a garland wound round the outside of it,
// two and a bit times round: candy-striped tinsel stairs, and between them hops across hanging baubles,
// giant light bulbs (some flicker out: red, then gone) and candy canes. Presents pop out of the branches
// across the garland and big glass baubles swing along it. The branches are prickly: land in them and
// you're off. Santa's sleigh is parked on a balcony near the top, under the star: get to it and you've won.
const TREE = { R: 18, H: 66, tiers: 8, flare: 2.0, plaza: 23 };
// the tree's blocks you can't stand on (the branches, the snow on them, its lights and baubles)
const TREE_LIGHTS = ['redstone_lamp[lit=true]', 'shroomlight', 'sea_lantern', 'glowstone'];
const TREE_GLASS = ['red', 'blue', 'purple', 'light_blue', 'orange', 'magenta', 'yellow', 'white'];
const TREE_TAG = ['spruce_leaves', 'spruce_log', 'snow', 'end_rod', 'redstone_lamp', 'shroomlight', 'sea_lantern', 'glowstone', ...TREE_GLASS.map(c => `${c}_stained_glass`)];
function tower(ctx, z0) {
    const { n, x, r } = ctx, T = TREE;
    const id = `o${n}_tower`, cx = ORIGIN_X, cz = z0 + 4 + T.plaza, ax = cx + 0.5, az = cz + 0.5;
    const o = { id, type: 'tower', blocks: [], spawn: [], tick: [], reroll: [], fns: {}, len: 0, secs: 90, tall: [] };
    const hash = (a, b, c) => { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const LEAF = 'spruce_leaves[persistent=true]';
    const put = (px, py, pz, b) => o.blocks.push(`setblock ${px} ${py} ${pz} ${B(b)}`);
    const Y = h => F - 1 + h;                       // the block you stand on, at height h (the plaza: 0)
    const Rc = h => T.R * (1 - h / T.H);             // the cone
    const tierH = T.H / T.tiers;
    // the branches: each tier flares out at the bottom (its branch tips), in lobes round the tree
    const leafR = (h, th) => {
        const t = Math.floor(h / tierH), u = (h - t * tierH) / tierH;
        return Rc(h) + T.flare * (1 - u) ** 2 - 0.5 + 0.8 * (1 - u) * Math.max(0, Math.cos(10 * th + t * 1.9));
    };
    const Rm = h => Rc(h) + 3;                       // the middle of the garland, out past the branch tips
    const cell = (rad, th) => [Math.floor(ax + rad * Math.cos(th)), Math.floor(az + rad * Math.sin(th))];

    // ---- the way up first (the tree's dressing keeps clear of it) ----
    const route = new Map();                          // "x,z" -> heights the way passes over it at
    const near = (px, py, pz, m = 2) => {
        for (let dx = -m; dx <= m; dx++) for (let dz = -m; dz <= m; dz++)
            for (const h of route.get(`${px + dx},${pz + dz}`) || []) if (py >= Y(h) - 3 && py <= Y(h) + 6) return true;
        return false;
    };
    const clear = new Map(), ways = [], tops = [];    // the air over the way; the way's blocks; its tops (for checks)
    const claim = (px, pz, h) => {
        const k = `${px},${pz}`, a = route.get(k) || [];
        if (a.some(v => Math.abs(v - h) < 6)) return false;
        a.push(h); route.set(k, a); clear.set(`${k},${h}`, [px, pz, h]);
        return true;
    };
    const corridor = (th, h) => {
        for (let off = 1.4; off <= 4.61; off += 0.4) {
            const [px, pz] = cell(Rc(h) + off, th), k = `${px},${pz},${h}`;
            if (!clear.has(k)) clear.set(k, [px, pz, h]);
        }
    };
    // walking the way: the angle goes round as you go along (by the garland's radius where you are)
    const startAt = [x + 0.5, cz - Math.sqrt(Math.max(0, T.plaza ** 2 - (x - cx) ** 2)) + 2];
    let th = Math.atan2(startAt[1] - az, startAt[0] - ax) + 3 / Rm(0), hc = 0;
    const along = (len, hOf) => {
        const out = [];
        for (let t = 0; t < len; t += 0.25) { const h = hOf(t); out.push({ t, th, h }); th += 0.25 / Rm(h); }
        return out;
    };
    const at = (samples, t) => samples[Math.min(samples.length - 1, Math.round(t / 0.25))].th;
    const BP = 60, GIFT_COLS = ['red', 'blue', 'purple', 'lime', 'cyan', 'yellow'];
    let bulbN = 0, hazards = 0;
    const lights = [];
    const segs = [
        { k: 'garland', len: 14, rise: 3 },
        { k: 'baubles', n: 4 },
        { k: 'garland', len: 12, rise: 3, punch: 1 },
        { k: 'bulbs', n: 5, blink: [1, 3] },
        { k: 'garland', len: 12, rise: 2, swing: 1 },
        { k: 'canes', n: 6 },
        { k: 'garland', len: 9, rise: 2 },
        { k: 'baubles', n: 5 },
        { k: 'garland', len: 12, rise: 3, punch: 2 },
        { k: 'bulbs', n: 5, blink: [0, 2, 4] },
        { k: 'garland', len: 13, rise: 2, swing: 2 },
        { k: 'canes', n: 6 },
        { k: 'garland', len: 10, rise: 3 },
    ];
    // the gap between two lots of blocks ([x, z] each), edge to edge
    const gapOf = (A, C) => Math.min(...A.flatMap(([x1, z1]) => C.map(([x2, z2]) => Math.hypot(Math.max(0, Math.abs(x1 - x2) - 1), Math.max(0, Math.abs(z1 - z2) - 1)))));
    const OFFS = [1.8, 2.4, 3.0, 3.6, 4.2];
    let lastCells = null;                             // where the bit before ended (after hops: the last piece)
    segs.forEach((sg, si) => {
        const h0 = si === 0 ? 0 : hc + 1;
        if (sg.k === 'garland') {
            // after hops: start two blocks on from the last one
            if (lastCells) for (let k = 0; k < 40 && gapOf(lastCells, OFFS.map(off => cell(Rc(h0) + off, th))) < 1.9; k++) th += 0.25 / Rm(h0);
            // tinsel stairs: candy-striped, a gold edge, a step up every few blocks
            const per = sg.len / (sg.rise + 1), smp = along(sg.len, t => h0 + Math.min(sg.rise, Math.floor(t / per)));
            for (const p of smp) {
                corridor(p.th, p.h);
                for (const off of OFFS) {
                    const [px, pz] = cell(Rc(p.h) + off, p.th);
                    if (claim(px, pz, p.h)) { ways.push([px, Y(p.h), pz, off > 4 ? 'gold_block' : p.h % 2 ? 'red_concrete' : 'white_concrete']); tops.push([px, Y(p.h), pz, si]); }
                }
                if (p.t % 3 === 0) lights.push([...cell(Rm(p.h), p.th), Y(p.h) + 3]);
            }
            // present punchers out of the branches, right across it
            for (let k = 1; k <= (sg.punch || 0); k++) {
                const p = smp[Math.floor(smp.length * k / (sg.punch + 1))], ux = Math.cos(p.th), uz = Math.sin(p.th);
                const gid = `${id}g${hazards++}`, G2 = 1.4, rest = Rc(p.h) + 0.3, reach = 4.7, y = F + p.h + 0.15;
                const out = 5, back = Math.round(reach / 0.15), wait = 24 + r.int(0, 10);
                const st = [{ d: [0, 0, 0], t: wait }, { d: [ux * reach / out, 0, uz * reach / out], t: out }, { d: [0, 0, 0], t: 6 }, { d: [-ux * reach / back, 0, -uz * reach / back], t: back }];
                const off = r.int(0, wait + out + 6 + back - 1);
                const gc = [ax + ux * rest - G2 / 2, y, az + uz * rest - G2 / 2];
                o.spawn.push(...presentBox([id, gid], ...posAt(gc, st, off), G2, PRESENT_COLS[hazards % PRESENT_COLS.length]), `scoreboard players set @e[tag=${gid}] xm_ph ${off}`);
                o.tick.push(...moveLines(gid, st), hitBox(gid, G2, G2, G2, `tag=${gid},tag=xm_main`, 'hit {p:3}'));
            }
            // big glass baubles swinging along it, from branches over it
            for (let k = 1; k <= (sg.swing || 0); k++) {
                const p = smp[Math.floor(smp.length * k / (sg.swing + 1))], rm = Rm(p.h);
                const bid = `${id}b${hazards++}`, arm = 6, P = 66 - 6 * k, A = 50, py = F + p.h + 0.9 + arm;
                const phase = r.int(0, P - 1), pitch = +(A * Math.sin(2 * Math.PI * phase / P)).toFixed(2);
                const yaw = +(p.th * 180 / Math.PI).toFixed(2), bx = ax + rm * Math.cos(p.th), bz = az + rm * Math.sin(p.th);
                o.spawn.push(...bauble([id, bid], bx, py, bz, arm, pitch, GIFT_COLS[hazards % GIFT_COLS.length], yaw), `scoreboard players set @e[tag=${bid}] xm_ph ${phase}`);
                o.tick.push(...swingLines(bid, P, A),
                    `execute as @e[tag=${bid},tag=xm_main] at @s rotated as @s positioned ^ ^-${arm} ^ positioned ~-0.95 ~-0.95 ~-0.95 if entity @a[tag=xm_in,dx=0.9,dy=0.9,dz=0.9] positioned ~0.95 ~0.95 ~0.95 as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:hit {p:3}`,
                    `execute if entity @e[tag=${bid},tag=xm_main,scores={xm_ph=${Math.round(P / 2)}}] run playsound minecraft:entity.player.attack.sweep master @a ${bx.toFixed(1)} ${F + p.h + 1} ${bz.toFixed(1)} 0.7 0.6`);
                // the branch it hangs from: a log out of the tree, a lamp on the end
                const yb = Math.floor(py) + 1;
                for (let rr = Rc(yb - F) - 1.5; rr <= rm + 0.5; rr += 0.4) { const [px, pz] = cell(rr, p.th); put(px, yb, pz, 'spruce_log'); }
                const [ex, ez] = cell(rm + 0.9, p.th);
                put(ex, yb, ez, 'shroomlight');
            }
            hc = h0 + sg.rise;
            lastCells = smp.filter(p => p.t >= sg.len - 1).flatMap(p => OFFS.map(off => cell(Rc(p.h) + off, p.th)));
            return;
        }
        // the hops: pieces round the garland's middle, two blocks apart, a block up each (canes: every other)
        const one = sg.k === 'canes', sp = one ? 3 : 4.2, first = one ? 3 : 3.75, len = first * 2 + (sg.n - 1) * (sp + 1);
        const hOf = i => one ? h0 + Math.floor(i / 2) : h0 + i;
        const iOf = t => Math.max(0, Math.min(sg.n - 1, Math.round((t - first) / sp)));
        const smp = along(len, t => hOf(iOf(t)));
        for (const p of smp) { corridor(p.th, p.h); if (p.t % 3 === 0) lights.push([...cell(Rm(p.h), p.th), Y(p.h) + 3]); }
        // each piece's blocks (a square round the garland's middle), and the gap between two
        const piece = (t, h) => {
            const a = at(smp, t), px = ax + Rm(h) * Math.cos(a), pz = az + Rm(h) * Math.sin(a);
            const xs = one ? [Math.floor(px)] : [Math.round(px) - 1, Math.round(px)], zs = one ? [Math.floor(pz)] : [Math.round(pz) - 1, Math.round(pz)];
            return xs.flatMap(qx => zs.map(qz => [qx, qz]));
        };
        let tPrev = one ? -0.5 : -1, prev = lastCells;
        for (let i = 0; i < sg.n; i++) {
            const h = hOf(i), y = Y(h);
            // two blocks from the last one (the squares are lined up with the world, not the garland: so
            // it's found by moving along till the gap's right)
            let t = first;
            if (prev) {
                let best = null;
                for (let c = tPrev + (one ? 1.5 : 2.5); c < tPrev + sp + 3; c += 0.25) {
                    const gp = gapOf(prev, piece(c, h)), score = gp >= 1.9 && gp <= 2.4 ? 0 : gp < 1.4 ? 99 : Math.abs(gp - 2.1);
                    if (!best || score < best[0]) best = [score, c];
                    if (!score) break;
                }
                t = best[1];
            }
            const cs = piece(t, h);
            tPrev = t; prev = cs;
            for (const [qx, qz] of cs) { claim(qx, qz, h); tops.push([qx, y, qz, si, i]); }
            if (sg.k === 'baubles') {
                // a hanging bauble: a gold cap (you stand on that), a colourful ball under it
                const col = GIFT_COLS[(i + si) % GIFT_COLS.length];
                for (const [qx, qz] of cs) ways.push([qx, y, qz, 'gold_block'], [qx, y - 1, qz, `${col}_concrete`], [qx, y - 2, qz, `${col}_concrete`], [qx, y - 3, qz, `${col}_concrete_powder`]);
            } else if (sg.k === 'canes') {
                for (const [qx, qz] of cs) for (let k = 0; k < 5; k++) ways.push([qx, y - k, qz, k % 2 ? 'white_concrete' : 'red_concrete']);
            } else {
                // a giant fairy light: a glowing bulb on a dark socket
                const bulb = ['ochre_froglight', 'verdant_froglight', 'pearlescent_froglight'][(bulbN++) % 3];
                const back = [];
                for (const [qx, qz] of cs) { back.push([qx, y, qz, bulb], [qx, y - 1, qz, bulb], [qx, y - 2, qz, 'black_concrete']); }
                if ((sg.blink || []).includes(i)) {
                    // this one flickers out: red, then gone, then back
                    const nm = `l${si}_${i}`, when = (si * 17 + i * 23) % BP;
                    const set = b => `function xmas:${ctx.fnBase}/${id}_${nm}_${b}`;
                    o.fns[`${nm}_red`] = back.map(([qx, qy, qz]) => `setblock ${qx} ${qy} ${qz} ${B('red_concrete')}`);
                    o.fns[`${nm}_air`] = back.map(([qx, qy, qz]) => `setblock ${qx} ${qy} ${qz} ${B('air')}`);
                    o.fns[`${nm}_back`] = back.map(([qx, qy, qz, b]) => `setblock ${qx} ${qy} ${qz} ${B(b)}`);
                    o.tick.push(`execute if score #m${BP} xm_v matches ${when} run ${set('red')}`,
                        `execute if score #m${BP} xm_v matches ${(when + 15) % BP} run ${set('air')}`,
                        `execute if score #m${BP} xm_v matches ${(when + 37) % BP} run ${set('back')}`);
                    o.spawn.push(set('back'));
                    ctx.periods.add(BP);
                }
                ways.push(...back);
            }
        }
        // the next bit starts two blocks on from the last piece
        th = at(smp, tPrev); lastCells = prev;
        hc = hOf(sg.n - 1);
    });
    // where the way ends: the balcony with Santa's sleigh on it, out from the tree on a big branch
    const hTop = hc, yTop = Y(hTop), dth = th + 2 / Rm(hTop), drad = Rc(hTop) + 5.5;
    const [dcx, dcz] = [ax + drad * Math.cos(dth), az + drad * Math.sin(dth)].map(Math.floor);
    for (let t = 0; t < 3; t += 0.25) corridor(th + t / Rm(hTop), hTop);

    // ---- the tree ----
    const RMAX = Math.ceil(T.R + T.flare + 1), surf = [];
    for (let dx = -RMAX; dx <= RMAX; dx++) for (let dz = -RMAX; dz <= RMAX; dz++) {
        const d = Math.hypot(dx, dz), a = Math.atan2(dz, dx), px = cx + dx, pz = cz + dz;
        let run = null;
        for (let h = 0; h <= T.H + 1; h++) {
            const inside = h <= T.H && d <= leafR(h, a);
            if (inside) { if (run === null) run = h; if (d > leafR(h, a) - 1.2) surf.push([px, F + h, pz, h, a]); }
            else if (run !== null) {
                o.blocks.push(`fill ${px} ${F + run} ${pz} ${px} ${F + h - 1} ${pz} ${B(LEAF)}`);
                // snow on the branches
                if (d > Rc(h) - 1.5 && hash(px, h, pz) < 0.4) put(px, F + h, pz, `snow[layers=${1 + Math.floor(hash(pz, h, px) * 3)}]`);
                run = null;
            }
        }
    }
    // the trunk, down through the plaza to the ground, in a big red tree stand
    for (let dx = -10; dx <= 10; dx++) for (let dz = -10; dz <= 10; dz++) {
        const d = Math.hypot(dx, dz), px = cx + dx, pz = cz + dz;
        if (d < 3) o.blocks.push(`fill ${px} ${G - 1} ${pz} ${px} ${F - 8} ${pz} ${B('spruce_log')}`);
        if (d < 10) o.blocks.push(`fill ${px} ${F - 7} ${pz} ${px} ${F - 2} ${pz} ${B(d > 8.6 ? (dz + dx) % 3 ? 'red_concrete' : 'gold_block' : 'red_concrete')}`);
    }
    for (let a = 0; a < 360; a += 6) { const [px, pz] = cell(10, a * Math.PI / 180); o.blocks.push(`fill ${px} ${F - 5} ${pz} ${px} ${F - 4} ${pz} ${B('gold_block')}`); }
    // the plaza round its foot: a red tree skirt, a white furry edge, icicles under it
    for (let dx = -T.plaza; dx <= T.plaza; dx++) {
        const half = Math.floor(Math.sqrt(T.plaza ** 2 - dx * dx));
        o.blocks.push(`fill ${cx + dx} ${F - 1} ${cz - half} ${cx + dx} ${F - 1} ${cz + half} ${B('white_wool')}`);
        const inner = Math.floor(Math.sqrt(Math.max(0, (T.plaza - 2.5) ** 2 - dx * dx)));
        if (Math.abs(dx) <= T.plaza - 2.5) o.blocks.push(`fill ${cx + dx} ${F - 1} ${cz - inner} ${cx + dx} ${F - 1} ${cz + inner} ${B('red_wool')}`);
    }
    for (let a = 0; a < 360; a += 4) {
        const [px, pz] = cell(T.plaza - 0.3, a * Math.PI / 180);
        put(px, F - 2, pz, a % 12 ? 'white_wool' : 'end_rod[facing=down]');
        if (a % 12 === 0) put(px, F - 3, pz, 'end_rod[facing=down]');
    }
    // the dressing: lights in rings round every tier's branch tips, more scattered all over, glowing glass
    // baubles, icicles under the tips (all of it clear of the way up)
    for (const [px, py, pz, h, a] of surf) {
        const t = Math.floor(h / tierH), rim = h === Math.ceil(t * tierH);
        const hv = hash(px, py, pz);
        if (rim && (px + pz) % 2 === 0) put(px, py, pz, TREE_LIGHTS[(px * 3 + pz + t) & 3]);
        else if (hv < 0.09) put(px, py, pz, TREE_LIGHTS[Math.floor(hash(pz, py, px) * 4)]);
        if (rim && h > 0 && hv > 0.6 && !near(px, py - 1, pz, 1) && Math.hypot(px - cx, pz - cz) > leafR(h - 1, a)) put(px, py - 1, pz, 'end_rod[facing=down]');
    }
    let orn = 0;
    for (const [px, py, pz, h, a] of surf) {
        if (h < 3 || h > T.H - 8 || hash(px * 7, py, pz) > 0.03) continue;
        const ox = Math.floor(ax + (leafR(h, a) + 0.6) * Math.cos(a)), oz = Math.floor(az + (leafR(h, a) + 0.6) * Math.sin(a));
        if (near(ox, py, oz, 3)) continue;
        const glass = `${TREE_GLASS[orn++ % TREE_GLASS.length]}_stained_glass`;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
            if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 3) put(ox + dx, py + dy, oz + dz, glass);
        put(ox, py, oz, 'redstone_lamp[lit=true]');
        put(ox, py + 2, oz, 'yellow_stained_glass');
    }
    // the tip and the star: two crossed five-pointed stars of gold round a glowing middle, with rays
    const sy = F + T.H + 4;
    const star = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 1], [-1, 1], [1, 0], [-1, 0], [2, 0], [-2, 0], [3, 0], [-3, 0], [2, 1], [-2, 1], [1, -1], [-1, -1], [2, -2], [-2, -2], [1, -2], [-1, -2], [0, -1]];
    o.blocks.push(`fill ${cx} ${F + T.H - 2} ${cz} ${cx} ${sy - 1} ${cz} ${B('gold_block')}`);
    for (const [a, b] of star) { const blk = Math.abs(a) + Math.abs(b) <= 1 ? 'glowstone' : 'gold_block'; put(cx + a, sy + b, cz, blk); put(cx, sy + b, cz + a, blk); }
    for (const [a, b] of [[4, 0], [-4, 0], [0, 4], [3, 3], [-3, 3], [3, -3], [-3, -3]]) { put(cx + a, sy + b, cz, 'end_rod'); put(cx, sy + b, cz + a, 'end_rod'); }
    for (const [a, b] of [[2, 2], [-2, 2], [2, -2], [-2, -2]]) put(cx + a, sy, cz + b, 'light[level=15]');

    // ---- the way: clear the air over it, then its blocks, then light over it ----
    for (const [px, pz, h] of clear.values()) o.blocks.push(`fill ${px} ${Y(h) + (route.has(`${px},${pz}`) ? 1 : 0)} ${pz} ${px} ${Y(h) + 4} ${pz} ${B('air')}`);
    for (const [px, py, pz, b] of ways) put(px, py, pz, b);
    // the balcony: a round floor (red and white, a gold rim), on a branch out of the tree
    for (let dx = -5; dx <= 5; dx++) for (let dz = -5; dz <= 5; dz++) {
        const d = Math.hypot(dx, dz);
        if (d > 4.6) continue;
        o.blocks.push(`fill ${dcx + dx} ${yTop + 1} ${dcz + dz} ${dcx + dx} ${yTop + 6} ${dcz + dz} ${B('air')}`);
        put(dcx + dx, yTop, dcz + dz, d > 3.7 ? 'gold_block' : (dx + dz) % 2 ? 'red_wool' : 'white_wool');
    }
    for (let rr = Rc(hTop) - 1; rr < drad; rr += 0.4) { const [px, pz] = cell(rr, dth); put(px, yTop - 1, pz, 'spruce_log'); put(px, yTop - 2, pz, 'spruce_log'); }
    o.blocks.push(...sleigh(dcx - 1, yTop + 1, dcz - 3),
        `kill @e[type=minecraft:text_display,tag=xm_sign,x=${dcx},y=${yTop + 5},z=${dcz},distance=..6]`,
        `summon minecraft:text_display ${dcx + 0.5} ${yTop + 5.2} ${dcz + 0.5} {Tags:["xm_sign"],billboard:"vertical",scale:[3f,3f,3f],background:1711276032,brightness:{sky:15,block:15},text:{text:"SANTA'S SLEIGH",color:"gold",bold:true}}`);
    for (const [a, b] of [[-4, -4], [4, -4], [-4, 4], [4, 4], [0, 0]]) o.blocks.push(`fill ${dcx + a} ${yTop + 3} ${dcz + b} ${dcx + a} ${yTop + 3} ${dcz + b} ${B('light[level=15]')} replace air`);
    for (const [px, pz, py] of lights) o.blocks.push(`fill ${px} ${py} ${pz} ${px} ${py} ${pz} ${B('light[level=15]')} replace air`);
    // the plaza: wrapped presents round the tree (not under the way up), and lights
    for (let k = 0; k < 18; k++) {
        const a = k * 20 * Math.PI / 180 + 0.15, s = 2 + (k % 2), hgt = 2 + (k % 3 === 0 ? 1 : 0);
        const [px, pz] = cell(T.R + 2.8, a), col = PRESENT_COLS[k % PRESENT_COLS.length];
        if (Math.hypot(px - startAt[0], pz - startAt[1]) < 8) continue;
        let ok = true;
        for (let dx = -2; dx <= s + 1; dx++) for (let dz = -2; dz <= s + 1; dz++) for (const h of route.get(`${px + dx},${pz + dz}`) || []) if (h < hgt + 7) ok = false;
        if (!ok) continue;
        o.blocks.push(`fill ${px} ${F} ${pz} ${px + s - 1} ${F + hgt - 1} ${pz + s - 1} ${B(col)}`,
            `fill ${px} ${F} ${pz + (s >> 1)} ${px + s - 1} ${F + hgt - 1} ${pz + (s >> 1)} ${B('yellow_wool')}`,
            `fill ${px + (s >> 1)} ${F + hgt - 1} ${pz} ${px + (s >> 1)} ${F + hgt - 1} ${pz + s - 1} ${B('yellow_wool')}`);
    }
    for (let a = 0; a < 360; a += 30) { const [px, pz] = cell(T.R + 3.5, a * Math.PI / 180); o.blocks.push(`fill ${px} ${F + 3} ${pz} ${px} ${F + 3} ${pz} ${B('light[level=15]')} replace air`); }
    // the way to it from the start
    o.blocks.unshift(...floorFill(x - 2, z0 + 6, x + 2, cz, ctx.style));
    if (Math.abs(x - cx) > T.plaza - 3) o.blocks.unshift(...floorFill(Math.min(x, cx), cz - 2, Math.max(x, cx), cz + 2, ctx.style));
    o.len = cz + T.plaza + 2 - z0;
    return { o, cx, cz, top: yTop, tops, fin: [dcx - 4, yTop + 1, dcz - 4, 8, 3, 8], bounds: [cx - T.plaza - 3, cx + T.plaza + 4], x1: Math.min(cx - 30, x - 6), x2: Math.max(cx + 30, x + 6) };
}
// Santa's sleigh (blocks): red with gold runners, a sack of presents in the back
function sleigh(x, y, z) {
    return [
        `fill ${x - 1} ${y - 1} ${z} ${x + 3} ${y - 1} ${z + 5} ${B('gold_block')}`,
        `fill ${x - 1} ${y} ${z} ${x + 3} ${y} ${z + 5} ${B('red_concrete')}`, `fill ${x} ${y} ${z + 1} ${x + 2} ${y} ${z + 4} ${B('air')}`,
        `fill ${x - 1} ${y + 1} ${z + 4} ${x + 3} ${y + 1} ${z + 5} ${B('red_concrete')}`, `fill ${x - 1} ${y + 2} ${z + 5} ${x + 3} ${y + 2} ${z + 5} ${B('gold_block')}`,
        `fill ${x} ${y + 1} ${z + 3} ${x + 2} ${y + 2} ${z + 4} ${B('brown_wool')}`, `setblock ${x + 1} ${y + 3} ${z + 4} ${B('red_wool')}`, `setblock ${x} ${y + 3} ${z + 3} ${B('lime_wool')}`,
    ];
}

// ---------- the course's look ----------
// a slab of course at the floor, in this level's pattern (st: { pal: [base, stripe, edge, trim], pattern }).
// trim: a dark layer under it, with icicle lights hanging off its edges
function floorFill(x1, z1, x2, z2, st, { trim = true } = {}) {
    const [base, stripe, edge, under] = st.pal;
    const out = [`fill ${x1} ${F - 1} ${z1} ${x2} ${F - 1} ${z2} ${B(base)}`];
    const put = (a, b, c, e, blk = stripe) => out.push(`fill ${a} ${F - 1} ${b} ${c} ${F - 1} ${e} ${B(blk)}`);
    const pat = st.pattern;
    if (pat === 'candy') for (let zz = z1; zz <= z2; zz++) for (let xx = x1; xx <= x2; xx++) { if ((((xx + zz) % 4) + 4) % 4 < 2) out.push(`setblock ${xx} ${F - 1} ${zz} ${B(stripe)}`); }
    if (pat === 'center') { const m = Math.floor((x1 + x2) / 2); put(m, z1, m, z2); }
    if (pat === 'checker') for (let zz = z1; zz <= z2; zz++) for (let xx = x1; xx <= x2; xx++) { if ((((xx + zz) % 2) + 2) % 2 === 0 && zz % 2 === 0) out.push(`setblock ${xx} ${F - 1} ${zz} ${B(stripe)}`); }
    if (pat === 'bands') for (let zz = z1; zz <= z2; zz++) if (((zz % 5) + 5) % 5 === 0) put(x1, zz, x2, zz);
    // the edges (every pattern): a border you can see, so you know where the drop is
    if (x2 - x1 >= 2) { put(x1, z1, x1, z2, edge); put(x2, z1, x2, z2, edge); }
    if (trim) {
        out.push(`fill ${x1} ${F - 2} ${z1} ${x2} ${F - 2} ${z2} ${B(under)}`);
        for (let zz = z1 + (((z1 % 3) + 3) % 3 ? 3 - (((z1 % 3) + 3) % 3) : 0); zz <= z2; zz += 3)
            for (const xx of x2 > x1 ? [x1, x2] : [x1]) out.push(`setblock ${xx} ${F - 3} ${zz} ${B('end_rod[facing=down]')}`);
    }
    return out;
}
// a round platform (radius R): a peppermint (red and white wedges), a cookie, a drum or ice
function disc(o, cx, cz, R, kind) {
    for (let dz = -R; dz <= R; dz++) {
        const h = Math.floor(Math.sqrt(R * R - dz * dz + 0.5));
        for (let dx = -h; dx <= h; dx++) {
            const rr = Math.hypot(dx, dz), a = ((Math.atan2(dz, dx) * 180 / Math.PI) + 360) % 360;
            let b;
            if (kind === 'peppermint') b = rr >= R - 0.6 ? 'white_concrete' : rr < 1 ? 'white_concrete' : Math.floor((a + rr * 9) / 45) % 2 ? 'red_concrete' : 'white_concrete';
            else if (kind === 'cookie') b = Math.abs(rr - (R - 1.5)) < 0.5 ? 'white_concrete' : (dx * 3 + dz * 5) % 7 === 0 ? 'brown_concrete' : 'orange_terracotta';
            else if (kind === 'drum') b = rr >= R - 0.6 ? 'gold_block' : Math.floor(a / 30) % 2 ? 'red_concrete' : 'white_concrete';
            else b = rr >= R - 0.6 ? 'blue_ice' : 'packed_ice';
            o.blocks.push(`setblock ${cx + dx} ${F - 1} ${cz + dz} ${B(b)}`);
        }
        o.blocks.push(`fill ${cx - h} ${F - 2} ${cz + dz} ${cx + h} ${F - 2} ${cz + dz} ${B(kind === 'ice' ? 'blue_ice' : kind === 'cookie' ? 'brown_terracotta' : 'red_concrete')}`);
    }
}
// a giant teddy bear lying on its back, its tummy at the course's height (z: its feet end)
function teddy(o, gx, gz) {
    o.blocks.push(
        `fill ${gx - 1} ${F - 3} ${gz} ${gx + 1} ${F - 1} ${gz + 3} ${B('brown_wool')}`,              // the body
        `fill ${gx} ${F - 1} ${gz + 1} ${gx} ${F - 1} ${gz + 2} ${B('pink_wool')}`,                    // its tummy
        `fill ${gx - 1} ${F - 2} ${gz + 4} ${gx + 1} ${F - 1} ${gz + 5} ${B('brown_wool')}`,           // the head
        `setblock ${gx - 2} ${F - 1} ${gz + 5} ${B('brown_wool')}`, `setblock ${gx + 2} ${F - 1} ${gz + 5} ${B('brown_wool')}`,   // ears
        `setblock ${gx} ${F - 1} ${gz + 4} ${B('pink_wool')}`,                                            // nose
        `setblock ${gx - 1} ${F - 1} ${gz + 5} ${B('black_wool')}`, `setblock ${gx + 1} ${F - 1} ${gz + 5} ${B('black_wool')}`,   // eyes
        `setblock ${gx - 2} ${F - 2} ${gz + 2} ${B('brown_wool')}`, `setblock ${gx + 2} ${F - 2} ${gz + 2} ${B('brown_wool')}`,   // arms
        `setblock ${gx - 1} ${F - 2} ${gz - 1} ${B('brown_wool')}`, `setblock ${gx + 1} ${F - 2} ${gz - 1} ${B('brown_wool')}`,   // feet
    );
}
// a jack-in-the-box: a purple box, its lid at the course's height; a jack pops out as you bounce
function jackBox(o, gx, gz, jid, ctx) {
    o.blocks.push(`fill ${gx - 1} ${F - 3} ${gz} ${gx + 1} ${F - 1} ${gz + 2} ${B('purple_wool')}`,
        `fill ${gx - 1} ${F - 1} ${gz} ${gx + 1} ${F - 1} ${gz + 2} ${B('magenta_wool')}`, `setblock ${gx} ${F - 1} ${gz + 1} ${B('purple_wool')}`,
        `fill ${gx - 1} ${F - 2} ${gz} ${gx + 1} ${F - 2} ${gz} ${B('yellow_wool')}`, `setblock ${gx + 2} ${F - 2} ${gz + 1} ${B('gold_block')}`);
    // the jack: a spring and a head with a jester's hat, inside the box until it pops
    const parts = [
        ['iron_chain', 0.4, -0.9, 0.4, 0.2, 1.2, 0.2], ['white_concrete', 0.1, 0.3, 0.1, 0.8, 0.8, 0.8], ['red_concrete', 0.42, 0.55, -0.02, 0.16, 0.16, 0.12],
        ['black_concrete', 0.25, 0.75, -0.01, 0.12, 0.12, 0.05], ['black_concrete', 0.63, 0.75, -0.01, 0.12, 0.12, 0.05],
        ['red_wool', 0.05, 1.1, 0.05, 0.45, 0.35, 0.9], ['lime_wool', 0.5, 1.1, 0.05, 0.45, 0.35, 0.9], ['gold_block', 0.4, 1.45, 0.4, 0.2, 0.2, 0.2],
    ];
    const down = -2.4, up = 0.2;
    o.spawn.push(...parts.map(p => display([o.id, jid], gx, F + down, gz + 1.05, p[0], p[4], p[5], p[6], { tx: p[1], ty: p[2], tz: p[3] })),
        `summon minecraft:marker ${gx} ${F} ${gz} {Tags:["xm_mv","xm_new","${o.id}","${jid}k"]}`, `scoreboard players set @e[tag=${jid}k] xm_lf 0`);
    const pos = y => `execute as @e[tag=${jid},type=block_display] at @s run tp @s ~ ${F + y} ~`;
    o.tick.push(
        `execute positioned ${gx - 1} ${F - 0.2} ${gz} if entity @a[tag=xm_in,dx=2,dy=0.5,dz=2] if entity @e[tag=${jid}k,scores={xm_lf=..0}] run scoreboard players set @e[tag=${jid}k] xm_lf 28`,
        `execute if entity @e[tag=${jid}k,scores={xm_lf=28}] as @e[tag=${jid},type=block_display] run data merge entity @s {teleport_duration:3}`,
        `execute if entity @e[tag=${jid}k,scores={xm_lf=27}] run ${pos(up)}`,
        `execute if entity @e[tag=${jid}k,scores={xm_lf=27}] run playsound minecraft:block.note_block.bit master @a ${gx} ${F} ${gz} 1 1.8`,
        `execute if entity @e[tag=${jid}k,scores={xm_lf=27}] run playsound minecraft:entity.firework_rocket.twinkle master @a ${gx} ${F} ${gz} 0.6 1.4`,
        `execute if entity @e[tag=${jid}k,scores={xm_lf=8}] as @e[tag=${jid},type=block_display] run data merge entity @s {teleport_duration:6}`,
        `execute if entity @e[tag=${jid}k,scores={xm_lf=7}] run ${pos(down)}`,
        `scoreboard players remove @e[tag=${jid}k,scores={xm_lf=1..}] xm_lf 1`,
    );
    void ctx;
}
// the track across the course for a toy train, out to a snowy tunnel each side
function trainTrack(lo, hi, cz, deep) {
    const out = [], a = lo - 5, b = hi + 5;                 // the tunnels: lo-9..lo-5 and hi+5..hi+9
    for (let k = 0; k < deep; k++) out.push(`fill ${a} ${F} ${cz + k} ${b} ${F} ${cz + k} ${B('rail[shape=east_west]')}`);
    // (sleepers under the track on the course: the floor's stripe)
    // the track bed beyond the course (out to the tunnels)
    out.push(`fill ${a} ${F - 1} ${cz} ${lo - 1} ${F - 1} ${cz + deep - 1} ${B('spruce_planks')}`, `fill ${hi + 1} ${F - 1} ${cz} ${b} ${F - 1} ${cz + deep - 1} ${B('spruce_planks')}`);
    for (const [x1, x2, shut] of [[lo - 10, lo - 5, lo - 10], [hi + 5, hi + 10, hi + 10]]) {
        out.push(`fill ${x1} ${F - 1} ${cz - 1} ${x2} ${F + 3} ${cz + deep} ${B('stone_bricks')}`, `fill ${x1} ${F} ${cz} ${x2} ${F + 2} ${cz + deep - 1} ${B('air')}`,
            `fill ${x1} ${F} ${cz} ${x2} ${F} ${cz + deep - 1} ${B('rail[shape=east_west]')}`,
            `fill ${x1} ${F + 4} ${cz - 1} ${x2} ${F + 4} ${cz + deep} ${B('snow_block')}`, `fill ${x1} ${F + 3} ${cz - 1} ${x2} ${F + 3} ${cz - 1} ${B('red_concrete')}`,
            `fill ${shut} ${F} ${cz} ${shut} ${F + 2} ${cz + deep - 1} ${B('black_concrete')}`,
            `setblock ${x1 === lo - 10 ? x2 : x1} ${F + 3} ${cz + deep} ${B('lantern')}`);
    }
    return out;
}
// a snow cannon at the course's side, pointing across it
function cannon(cx, cz, dir, high) {
    const y = F + (high ? 0 : -1);
    return [`fill ${cx - 1} ${F - 2} ${cz - 1} ${cx + 1} ${F - 1} ${cz + 1} ${B('spruce_planks')}`,
        `fill ${cx - 1} ${y} ${cz} ${cx + 1} ${y + 1} ${cz} ${B('gray_concrete')}`, `setblock ${cx + dir} ${y} ${cz} ${B('black_concrete')}`,
        `setblock ${cx - dir} ${y + 1} ${cz} ${B('gold_block')}`, `fill ${cx - 1} ${F} ${cz - 1} ${cx + 1} ${F} ${cz - 1} ${B('snow[layers=2]')}`];
}
// candy cane stripes up a post (x, y1 to y2 at z, one or two deep along z)
function stripes(x, y1, z, y2, deep) {
    const out = [];
    for (let y = y1; y <= y2; y++) out.push(`fill ${x} ${y} ${z} ${x} ${y} ${z + deep - 1} ${B(((y % 2) + 2) % 2 ? 'red_concrete' : 'white_concrete')}`);
    return out;
}

// ---------- the moving toys (block displays) ----------
// a moving block: a block display (its corner at x y z), sized sx sy sz
function display(tags, x, y, z, block, sx, sy, sz, { tx = 0, ty = 0, tz = 0, yaw = 0, pitch = 0, glow = false } = {}) {
    const f = v => `${+(+v).toFixed(3)}f`;
    return `summon minecraft:block_display ${(+x).toFixed(3)} ${(+y).toFixed(3)} ${(+z).toFixed(3)} {Tags:${J(['xm_mv', 'xm_new', ...tags])},Rotation:[${yaw}f,${pitch}f],teleport_duration:1,${glow ? 'brightness:{sky:15,block:15},' : ''}block_state:${blockState(block)},`
        + `transformation:{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[${f(tx)},${f(ty)},${f(tz)}],scale:[${f(sx)},${f(sy)},${f(sz)}]}}`;
}
// a display's block, with its properties ("spruce_log[axis=x]")
function blockState(b) {
    const m = /^([^[]+)(?:\[(.*)\])?$/.exec(b);
    if (!m[2]) return `{Name:"${B(m[1])}"}`;
    return `{Name:"${B(m[1])}",Properties:{${m[2].split(',').map(kv => { const [k, v] = kv.split('='); return `${k}:"${v}"`; }).join(',')}}}`;
}
// a model: several block displays at one spot moving together. parts: [block, x, y, z, sx, sy, sz]
// (the first is the main one: the one that's checked for hits)
const model = (tags, x, y, z, parts, opts = {}) => parts.map((p, i) => display([...tags, ...(i ? [] : ['xm_main'])], x, y, z, p[0], p[4], p[5], p[6], { ...opts, tx: p[1], ty: p[2], tz: p[3] }));
// a candy cane arm (its middle at the pivot, R each way), turning round with its pivot: red and white
// stripes and a hook at each end. main: a tag for the one part that's checked for hits
function caneArm(tags, x, y, z, R, yaw, main, cols = ['red_concrete', 'white_concrete'], h = 0.55, from = null, hooks = true) {
    const out = [], a = from === null ? -R : from, b = from === null ? R : from + R;
    let k = 0;
    for (let s = a; s < b - 0.01; s += 0.75, k++) {
        const len = Math.min(0.75, b - s);
        out.push(display([...tags, ...(k === 0 && main ? [main] : [])], x, y, z, cols[k % 2], 0.6, h, len, { tx: -0.3, ty: 0.05, tz: s, yaw }));
    }
    // the hooks: up and back over at the ends
    if (from === null && hooks) for (const e of [b - 0.3, a]) out.push(display(tags, x, y, z, cols[0], 0.6, 0.7, 0.3, { tx: -0.3, ty: h, tz: e, yaw }));
    return out;
}
function presentBox(tags, x, y, z, size, col) {
    const [sx, sy, sz] = Array.isArray(size) ? size : [size, size, size];
    return model(tags, x, y, z, [
        [col, 0, 0, 0, sx, sy, sz],
        ['yellow_wool', sx / 2 - 0.13, -0.01, -0.01, 0.26, sy + 0.02, sz + 0.02],
        ['yellow_wool', -0.01, -0.01, sz / 2 - 0.13, sx + 0.02, sy + 0.02, 0.26],
        ['yellow_wool', sx / 2 - 0.4, sy, sz / 2 - 0.15, 0.32, 0.26, 0.3],
        ['yellow_wool', sx / 2 + 0.08, sy, sz / 2 - 0.15, 0.32, 0.26, 0.3],
    ]);
}
function toyTrain(tags, x, y, z, dir) {
    const L = 3.2, m = p => dir > 0 ? p : [p[0], L - p[1] - p[4], p[2], p[3], p[4], p[5], p[6]];
    return model(tags, x, y, z, [
        ['black_concrete', 0.1, 0.15, 0.15, 3.0, 0.4, 1.5],          // chassis
        ['red_concrete', 1.1, 0.55, 0.3, 2.0, 1.0, 1.2],             // boiler
        ['gold_block', 1.6, 0.53, 0.27, 0.14, 1.04, 1.26], ['gold_block', 2.5, 0.53, 0.27, 0.14, 1.04, 1.26],
        ['green_concrete', 0.15, 0.55, 0.15, 1.0, 1.35, 1.5],        // cab
        ['black_concrete', 0.35, 1.15, 0.12, 0.6, 0.45, 0.05], ['black_concrete', 0.35, 1.15, 1.63, 0.6, 0.45, 0.05],   // cab windows
        ['red_concrete', 0.0, 1.9, 0.05, 1.3, 0.2, 1.7],             // cab roof
        ['black_concrete', 2.45, 1.55, 0.7, 0.4, 0.55, 0.4], ['gold_block', 2.4, 2.05, 0.65, 0.5, 0.12, 0.5],   // chimney
        ['ochre_froglight', 3.08, 0.8, 0.75, 0.14, 0.3, 0.3],        // lamp
        ['red_concrete', 2.9, 0.0, 0.25, 0.35, 0.3, 1.3],            // cowcatcher
        ['dark_oak_planks', 0.4, 0.0, 0.05, 0.5, 0.5, 0.1], ['dark_oak_planks', 2.2, 0.0, 0.05, 0.5, 0.5, 0.1],
        ['dark_oak_planks', 0.4, 0.0, 1.65, 0.5, 0.5, 0.1], ['dark_oak_planks', 2.2, 0.0, 1.65, 0.5, 0.5, 0.1],
    ].map(m));
}
function snowball(tags, x, y, z) {
    return model(tags, x, y, z, [['snow_block', 0.05, 0.05, 0.05, 0.9, 0.9, 0.9], ['snow_block', 0.2, -0.0, 0.2, 0.6, 1.0, 0.6], ['snow_block', 0.0, 0.2, 0.2, 1.0, 0.6, 0.6], ['snow_block', 0.2, 0.2, 0.0, 0.6, 0.6, 1.0]]);
}
function gingerbread(tags, x, y, z) {
    return model(tags, x, y, z, [
        ['orange_terracotta', 0.3, 0.55, 0.05, 0.6, 0.65, 0.4],     // body
        ['orange_terracotta', 0.35, 1.2, 0.05, 0.5, 0.55, 0.4],      // head
        ['orange_terracotta', 0.0, 0.85, 0.1, 1.2, 0.25, 0.3],       // arms
        ['orange_terracotta', 0.32, 0.0, 0.1, 0.24, 0.6, 0.3], ['orange_terracotta', 0.64, 0.0, 0.1, 0.24, 0.6, 0.3],   // legs
        ['white_concrete', 0.54, 0.95, 0.02, 0.12, 0.12, 0.05], ['white_concrete', 0.54, 0.7, 0.02, 0.12, 0.12, 0.05],   // buttons
        ['black_concrete', 0.45, 1.5, 0.02, 0.09, 0.09, 0.05], ['black_concrete', 0.66, 1.5, 0.02, 0.09, 0.09, 0.05],    // eyes
        ['white_concrete', 0.47, 1.32, 0.02, 0.26, 0.05, 0.05],                                                          // smile
        ['white_concrete', 0.0, 0.84, 0.08, 0.06, 0.27, 0.34], ['white_concrete', 1.14, 0.84, 0.08, 0.06, 0.27, 0.34],   // icing
        ['white_concrete', 0.31, 0.12, 0.08, 0.26, 0.06, 0.34], ['white_concrete', 0.63, 0.12, 0.08, 0.26, 0.06, 0.34],
        ['red_concrete', 0.53, 1.03, 0.0, 0.14, 0.08, 0.05],                                                             // bow tie
    ]);
}
function snowplow(tags, x, y, z, w) {
    return model(tags, x, y, z, [
        ['snow_block', 0, 0, 0, w, 3, 1], ['snow_block', 0.3, 3, 0.1, w - 0.6, 0.4, 0.8], ['red_concrete', -0.05, 0, -0.08, w + 0.1, 0.5, 0.1],
        ['yellow_concrete', -0.05, 0.5, -0.06, w + 0.1, 0.12, 0.08],
    ]);
}
function mallet(tags, x, y, z, w) {
    return model(tags, x, y, z, [
        ['red_concrete', 0, 0, 0, w, 2, 2], ['gold_block', -0.02, -0.02, -0.02, 0.3, 2.04, 2.04], ['gold_block', w - 0.28, -0.02, -0.02, 0.3, 2.04, 2.04],
        ['stripped_birch_log', w / 2 - 0.25, 2, 0.75, 0.5, 3.6, 0.5],
    ]);
}
function paperRoll(tags, x, y, z, w, col) {
    const parts = [[`${col}_wool`, 0, 0, 0, w, 0.6, 0.8], ['gold_block', -0.03, 0.05, 0.05, 0.06, 0.5, 0.7], ['gold_block', w - 0.03, 0.05, 0.05, 0.06, 0.5, 0.7]];
    for (let k = 0.4; k < w - 0.2; k += 0.8) parts.push(['white_wool', k, -0.01, -0.01, 0.16, 0.62, 0.82]);
    return model(tags, x, y, z, parts);
}
function ornamentBall(tags, x, y, z, col) {
    return model(tags, x, y, z, [[`${col}_concrete`, 0.1, 0.1, 0.0, 1.3, 1.3, 1.2], [`${col}_concrete`, 0.0, 0.3, 0.2, 1.5, 0.9, 0.8], [`${col}_concrete`, 0.3, 0.0, 0.2, 0.9, 1.6, 0.8],
        ['gold_block', 0.55, 1.4, 0.4, 0.4, 0.2, 0.4], ['white_concrete', 0.08, 0.6, -0.02, 1.34, 0.2, 1.24]]);
}
// a hammer swinging from a pivot (x y z): the handle, and the head arm blocks below it
function hammer(tags, x, y, z, arm, pitch) {
    const o = { yaw: 90, pitch };
    return model(tags, x, y, z, [
        ['stripped_birch_log', -0.2, -arm, -0.2, 0.4, arm, 0.4],
        ['red_concrete', -0.8, -arm - 0.8, -1.2, 1.6, 1.6, 2.4],
        ['gold_block', -0.82, -arm - 0.82, -1.22, 1.64, 1.64, 0.3], ['gold_block', -0.82, -arm - 0.82, 0.92, 1.64, 1.64, 0.3],
        ['gold_block', -0.3, -0.3, -0.3, 0.6, 0.6, 0.6],
    ], o);
}
function bauble(tags, x, y, z, arm, pitch, col, yaw = 90) {
    const o = { yaw, pitch }, c = arm;
    return model(tags, x, y, z, [
        ['iron_chain', -0.15, -c + 0.9, -0.15, 0.3, c - 0.9, 0.3],
        [`${col}_stained_glass`, -0.95, -c - 0.65, -0.65, 1.9, 1.3, 1.3], [`${col}_stained_glass`, -0.65, -c - 0.95, -0.65, 1.3, 1.9, 1.3], [`${col}_stained_glass`, -0.65, -c - 0.65, -0.95, 1.3, 1.3, 1.9],
        [`${col}_concrete`, -0.6, -c - 0.6, -0.6, 1.2, 1.2, 1.2],
        ['gold_block', -0.3, -c + 0.9, -0.3, 0.6, 0.35, 0.6], ['white_concrete', -0.97, -c - 0.1, -0.97, 1.94, 0.2, 1.94],
    ], o);
}
// where a mover is after `phase` ticks of its steps
function posAt(p, steps, phase) {
    const q = [...p], tot = steps.reduce((a, s) => a + s.t, 0);
    let left = ((phase % tot) + tot) % tot;
    for (const s of steps) { const k = Math.min(left, s.t); for (let i = 0; i < 3; i++) q[i] += s.d[i] * k; left -= k; if (!left) break; }
    return q.map(v => +v.toFixed(3));
}
// the tick lines that move it: a count of ticks (xm_ph) and a move for each step. A "snap" step jumps
// straight back to the start (no sliding: out of sight, in a tunnel or behind the cannon)
function moveLines(tag, steps) {
    const tot = steps.reduce((a, s) => a + s.t, 0), out = [`scoreboard players add @e[tag=${tag}] xm_ph 1`, `scoreboard players set @e[tag=${tag},scores={xm_ph=${tot}..}] xm_ph 0`];
    let a = 0;
    for (const s of steps) {
        const b = a + s.t - 1;
        if (s.snap) out.push(`execute as @e[tag=${tag},scores={xm_ph=${(a - 1 + tot) % tot}}] run data merge entity @s {teleport_duration:0}`,
            `execute as @e[tag=${tag},scores={xm_ph=${(b + 1) % tot}}] run data merge entity @s {teleport_duration:1}`);
        if (s.d.some(v => v)) out.push(`execute as @e[tag=${tag},scores={xm_ph=${a}..${b}}] at @s run tp @s ~${+s.d[0].toFixed(4)} ~${+s.d[1].toFixed(4)} ~${+s.d[2].toFixed(4)}`);
        a = b + 1;
    }
    return out;
}
// a pendulum: its pitch swings between -A and A over P ticks (the angle is a sine, in 8 straight pieces).
// It's set exactly at the start of each swing, so it never drifts
function swingLines(tag, P, A, seg = 8) {
    const p = t => A * Math.sin(2 * Math.PI * t / P);
    const out = [`scoreboard players add @e[tag=${tag}] xm_ph 1`, `scoreboard players set @e[tag=${tag},scores={xm_ph=${P}..}] xm_ph 0`,
        `execute as @e[tag=${tag},scores={xm_ph=0}] at @s run tp @s ~ ~ ~ ~ 0`];
    for (let i = 0; i < seg; i++) {
        const t1 = Math.round(i * P / seg), t2 = Math.round((i + 1) * P / seg);
        const rate = (p(t2) - p(t1)) / (t2 - t1);
        out.push(`execute as @e[tag=${tag},scores={xm_ph=${t1}..${t2 - 1}}] at @s run tp @s ~ ~ ~ ~ ~${+rate.toFixed(4)}`);
    }
    return out;
}
// touching a box (corner at the mover, sized sx sy sz): zap (dead) or a knock (hit). A selector's box is
// never less than a block each way, so for something smaller the box is a block: level with its top
// (so you can jump a low one when your feet are over it) and round its middle across.
function hitBox(tag, sx, sy, sz, sel = `tag=${tag}`, what = 'zap') {
    const e = 0.1;
    const ax = (s, top) => s - 2 * e >= 1 ? [e, s - 1 - 2 * e] : [top ? s - e - 1 : s / 2 - 0.5, 0];
    const [x0, dx] = ax(sx), [y0, dy] = ax(sy, true), [z0, dz] = ax(sz);
    const f = v => +v.toFixed(2);
    return `execute as @e[${sel}] at @s positioned ~${f(x0)} ~${f(y0)} ~${f(z0)} if entity @a[tag=xm_in,dx=${f(dx)},dy=${f(dy)},dz=${f(dz)}] `
        + `positioned ~${f(sx / 2 - x0)} ~${f(sy / 2 - y0)} ~${f(sz / 2 - z0)} as @a[tag=xm_in,sort=nearest,limit=1] run function xmas:${what}`;
}

// ---------- the levels ----------
const NAMES = {
    wrap: ['Paper Cuts', 'Tape Trouble', 'Bow Down', 'Ribbon Run', 'Gift Rush', 'Box Jump', 'Tag Team', 'Under Wraps', 'Sticky Situation', 'All Wrapped Up'],
    candy: ['Sugar Rush', 'Peppermint Spin', 'Sweet Tooth', 'Candy Crush', 'Lolly Lane', 'Gumdrop Hop', 'Toffee Trap', 'Hard Candy', 'Stripe Strike', 'Cane Pain'],
    soldier: ['Attention!', 'March Madness', 'Nutcracker Suite', 'Drum Roll', 'Left Right Left', 'Toy Troops', 'At Ease', 'Parade Ground', 'Tin Soldier', 'Salute!'],
    teddy: ['Bear Hug', 'Fluff Stuff', 'Button Eyes', 'Stuffing Station', 'Teddy Go', 'Paws Off', 'Cuddle Chaos', 'Bounce Bear', 'Sew What', 'Bear Necessities'],
    train: ['All Aboard', 'Choo Choo', 'Full Steam', 'Mind the Gap', 'Off the Rails', 'Express Lane', 'Station Dash', 'Last Stop', 'Track Attack', 'Polar Express'],
    glass: ['Shiny Things', 'Bauble Trouble', 'Handle with Care', 'Glass Act', 'Sparkle Bay', 'Fragile!', 'Crystal Clear', 'Tinsel Town', 'Ball Room', 'Smash Hit'],
    ginger: ['Oven Fresh', 'Cookie Cutter', 'Icing Hard', 'Dough Not', 'Bake Sale', 'Sprinkle Sprint', 'Gingerbread Run', 'Crumb Trail', 'Hot from the Oven', 'Half Baked'],
    reindeer: ['Rooftop Run', 'Dasher Dash', 'Hay There', 'Antler Alley', 'Red Nose Road', 'Sleigh Bells', 'Hoof It', 'Barn Storm', 'Prancer Pass', 'Up on the Housetop'],
    dock: ['Heavy Lifting', 'Sack Race', 'Loading...', 'Cargo Chaos', 'Belt Up', 'Special Delivery', 'Crate Escape', 'Last Minute', 'Ship It', 'Sleigh Ready'],
    office: ['Naughty List', 'Nice List', 'Checking It Twice', 'Milk and Cookies', 'Chimney Time', 'The Big Night', 'Ho Ho Ho', 'Clock Strikes', "Santa's Desk", 'The Great Tree'],
};

let designs = null;
const SWING = 20;                   // how far the course winds out either side of the middle (x)
function design() {
    if (designs) return designs;
    uid = 0;
    const out = [];
    let z0 = ORIGIN_Z, cx = ORIGIN_X, prev = [];
    for (let n = 1; n <= LEVELS; n++) {
        const r = rngFor(n * 7919 + 101), d = 0.12 + 0.88 * (n - 1) / (LEVELS - 1);
        const zone = zoneOf(n), w = n <= 30 ? 5 : n <= 70 ? 4 : 3, x = cx;
        const style = { pal: zone.floor, pattern: PATTERNS[(n - 1) % PATTERNS.length] };
        const ctx = { n, d, r, w, style, zone, periods: new Set(), fnBase: `lvl/${n}` };
        const name = NAMES[zone.key][(n - 1) % 10];
        const edges = c => { const lo = c - Math.floor((w - 1) / 2); return [lo, lo + w - 1]; };
        if (n === LEVELS) {                                     // the Great Tree
            const t = tower({ ...ctx, x }, z0);
            out.push({ n, x, fx: x, z0, w: 5, style, zone, parts: [{ ...t.o, z: z0 + 6, x }], pads: [{ box: [x - 3, z0, x + 3, z0 + 5] }], finish: null, tower: t, length: t.o.len + 1, secs: t.o.secs,
                name, periods: [...ctx.periods], kinds: ['tower'], tall: t.o.tall, x1: t.x1, x2: t.x2 });
            break;
        }
        // the plan: Wipeout toys along the course (wipe) and parkour across it from one corner to the
        // next (side): so the course winds from one side to the other. Every fifth level is all parkour.
        const plan = n % 5 === 0 ? (n >= 10 ? ['side', 'fwdp', 'side'] : ['side', 'fwdp'])
            : n <= 12 ? (n % 2 === 0 && n >= 6 ? ['wipe', 'side', 'fwdp'] : ['wipe', 'side'])
            : ['wipe', 'side', r.chance(0.3) ? 'fwdp' : 'wipe'];
        const weight = t => (zone.fav.includes(t) ? 3 : 1) * (prev.includes(t) ? 0.25 : 1);
        const pick = list => { const tot = list.reduce((a, t) => a + weight(t), 0); let k = r.next() * tot; for (const t of list) { k -= weight(t); if (k <= 0) return t; } return list[list.length - 1]; };
        // the start pad (a step wider than the course), then the parts
        const [slo, shi] = edges(cx), pads = [{ box: [slo - 1, z0, shi + 1, z0 + 5] }];
        let z = z0 + 6, secs = 1.5;
        const parts = [], used = [];
        for (const slot of plan) {
            const pool = POOLS[slot].filter(t => n >= FIRST[t]);
            const left = pool.filter(t => !used.includes(t));
            const fresh = pool.find(t => FIRST[t] === n && !used.includes(t));
            const t = fresh || pick(left.length ? left : pool);
            const [lo, hi] = edges(cx);
            if (slot === 'side') {
                // a corner (5 deep), parkour across to the next corner, on along the course from there
                const s = cx < ORIGIN_X ? 1 : cx > ORIGIN_X ? -1 : r.pick([-1, 1]);
                const fr = { ox: s > 0 ? hi + 1 : lo - 1, oz: z + 2, ux: s, uz: 0 };
                const room = s > 0 ? ORIGIN_X + SWING - fr.ox - Math.floor((w - 1) / 2) : fr.ox - (ORIGIN_X - SWING) - (w - 1 - Math.floor((w - 1) / 2));
                const o = obstacle(t, { ...ctx, x: cx, z, fr, room });
                const [bx1, , bx2] = legBox(fr, o.len, 0, o.len + w - 1, 0);
                pads.push({ box: [lo, z, hi, z + 4], corner: true }, { box: [bx1, z, bx2, z + 4], corner: true });
                parts.push({ ...o, z, x: cx, fr });
                cx = bx1 + Math.floor((w - 1) / 2);
                z += 5; secs += o.secs + 1.5;
            } else {
                // between two along the course: a short run
                if (parts.length && !parts[parts.length - 1].fr) { pads.push({ box: [lo, z, hi, z + 2] }); z += 3; secs += 0.6; }
                const o = obstacle(t, { ...ctx, x: cx, z });
                parts.push({ ...o, z, x: cx });
                z += o.len; secs += o.secs;
            }
            used.push(t);
        }
        // after a corner, a short run to the finish
        if (parts[parts.length - 1].fr) { const [lo, hi] = edges(cx); pads.push({ box: [lo, z, hi, z + 1] }); z += 2; secs += 0.4; }
        const finish = z, length = finish + 2 - z0;
        const xs = pads.flatMap(p => [p.box[0], p.box[2]]);
        out.push({ n, x, fx: cx, z0, w, style, zone, parts, pads, finish, length, secs: Math.round(secs), name, periods: [...ctx.periods], kinds: used,
            tall: parts.flatMap(p => p.tall), x1: Math.min(...xs) - 12, x2: Math.max(...xs) + 12 });
        prev = used;
        z0 += length;
    }
    return designs = out;
}
export const xmasLevels = () => design();
export const xmasLevel = n => design()[n - 1];
const levelStart = L => [L.x, F, L.z0 + 2];

// ---------- building a level: the course ----------
function courseCommands(L) {
    const { z0, w } = L, end = L.z0 + L.length;
    const c = [];
    // the pads: the start (a step wider than the course), the corners (each on a candy cane post down to
    // the ground) and the short runs between; then the obstacles
    for (const p of L.pads) {
        const [x1, z1, x2, z2] = p.box;
        c.push(...floorFill(x1, z1, x2, z2, L.style));
        if (p.corner) c.push(...stripes(Math.floor((x1 + x2) / 2), G, z1 + 2, F - 3, 1), `setblock ${Math.floor((x1 + x2) / 2)} ${F - 2} ${z1 + 2} ${B('gold_block')}`);
    }
    for (const p of L.parts) c.push(...p.blocks);
    if (!L.tower) {
        // the finish: the top of a giant wrapped present (red, a gold ribbon across), under a candy cane arch
        const lo = L.fx - Math.floor((w - 1) / 2), hi = lo + w - 1;
        const f = L.finish, a = lo - 2, b = hi + 2, mx = L.fx;
        c.push(`fill ${a} ${F - 5} ${f} ${b} ${F - 1} ${f + 1} ${B('red_wool')}`,
            `fill ${mx} ${F - 5} ${f} ${mx} ${F - 1} ${f + 1} ${B('yellow_wool')}`, `fill ${a} ${F - 1} ${f} ${b} ${F - 1} ${f} ${B('yellow_wool')}`,
            `fill ${a} ${F - 3} ${f} ${b} ${F - 3} ${f + 1} ${B('yellow_wool')}`,
            `fill ${a} ${F - 1} ${f} ${b} ${F - 1} ${f + 1} ${B('red_concrete')}`, `fill ${mx} ${F - 1} ${f} ${mx} ${F - 1} ${f + 1} ${B('gold_block')}`,
            ...stripes(a, F, f + 1, F + 4, 1), ...stripes(b, F, f + 1, F + 4, 1),
            `fill ${a} ${F + 5} ${f + 1} ${b} ${F + 5} ${f + 1} ${B('spruce_leaves[persistent=true]')}`,
            `fill ${mx - 1} ${F + 5} ${f + 1} ${mx + 1} ${F + 5} ${f + 1} ${B('red_wool')}`, `setblock ${mx - 2} ${F + 6} ${f + 1} ${B('red_wool')}`, `setblock ${mx + 2} ${F + 6} ${f + 1} ${B('red_wool')}`,
            `setblock ${mx} ${F + 6} ${f + 1} ${B('gold_block')}`, `setblock ${a + 1} ${F + 5} ${f + 1} ${B('ochre_froglight')}`, `setblock ${b - 1} ${F + 5} ${f + 1} ${B('verdant_froglight')}`,
            `setblock ${mx} ${F + 3} ${f + 1} ${B('light[level=15]')}`,
            // and a candy cane post under it
            ...stripes(mx, G, f, F - 6, 1));
    }
    // light over the course (invisible light blocks), so it's bright where you run on a dark night: along
    // each part, over each pad, and along the legs across (higher up, over the hops)
    const light = (x, y, z) => c.push(`fill ${x} ${y} ${z} ${x} ${y} ${z} ${B('light[level=15]')} replace air`);
    for (const p of L.pads) { const [x1, z1, x2, z2] = p.box; light(Math.floor((x1 + x2) / 2), F + 2, Math.floor((z1 + z2) / 2)); }
    for (const p of L.parts) {
        if (p.fr) for (let a = 1; a < p.len; a += 4) { const [lx, lz] = at(p.fr, a, 0); light(lx, F + 5, lz); }
        else if (!L.tower) for (let zz = p.z + 1; zz < p.z + p.len; zz += 4) light(p.x, F + 2, zz);
    }
    if (L.tower) for (let zz = z0 + 2; zz < L.tower.cz - TREE.plaza; zz += 3) light(L.x, F + 2, zz);
    // the level's number over the start
    c.push(`kill @e[type=minecraft:text_display,tag=xm_sign,x=${L.x},y=${F + 3},z=${z0 + 3},distance=..3]`,
        `summon minecraft:text_display ${L.x + 0.5} ${F + 3.2} ${z0 + 3.5} {Tags:["xm_sign"],billboard:"vertical",scale:[2f,2f,2f],background:1711276032,brightness:{sky:15,block:15},text:[{text:"LEVEL ${L.n}",color:"white",bold:true},{text:${J('\n' + L.name)},color:"gold"}${(L.n - 1) % 10 === 0 ? `,{text:${J('\n' + L.zone.name)},color:"aqua",italic:true}` : ''}]}`);
    return c.filter(Boolean);
}
function levelCommands(L) {
    // the scenery first (the course goes over the top of it)
    return [...sceneryCommands(L, { F, G, ORIGIN_X, ORIGIN_Z, LEVELS, rngFor, zone: L.zone, levels: design() }), ...courseCommands(L)];
}
// the stretch of the world a level builds: x1 x2 z1 z2
function levelArea(L) {
    return [ORIGIN_X - AREA_W, ORIGIN_X + AREA_W - 1, L.n === 1 ? L.z0 - 110 : L.z0, L.n === LEVELS ? L.z0 + L.length + 110 : L.z0 + L.length - 1];
}
function extraCommands() {
    const [jx, jy, jz] = JAIL, [wx, wy, wz] = WIN;
    return [
        `fill ${jx - 2} ${jy - 1} ${jz - 2} ${jx + 2} ${jy + 3} ${jz + 2} ${B('iron_bars')}`,
        `fill ${jx - 2} ${jy - 1} ${jz - 2} ${jx + 2} ${jy - 1} ${jz + 2} ${B('red_concrete')}`,
        `fill ${jx - 2} ${jy + 3} ${jz - 2} ${jx + 2} ${jy + 3} ${jz + 2} ${B('red_concrete')}`,
        `fill ${jx - 1} ${jy} ${jz - 1} ${jx + 1} ${jy + 2} ${jz + 1} ${B('air')}`,
        // the winner's place: a snowy square round a big Christmas tree, presents under it
        `fill ${wx - 9} ${wy - 2} ${wz - 9} ${wx + 9} ${wy - 2} ${wz + 9} ${B('spruce_planks')}`,
        `fill ${wx - 9} ${wy - 1} ${wz - 9} ${wx + 9} ${wy - 1} ${wz + 9} ${B('snow_block')}`,
        `fill ${wx - 2} ${wy - 1} ${wz - 2} ${wx + 2} ${wy - 1} ${wz + 2} ${B('gold_block')}`,
        ...xmasTree(wx, wy, wz + 6, 11, true),
        ...[[-2, 4, 'red_wool'], [2, 4, 'blue_wool'], [-1, 8, 'lime_wool'], [1, 8, 'white_wool'], [3, 6, 'purple_wool'], [-3, 6, 'yellow_wool']].map(([dx, dz, b]) => `setblock ${wx + dx} ${wy} ${wz + dz} ${B(b)}`),
        ...[[-9, -9], [9, -9], [-9, 9], [9, 9]].flatMap(([dx, dz]) => [...stripes(wx + dx, wy, wz + dz, wy + 3, 1), `setblock ${wx + dx} ${wy + 4} ${wz + dz} ${B('lantern')}`]),
        `fill ${wx - 8} ${wy + 1} ${wz - 8} ${wx + 8} ${wy + 1} ${wz + 8} ${B('light[level=15]')} replace air`,
        `kill @e[type=minecraft:text_display,tag=xm_sign,x=${wx},y=${wy + 4},z=${wz},distance=..5]`,
        `summon minecraft:text_display ${wx + 0.5} ${wy + 4} ${wz + 0.5} {Tags:["xm_sign"],billboard:"center",scale:[3f,3f,3f],brightness:{sky:15,block:15},text:[{text:"YOU SAVED CHRISTMAS!",color:"gold",bold:true},{text:"\\nAll 100 levels",color:"white"}],background:0}`,
    ];
}
// a Christmas tree (x y z: the bottom of its trunk), h tall; lit: lights and a star
export function xmasTree(x, y, z, h, lit, seed = x * 31 + z * 17) {
    const out = [`fill ${x} ${y} ${z} ${x} ${y + h - 2} ${z} ${B('spruce_log')}`];
    const r = rngFor(seed), top = y + h, R = Math.max(2, Math.round(h / 3.2));
    const LIGHTS = ['ochre_froglight', 'verdant_froglight', 'pearlescent_froglight', 'redstone_lamp[lit=true]', 'sea_lantern'];
    for (let yy = y + 2; yy <= top - 1; yy++) {
        const f = (top - yy) / (top - y - 2), rad = Math.max(0, Math.round(R * f + ((yy - y) % 2 ? 0.4 : -0.3)));
        out.push(...crossFill(x, yy, z, rad, 'spruce_leaves[persistent=true]'));
        out.push(...crossFill(x, yy + 1, z, rad, 'snow[layers=1]'));
        if (lit && rad >= 1) for (let k = 0; k < rad + 1; k++) {
            const a = r.next() * Math.PI * 2, dx = Math.round(Math.cos(a) * rad), dz = Math.round(Math.sin(a) * rad);
            out.push(`setblock ${x + dx} ${yy} ${z + dz} ${B(r.pick(LIGHTS))}`);
        }
    }
    out.push(`setblock ${x} ${top} ${z} ${B('spruce_leaves[persistent=true]')}`);
    if (lit) out.push(`setblock ${x} ${top + 1} ${z} ${B('glowstone')}`, `setblock ${x} ${top + 2} ${z} ${B('end_rod[facing=up]')}`,
        `setblock ${x + 1} ${top + 1} ${z} ${B('end_rod[facing=east]')}`, `setblock ${x - 1} ${top + 1} ${z} ${B('end_rod[facing=west]')}`,
        `setblock ${x} ${top + 1} ${z + 1} ${B('end_rod[facing=south]')}`, `setblock ${x} ${top + 1} ${z - 1} ${B('end_rod[facing=north]')}`);
    return out;
}
// a round-ish layer: a plus of two fills (rad 0: one block)
export function crossFill(x, y, z, rad, b) {
    if (rad <= 0) return [`setblock ${x} ${y} ${z} ${B(b)}`];
    return [`fill ${x - rad} ${y} ${z - rad + 1} ${x + rad} ${y} ${z + rad - 1} ${B(b)}`, `fill ${x - rad + 1} ${y} ${z - rad} ${x + rad - 1} ${y} ${z + rad} ${B(b)}`];
}

// ---------- building the world ----------
async function patient(mc, command) {
    try { return await mc(command); } catch (e) {
        if (!/timeout/i.test(e.message)) throw e;
        for (let i = 0; i < 60; i++) { try { await mc('list'); return ''; } catch (e2) { if (!/timeout/i.test(e2.message)) throw e2; } }
        throw e;
    }
}
function levelParts(L) {
    const parts = [[]]; let work = 0;
    for (const c of levelCommands(L)) {
        const m = /^fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+)/.exec(c);
        const wk = m ? (Math.abs(m[4] - m[1]) + 1) * (Math.abs(m[5] - m[2]) + 1) * (Math.abs(m[6] - m[3]) + 1) : 1;
        if (parts[parts.length - 1].length && (work + wk > 300000 || parts[parts.length - 1].length >= 2000)) { parts.push([]); work = 0; }
        parts[parts.length - 1].push(c); work += wk;
    }
    return parts;
}
const progressFile = world => path.join(SAVES_DIR, world, 'unbound-xmas.json');
function saveProgress(n, world = XMAS_WORLD) {
    try { fs.writeFileSync(progressFile(world), JSON.stringify({ build: XMAS_BUILD, levels: LEVELS, done: n, saved: new Date().toISOString() }, null, 2)); } catch { }
}
export function xmasProgress(world = XMAS_WORLD) {
    try { const p = JSON.parse(fs.readFileSync(progressFile(world), 'utf8')); return p.build === XMAS_BUILD ? Math.min(LEVELS, p.done ?? 0) : 0; } catch { return 0; }
}
export function xmasBuilt(world = XMAS_WORLD) {
    try { const p = JSON.parse(fs.readFileSync(progressFile(world), 'utf8')); return p.build === XMAS_BUILD && !!p.built && (p.done ?? 0) >= LEVELS; } catch { return false; }
}
export function markXmasBuilt(world = XMAS_WORLD) {
    fs.writeFileSync(progressFile(world), JSON.stringify({ build: XMAS_BUILD, levels: LEVELS, done: LEVELS, built: new Date().toISOString() }, null, 2));
}
export async function buildXmas(mc, { log = () => {}, progress = () => {}, from = 1, to = LEVELS } = {}) {
    const area = async (x1, z1, x2, z2, fns) => {
        await mc(`forceload add ${x1} ${z1} ${x2} ${z2}`);
        for (let i = 0; i < 300; i++) {
            if (/passed/i.test(await mc(`execute if loaded ${x1} 0 ${z1} if loaded ${x2} 0 ${z2} if loaded ${x1} 0 ${z2} if loaded ${x2} 0 ${z1}`))) break;
            await new Promise(r => setTimeout(r, 100));
        }
        for (const part of fns) {
            const res = await patient(mc, `function xmas:${part}`);
            if (/Unknown|Incorrect|Expected|Invalid|not loaded|Too many|Can't find/i.test(res)) log(`Santa's Workshop build (${part}): ${res.trim().slice(0, 200)}`);
        }
        await mc(`forceload remove ${x1} ${z1} ${x2} ${z2}`);
    };
    if (from === 1) await area(Math.min(JAIL[0], WIN[0]) - 12, Math.min(JAIL[2], WIN[2]) - 12, Math.max(JAIL[0], WIN[0]) + 12, Math.max(JAIL[2], WIN[2]) + 12, ['build/extra']);
    for (let n = from; n <= to; n++) {
        const L = xmasLevel(n);
        const [x1, x2, z1, z2] = levelArea(L);
        await area(x1, z1, x2, z2, Array.from({ length: levelParts(L).length }, (_, i) => `build/${n}_${i + 1}`));
        saveProgress(n);
        progress(n);
    }
    const [sx, sy, sz] = levelStart(xmasLevel(1));
    if (to >= LEVELS) await mc(`setworldspawn ${sx} ${sy} ${sz}`);
}
export function buildPackFiles(from, to) {
    const f = { 'pack.mcmeta': JSON.stringify({ pack: { description: "Unbound Santa's Workshop: building the levels", min_format: 94, max_format: 999 } }, null, 2) };
    if (from === 1) f['data/xmas/function/build/extra.mcfunction'] = extraCommands().join('\n') + '\n';
    for (let n = from; n <= to; n++) levelParts(xmasLevel(n)).forEach((p, i) => { f[`data/xmas/function/build/${n}_${i + 1}.mcfunction`] = p.join('\n') + '\n'; });
    return f;
}
const BUILD_PACK = 'unbound_xmas_build';
export function installXmasBuildPack(world = XMAS_WORLD, from = 1, to = LEVELS) {
    const root = path.join(SAVES_DIR, world, 'datapacks', BUILD_PACK);
    fs.rmSync(root, { recursive: true, force: true });
    for (const [rel, text] of Object.entries(buildPackFiles(from, to))) { const q = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(q), { recursive: true }); fs.writeFileSync(q, text); }
    return `file/${BUILD_PACK}`;
}
export function removeXmasBuildPack(world = XMAS_WORLD) { fs.rmSync(path.join(SAVES_DIR, world, 'datapacks', BUILD_PACK), { recursive: true, force: true }); }
// for the previews (tools/xmas): a level's build commands
export const levelBuildCommands = n => levelCommands(xmasLevel(n));
export const levelSpawnCommands = n => xmasLevel(n).parts.flatMap(p => p.spawn);
export const levelAreaOf = n => levelArea(xmasLevel(n));

// ---------- the data pack: the game ----------
// Minecraft 26.2's overworld without clouds (a clear night: the stars and the moon, and the northern lights)
const NIGHT_OVERWORLD = {
    ambient_light: 0.0,
    attributes: {
        'minecraft:audio/ambient_sounds': { mood: { block_search_extent: 8, offset: 2.0, sound: 'minecraft:ambient.cave', tick_delay: 6000 } },
        'minecraft:audio/background_music': { creative: { max_delay: 24000, min_delay: 12000, sound: 'minecraft:music.creative' }, default: { max_delay: 24000, min_delay: 12000, sound: 'minecraft:music.game' } },
        'minecraft:gameplay/bed_rule': { can_set_spawn: 'always', can_sleep: 'when_dark', error_message: { translate: 'block.minecraft.bed.no_sleep' } },
        'minecraft:gameplay/nether_portal_spawns_piglin': true,
        'minecraft:gameplay/respawn_anchor_works': false,
        'minecraft:visual/ambient_light_color': '#0a0a0a',
        'minecraft:visual/cloud_color': '#00ffffff',
        'minecraft:visual/cloud_height': 320.0,
        'minecraft:visual/fog_color': '#c0d8ff',
        'minecraft:visual/sky_color': '#78a7ff',
    },
    coordinate_scale: 1.0, default_clock: 'minecraft:overworld', has_ceiling: false, has_ender_dragon_fight: false, has_skylight: true,
    height: 384, infiniburn: '#minecraft:infiniburn_overworld', logical_height: 384, min_y: -64,
    monster_spawn_block_light_limit: 0, monster_spawn_light_level: { type: 'minecraft:uniform', max_inclusive: 7, min_inclusive: 0 },
    timelines: '#minecraft:in_overworld',
};
// The northern lights: soft see-through bands of green and purple low in the sky ahead (south: the way
// the course goes). They're text displays (just their background colour) that stay with you, far out,
// and slowly ripple.
export const AURORA = (() => {
    // 40 curtains side by side, each a few soft layers over each other (a bright edge at the bottom, green
    // fading up into blue and purple): together they make the glow fade out upwards
    const out = [], N = 40, W = 12;
    for (let i = 0; i < N; i++) {
        const wx = -215 + i * 430 / (N - 1), wz = 175 + 30 * Math.sin(i * 0.36) + 12 * Math.sin(i * 1.1);
        const wy = 56 + 10 * Math.sin(i * 0.29 + 1) + 4 * Math.sin(i * 0.83), tall = 1 + 0.35 * Math.sin(i * 0.47 + 2);
        out.push({ wx, wy: wy - 1, wz, w: W, h: 2.5, col: 0x5878ffc0, i },
            { wx, wy, wz: wz + 0.5, w: W, h: 15 * tall, col: 0x2a28ff90, i },
            { wx, wy: wy + 8, wz: wz + 1, w: W, h: 22 * tall, col: 0x1630e0b0, i },
            { wx, wy: wy + 20 * tall, wz: wz + 1.5, w: W, h: 22 * tall, col: 0x128a60ff, i },
            { wx, wy: wy + 34 * tall, wz: wz + 2, w: W, h: 16, col: 0x0cb060ff, i });
    }
    return out;
})();
const AUR_PX = [0.15, 0.275];                     // a text display's background for " ", in blocks, at scale 1
function auroraPanel(a, wave = 0) {
    const sx = a.w / AUR_PX[0], sy = (a.h * (1 + 0.15 * Math.sin(wave + a.i * 0.5))) / AUR_PX[1];
    const wy = a.wy + 3 * Math.sin(wave * 0.7 + a.i * 0.33);
    // yaw 180: facing back north at you (its x and z are the world's the other way round). (They're only
    // ever seen from the north: they stay out ahead of you.)
    return `{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[${[-a.wx, wy, -a.wz].map(v => `${v.toFixed(2)}f`)}],scale:[${sx.toFixed(1)}f,${sy.toFixed(1)}f,1f]}`;
}

export function packFiles() {
    const levels = design();
    const f = {
        'pack.mcmeta': JSON.stringify({ pack: { description: "Unbound Santa's Workshop: 100 levels", min_format: 94, max_format: 999 } }, null, 2),
        'data/minecraft/tags/function/load.json': J({ values: ['xmas:load'] }),
        'data/minecraft/tags/function/tick.json': J({ values: ['xmas:tick'] }),
        'data/xmas/tags/block/tree.json': J({ values: TREE_TAG.map(b => `minecraft:${b}`) }),
        'data/xmas/tags/block/bounce.json': J({ values: ['minecraft:brown_wool', 'minecraft:pink_wool', 'minecraft:black_wool', 'minecraft:purple_wool', 'minecraft:magenta_wool'] }),
        'data/xmas/predicate/on_ground.json': J({ condition: 'minecraft:entity_properties', entity: 'this', predicate: { flags: { is_on_ground: true } } }),
    };
    const fn = (name, lines) => { f[`data/xmas/function/${name}.mcfunction`] = lines.join('\n') + '\n'; };
    const title = (who, text, sub, color = 'gold', subColor = 'white') => [
        `title ${who} times 3 30 8`, `title ${who} title ${J({ text, color, bold: true })}`, ...(sub ? [`title ${who} subtitle ${J({ text: sub, color: subColor })}`] : []),
    ];
    const periods = [...new Set([...levels.flatMap(L => L.periods), 2, 4, 10])];
    // (punches hit harder here than in Wipeout: they throw you right off)
    const knock = knockFiles('xmas', 'xm_', { punch: 3, speed: 2.6, swordHits: 6 });
    Object.assign(f, knock.files);
    const slots = slotFiles('xmas', 'xm_');
    Object.assign(f, slots.files);
    f['data/minecraft/dimension_type/overworld.json'] = JSON.stringify(NIGHT_OVERWORLD, null, 2);

    fn('load', [
        ...['xm_level', 'xm_fails', 'xm_jail', 'xm_js', 'xm_v', 'xm_lf', 'xm_ph', 'xm_gen', 'xm_cd', 'xm_bn', 'xm_y', 'xm_cx', 'xm_cy', 'xm_cz', 'xm_px', ...knock.objectives].map(o => `scoreboard objectives add ${o} dummy`),
        'scoreboard players set #20 xm_v 20',
        ...periods.map(p => `scoreboard players set #P${p} xm_v ${p}`),
        'execute unless score #punch xm_v matches 0..1 run scoreboard players set #punch xm_v 1',
        'execute unless score #shield xm_v matches 0.. run scoreboard players set #shield xm_v 0',
        'execute unless score #reset xm_v matches 0.. run scoreboard players set #reset xm_v 0',
        'scoreboard players set #pend xm_v 0',
        'execute unless score #nxt xm_v matches -1.. run scoreboard players set #nxt xm_v -1',
        'execute unless data storage xmas:s save run data modify storage xmas:s save set value "a save gift"',
        `bossbar add xmas:reset ${J({ text: 'Reset' })}`, 'bossbar set xmas:reset color red', 'bossbar set xmas:reset style notched_10',
        ...['immediate_respawn true', 'keep_inventory true', 'advance_time false', 'advance_weather false', 'spawn_mobs false', 'spawn_monsters false',
            'show_death_messages false', 'spawn_phantoms false', 'spawn_wandering_traders false', 'fall_damage false', 'mob_griefing false', 'drowning_damage false',
            'freeze_damage false', 'command_block_output false', 'respawn_radius 0', 'locator_bar false', 'random_tick_speed 0'].map(g => `gamerule ${g}`),
        // a clear night, the moon up over the hills to the east
        'time set 15600', 'weather clear',
        ...slots.load,
        'kill @e[tag=xm_aur]', 'scoreboard players set #aur xm_v 0',
    ]);
    fn('tick', [
        'execute as @a[tag=!xm_in] run function xmas:join',
        'scoreboard players add #t xm_v 1',
        ...periods.map(p => `scoreboard players operation #m${p} xm_v = #t xm_v`), ...periods.map(p => `scoreboard players operation #m${p} xm_v %= #P${p} xm_v`),
        'execute as @e[tag=xm_mv] unless score @s xm_gen = #lvl xm_v unless score @s xm_gen = #nxt xm_v run function xmas:gone',
        'execute if score #pend xm_v matches 1.. run function xmas:pending',
        'execute if score #pend xm_v matches ..0 run function xmas:level_tick',
        'scoreboard players remove @a[scores={xm_cd=1..}] xm_cd 1',
        // teddies and jack-in-the-boxes: bounce
        'execute as @a[tag=xm_in,tag=!xm_ride] at @s if block ~ ~-0.2 ~ #xmas:bounce unless score @s xm_bn matches 1.. unless score @s xm_jail matches 1.. run function xmas:bounce',
        'execute as @a[scores={xm_bn=1..}] run function xmas:bounce_tick',
        // knocked off: below the course, or landed on something below it (on the great tree: out past it)
        'execute as @a[tag=xm_in] store result score @s xm_y run data get entity @s Pos[1] 10',
        `execute as @a[tag=xm_in,tag=!xm_ride] at @s if predicate xmas:on_ground unless score @s xm_jail matches 1.. if score @s xm_y matches ..${F * 10 - 15} run function xmas:fail`,
        `execute as @a[tag=xm_in] unless score @s xm_jail matches 1.. if score @s xm_y matches ..${(F - 4) * 10} run function xmas:fail`,
        'execute as @a[tag=xm_in] store result score @s xm_px run data get entity @s Pos[0] 10',
        `execute if score #lvl xm_v matches ${LEVELS} as @a[tag=xm_in] unless score @s xm_jail matches 1.. unless score @s xm_px matches ${levels[LEVELS - 1].tower.bounds[0] * 10}..${levels[LEVELS - 1].tower.bounds[1] * 10} run function xmas:fail`,
        // (and the great tree's branches are prickly: land in them and you're off)
        `execute if score #lvl xm_v matches ${LEVELS} as @a[tag=xm_in,tag=!xm_ride] at @s if predicate xmas:on_ground unless score @s xm_jail matches 1.. if block ~ ~-0.2 ~ #xmas:tree run function xmas:fail`,
        'execute as @a[scores={xm_jail=1..}] run function xmas:jail/tick',
        'execute as @e[tag=xm_alert] run function xmas:alert/tick',
        ...knock.tick,
        ...slots.tick,
        'execute if score #reset xm_v matches 1.. run function xmas:reset/tick',
        // snow falling round you, and the northern lights staying out there with you
        'execute as @a[tag=xm_in] at @s run particle minecraft:snowflake ~ ~9 ~ 13 3 13 0 9 force @s',
        'execute if score #m10 xm_v matches 0 run function xmas:sky/follow',
        'scoreboard players add #hud xm_v 1',
        'execute if score #hud xm_v matches 10.. as @a[tag=xm_in] run function xmas:hud',
        'execute if score #hud xm_v matches 10.. run scoreboard players set #hud xm_v 0',
        'execute if score #hud xm_v matches 0 run kill @e[type=minecraft:arrow,tag=!xm_keep,nbt={inGround:1b}]',
    ]);
    // ---- the sky ----
    const panels = AURORA;
    fn('sky/make', [
        'kill @e[tag=xm_aur]',
        ...panels.map((a, k) => `summon minecraft:text_display ~ ~ ~ {Tags:["xm_aur","xm_aur${k}"],Rotation:[180f,0f],teleport_duration:10,interpolation_duration:60,view_range:16f,brightness:{sky:15,block:15},background:${a.col | 0},text:" ",transformation:${auroraPanel(a)}}`),
        'scoreboard players set #aur xm_v 1',
    ]);
    // they ripple: four shapes, each melting into the next over three seconds
    for (let k = 0; k < 4; k++) fn(`sky/wave${k}`, panels.map((a, i) => `data merge entity @e[tag=xm_aur${i},limit=1] {start_interpolation:0,interpolation_duration:60,transformation:${auroraPanel(a, k * Math.PI / 2)}}`));
    fn('sky/follow', [
        `execute unless entity @e[tag=xm_aur] as @a[tag=xm_in,limit=1] at @s positioned ~ ${F} ~ run function xmas:sky/make`,
        `execute as @a[tag=xm_in,limit=1] at @s positioned ~ ${F} ~ as @e[tag=xm_aur] run tp @s ~ ~ ~`,
        'scoreboard players add #aw xm_v 1',
        ...[0, 1, 2, 3].map(k => `execute if score #aw xm_v matches ${k * 6} run function xmas:sky/wave${k}`),
        'execute if score #aw xm_v matches 24.. run scoreboard players set #aw xm_v -1',
    ]);
    fn('gone', ['scoreboard players reset @s xm_ph', 'scoreboard players reset @s xm_gen', 'kill @s']);
    fn('join', [
        'tag @s add xm_in', 'gamemode adventure @s', 'clear @s',
        ...slots.join,
        'effect clear @s minecraft:night_vision',
        'execute unless score @s xm_level matches 1.. run scoreboard players set @s xm_level 1',
        'function xmas:goto',
        ...title('@s', "SANTA'S WORKSHOP", "100 levels. Don't get knocked off! The present at the end is the next level.", 'red'),
        'playsound minecraft:block.note_block.chime master @s ~ ~ ~ 1 1', 'playsound minecraft:block.note_block.bell master @s ~ ~ ~ 1 1.5',
    ]);
    fn('hud', [
        'effect give @s minecraft:saturation infinite 0 true', 'effect give @s minecraft:resistance infinite 4 true',
        'execute store result storage xmas:h level int 1 run scoreboard players get @s xm_level',
        'execute if score @s xm_level matches 101.. run data modify storage xmas:h level set value "DONE"',
        'scoreboard players operation @s xm_js = @s xm_jail', 'scoreboard players add @s xm_js 19', 'scoreboard players operation @s xm_js /= #20 xm_v',
        `execute if score @s xm_jail matches 1.. run return run title @s actionbar ${J([{ text: 'WRAPPED UP  ', color: 'red', bold: true }, { score: { name: '@s', objective: 'xm_js' }, color: 'white', bold: true }, { text: 's', color: 'red', bold: true }])}`,
        'execute store result storage xmas:h shield int 1 run scoreboard players get #shield xm_v',
        'execute store result storage xmas:h fails int 1 run scoreboard players get @s xm_fails',
        'data modify storage xmas:h punch set value "ON"', 'execute if score #punch xm_v matches 0 run data modify storage xmas:h punch set value "OFF"',
        'data modify storage xmas:h pc set value "green"', 'execute if score #punch xm_v matches 0 run data modify storage xmas:h pc set value "red"',
        'execute if score #shield xm_v matches 1.. run return run function xmas:hud_shield with storage xmas:h',
        'function xmas:hud_line with storage xmas:h',
    ]);
    fn('hud_line', [`$title @s actionbar [${J({ text: 'Level ', color: 'gold' })},{"text":"$(level)","color":"white","bold":true},${J({ text: '     Fails ', color: 'gold' })},${J({ text: '$(fails)', color: 'white' })},${J({ text: '     Punches ', color: 'gold' })},{"text":"$(punch)","color":"$(pc)","bold":true}]`]);
    fn('hud_shield', [`$title @s actionbar [${J({ text: 'Level ', color: 'gold' })},{"text":"$(level)","color":"white","bold":true},${J({ text: '     Fails ', color: 'gold' })},${J({ text: '$(fails)', color: 'white' })},${J({ text: '     Punches ', color: 'gold' })},{"text":"$(punch)","color":"$(pc)","bold":true},${J({ text: '     Shield x$(shield)', color: 'aqua', bold: true })}]`]);
    fn('alert', [
        'kill @e[tag=xm_alert]',
        '$execute at @s anchored eyes positioned ^ ^0.4 ^5 run summon minecraft:text_display ~ ~ ~ {Tags:["xm_alert","xm_alert_text","xm_anew"],billboard:"center",teleport_duration:2,shadow:1b,background:0,brightness:{sky:15,block:15},scale:[1.3f,1.3f,1.3f],text:[{text:"$(who)",color:"gold",bold:true},{text:"\\n$(what)",color:"$(color)"}]}',
        'scoreboard players set @e[tag=xm_anew] xm_lf 70', 'tag @e[tag=xm_anew] remove xm_anew',
    ]);
    fn('alert/tick', [
        'scoreboard players remove @s xm_lf 1',
        'execute if score @s xm_lf matches ..0 run return run kill @s',
        'execute at @p[tag=xm_in] anchored eyes positioned ^ ^0.4 ^5 run tp @s ~ ~ ~',
    ]);

    // ---- levels: going to one, its obstacles each tick, each try ----
    fn('goto', [
        'execute if score @s xm_jail matches 1.. run return run function xmas:goto_jailed',
        'execute if score @s xm_level matches ..0 run scoreboard players set @s xm_level 1',
        'execute if score @s xm_level matches 101.. run return run function xmas:win_tp',
        ...Array.from({ length: 10 }, (_, k) => `execute if score @s xm_level matches ${k * 10 + 1}..${k * 10 + 10} run return run function xmas:go/${k}`),
    ]);
    for (let k = 0; k < 10; k++) fn(`go/${k}`, levels.slice(k * 10, k * 10 + 10).map(L => `execute if score @s xm_level matches ${L.n} run return run function xmas:lvl/${L.n}`));
    fn('level_tick', [
        ...Array.from({ length: 10 }, (_, k) => `execute if score #lvl xm_v matches ${k * 10 + 1}..${k * 10 + 10} run function xmas:lt/${k}`),
        ...Array.from({ length: 10 }, (_, k) => `execute if score #nxt xm_v matches ${k * 10 + 1}..${k * 10 + 10} run function xmas:ln/${k}`),
    ]);
    for (let k = 0; k < 10; k++) {
        fn(`lt/${k}`, levels.slice(k * 10, k * 10 + 10).map(L => `execute if score #lvl xm_v matches ${L.n} run return run function xmas:lvl/${L.n}/tick`));
        fn(`ln/${k}`, levels.slice(k * 10, k * 10 + 10).map(L => `execute if score #nxt xm_v matches ${L.n} run return run function xmas:lvl/${L.n}/tick`));
    }
    for (const L of levels) {
        const [x, y, z] = levelStart(L);
        const N2 = levels[L.n] || L;
        const lo = Math.min(L.x1, N2.x1), hi = Math.max(L.x2, N2.x2), zEnd = N2.z0 + N2.length;
        const zoneStart = (L.n - 1) % 10 === 0;
        fn(`lvl/${L.n}`, [
            'scoreboard players set @s xm_lf 0',
            `scoreboard players set #lvl xm_v ${L.n}`, `scoreboard players set #nxt xm_v ${L.n < LEVELS ? L.n + 1 : -1}`,
            'forceload remove all', `forceload add ${lo} ${L.z0} ${hi} ${zEnd}`,
            `scoreboard players set @s xm_cx ${x}`, `scoreboard players set @s xm_cy ${y}`, `scoreboard players set @s xm_cz ${z}`,
            'execute unless entity @s[tag=xm_done] run function xmas:respawn',
            'execute if entity @s[tag=xm_done] run function xmas:respawn_on',
            `title @s times 3 30 8`, `title @s title ${J({ text: `Level ${L.n}`, color: 'gold', bold: true })}`, `title @s subtitle ${J({ text: zoneStart ? `${L.name}  -  ${L.zone.name}` : L.name, color: 'white' })}`,
            ...(L.n > 1 && (L.n - 1) % 10 === 0 ? [`title @s times 5 50 12`, `title @s title ${J({ text: `${L.n - 1} LEVELS DONE!`, color: 'gold', bold: true })}`, `title @s subtitle ${J({ text: `On into ${L.zone.name}`, color: 'yellow', bold: true })}`].map(l => `execute if entity @s[tag=xm_done] run ${l}`) : []),
        ]);
        const glo = L.fx - Math.floor((L.w - 1) / 2) - 1;
        fn(`lvl/${L.n}/tick`, [
            ...L.parts.flatMap(p => p.tick),
            L.tower ? `execute positioned ${L.tower.fin.slice(0, 3).join(' ')} as @a[tag=xm_in,dx=${L.tower.fin[3]},dy=${L.tower.fin[4]},dz=${L.tower.fin[5]}] unless score @s xm_jail matches 1.. unless score @s xm_level matches 101.. run function xmas:finish`
                : `execute positioned ${glo - 1} ${F - 0.5} ${L.finish} as @a[tag=xm_in,dx=${L.w + 3},dy=2,dz=1] unless score @s xm_jail matches 1.. unless score @s xm_level matches 101.. run function xmas:finish`,
        ]);
        fn(`lvl/${L.n}/ready`, [`execute if loaded ${lo} 0 ${L.z0} if loaded ${hi} 0 ${zEnd} if loaded ${lo} 0 ${zEnd} if loaded ${hi} 0 ${L.z0} run function xmas:lvl/${L.n}/spawn`]);
        fn(`lvl/${L.n}/spawn`, [
            'scoreboard players set #pend xm_v 0',
            `execute if score #pmode xm_v matches 1 run function xmas:lvl/${L.n}/make`,
            `execute if score #pmode xm_v matches 0 run function xmas:lvl/${L.n}/ensure`,
            ...(L.n < LEVELS ? [`function xmas:lvl/${L.n + 1}/ensure`] : []),
        ]);
        fn(`lvl/${L.n}/ensure`, [`execute unless entity @e[tag=xm_lm,scores={xm_gen=${L.n}}] run function xmas:lvl/${L.n}/make`]);
        fn(`lvl/${L.n}/make`, [
            `execute as @e[tag=xm_mv,scores={xm_gen=${L.n}}] run function xmas:gone`,
            ...L.parts.flatMap(p => p.spawn),
            `summon minecraft:marker ${L.x} ${F} ${L.z0 + 1} {Tags:["xm_mv","xm_new","xm_lm"]}`,
            `scoreboard players set @e[tag=xm_new] xm_gen ${L.n}`, 'tag @e[tag=xm_new] remove xm_new',
            ...L.parts.flatMap(p => p.reroll),
        ]);
        for (const p of L.parts) for (const [name, lines] of Object.entries(p.fns)) fn(`lvl/${L.n}/${p.id}_${name}`, lines);
    }
    fn('respawn', [
        'ride @s dismount', 'tag @s remove xm_ride', 'effect clear @s minecraft:levitation', 'scoreboard players set @s xm_bn 0',
        'execute store result storage xmas:c x int 1 run scoreboard players get @s xm_cx',
        'execute store result storage xmas:c y int 1 run scoreboard players get @s xm_cy',
        'execute store result storage xmas:c z int 1 run scoreboard players get @s xm_cz',
        'function xmas:respawn_tp with storage xmas:c',
        'scoreboard players set #pmode xm_v 1', 'scoreboard players operation #pend xm_v = #lvl xm_v',
    ]);
    fn('respawn_tp', ['$tp @s $(x).5 $(y) $(z).5 0 0', '$spawnpoint @s $(x) $(y) $(z) 0 0']);
    fn('respawn_on', [
        'execute store result storage xmas:c x int 1 run scoreboard players get @s xm_cx',
        'execute store result storage xmas:c y int 1 run scoreboard players get @s xm_cy',
        'execute store result storage xmas:c z int 1 run scoreboard players get @s xm_cz',
        'function xmas:respawn_sp with storage xmas:c',
        'scoreboard players set #pmode xm_v 0', 'scoreboard players operation #pend xm_v = #lvl xm_v',
    ]);
    fn('respawn_sp', ['$spawnpoint @s $(x) $(y) $(z) 0 0']);
    fn('pending', ['execute store result storage xmas:c n int 1 run scoreboard players get #pend xm_v', 'function xmas:pending_n with storage xmas:c']);
    fn('pending_n', ['$function xmas:lvl/$(n)/ready']);
    // the finish: the present pad. Jingle, sparkles, on to the next level
    fn('finish', [
        'playsound minecraft:block.note_block.chime master @s ~ ~ ~ 1 1.2', 'playsound minecraft:block.note_block.bell master @s ~ ~ ~ 0.8 1.8',
        'playsound minecraft:entity.experience_orb.pickup master @s ~ ~ ~ 0.6 1.2',
        'particle minecraft:totem_of_undying ~ ~1 ~ 0.6 0.6 0.6 0.25 40 force @s',
        'scoreboard players add @s xm_level 1', 'tag @s add xm_done', 'schedule function xmas:done_clear 2t',
        'execute if score @s xm_level matches 101.. run return run function xmas:win',
        'function xmas:goto',
    ]);
    fn('done_clear', ['tag @a remove xm_done']);
    // knocked off (fell into the snow): back to the start of the level
    const quips = ['INTO THE SNOW!', 'FACEPLANT!', 'BRRR!', 'NAUGHTY LIST!', 'SNOW ANGEL!', 'WIPEOUT!', 'TIMBER!', 'COAL FOR YOU!'];
    fn('fail', [
        'execute if entity @s[tag=xm_spin] run return 0',
        'playsound minecraft:block.snow.fall master @s ~ ~ ~ 1 0.7', 'playsound minecraft:block.powder_snow.fall master @s ~ ~ ~ 1 0.8', 'playsound minecraft:entity.player.hurt master @s ~ ~ ~ 0.4 1',
        `execute store result score #q xm_v run random value 0..${quips.length - 1}`,
        ...quips.map((q, i) => `execute if score #q xm_v matches ${i} run title @s actionbar ${J({ text: q, color: 'aqua', bold: true })}`),
        'function xmas:again',
    ]);
    fn('again', ['scoreboard players add @s xm_fails 1', 'scoreboard players add @s xm_lf 1', 'function xmas:respawn', 'execute at @s run particle minecraft:snowflake ~ ~1 ~ 0.5 0.8 0.5 0.05 30 force @s']);
    // got by a toy (a train, a mallet...): back to the start of the level
    const deaths = ['SQUASHED!', 'RUN OVER!', 'BONK!', 'TOO SLOW!', 'WRAPPED UP!', 'NUTCRACKED!'];
    fn('zap', [
        'execute if entity @s[tag=xm_spin] run return 0',
        'execute if score @s xm_cd matches 1.. run return 0',
        'execute if score @s xm_jail matches 1.. run return 0',
        'scoreboard players set @s xm_cd 10',
        'particle minecraft:snowflake ~ ~1 ~ 0.4 0.6 0.4 0.08 40 force',
        'particle minecraft:poof ~ ~1 ~ 0.3 0.5 0.3 0.02 12 force',
        'playsound minecraft:entity.player.hurt master @a ~ ~ ~ 1 0.8', 'playsound minecraft:block.wood.break master @s ~ ~ ~ 0.8 0.6',
        `execute store result score #q xm_v run random value 0..${deaths.length - 1}`,
        ...deaths.map((q, i) => `execute if score #q xm_v matches ${i} run title @s actionbar ${J({ text: q, color: 'red', bold: true })}`),
        'function xmas:again',
    ]);
    // knocked: away from what hit you (an arrow with Punch from its side, no damage: you have Resistance)
    fn('hit', [
        'execute if entity @s[tag=xm_spin] run return 0',
        'execute if score @s xm_cd matches 1.. run return 0',
        'execute if score @s xm_jail matches 1.. run return 0',
        'scoreboard players set @s xm_cd 12',
        'ride @s dismount', 'tag @s remove xm_ride',
        'playsound minecraft:entity.player.attack.knockback master @a ~ ~ ~ 1 0.8',
        'playsound minecraft:block.wool.break master @a ~ ~ ~ 1 0.7',
        'execute facing entity @s feet rotated ~ 0 positioned as @s positioned ^ ^ ^1 summon minecraft:marker run tag @s add xm_dir',
        'execute store result score #dx xm_v run data get entity @e[tag=xm_dir,limit=1] Pos[0] 1000',
        'execute store result score #dz xm_v run data get entity @e[tag=xm_dir,limit=1] Pos[2] 1000',
        'execute store result score #px xm_v run data get entity @s Pos[0] 1000', 'execute store result score #pz xm_v run data get entity @s Pos[2] 1000',
        'scoreboard players operation #dx xm_v -= #px xm_v', 'scoreboard players operation #dz xm_v -= #pz xm_v',
        'kill @e[tag=xm_dir]',
        '$execute facing entity @s feet rotated ~ 0 positioned as @s positioned ^ ^1.0 ^-1.05 run summon minecraft:arrow ~ ~ ~ {Tags:["xm_ar"],PierceLevel:1b,damage:1.0d,pickup:2b,weapon:{id:"minecraft:bow",count:1,components:{"minecraft:enchantments":{"minecraft:punch":$(p)}}}}',
        'execute store result entity @e[tag=xm_ar,limit=1] Motion[0] double 0.0018 run scoreboard players get #dx xm_v',
        'data modify entity @e[tag=xm_ar,limit=1] Motion[1] set value 0.05d',
        'execute store result entity @e[tag=xm_ar,limit=1] Motion[2] double 0.0018 run scoreboard players get #dz xm_v',
        'tag @e[tag=xm_ar] remove xm_ar',
    ]);
    fn('bounce', ['effect give @s minecraft:levitation 1 34 true', 'scoreboard players set @s xm_bn 4', 'playsound minecraft:entity.slime.jump master @a ~ ~ ~ 1 0.7', 'playsound minecraft:block.note_block.bell master @a ~ ~ ~ 0.4 2', 'particle minecraft:snowflake ~ ~ ~ 0.4 0.1 0.4 0.05 10']);
    fn('bounce_tick', ['scoreboard players remove @s xm_bn 1', 'execute if score @s xm_bn matches 0 run effect clear @s minecraft:levitation']);
    fn('zip_end', ['execute on passengers run tag @s remove xm_ride', 'execute on passengers run ride @s dismount', 'execute at @s run kill @e[tag=xm_ziph,distance=..3]', 'kill @s']);
    const [wx, wy, wz] = WIN;
    fn('win_tp', ['forceload remove all', `tp @s ${wx + 0.5} ${wy} ${wz + 0.5} 180 0`, `spawnpoint @s ${wx} ${wy} ${wz}`, 'scoreboard players set #lvl xm_v 0', 'scoreboard players set #nxt xm_v -1', 'scoreboard players set #pend xm_v 0']);
    fn('win', [
        'scoreboard players set @s xm_level 101', 'function xmas:win_tp',
        ...title('@s', 'YOU SAVED CHRISTMAS!', 'All 100 levels of the workshop!', 'gold'),
        'playsound minecraft:ui.toast.challenge_complete master @s ~ ~ ~ 1 1',
        ...[[3, 0, 16711680], [-3, 2, 65280], [0, -3, 16766720], [2, 3, 16777215]].map(([dx, dz, col]) =>
            `summon minecraft:firework_rocket ~${dx} ~1 ~${dz} {LifeTime:30,FireworksItem:{id:"minecraft:firework_rocket",count:1,components:{"minecraft:fireworks":{flight_duration:2,explosions:[{shape:"star",colors:[I;${col}],has_trail:1b,has_twinkle:1b}]}}}}`),
    ]);

    // ---- gifts (the same as Wipeout's) ----
    fn('up', [
        `execute if score @s xm_level matches 100.. run return run title @s actionbar ${J({ text: 'Already on the last level', color: 'gold', bold: true })}`,
        '$scoreboard players add @s xm_level $(n)',
        'execute if score @s xm_level matches 101.. run scoreboard players set @s xm_level 100',
        'function xmas:goto',
        'title @s times 4 60 14',
        `title @s title ${J({ text: '⬆ LEVEL UP ⬆', color: 'green', bold: true })}`,
        '$title @s subtitle [{"text":"+$(n)   ","color":"green","bold":true},{"text":"now Level ","color":"white"},{"score":{"name":"@s","objective":"xm_level"},"color":"white","bold":true}]',
        'playsound minecraft:entity.player.levelup master @s ~ ~ ~ 1 1.2', 'playsound minecraft:block.beacon.activate master @s ~ ~ ~ 0.8 1.6',
        'execute at @s run particle minecraft:happy_villager ~ ~1 ~ 0.6 0.8 0.6 0 30 force @s',
        'execute at @s run particle minecraft:totem_of_undying ~ ~1 ~ 0.5 0.7 0.5 0.3 40 force @s',
    ]);
    fn('down', [
        '$scoreboard players remove @s xm_level $(n)',
        'execute if score @s xm_level matches ..0 run scoreboard players set @s xm_level 1',
        'function xmas:goto',
        'title @s times 4 60 14',
        `title @s title ${J({ text: '⬇ LEVEL DOWN ⬇', color: 'red', bold: true })}`,
        '$title @s subtitle [{"text":"-$(n)   ","color":"red","bold":true},{"text":"now Level ","color":"white"},{"score":{"name":"@s","objective":"xm_level"},"color":"white","bold":true}]',
        'playsound minecraft:entity.villager.no master @s ~ ~ ~ 1 0.8', 'playsound minecraft:block.beacon.deactivate master @s ~ ~ ~ 0.8 0.8',
        'execute at @s run particle minecraft:angry_villager ~ ~1.2 ~ 0.6 0.6 0.6 0 12 force @s',
        'execute at @s run particle minecraft:large_smoke ~ ~1 ~ 0.4 0.6 0.4 0.02 20 force @s',
    ]);
    fn('jail', [
        'execute unless score @s xm_jail matches 1.. run function xmas:jail/enter',
        '$scoreboard players add @s xm_jail $(ticks)',
        'execute if score @s xm_jail matches 7200.. run scoreboard players set @s xm_jail 7200',
    ]);
    fn('jail/enter', [
        'function xmas:jail/clear', 'function xmas:respawn', 'execute at @s run function xmas:jail/cage',
        'effect give @s minecraft:jump_boost 9999 250 true',
        'playsound minecraft:block.iron_door.close master @s ~ ~ ~ 1 0.8', ...title('@s', 'JAILED', '', 'red'),
    ]);
    fn('jail/tick', ['scoreboard players remove @s xm_jail 1', 'execute if score @s xm_jail matches ..0 run function xmas:jail/free']);
    fn('jail/cage', [
        'kill @e[type=minecraft:marker,tag=xm_jailpos]',
        'execute align xyz run summon minecraft:marker ~ ~ ~ {Tags:["xm_jailpos"]}',
        'execute align xyz run fill ~-1 ~ ~-1 ~1 ~2 ~1 minecraft:iron_bars replace minecraft:air',
        'execute align xyz run fill ~ ~ ~ ~ ~1 ~ minecraft:air replace minecraft:iron_bars',
        'execute align xyz run fill ~-1 ~3 ~-1 ~1 ~3 ~1 minecraft:iron_bars replace minecraft:air',
    ]);
    fn('goto_jailed', [
        'function xmas:jail/clear',
        'scoreboard players operation #jt xm_v = @s xm_jail', 'scoreboard players set @s xm_jail 0',
        'function xmas:goto',
        'scoreboard players operation @s xm_jail = #jt xm_v',
        'execute at @s run function xmas:jail/cage',
    ]);
    fn('jail/clear', ['execute at @e[type=minecraft:marker,tag=xm_jailpos] run fill ~-1 ~ ~-1 ~1 ~3 ~1 minecraft:air replace minecraft:iron_bars', 'kill @e[type=minecraft:marker,tag=xm_jailpos]']);
    fn('jail/free', ['scoreboard players set @s xm_jail 0', 'function xmas:jail/clear', 'execute at @s run fill ~-1 ~ ~-1 ~1 ~3 ~1 minecraft:air replace minecraft:iron_bars', 'effect clear @s minecraft:jump_boost', 'playsound minecraft:block.iron_door.open master @s ~ ~ ~ 1 1', ...title('@s', 'FREE', '', 'green')]);
    fn('punch_toggle', [
        'execute store success score #was xm_v if score #punch xm_v matches 1',
        'execute if score #was xm_v matches 1 run scoreboard players set #punch xm_v 0',
        'execute if score #was xm_v matches 0 run scoreboard players set #punch xm_v 1',
        ...title('@a', 'PUNCHES ON', 'Arrows and swords can knock you off', 'green').map(l => `execute if score #punch xm_v matches 1 run ${l}`),
        ...title('@a', 'PUNCHES OFF', 'No more arrows or swords', 'red').map(l => `execute if score #punch xm_v matches 0 run ${l}`),
        'execute as @a at @s run playsound minecraft:block.lever.click master @s ~ ~ ~ 1 1',
    ]);
    fn('reset/start', [
        '$data modify storage xmas:s save set value "$(save)"',
        'execute if score #shield xm_v matches 1.. run return run function xmas:reset/blocked',
        'execute if score #reset xm_v matches 1.. run return 0',
        '$scoreboard players set #reset xm_v $(ticks)',
        '$bossbar set xmas:reset max $(secs)',
        'bossbar set xmas:reset players @a', 'bossbar set xmas:reset visible true',
        'function xmas:reset/second',
        ...title('@a', 'RESET INCOMING', '').slice(0, 2),
        '$title @a subtitle {"text":"$(save) saves you","color":"aqua"}',
        'execute as @a at @s run playsound minecraft:block.bell.use master @s ~ ~ ~ 1 0.6',
    ]);
    fn('reset/blocked', ['scoreboard players remove #shield xm_v 1', ...title('@a', 'RESET BLOCKED', 'Your shield took it', 'aqua'), 'execute as @a at @s run playsound minecraft:item.shield.block master @s ~ ~ ~ 1 1']);
    fn('reset/tick', [
        'scoreboard players remove #reset xm_v 1',
        'scoreboard players operation #m xm_v = #reset xm_v', 'scoreboard players operation #m xm_v %= #20 xm_v',
        'execute if score #m xm_v matches 0 run function xmas:reset/second',
        'execute if score #reset xm_v matches ..0 run function xmas:reset/boom',
    ]);
    fn('reset/second', [
        'scoreboard players operation #secs xm_v = #reset xm_v', 'scoreboard players add #secs xm_v 19', 'scoreboard players operation #secs xm_v /= #20 xm_v',
        'execute store result bossbar xmas:reset value run scoreboard players get #secs xm_v',
        'execute store result storage xmas:s secs int 1 run scoreboard players get #secs xm_v',
        'function xmas:reset/name with storage xmas:s',
        'execute if score #secs xm_v matches 1..10 run function xmas:reset/flash with storage xmas:s',
    ]);
    fn('reset/name', [`$bossbar set xmas:reset name [${J({ text: 'RESET IN $(secs)s', color: 'red', bold: true })},${J({ text: '   $(save) saves you', color: 'aqua' })}]`]);
    fn('reset/flash', ['title @a times 0 14 4', '$title @a title {"text":"$(secs)","color":"red","bold":true}', 'title @a subtitle ""', 'execute as @a at @s run playsound minecraft:block.note_block.pling master @s ~ ~ ~ 1 0.8']);
    fn('reset/boom', [
        'scoreboard players set #reset xm_v 0', 'bossbar set xmas:reset visible false',
        'execute as @a[tag=xm_in] run scoreboard players set @s xm_level 1',
        'execute as @a[tag=xm_in] run function xmas:goto',
        ...title('@a', 'RESET!', 'Back to level 1', 'red'),
        'execute as @a at @s run playsound minecraft:entity.wither.death master @s ~ ~ ~ 0.6 1',
    ]);
    fn('save', [
        'execute if score #reset xm_v matches 1.. run return run function xmas:save/stop',
        'scoreboard players add #shield xm_v 1', 'execute if score #shield xm_v matches 4.. run scoreboard players set #shield xm_v 3',
        ...title('@a', 'SHIELD READY', 'The next reset gets blocked', 'aqua'),
        'execute as @a at @s run playsound minecraft:item.armor.equip_diamond master @s ~ ~ ~ 1 1',
    ]);
    fn('save/stop', [
        'scoreboard players set #reset xm_v 0', 'bossbar set xmas:reset visible false',
        ...title('@a', 'SAVED!', 'The reset is stopped', 'green'),
        'execute as @a at @s run playsound minecraft:ui.toast.challenge_complete master @s ~ ~ ~ 1 1.2',
    ]);
    return f;
}

// Writes the pack into the world (making its folder if the world isn't made yet).
export function installXmasPack(world = XMAS_WORLD) {
    const root = path.join(SAVES_DIR, world, 'datapacks', 'unbound_xmas');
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

// The commands for a gift action (run as you, at you): the same actions as Wipeout's. (The level slots
// are started by Unbound itself: slots.js)
export const XMAS_ACTIONS = new Set(['punch', 'punchToggle', 'levelUp', 'levelDown', 'resetTimer', 'saveReset', 'jail', 'levelWheel']);
export function xmasCommands(a, times, { saveGift = 'a save gift' } = {}) {
    const n = (v, lo, hi, def) => Math.max(lo, Math.min(hi, Number.isFinite(+v) && +v > 0 ? Math.round(+v) : def));
    switch (a.type) {
        case 'punch': return [knockCommand('xmas', a, Math.min(n(a.amount, 1, 10, 1) * times, MAX_PUNCHES_PER_GIFT))];
        case 'punchToggle': return ['function xmas:punch_toggle'];
        case 'levelUp': return [`function xmas:up {n:${Math.min(99, n(a.amount, 1, 99, 1) * times)}}`];
        case 'levelDown': return [`function xmas:down {n:${Math.min(99, n(a.amount, 1, 99, 1) * times)}}`];
        case 'resetTimer': { const s = n(a.seconds, 5, 600, 60); return [`function xmas:reset/start {ticks:${s * 20},secs:${s},save:"${String(saveGift).replace(/[^\w ]/g, '').slice(0, 30) || 'a save gift'}"}`]; }
        case 'saveReset': return ['function xmas:save'];
        case 'jail': return [`function xmas:jail {ticks:${Math.min(7200, n(a.seconds, 1, 360, 5) * times * 20)}}`];
        default: return [];
    }
}
