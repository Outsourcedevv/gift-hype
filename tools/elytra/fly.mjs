// Flies every Elytra Rings level with Minecraft's real elytra physics (vanilla LivingEntity fall-flying,
// per tick: no rockets) and a pilot that plans two rings ahead and keeps its speed up like a player,
// to check every ring can really be reached. Prints the levels it can't fly.
//   node tools/elytra/fly.mjs [level ...]        (TRACE=1 to see each ring)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const E = await import(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'elytra.js'));
const G = 0.08;
function tick(s, pitchDeg, yawRad) {
  const f = pitchDeg * Math.PI / 180;                      // + = looking down (MC convention)
  const lx = -Math.sin(yawRad) * Math.cos(f), ly = -Math.sin(f), lz = Math.cos(yawRad) * Math.cos(f);
  const d = Math.hypot(lx, lz), d1 = Math.hypot(s.vx, s.vz);
  let f1 = Math.cos(f); f1 = f1 * f1 * Math.min(1, 1 / 0.4);
  s.vy += G * (-1 + f1 * 0.75);
  if (s.vy < 0 && d > 0) { const d3 = s.vy * -0.1 * f1; s.vx += lx * d3 / d; s.vy += d3; s.vz += lz * d3 / d; }
  if (f < 0 && d > 0) { const d13 = d1 * -Math.sin(f) * 0.04; s.vx += -lx * d13 / d; s.vy += d13 * 3.2; s.vz += -lz * d13 / d; }
  if (d > 0) { s.vx += (lx / d * d1 - s.vx) * 0.1; s.vz += (lz / d * d1 - s.vz) * 0.1; }
  s.vx *= 0.99; s.vy *= 0.98; s.vz *= 0.99;
  s.x += s.vx; s.y += s.vy; s.z += s.vz;
}
// a pilot: each 4 ticks, try a few pitches held for a while and take the one that ends nearest the
// path ahead (the next ring's centre weighted most)
const PITCH = [-50, -35, -25, -15, -8, -3, 0, 4, 8, 14, 22, 32, 45, 60, 75];
function fly(L) {
  const p = L.path, rings = L.rings;
  let s = { x: L.start[0], y: L.start[1], z: L.start[2] + 2, vx: 0, vy: 0, vz: 0.25 };
  // a few ticks of falling before the elytra opens (the mod opens it as soon as you drop)
  for (let k = 0; k < 3; k++) { s.vy -= G; s.vy *= .98; s.x += s.vx; s.y += s.vy; s.z += s.vz; }
  let ri = 0, miss = [], minErr = [];
  for (let t = 0; t < 20 * 120 && ri < rings.length; t++) {
    const g = rings[ri];
    if (t % 4 === 0) {
      // try: pitch pa for 10 ticks, then pb on to this ring and the next one (aiming at each in turn);
      // score how far off the middle of both rings it passes (the next one counting a bit less)
      const g2 = rings[ri + 1];
      let best = null;
      for (const pa of PITCH) for (const pb of [-12, -6, -2, 2, 6, 12, 25]) {
        const c = { ...s }; let score = 0, stage = 0, target = g;
        for (let k = 0; k < 160; k++) {
          const yaw = Math.atan2(-(target.x - c.x), target.z - c.z), pz = c.z;
          tick(c, k < 10 ? pa : pb, yaw);
          if (pz < target.z && c.z >= target.z) {
            const e = Math.hypot(c.x - target.x, c.y - target.y);
            score += (stage === 0 ? 1 : .6) * Math.max(0, e - target.r * .5) ** 2;
            const v = Math.hypot(c.vx, c.vy, c.vz) * 20; if (stage === 1 || !g2) score += Math.max(0, 22 - v) ** 2 * .04;      // (keep your speed up, like a player)
            if (stage === 1 || !g2) break; stage = 1; target = g2;
          }
          if (k === 159) score += 400;
        }
        if (!best || score < best.score) best = { pa, score };
      }
      s.pitch = best.pa;
    }
    const yaw = Math.atan2(-(g.x - s.x), g.z - s.z);
    const pz = s.z; tick(s, s.pitch, yaw);
    if (pz < g.z && s.z >= g.z) {
      const f = (g.z - pz) / (s.z - pz), err = Math.hypot(s.x - g.x, s.y - g.y);
      if (err > g.r - 0.3) miss.push(`ring ${ri + 1}: dx ${(s.x - g.x).toFixed(1)} dy ${(s.y - g.y).toFixed(1)} v${(Math.hypot(s.vx,s.vz)*20).toFixed(0)}`);
      minErr.push(err); if (process.env.TRACE) console.log(`  ring ${ri + 1} z${g.z} y${g.y.toFixed(1)}: dy ${(s.y - g.y).toFixed(1)} dx ${(s.x - g.x).toFixed(1)} speed ${(Math.hypot(s.vx, s.vy, s.vz) * 20).toFixed(0)} pitch ${s.pitch}`); ri++;
    }
    if (s.y < 0 && false) break;
  }
  return { miss, reached: ri, total: rings.length, speed: Math.hypot(s.vx, s.vy, s.vz) * 20 };
}
const which = process.argv.slice(2).map(Number);
const list = which.length ? which : [...Array.from({ length: 10 }, (_, i) => -(i + 1)), ...Array.from({ length: 100 }, (_, i) => i + 1)];
let bad = 0;
for (const n of list) {
  const L = E.elytraLevel(n), r = fly(L);
  if (r.miss.length || r.reached < r.total) { bad++; console.log(`level ${n} ${L.theme}: ${r.miss.slice(0, 3).join(' | ')}${r.reached < r.total ? ` (reached ${r.reached}/${r.total})` : ''}`); }
}
console.log(`${bad} of ${list.length} levels can't be flown by the planner`);
