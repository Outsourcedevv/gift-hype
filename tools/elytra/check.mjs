// Checks every Elytra Rings level can be flown: nothing built inside a tube round the flight path,
// or inside any ring. Prints the levels (and where) that fail.
//   node tools/elytra/check.mjs [level ...]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const E = await import(path.join(here, '..', '..', 'elytra.js'));
const levels = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : E.BUILD_ORDER;
const TUBE = 1.8;               // the clear room round the path's line (you're 0.6 across while gliding)
let bad = 0;
for (const n of levels) {
    const L = E.elytraLevel(n), ops = E.levelOps(n), p = L.path;
    // the boxes, in buckets of 4 blocks along z (in order: later boxes win)
    const buckets = new Map();
    ops.forEach((o, i) => { if (o[6].startsWith('dots:')) return; for (let k = Math.floor(o[2] / 4); k <= Math.floor(o[5] / 4); k++) { let b = buckets.get(k); if (!b) buckets.set(k, b = []); b.push(o); } });
    const blockAt = (x, y, z) => {
        const b = buckets.get(Math.floor(z / 4)); if (!b) return null;
        for (let i = b.length - 1; i >= 0; i--) { const o = b[i]; if (x >= o[0] && x <= o[3] && y >= o[1] && y <= o[4] && z >= o[2] && z <= o[5]) return o[6] === 'air' ? null : o[6]; }
        return null;
    };
    const hits = [];
    const seen = new Set();
    for (let z = p.z1 - 26; z <= p.zLast + 2; z += 0.5) {
        const cx = p.x(z), cy = p.y(z) + 0.3;
        for (let dx = -TUBE; dx <= TUBE; dx += 0.6) for (let dy = -TUBE; dy <= TUBE; dy += 0.6) {
            if (dx * dx + dy * dy > TUBE * TUBE) continue;
            const bx = Math.floor(cx + dx + 0.5), by = Math.floor(cy + dy), bz = Math.floor(z + 0.5), k = `${bx},${by},${bz}`;
            if (seen.has(k)) continue; seen.add(k);
            const b = blockAt(bx, by, bz);
            if (b) hits.push(`z=${bz} x=${bx} y=${by} ${b}`);
        }
    }
    for (const [i, g] of L.rings.entries()) {
        for (let a = 0; a < 16; a++) for (const rr of [0, g.r * 0.5, g.r - 0.7]) {
            const n = [g.nx, g.ny, g.nz], u0 = [n[2], 0, -n[0]], m = Math.hypot(...u0), u = u0.map(v => v / m), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
            const t = a / 16 * Math.PI * 2, px = g.x + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * rr, py = g.y + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * rr, pz = g.z + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * rr;
            const b = blockAt(Math.floor(px + 0.5), Math.floor(py), Math.floor(pz + 0.5));
            if (b) hits.push(`ring ${i + 1}: ${b}`);
        }
    }
    if (hits.length) { bad++; console.log(`level ${n} (${L.theme}): ${hits.length} blocked: ${[...new Set(hits)].slice(0, 6).join(' | ')}`); }
}
console.log(bad ? `${bad} levels have something in the way` : `all ${levels.length} levels are clear`);
