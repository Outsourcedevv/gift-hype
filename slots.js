// The level slots, in Minecraft: a slot machine that appears in the world right in front of you when
// the Level slots gift comes in. Three reels: + or - on the left, then the tens and the ones. They
// spin with every number clearly readable as it rolls past (each one rests a moment in the window
// before the next rolls in), slow down near the end and stop one at a time, left to right. Then
// LEVEL UP! (green) or LEVEL DOWN! (red) lights up over the reels, UP 29 LEVELS under them, and you
// go up or down that many levels.
//
// It's made of display entities: a red and gold body with three windows, the reel numbers (big text)
// behind the body's front, so a number scrolling out of a window is hidden by the body, and bulbs
// round the edge that chase while it spins. Each piece of text is there twice, back to back (a text
// display shows from one side only), so it reads right whichever way that is.
//
// Unbound picks the result (the gift's list of amounts) and starts it with
//   function <ns>:slots/start {s:1,t:2,o:9,n:29,lv:"LEVELS",who:"name"}      (s: 1 up, 0 down)
// run as you. You're held still while it spins (and nothing on the course can knock you).
const J = o => JSON.stringify(o);

// how long it all takes (Unbound waits this long before the next gift's spin)
export const SLOT_MS = 9600;

// ---- the layout (blocks, in the machine's own frame: x to your right, y up, z towards you) ----
const DIST = 5.2;                         // how far in front of your eyes
const REELS = [-1.3, 0, 1.3];            // the reels' middles (x)
const WIN_W = 1.1, WIN_H = 1.44;          // each window
const H = 1.6;                           // how far a number scrolls (it's hidden behind the body there)
const DIGIT = 6;                         // the numbers' text scale (about a block tall)
const TY = -0.82;                        // text sits on its bottom: this puts a line's middle on 0
const BODY = { x1: -2.15, x2: 2.15, y1: -2.45, y2: 2.45 };

// ---- the spin: how long each number takes to roll in (ticks), reel by reel ----
// fast at first (every number readable: it rests in the window, then rolls on), then slower and slower
const FAST = 6, TAIL = [7, 8, 10, 13, 16], REST = 2;
const SCHED = [4, 7, 10].map(f => [...Array(f).fill(FAST), ...TAIL]);
const T0 = 8;                             // the spin starts (after it pops up)
const stops = SCHED.map(d => T0 + d.reduce((a, b) => a + b, 0));
const T_REVEAL = stops[2] + 4, T_CLOSE = T_REVEAL + 52, T_DONE = T_CLOSE + 7;

const q = v => `${+(+v).toFixed(3)}f`;
const tf = (t, s, rot = [0, 0, 0, 1]) => `{left_rotation:[${rot.map(q)}],right_rotation:[0f,0f,0f,1f],translation:[${t.map(q)}],scale:[${s.map(q)}]}`;

export function slotFiles(ns, p) {
    const f = {};
    const fn = (name, lines) => { f[`data/${ns}/function/slots/${name}.mcfunction`] = lines.join('\n') + '\n'; };
    const T = `${p}sl`;                    // every piece
    const parts = [];                      // { tag, kind, front: bool, nbt (summon), t, s, rot }
    // a block piece: corner (x1 y1 z1) to (x2 y2 z2) in the machine's frame
    const block = (tag, b, x1, y1, z1, x2, y2, z2, rot) => {
        parts.push({ tag, kind: 'block_display', b, t: [x1, y1, z1], s: [x2 - x1, y2 - y1, z2 - z1], rot });
    };
    // a piece of text: twice, back to back (the back one turned round: x and z the other way)
    const text = (tag, json, x, y, z, scale) => {
        for (const front of [true, false]) parts.push({ tag, kind: 'text_display', front, json, t: [front ? x : -x, y, front ? z : -z], s: [scale, scale, scale] });
    };

    // the body: red, a little deep, with the three windows' dark backs inside
    block(`${p}sb`, 'red_concrete', BODY.x1, BODY.y1, -0.62, BODY.x2, BODY.y2, -0.36);
    block(`${p}sb`, 'black_concrete', -1.95, -0.8, -0.36, 1.95, 0.8, -0.3);
    // the front: everything round the windows, in front of the numbers (so they're hidden past the windows)
    const wx = REELS.map(c => [c - WIN_W / 2, c + WIN_W / 2]), wy = [-WIN_H / 2, WIN_H / 2], z1 = 0.06, z2 = 0.24;
    block(`${p}sb`, 'red_concrete', BODY.x1, wy[1], z1, BODY.x2, BODY.y2, z2);
    block(`${p}sb`, 'red_concrete', BODY.x1, BODY.y1, z1, BODY.x2, wy[0], z2);
    block(`${p}sb`, 'red_concrete', BODY.x1, wy[0], z1, wx[0][0], wy[1], z2);
    block(`${p}sb`, 'red_concrete', wx[0][1], wy[0], z1, wx[1][0], wy[1], z2);
    block(`${p}sb`, 'red_concrete', wx[1][1], wy[0], z1, wx[2][0], wy[1], z2);
    block(`${p}sb`, 'red_concrete', wx[2][1], wy[0], z1, BODY.x2, wy[1], z2);
    // the body's sides and back (so it's a box seen from any side), and its gold trim
    block(`${p}sb`, 'red_concrete', BODY.x1, BODY.y1, -0.36, BODY.x1 + 0.1, BODY.y2, z1);
    block(`${p}sb`, 'red_concrete', BODY.x2 - 0.1, BODY.y1, -0.36, BODY.x2, BODY.y2, z1);
    block(`${p}sb`, 'gold_block', BODY.x1 - 0.06, BODY.y2, -0.66, BODY.x2 + 0.06, BODY.y2 + 0.14, 0.3);
    block(`${p}sb`, 'gold_block', BODY.x1 - 0.06, BODY.y1 - 0.14, -0.66, BODY.x2 + 0.06, BODY.y1, 0.3);
    block(`${p}sb`, 'gold_block', BODY.x1 - 0.14, BODY.y1 - 0.14, -0.66, BODY.x1, BODY.y2 + 0.14, 0.3);
    block(`${p}sb`, 'gold_block', BODY.x2, BODY.y1 - 0.14, -0.66, BODY.x2 + 0.14, BODY.y2 + 0.14, 0.3);
    // a gold frame round each window
    for (const [a, b] of wx) {
        block(`${p}sb`, 'gold_block', a - 0.08, wy[1], z2, b + 0.08, wy[1] + 0.08, z2 + 0.05);
        block(`${p}sb`, 'gold_block', a - 0.08, wy[0] - 0.08, z2, b + 0.08, wy[0], z2 + 0.05);
        block(`${p}sb`, 'gold_block', a - 0.08, wy[0], z2, a, wy[1], z2 + 0.05);
        block(`${p}sb`, 'gold_block', b, wy[0], z2, b + 0.08, wy[1], z2 + 0.05);
    }
    // a green garland along the top with a gold star in the middle
    block(`${p}sb`, 'green_concrete', BODY.x1 - 0.1, BODY.y2 + 0.14, -0.5, BODY.x2 + 0.1, BODY.y2 + 0.38, 0.2);
    block(`${p}sb`, 'gold_block', -0.3, BODY.y2 + 0.45, -0.25, 0.3, BODY.y2 + 1.05, -0.15, [0, 0, 0.3827, 0.9239]);
    // the bulbs round the edge (they chase while it spins): two groups, one lit while the other's dark
    const bulbs = [];
    for (let i = 0; i < 11; i++) { const x = BODY.x1 + 0.2 + i * (BODY.x2 - BODY.x1 - 0.4) / 10; bulbs.push([x, BODY.y2 - 0.25], [x, BODY.y1 + 0.25]); }
    for (let i = 1; i < 8; i++) { const y = BODY.y1 + 0.25 + i * (BODY.y2 - BODY.y1 - 0.5) / 8; bulbs.push([BODY.x1 + 0.2, y], [BODY.x2 - 0.2, y]); }
    bulbs.forEach(([x, y], i) => block(`${p}sb${i % 2 ? 'b' : 'a'}`, i % 2 ? 'ochre_froglight' : 'brown_concrete', x - 0.09, y - 0.09, z2, x + 0.09, y + 0.09, z2 + 0.14));

    // the reels: two numbers each (one in the window, the other waiting above or gone below)
    REELS.forEach((x, r) => {
        for (const k of ['A', 'B']) text(`${p}sr${r}${k}`, { text: r === 0 ? '+' : '0', color: 'white', bold: true }, x, (k === 'A' ? 0 : H) + TY, 0, DIGIT);
    });
    // the words: over the reels and under them
    text(`${p}stop`, { text: 'LEVEL SLOTS', color: 'gold', bold: true }, 0, 1.2, 0.3, 2.4);
    text(`${p}sbot`, { text: '', color: 'white' }, 0, -1.95, 0.3, 1.7);

    // ---- making it: everything summoned small at your eyes' level in front of you, then grown ----
    parts.forEach((pt, i) => { if (pt.kind === 'block_display') pt.id = `${p}sp${i}`; });
    const summon = (pt, small) => {
        const t = small ? pt.t.map(v => v * 0.04) : pt.t, s = small ? pt.s.map(v => v * 0.04) : pt.s;
        const tags = [T, `${p}snew`, pt.tag, ...(pt.kind === 'text_display' ? [`${pt.tag}${pt.front ? 'f' : 'k'}`, pt.front ? `${p}snf` : `${p}snk`] : [pt.id, `${p}snf`])];
        const base = `Tags:${J(tags)},brightness:{sky:15,block:15},view_range:2f,transformation:${tf(t, s, pt.rot)}`;
        return pt.kind === 'block_display' ? `summon minecraft:block_display ~ ~ ~ {${base},block_state:{Name:"minecraft:${pt.b}"}}`
            : `summon minecraft:text_display ~ ~ ~ {${base},background:0,shadow:1b,line_width:400,text:${J(pt.json)}}`;
    };
    const grow = (pt, dur, small) => {
        const t = small ? pt.t.map(v => v * 0.04) : pt.t, s = small ? pt.s.map(v => v * 0.04) : pt.s;
        return `{start_interpolation:0,interpolation_duration:${dur},transformation:${tf(t, s, pt.rot)}}`;
    };
    // each piece's own tag (the text pieces' front and back copies have their own)
    const sel = pt => pt.id ? `@e[tag=${pt.id},limit=1]` : `@e[tag=${pt.tag}${pt.front ? 'f' : 'k'},limit=1]`;
    const summonLines = parts.map(pt => summon(pt, true));

    // start (run as you, at you): the machine in front of you, facing you, and you held still
    fn('start', [
        `execute if score #wrun ${p}v matches 1 run return 0`,
        `$scoreboard players set #wsg ${p}v $(s)`, `$scoreboard players set #wt1 ${p}v $(t)`, `$scoreboard players set #wt2 ${p}v $(o)`,
        `$data modify storage ${ns}:sl n set value $(n)`, `$data modify storage ${ns}:sl lv set value "$(lv)"`, `$data modify storage ${ns}:sl who set value "$(who)"`,
        `kill @e[tag=${T}]`, `tag @a remove ${p}spin`, `tag @s add ${p}spin`,
        `attribute @s minecraft:movement_speed modifier add ${ns}:slots -1 add_multiplied_total`,
        `attribute @s minecraft:jump_strength modifier add ${ns}:slots -1 add_multiplied_total`,
        // look straight ahead at it
        'tp @s ~ ~ ~ ~ 0',
        `execute rotated ~ 0 anchored eyes positioned ^ ^0.1 ^${DIST} run function ${ns}:slots/make`,
        `scoreboard players set #ws ${p}v 0`, `scoreboard players set #wrun ${p}v 1`,
        'playsound minecraft:block.note_block.chime master @s ~ ~ ~ 1 0.8',
        'playsound minecraft:entity.experience_orb.pickup master @s ~ ~ ~ 0.6 0.6',
    ]);
    fn('make', [
        ...summonLines,
        // the bottom line: who sent it
        `function ${ns}:slots/who with storage ${ns}:sl`,
        // turned to face you (the back copies of the text: the other way)
        `execute as @e[tag=${p}snf] rotated ~180 0 run tp @s ~ ~ ~ ~ ~`,
        `execute as @e[tag=${p}snk] rotated ~ 0 run tp @s ~ ~ ~ ~ ~`,
        `tag @e[tag=${p}snew] remove ${p}snew`,
        `particle minecraft:end_rod ~ ~ ~ 1.6 1.6 0.2 0.05 40 force`,
    ]);
    fn('who', [`$execute as @e[tag=${p}sbot] run data merge entity @s {text:${J({ text: 'from $(who)', color: 'white' })}}`]);

    // ---- every tick while it's going ----
    const ev = {};
    const at = (t, ...lines) => { (ev[t] ??= []).push(...lines); };
    at(1, ...parts.map(pt => `data merge entity ${sel(pt)} ${grow(pt, 6, false)}`), `playsound minecraft:block.note_block.bell master @a[tag=${p}spin] ~ ~ ~ 1 1.2`);
    // the bulbs chase while it spins
    for (let t = T0; t < T_REVEAL; t += 4) {
        const lit = ((t - T0) / 4) % 2 === 0;
        at(t, `execute as @e[tag=${p}sba] run data merge entity @s {block_state:{Name:"minecraft:${lit ? 'ochre_froglight' : 'brown_concrete'}"}}`,
            `execute as @e[tag=${p}sbb] run data merge entity @s {block_state:{Name:"minecraft:${lit ? 'brown_concrete' : 'ochre_froglight'}"}}`);
    }
    // each reel: a number rolls in at each step
    const pos = (r, k, y) => {                             // the two copies of reel r's number k at height y
        const x = REELS[r];
        return [[`${p}sr${r}${k}f`, [x, y + TY, 0]], [`${p}sr${r}${k}k`, [-x, y + TY, 0]]];
    };
    const move = (r, k, y, dur) => pos(r, k, y).map(([tag, t]) => `execute as @e[tag=${tag}] run data merge entity @s {start_interpolation:0,interpolation_duration:${dur},transformation:${tf(t, [DIGIT, DIGIT, DIGIT])}}`);
    SCHED.forEach((durs, r) => {
        const N = durs.length;
        let t = T0;
        for (let k = 1; k <= N; k++) {
            const d = durs[k - 1], inc = k % 2 ? 'B' : 'A', out = k % 2 ? 'A' : 'B', back = N - k;
            // the next number goes up above the window (out of sight)...
            if (r === 0) {
                const same = back % 2 === 0;               // + and - take turns; it ends on the right one
                at(t, `execute if score #wsg ${p}v matches 1 run function ${ns}:slots/r0${inc.toLowerCase()}_${same ? 'p' : 'm'}`,
                    `execute if score #wsg ${p}v matches 0 run function ${ns}:slots/r0${inc.toLowerCase()}_${same ? 'm' : 'p'}`);
            } else {
                at(t, `scoreboard players operation #sym ${p}v = #wt${r} ${p}v`, `scoreboard players add #sym ${p}v ${10 - (back % 10)}`,
                    `scoreboard players operation #sym ${p}v %= #10 ${p}v`,
                    `execute store result storage ${ns}:sl sym int 1 run scoreboard players get #sym ${p}v`,
                    `function ${ns}:slots/r${r}${inc.toLowerCase()}_n with storage ${ns}:sl`);
            }
            // ...then rolls down into it while the last one rolls out below
            at(t + REST, ...move(r, inc, 0, d - REST), ...move(r, out, -H, d - REST),
                `execute as @a[tag=${p}spin] at @s run playsound minecraft:block.note_block.hat master @s ~ ~ ~ 0.7 ${(1.3 + r * 0.2).toFixed(2)}`);
            t += d;
        }
        // stopped
        at(t, `execute as @a[tag=${p}spin] at @s run playsound minecraft:block.iron_trapdoor.close master @s ~ ~ ~ 1 ${(0.8 + r * 0.15).toFixed(2)}`,
            `execute as @a[tag=${p}spin] at @s run playsound minecraft:block.note_block.bell master @s ~ ~ ~ 0.8 ${(1 + r * 0.25).toFixed(2)}`);
    });
    // the next number's text, put above the window at once (no sliding there)
    const snap = (r, k, json) => pos(r, k, H).map(([tag, t]) => `execute as @e[tag=${tag}] run data merge entity @s {start_interpolation:0,interpolation_duration:0,text:${json},transformation:${tf(t, [DIGIT, DIGIT, DIGIT])}}`);
    for (const k of ['A', 'B']) {
        fn(`r0${k.toLowerCase()}_p`, snap(0, k, J({ text: '+', color: 'white', bold: true })));
        fn(`r0${k.toLowerCase()}_m`, snap(0, k, J({ text: '−', color: 'white', bold: true })));
        for (const r of [1, 2]) fn(`r${r}${k.toLowerCase()}_n`, snap(r, k, `{"text":"$(sym)","color":"white","bold":true}`).map(l => `$${l}`));
    }
    // the result: the numbers go green (up) or red (down), the words light up, sparkles
    const finals = SCHED.map(d => d.length % 2 ? 'B' : 'A');
    const colour = c => finals.flatMap((k, r) => [`execute as @e[tag=${p}sr${r}${k}] run data modify entity @s text.color set value "${c}"`]);
    at(T_REVEAL, `execute if score #wsg ${p}v matches 1 run function ${ns}:slots/win_up with storage ${ns}:sl`,
        `execute if score #wsg ${p}v matches 0 run function ${ns}:slots/win_down with storage ${ns}:sl`);
    fn('win_up', [
        ...colour('green'),
        `execute as @e[tag=${p}stop] run data merge entity @s {text:${J({ text: 'LEVEL UP!', color: 'green', bold: true })}}`,
        `$execute as @e[tag=${p}sbot] run data merge entity @s {text:${J({ text: 'UP $(n) $(lv)', color: 'green', bold: true })}}`,
        `execute as @e[tag=${p}sba] run data merge entity @s {block_state:{Name:"minecraft:verdant_froglight"}}`,
        `execute as @e[tag=${p}sbb] run data merge entity @s {block_state:{Name:"minecraft:lime_concrete"}}`,
        `execute as @a[tag=${p}spin] at @s run playsound minecraft:entity.player.levelup master @s ~ ~ ~ 1 1.1`,
        `execute as @a[tag=${p}spin] at @s run playsound minecraft:block.note_block.chime master @s ~ ~ ~ 1 1.5`,
        `execute as @a[tag=${p}spin] at @s rotated ~ 0 anchored eyes positioned ^ ^ ^${DIST - 0.3} run particle minecraft:totem_of_undying ~ ~ ~ 1.8 1.4 0.2 0.25 120 force`,
        `execute as @a[tag=${p}spin] at @s rotated ~ 0 anchored eyes positioned ^ ^ ^${DIST - 0.3} run particle minecraft:happy_villager ~ ~ ~ 2 1.8 0.3 0 40 force`,
    ]);
    fn('win_down', [
        ...colour('red'),
        `execute as @e[tag=${p}stop] run data merge entity @s {text:${J({ text: 'LEVEL DOWN!', color: 'red', bold: true })}}`,
        `$execute as @e[tag=${p}sbot] run data merge entity @s {text:${J({ text: 'DOWN $(n) $(lv)', color: 'red', bold: true })}}`,
        `execute as @e[tag=${p}sba] run data merge entity @s {block_state:{Name:"minecraft:redstone_block"}}`,
        `execute as @e[tag=${p}sbb] run data merge entity @s {block_state:{Name:"minecraft:red_concrete"}}`,
        `execute as @a[tag=${p}spin] at @s run playsound minecraft:block.beacon.deactivate master @s ~ ~ ~ 1 0.8`,
        `execute as @a[tag=${p}spin] at @s run playsound minecraft:entity.villager.no master @s ~ ~ ~ 1 0.8`,
        `execute as @a[tag=${p}spin] at @s rotated ~ 0 anchored eyes positioned ^ ^ ^${DIST - 0.3} run particle minecraft:large_smoke ~ ~ ~ 1.8 1.4 0.2 0.02 50 force`,
        `execute as @a[tag=${p}spin] at @s rotated ~ 0 anchored eyes positioned ^ ^ ^${DIST - 0.3} run particle minecraft:angry_villager ~ ~ ~ 2 1.8 0.3 0 16 force`,
    ]);
    // the result flashes
    for (let t = T_REVEAL + 6; t < T_CLOSE - 4; t += 6) {
        const on = ((t - T_REVEAL) / 6) % 2 === 0;
        at(t, `execute if score #wsg ${p}v matches 1 as @e[tag=${p}sba] run data merge entity @s {block_state:{Name:"minecraft:${on ? 'lime_concrete' : 'verdant_froglight'}"}}`,
            `execute if score #wsg ${p}v matches 0 as @e[tag=${p}sba] run data merge entity @s {block_state:{Name:"minecraft:${on ? 'red_concrete' : 'redstone_block'}"}}`);
    }
    // gone again: shrinks away, then you go up or down
    at(T_CLOSE, ...parts.filter(pt => pt.kind === 'block_display' || !pt.tag.startsWith(`${p}sr`)).map(pt => `data merge entity ${sel(pt)} ${grow(pt, 6, true)}`),
        ...[0, 1, 2].flatMap(r => ['A', 'B'].flatMap(k => pos(r, k, 0).map(([tag, t]) => `execute as @e[tag=${tag}] run data merge entity @s {start_interpolation:0,interpolation_duration:6,transformation:${tf(t.map(v => v * 0.04), [0.2, 0.2, 0.2])}}`))),
        `execute as @a[tag=${p}spin] at @s run playsound minecraft:entity.item.pickup master @s ~ ~ ~ 1 0.6`);
    at(T_DONE, `function ${ns}:slots/done`);
    fn('done', [
        `kill @e[tag=${T}]`, `scoreboard players set #wrun ${p}v 0`,
        `execute as @a[tag=${p}spin] run function ${ns}:slots/free`,
        `execute if score #wsg ${p}v matches 1 as @a[tag=${p}spin] at @s run function ${ns}:slots/go_up with storage ${ns}:sl`,
        `execute if score #wsg ${p}v matches 0 as @a[tag=${p}spin] at @s run function ${ns}:slots/go_down with storage ${ns}:sl`,
        `tag @a remove ${p}spin`,
    ]);
    fn('go_up', [`$function ${ns}:up {n:$(n)}`]);
    fn('go_down', [`$function ${ns}:down {n:$(n)}`]);
    fn('free', [`attribute @s minecraft:movement_speed modifier remove ${ns}:slots`, `attribute @s minecraft:jump_strength modifier remove ${ns}:slots`]);
    const times = Object.keys(ev).map(Number).sort((a, b) => a - b);
    for (const t of times) fn(`t/${t}`, ev[t]);
    // (checked in tens of ticks, so it's a few checks a tick)
    const groups = {};
    for (const t of times) (groups[Math.floor(t / 10)] ??= []).push(t);
    fn('tick', [
        `scoreboard players add #ws ${p}v 1`,
        ...Object.entries(groups).map(([g, ts]) => `execute if score #ws ${p}v matches ${g * 10}..${g * 10 + 9} run function ${ns}:slots/g${g}`),
        `execute if score #ws ${p}v matches ${T_DONE + 40}.. run function ${ns}:slots/done`,
    ]);
    for (const [g, ts] of Object.entries(groups)) fn(`g${g}`, ts.map(t => `execute if score #ws ${p}v matches ${t} run function ${ns}:slots/t/${t}`));
    fn('stop', [`kill @e[tag=${T}]`, `scoreboard players set #wrun ${p}v 0`, `execute as @a[tag=${p}spin] run function ${ns}:slots/free`, `tag @a remove ${p}spin`]);

    return {
        files: f,
        load: [`scoreboard players set #10 ${p}v 10`, `scoreboard players set #wrun ${p}v 0`, `kill @e[tag=${T}]`],
        tick: [`execute if score #wrun ${p}v matches 1 run function ${ns}:slots/tick`],
        // run as a player who joins: let go if they left mid-spin
        join: [`function ${ns}:slots/free`, `tag @s remove ${p}spin`],
    };
}

// The command Unbound runs (as you) for a spin that lands on `result` (e.g. 29 or -12)
export function slotCommand(ns, result, who) {
    const n = Math.min(99, Math.abs(Math.round(result))) || 1;
    const name = String(who || 'a viewer').replace(/[^\w .\-]/g, '').trim().slice(0, 16) || 'a viewer';
    return `function ${ns}:slots/start {s:${result > 0 ? 1 : 0},t:${Math.floor(n / 10)},o:${n % 10},n:${n},lv:"${n === 1 ? 'LEVEL' : 'LEVELS'}",who:"${name}"}`;
}
