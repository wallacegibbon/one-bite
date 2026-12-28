/* browser-free smoke test: data -> generation -> meshing (fake GL) */
global.window = global;
const path = require('path');
const base = path.join(__dirname, '..');
require(path.join(base, 'data', 'fruits.js'));
require(path.join(base, 'data', 'creatures.js'));
require(path.join(base, 'data', 'world.js'));
require(path.join(base, 'data', 'player.js'));
require(path.join(base, 'data', 'i18n.js'));
require(path.join(base, 'src', 'i18n.js'));
require(path.join(base, 'src', 'engine.js'));
require(path.join(base, 'src', 'world.js'));
require(path.join(base, 'src', 'worldgen.js'));
require(path.join(base, 'src', 'models.js'));
require(path.join(base, 'src', 'body.js'));
require(path.join(base, 'src', 'entities.js'));

const F = window.FRUTARIA;
/* Which cells a liquid fills. The world carries two liquids now -- the sea and
   the island's lake, under two ids -- and every water figure in this file is a
   figure about the authored square, where only the one of them exists. Asking an
   id here is how a check ends up counting nothing and calling that a result. */
const isLiquid = (b) => !!(b && F.BLOCKS[b] && F.BLOCKS[b].liquid);

// every language table must cover exactly the same keys: a missing translation
// would otherwise only surface as a raw dotted key sitting in the UI
{
  const ids = F.LANGS.map(l => l.id);
  const keys = Object.keys(F.T.zh).sort();
  let bad = 0;
  for (const id of ids) {
    const missing = keys.filter(k => F.T[id][k] === undefined);
    const extra = Object.keys(F.T[id]).filter(k => F.T.zh[k] === undefined).sort();
    if (missing.length || extra.length) {
      bad++;
      console.log('!! i18n table', id, 'missing', missing.length, ':', missing.join(','), ' extra:', extra.join(','));
    }
  }
  console.log('i18n 语言', ids.join('/'), '每语言', keys.length, '键', bad ? '!! ' + bad + ' 张表不一致' : 'OK');
  if (bad) process.exitCode = 1;
}
/* Keys built at runtime never appear in the HTML, so the table check above
   never asks about them, and a missing one does not crash: t() prints the
   raw dotted key into the UI as is. Every reaction the observe log can
   print -- the fallback and each value the attitude tables hold -- and
   every store name the store code can ask for must hold a non-empty string
   in every language. */
{
  const ids = F.LANGS.map(l => l.id);
  const reactions = new Set(['flee', 'hostile', 'curious', 'ignore']);
  for (const c of F.CREATURES)
    for (const v of Object.values(c.attitude || {})) reactions.add(v);
  const storeKeys = ['cellar', 'tree', 'yourTree'];
  let bad = 0;
  for (const id of ids) {
    for (const r of reactions)
      if (typeof F.T[id]['att.' + r] !== 'string' || !F.T[id]['att.' + r].trim()) {
        bad++;
        console.log('!! i18n 动态键', id, '缺 att.' + r + '（观察日志会原样打印键名）');
      }
    for (const k of storeKeys)
      if (typeof F.T[id]['store.' + k] !== 'string' || !F.T[id]['store.' + k].trim()) {
        bad++;
        console.log('!! i18n 动态键', id, '缺 store.' + k + '（窖名会原样打印键名）');
      }
  }
  console.log('i18n 动态键 att.*/store.*', ids.join('/'), '每语言', reactions.size + storeKeys.length, '键', bad ? '!! 缺 ' + bad + ' 条' : 'OK');
  if (bad) process.exitCode = 1;
}
/* A model has to fit the box its body collides with. The box is a square
   footprint that does not turn with the body, so what matters is the model's
   horizontal **radius**: a model wider than its box walks an arm, a snout or a
   head through a wall the body is pressed against, and the player trusts the
   box -- docs/04 s4 makes size a hard gate, not flavour. A limb may cross
   the line a little (a swinging arm, a tail, a muzzle carried over the chest),
   so the allowance is 0.1 m. Before this check existed nothing in the build
   could see it: the frog's snout hung 0.13 m outside its box. */
const extents = (modelId, sc) => {
    let r = 0, top = 0, bottom = 0;
    for (const part of F.MODELS[modelId].parts) {
      for (const b of part.boxes) {
        for (const cx of [b[0], b[0] + b[3]]) for (const cz of [b[2], b[2] + b[5]])
          r = Math.max(r, Math.hypot(cx, cz) * sc);
        top = Math.max(top, (b[1] + b[4]) * sc);
        bottom = Math.min(bottom, b[1] * sc);
      }
    }
  return { r, top, bottom };
};
{
  const TOL_R = 0.1, TOL_H = 0.06;
  const bodies = [['human', F.HUMAN_FORM.scale, F.HUMAN_FORM.size]];
  for (const fruit of F.FRUITS)
    bodies.push([fruit.creature, F.CREATURE_BY_ID[fruit.creature].scale, fruit.form.size]);
  let bad = 0;
  for (const [modelId, sc, size] of bodies) {
    const e = extents(modelId, sc), hw = size[0] / 2;
    const over = [];
    if (e.r > hw + TOL_R) over.push(`半径 ${e.r.toFixed(3)} > ${hw.toFixed(3)}+${TOL_R}`);
    if (e.top > size[1] + TOL_H) over.push(`顶 ${e.top.toFixed(3)} > ${size[1]}+${TOL_H}`);
    if (e.bottom < -0.001) over.push(`脚 below ${(e.bottom.toFixed(3))}`);
    if (over.length) { bad++; console.log('!! 模型超出碰撞盒', modelId, over.join(', ')); }
  }
  console.log('模型/碰撞盒', bodies.length, '个身体', bad ? '!! ' + bad + ' 个穿模' : 'OK');
  if (bad) process.exitCode = 1;
}
/* A body is looked at from the left and from the right, and the two halves of
   every model here are authored as a pair: a part named `...L` with a twin named
   `...R`. Nothing asked whether the pair was still a pair. A leg authored a
   hundredth of a unit off its twin is not visible in a film -- you look at a frog
   and you see a frog -- but the body leans, and it is exactly what a model edit
   introduces by accident: the frog's gathered hind leg was split into two stepped
   boxes in one commit and both halves had to be mirrored by hand, with nothing
   in the build to say whether the second one had been.
   So this asks two things of every model the game can draw. Every `...L` part has
   an `...R` twin, its pivot mirrored and its boxes a mirror image of the twin's.
   And a part with no twin -- a trunk, a shell, a head, eyes and flanks included
   -- is symmetric about x = 0 on its own, because that is what such a part is.
   The comparison is on rounded keys rather than on the numbers themselves: the
   mirrored end of a span is computed as -(x0 + dx), and in floating point that is
   not always the literal the other side was authored with. */
{
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  /* a box as a key, optionally written the other way round about x = 0 */
  const key = (b, mirror) => {
    const x0 = b[0], x1 = r6(b[0] + b[3]);
    const a = mirror ? -x1 : r6(x0), c = mirror ? -r6(x0) : x1;
    return [r6(Math.min(a, c)), r6(Math.max(a, c)), r6(b[1]), r6(b[2]), r6(b[3]), r6(b[4]), r6(b[5])].join(',');
  };
  const set = (boxes, mirror) => boxes.map(b => key(b, mirror)).sort();
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  const bad = [];
  let pairs = 0, alone = 0;
  for (const id of Object.keys(F.MODELS)) {
    const byName = {};
    for (const p of F.MODELS[id].parts) byName[p.name] = p;
    for (const p of F.MODELS[id].parts) {
      if (!/[LR]$/.test(p.name)) {
        alone++;
        if (!same(set(p.boxes, true), set(p.boxes, false)))
          bad.push(`${id}.${p.name} is not symmetric about x = 0 and has no twin`);
        continue;
      }
      /* each pair is judged once, from the L side; the R side reaching its twin
         is the same question and would only print it twice */
      if (!p.name.endsWith('L')) continue;
      const twin = byName[p.name.slice(0, -1) + 'R'];
      if (!twin) { bad.push(`${id}.${p.name} has no ...R twin`); continue; }
      pairs++;
      const pp = p.pivot || [0, 0, 0], tp = twin.pivot || [0, 0, 0];
      if (Math.abs(pp[0] + tp[0]) > 1e-6 || Math.abs(pp[1] - tp[1]) > 1e-6 || Math.abs(pp[2] - tp[2]) > 1e-6)
        bad.push(`${id}: ${p.name}/${twin.name} pivots ${pp} and ${tp} do not mirror`);
      if (!same(set(p.boxes, true), set(twin.boxes, false)))
        bad.push(`${id}: ${p.name} and ${twin.name} are not mirror images`);
    }
  }
  console.log('模型左右对称', `${Object.keys(F.MODELS).length} 个身体 ${pairs} 对 ${alone} 个单部分`,
    bad.length ? '!! ' + bad.join('; ') : 'OK 全部沿 x=0 镜像');
  if (bad.length) process.exitCode = 1;
}
/* The gate two above asks about the boxes as authored. A model is not drawn as
   authored: every part turns about its own pivot, and a joint built so that two
   faces merely rest against each other -- which is how eight of the human's ten
   joints are built, the torso resting on the hips, the shin on the thigh -- has
   to stay in contact through the whole of what its limb does, or the body grows
   a crack at the hip on every step and reads as a pile of boxes.
   Measured, it holds: walked through a whole stride at four speeds and through
   the air and crouch poses on top, every joint of every model stays closed to
   0.0000. That is the number this locks. It is a bound rather than a proof --
   the halves are compared as the bounding boxes of their corners, which is what
   a rotated box has, so two boxes overlapping in those bounds is necessary for
   contact and not quite sufficient -- and it is worth having anyway, because the
   eight butt joints hold today only because of the axis each one turns about.
   Turn a shoulder about a different axis and one of them opens, and until now
   nothing in the build would have said. */
{
  const apply = (m, q) => [m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12],
    m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13],
    m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]];
  /* the box the draw ends up with for one of these parts: the corners where the
     matrix puts them, and the extent they cover */
  const bounds = (b, m) => {
    const r = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const x of [b[0], b[0] + b[3]]) for (const y of [b[1], b[1] + b[4]]) for (const z of [b[2], b[2] + b[5]]) {
      const c = apply(m, [x, y, z]);
      for (let i = 0; i < 3; i++) { if (c[i] < r[i]) r[i] = c[i]; if (c[i] > r[i + 3]) r[i + 3] = c[i]; }
    }
    return r;
  };
  /* how far apart two of those are: 0 where they overlap, else the gap on the
     axis that separates them furthest */
  const apart = (a, b) => {
    let worst = 0;
    for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.max(b[i] - a[i + 3], a[i] - b[i + 3]));
    return worst;
  };

  const bad = [];
  let poses = 0, joints = 0, worstSep = 0, worstAt = '-';
  for (const id of Object.keys(F.MODELS)) {
    const parts = F.MODELS[id].parts.map(q => ({ part: q, pivot: q.pivot || [0, 0, 0] }));
    const byName = {}; for (const e of parts) byName[e.part.name] = e;
    /* a whole stride at the four speeds the gait reaches -- the pose table is
       indexed by `gait`, so a stride is 0 to 1 and a body at rest is in it --
       and the two poses that are not a stride at all */
    const st = [];
    for (const move of [0, 0.3, 0.6, 1])
      for (let k = 0; k < 24; k++)
        st.push({ t: k / 24, gait: k / 24, move, phase: 0, off: 0, swim: 0, held: 0, turn: 0,
          air: 0, crouch: 0 });
    for (const w of [0.5, 1])
      st.push({ t: 0, gait: 0, move: 0.6, phase: 0, off: 0, swim: 0, held: 0, turn: 0, air: w, crouch: w });
    poses += st.length;
    for (const s of st) {
      const ms = {};
      for (const e of parts) ms[e.part.name] = F.partMatrix(F.M4.create(), F.M4.create(), e, s, parts);
      /* where each part's boxes ended up in this pose, once: a body compares
         every one of its child's boxes against every one of the parent's, and
         recomputing the parent's corners per child is the whole cost of the gate */
      const pb = {};
      for (const e of parts) pb[e.part.name] = e.part.boxes.map(b => bounds(b, ms[e.part.name]));
      for (const e of parts) {
        if (!e.part.parent) continue;
        joints++;
        const q = byName[e.part.parent];
        let best = Infinity;
        for (const a of e.part.boxes) {
          const ca = bounds(a, ms[e.part.name]);
          for (const b of pb[q.part.name]) best = Math.min(best, apart(ca, b));
        }
        if (best > worstSep) { worstSep = best; worstAt = `${id} ${e.part.name}->${e.part.parent}`; }
        if (best > 1e-6 && bad.length < 4)
          bad.push(`${id} ${e.part.name}->${e.part.parent} opens by ${best.toFixed(4)}`);
      }
    }
  }
  console.log('关节闭合', `${poses} 个姿势 ${joints} 处关节，最开 ${worstSep.toFixed(4)}` +
    (worstAt === '-' ? '' : `（${worstAt}）`),
    bad.length ? '!! ' + bad.join('; ') : 'OK 没有一个关节张开');
  if (bad.length) process.exitCode = 1;
}
/* The two gates above ask whether a model is PUT TOGETHER right -- mirrored, and
   closed at every joint -- and neither asks whether it MOVES right. A body can be
   symmetric, hold every joint and still snap: a branch in `partAngles` that opens
   at a threshold turns the pose table into a step function, every joint still
   closes on both sides of it, and the animal jerks. This is the question the
   movement work kept having to ask by eye, held instead.

   One whole stride of the gait phase, sampled finely, and for every part the
   largest distance any of its own corners travels in a SINGLE step of that phase
   against the largest distance it travels over the WHOLE stride. The ratio is the
   reading, and it is resolution-dependent by construction -- a step of phase is
   1/240 of a cycle here, while one frame of a stride is 1/24 of one for the
   person and about 1/27 for the turtle -- so the bound is stated at this
   resolution and the resolution is stated with it. Measured worst across the
   three bodies at 240 steps: **0.0589**, the turtle's shell, which rides 0.184 m
   across a stride and so has the least travel to divide into; the turtle's wings
   travel 1.480 m and read 0.0245, and the person's shins 3.538 m and 0.0141. The
   bound is one tenth.

   A part that does not move at all is not a pass, it is a fact worth printing:
   the frog's eight leg parts hold still through a whole ground stride, because a
   hopper has no walk for its legs to carry -- `stride: 0` on its row, and item 40
   of OPEN-ISSUES measured the consequence when a body in water is refused its hop.
   Counting them keeps that from being mistaken for a gate that never ran. */
{
  const STEPS = 240, BOUND = 0.1;
  const sbad = [];
  let smoved = 0, sstill = 0, sworst = 0, sworstAt = '-';
  for (const id of Object.keys(F.MODELS)) {
    const parts = F.MODELS[id].parts.map(q => ({ part: q, pivot: q.pivot || [0, 0, 0] }));
    const poses = [];
    for (let k = 0; k <= STEPS; k++) {
      const g = k / STEPS;
      const s = { t: g, gait: g, move: 1, phase: 0, off: 0, swim: 0, held: 0, turn: 0, air: 0, crouch: 0 };
      const per = {};
      for (const e of parts) {
        const m = F.partMatrix(F.M4.create(), F.M4.create(), e, s, parts);
        const cs = [];
        for (const b of e.part.boxes)
          for (const fx of [b[0], b[0] + b[3]])
            for (const fy of [b[1], b[1] + b[4]])
              for (const fz of [b[2], b[2] + b[5]])
                cs.push([m[0] * fx + m[4] * fy + m[8] * fz + m[12],
                  m[1] * fx + m[5] * fy + m[9] * fz + m[13],
                  m[2] * fx + m[6] * fy + m[10] * fz + m[14]]);
        per[e.part.name] = cs;
      }
      poses.push(per);
    }
    for (const e of parts) {
      const nm = e.part.name, first = poses[0][nm];
      let travel = 0;
      for (const per of poses) {
        const B = per[nm];
        for (let k = 0; k < B.length; k++) {
          const d = Math.hypot(B[k][0] - first[k][0], B[k][1] - first[k][1], B[k][2] - first[k][2]);
          if (d > travel) travel = d;
        }
      }
      if (travel < 1e-6) { sstill++; continue; }
      smoved++;
      let worst = 0;
      for (let i = 1; i < poses.length; i++) {
        const A = poses[i - 1][nm], B = poses[i][nm];
        for (let k = 0; k < A.length; k++) {
          const d = Math.hypot(B[k][0] - A[k][0], B[k][1] - A[k][1], B[k][2] - A[k][2]);
          if (d > worst) worst = d;
        }
      }
      const ratio = worst / travel;
      if (ratio > sworst) { sworst = ratio; sworstAt = `${id} ${nm}`; }
      if (ratio > BOUND && sbad.length < 4)
        sbad.push(`${id} ${nm} moves ${(ratio * 100).toFixed(1)}% of its own stride in one step`);
    }
  }
  console.log('步态平滑', `${Object.keys(F.MODELS).length} 个身体，一个完整步态采样 ${STEPS} 步，` +
    `${smoved} 个部分在动、${sstill} 个不动，最大单步占自身行程 ${(sworst * 100).toFixed(1)}%` +
    (sworstAt === '-' ? '' : `（${sworstAt}）`),
    sbad.length ? '!! ' + sbad.join('; ') : `OK 上限 ${(BOUND * 100).toFixed(0)}%，没有一处跳变`);
  if (sbad.length) process.exitCode = 1;
}
/* The collision-box gate asks whether a model fits the box its body collides with, and it
   asks it of the boxes **as authored** -- it never poses anything, so it cannot
   see a body driven somewhere by its own gait. This asks the question one step
   further, and the step was missing: does a body stay on the ground it walks on
   **while it walks**?
   Every part that rests on the model's ground line is walked through a full stride
   on the game's own gait and asked for the lowest point the draw would put under
   it. Nothing may go below the line. What this caught, and nothing else could:
   the sea turtle's shell. Its body rests at 0.00 because it has no legs to stand
   on and the row gives it no launch -- docs/03 says it hauls the shell along with
   its flippers -- so the ride the `bob` animation gives every body was spending
   half of every stride pushing the plastron through the sand it drags on. Measured
   off the matrices the draw uploads at the row's own 1.45 m/s: the shell reached
   **-0.0572 m**, five centimetres seventy-two of shell under the ground it drags
   on. The clamp in `partAngles` now holds the ride at the
   line, and the same measurement reads **0.0000** -- while the frog's and the
   person's feet, which are what reach the ground for them, still read 0.0000 and
   were never near the clamp.
   The parts asked are the ones that rest on the line, which is the FOOT law's own
   definition of touching it and not a new one: a turtle's rear flippers rest 0.12
   up and are therefore outside it, as they have always been, and the 4.2 mm a
   trailing plate takes up at the bottom of its swing is printed below rather than
   asserted away. */
{
  const apply = (m, q) => [m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12],
    m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13],
    m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]];
  const scales = { human: F.HUMAN_FORM.scale };
  for (const fruit of F.FRUITS) scales[fruit.creature] = F.CREATURE_BY_ID[fruit.creature].scale;
  let bad = 0;
  const notes = [];
  for (const modelId of Object.keys(scales)) {
    const sc = scales[modelId];
    const parts = F.MODELS[modelId].parts.map(q => ({ part: q, pivot: q.pivot || [0, 0, 0] }));
    let rest = 0, any = 0, restName = '-', anyName = '-';
    for (let i = 0; i <= 240; i++) {
      const st = { t: i / 60, gait: i / 240, move: 1, air: 0, crouch: 0,
        phase: 0, off: 0, swim: 0, held: 0, turn: 0 };
      for (const e of parts) {
        const m = F.partMatrix(F.M4.create(), F.M4.create(), e, st, parts);
        const rests = e.part.restLow <= F.FOOT;
        for (const b of e.part.boxes) for (const fx of [b[0], b[0] + b[3]])
          for (const fy of [b[1], b[1] + b[4]]) for (const fz of [b[2], b[2] + b[5]]) {
            const y = apply(m, [fx, fy, fz])[1] * sc;
            if (y < any) { any = y; anyName = e.part.name; }
            if (rests && y < rest) { rest = y; restName = e.part.name; }
          }
      }
    }
    if (rest < -0.0005) {
      bad++;
      console.log('!! 行走穿地', modelId, restName, rest.toFixed(4));
    }
    notes.push(modelId + '  resting ' + rest.toFixed(4) + '(' + restName + ')  all '
      + any.toFixed(4) + '(' + anyName + ')');
  }
  console.log('行走穿地', notes.join(' | '), bad ? '!! ' + bad + ' 个身体走在地上之下' : 'OK');
  if (bad) process.exitCode = 1;
}
/* The same law asked of the HOP, which is the question the gate above does not ask:
   it walks every body through a stride, and a frog does not walk. The `air` weight
   is a different pose entirely and no stride gate sets it, so a body could put a
   foot through the ground on the way up and the way down and nothing would say.
   That is what happened -- 0.0041 m under on the landing and 0.0054 m under on the
   launch (item 46) -- and the FOOT block's compensation now reads the air pose's
   turn as well as the gait's, so this holds it.
   Simulated with the game's own ease rather than a pose built by hand: `airAmt`
   goes in at 7 a second and out at 11 (`airInto` in body.js), which is why `air`
   is not 1 at a small `off` and why assuming it is gives the dip at the wrong
   place. The body is thrown at the launch both bodies were measured making and
   integrated under the game's gravity until it settles, and every part of every
   body is asked for its lowest point against the ground under it. */
{
  const N = window.FRUTARIA, DT = 1 / 60, G = N.GRAVITY;
  const scales = { human: N.HUMAN_FORM.scale };
  for (const fruit of N.FRUITS) scales[fruit.creature] = N.CREATURE_BY_ID[fruit.creature].scale;
  const apply = (m, q) => [m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12],
    m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13],
    m[2] * q[0] + m[6] * q[1] + m[10] * q[2] + m[14]];
  let bad = 0;
  const notes = [];
  for (const modelId of Object.keys(scales)) {
    const sc = scales[modelId];
    const parts = N.MODELS[modelId].parts.map(q => ({ part: q, pivot: q.pivot || [0, 0, 0] }));
    const H = N.MODEL_H[modelId] * sc;
    const lowOf = (e, st) => {
      const m = F.partMatrix(F.M4.create(), F.M4.create(), e, st, parts);
      let lo = 1e9;
      for (const b of e.part.boxes) for (const fx of [b[0], b[0] + b[3]])
        for (const fy of [b[1], b[1] + b[4]]) for (const fz of [b[2], b[2] + b[5]])
          lo = Math.min(lo, apply(m, [fx, fy, fz])[1] * sc);
      return lo;
    };
    /* the two throws worth asking about: the full launch, and a small one, because
       the dip is worst at a small `off` and a big hop spends less time there */
    for (const v0 of [8.3, 2.0]) {
      let air = 0, y = 0, vy = v0, worst = { w: 1e9 };
      for (let i = 0; i < 300; i++) {
        const want = y > 0.0005 ? 1 : 0;
        air += (want - air) * Math.min(1, DT * (want ? 7 : 11));
        vy -= G * DT; y += vy * DT;
        if (y < 0) { y = 0; vy = 0; }
        const off = Math.max(0, Math.min(1, y / H));
        for (const e of parts) {
          const st = { t: i * DT, gait: 0, move: 0, air, crouch: 0, phase: 0,
            off, swim: 0, held: 0, turn: 0 };
          const w = y + lowOf(e, st);
          if (w < worst.w) worst = { w, part: e.part.name, off: +off.toFixed(3) };
        }
        if (i > 30 && y === 0 && vy === 0) break;
      }
      if (worst.w < -0.0005) {
        bad++;
        console.log('!! 跳跃穿地', modelId, worst.part, worst.w.toFixed(4), 'at off', worst.off);
      }
      notes.push(modelId + '@' + v0 + ' ' + worst.w.toFixed(4));
    }
  }
  console.log('跳跃穿地', notes.join(' | '), bad ? '!! ' + bad + ' 次跳跃把脚放进地里' : 'OK');
  if (bad) process.exitCode = 1;
}
/* The crouch is the third signal the draw reads off a body and it was the only one
   of the three that was a switch: `wind` ramps up over `HOP_LOAD` while the feet
   are down and was put to zero in no frames at all on the frame the legs push
   off. `air` beside it -- the other half of the same transition, asked of the
   same condition inverted four lines above it -- has always been eased.
   So the law is asked here rather than measured once: the weight may not move
   faster than the rate it is loaded at, in either body, and the pose consequence
   of that is then a number this file can hold. `Math.random` is held still for
   the run because a hop's own period is drawn from it
   (`hop.period * (0.75 + Math.random() * 0.55)`), and a gate that measured a
   different hop every run could only hold a range. */
{
  const N = window.FRUTARIA, DT = 1 / 60;
  const rnd = Math.random;
  Math.random = () => 0.5;                        // one hop period, one errand, every run
  try {
    const W = new N.World(N.WORLD.w, N.WORLD.h, N.WORLD.d);
    N.generate(W, N.WORLD.seed);
    const isL = (x, y, z) => { const b = W.get(x, y, z); return !!(b && N.BLOCKS[b] && N.BLOCKS[b].liquid); };
    const topSolid = (x, z) => { for (let y = W.h - 1; y >= 0; y--) { const b = W.get(x, y, z); if (b && !isL(x, y, z)) return y; } return -1; };
    const flat = (x, z, n) => { for (let k = 1; k <= n; k++) if (topSolid(x, z + k) !== topSolid(x, z)) return false; return true; };
    const RUN = 30;
    let at = null;
    for (let x = 8; x < W.w - RUN - 8 && !at; x++) for (let z = 8; z < W.d - RUN - 8; z++) {
      if (isL(x, topSolid(x, z) + 1, z) || topSolid(x, z) < 20 || !flat(x, z, RUN)) continue;
      at = { x, z, y: topSolid(x, z) }; break;
    }
    const notes = [];
    let bad = 0;
    /* the weight itself: how far one frame may move it */
    const allowance = DT / N.HOP_LOAD;
    for (const [have, want, may] of [[1, 0, -allowance], [0.5, 0, -allowance], [0, 1, 1]]) {
      const step = N.hopWeight(have, want, DT) - have;
      if (Math.abs(step - may) > 1e-9) {
        bad++;
        console.log('!! 跳跃势律 hopWeight', have, '->', want, 'stepped', step.toFixed(6), 'allowance', may.toFixed(6));
      }
    }
    /* and the consequence, in the body: the largest single-frame step of any
       angle any part takes across a whole crossing of flat dry ground */
    for (const id of ['frog', 'turtle']) {
      const sp = N.CREATURE_BY_ID[id];
      const pl = new N.Player(W);
      const c = new N.Creature(sp, at.x + 0.5, at.y + 1.05, at.z + 0.5);
      const g = { time: 0, creatures: [c], player: pl, particles: null };
      c.orbit = null; c.state = 'wander';
      const parts = N.MODELS[sp.model].parts.map(q => ({ part: q, pivot: q.pivot || [0, 0, 0] }));
      let prev = null, worst = { d: 0, who: '', crouch: 0, was: 0 }, cw = 0, cworst = 0;
      let airborne = 0, loaded = 0, run = 0, spells = 0;
      for (let i = 0; i < 900; i++) {
        c.tx = at.x + 0.5; c.tz = at.z + RUN - 1.5;
        c.update(DT, pl, W, g); g.time += DT;
        if ((c.airAmt || 0) > 0.5) airborne++;
        /* how much of the animal's land time it stands at the clamp of the weight
           -- the reason the weight is worth an ease and not a detail */
        if ((c.crouch || 0) > 0.99) { loaded++; run++; } else if (run) { spells++; run = 0; }
        const st = { t: g.time, gait: c.gait || 0, move: N.walkMove(c.speed, sp.speed),
          air: c.airAmt || 0, off: c.off === undefined ? 1 : c.off, crouch: c.crouch || 0,
          phase: c.phase || 0, swim: c.swim || 0, held: c.held || 0, turn: c.bend || 0 };
        const ang = parts.map(e => { const a = N.partAngles(e, st, 0); return [a.rx, a.ry, a.rz]; });
        if (prev) {
          let d = 0, who = '';
          for (let k = 0; k < ang.length; k++) for (let j = 0; j < 3; j++) {
            const s = Math.abs(ang[k][j] - prev[k][j]);
            if (s > d) { d = s; who = parts[k].part.name; }
          }
          if (d > worst.d) worst = { d, who, crouch: st.crouch, was: cw };
        }
        cworst = Math.max(cworst, Math.abs(st.crouch - cw));
        cw = st.crouch;
        prev = ang;
      }
      if (cworst > allowance + 1e-9) {
        bad++;
        console.log('!! 跳跃势律', id, 'the crouch signal stepped', cworst.toFixed(4), 'over', allowance.toFixed(4));
      }
      notes.push(id + ' 姿态最大一帧 ' + worst.d.toFixed(4) + '(' + worst.who + ', crouch ' +
        worst.was.toFixed(2) + '->' + worst.crouch.toFixed(2) + ') 蹲伏信号 ' + cworst.toFixed(4) +
        ' 腾空 ' + (airborne / 900 * 100).toFixed(1) + '% 满载 ' + (loaded / 900 * 100).toFixed(1) + '%/' + spells + '次');
    }
    console.log('跳跃势律', notes.join(' | '), ' 权重每帧至多', allowance.toFixed(4),
      bad ? '!! ' + bad + ' 处超过' : 'OK');
    if (bad) process.exitCode = 1;
  } finally { Math.random = rnd; }
}
/* The tread belongs to the hold. `TREAD` is the floor under a stroke and its own
   comment says what it is for: a body the water is holding up that is going
   nowhere is not kicking at the lake, but it is not a statue either, so its legs
   run the same table shrunken to the effort of staying in place. That is a
   statement about the HOLD -- and the floor did not read it. It was
   `max(s1, TREAD*(1-s1))`, so the instant a body's stroke signal crossed the
   water gate the full floor appeared whether or not anything was holding the body
   up, and the pose stepped: read off partAngles, a frog's thigh ran 0.0000 rad of
   hip pitch on the land side of the gate and **0.19 rad** on the other side of
   it, in one frame, because the amplitude went from nothing to 0.178.
   A body wading a shore the water does not carry is exactly that case -- the
   column is deep enough to wet it and not deep enough to hold it up, `held` is 0
   there, and a wild frog driven along one of Mirrorlake's 138 such columns spends
   a third of its frames past the gate with nothing holding it. So the floor is
   multiplied by the hold now, which is what its own comment always said it was.
   What it cost: nothing. Every figure the chapters pin is unchanged to the digit
   -- swimming 0.333 m of sweep and 0.125 of rise, floating 0.037 and 0.014, the
   land pose foot y 0.016 and knee 82.54 -- because every one of them is a body
   the water holds, where `held` is 1 and the factor does nothing. What it bought
   is the step collapsing: measured the same way, a body in water the water does
   not carry spreads **0.0033 rad** of hip pitch at a crawl against the **0.0579**
   it treads at when the water does hold it -- 5.7% of it, where before the factor
   it was very nearly all of it -- while the same body crossing that column at
   speed still strokes, and strokes 13 times what the tread is. */
{
  const N = window.FRUTARIA;
  const th = N.MODELS.frog.parts.find(p => p.name === 'thighL');
  const entry = { part: th, pivot: th.pivot };
  const cyc = 2 * Math.PI / N.SWIM_RATE;
  /* how far this part's hip pitch travels over one whole stroke, which is the
     measure of whether it is stroking at all */
  const spread = (o) => {
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i <= 180; i++) {
      const st = Object.assign({ t: 1.37 + (i / 180) * cyc, gait: 0, move: 0, air: 0,
        crouch: 0, phase: 0, off: 0, swim: 0, held: 0, turn: 0 }, o);
      const a = N.partAngles(entry, st, 0);
      if (a.rx < lo) lo = a.rx;
      if (a.rx > hi) hi = a.rx;
    }
    return hi - lo;
  };
  const tread = spread({ swim: 0, held: 1 });        // held up, going nowhere: it treads
  const wade = spread({ swim: 0.011, held: 0 });     // not held up, barely moving
  const cross = spread({ swim: 0.9, held: 0 });      // not held up, crossing it at speed
  const ok = tread > 0 && wade < tread / 4 && cross > tread * 4;
  console.log('踩水律', 'held=1 静止踩水', tread.toFixed(4),
    ' held=0 浅水爬行', wade.toFixed(4), '占', (100 * wade / tread).toFixed(1) + '%',
    ' held=0 浅水疾行', cross.toFixed(4), '倍', (cross / tread).toFixed(1), ok ? 'OK' : '!! 踩水floor没有跟着hold');
  if (!ok) process.exitCode = 1;
}
/* Back-face culling is on for every draw the renderer makes (engine.js: the
   culler is enabled once, and only the selection highlight ever turns it off),
   and nothing in the game calls frontFace, so GL's own rule stands: a triangle
   is front-facing when its three vertices run counter-clockwise seen from the
   side its normal points at -- which is the side the cross product of two of
   its edges points at. A face wound the other way round is not drawn at all,
   and what reaches the lens instead is whatever lies behind it.
   This was not a subtle loss. MeshBuilder.box() walked each face's four points
   in the order they read as a face -- and made normals that pointed into the
   box. Every creature body and every micro block in the game was turned inside
   out: the near side of a body was thrown away before it reached the lens, and
   the lens was shown the inside of the far walls instead, with the constant of
   the far face standing in for the near one. Measured then: a box standing 0.4 m
   in front of a body, wholly inside the body's own silhouette, still
   moved 7394 pixels of a 640x480 frame when it was deleted, and drawn on its own
   it covered 23515 -- pixels that were a body's colour, but the inside of it.
   Nothing downstream could tell the difference, because the inside of a body is
   still the colour of that body.
   So the winding is read here in pure data, where it costs nothing: the normal
   of both triangles of all six faces of that test box has to
   point away from that box's own centre, and so does every triangle of every
   body in the game as the model builder really builds them. */
{
  /* The two triangles of a face are the six vertices as they are emitted: the
     builder fans a face out as v0,v1,v2 then v0,v2,v3, so the second triangle
     sits in emitted slots 3,4,5 -- not in the corners 0,2,3 of the fan. */
  const TRI = [[0, 1, 2], [3, 4, 5]];
  const bad = [];
  let c = [0, 0, 0];
  /* the signed volume the three vertices sweep against the box centre: positive
     when the run of the three is the way round the outward normal points */
  const side = (p, o, f, t) => {
    const at = (k) => o + ((f * 6 + t[k]) * 3);
    const ax = p[at(1)] - p[at(0)], ay = p[at(1) + 1] - p[at(0) + 1], az = p[at(1) + 2] - p[at(0) + 2];
    const bx = p[at(2)] - p[at(0)], by = p[at(2) + 1] - p[at(0) + 1], bz = p[at(2) + 2] - p[at(0) + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    let d = 0;
    for (let k = 0; k < 3; k++)
      d += [nx, ny, nz][k] * ((p[at(0) + k] + p[at(1) + k] + p[at(2) + k]) / 3 - c[k]);
    return d;
  };
  let tris = 0;
  const mb = new F.MeshBuilder();
  const B = [-1.6, 2.4, -2.4, 3.2, 3.0, 4.4];
  c = [B[0] + B[3] / 2, B[1] + B[4] / 2, B[2] + B[5] / 2];
  mb.box(B[0], B[1], B[2], B[3], B[4], B[5], [0.42, 0.38, 0.35], false);
  if (mb.n !== 36) bad.push(`${mb.n} vertices for one box, expected 36`);
  for (let f = 0; f < 6; f++) for (const t of TRI) {
    const d = side(mb.pos, 0, f, t);
    tris++;
    if (!(d > 0)) bad.push(`face ${f} triangle ${t.join('')} points into the box (${d.toFixed(2)})`);
  }
  /* the same rule read off the bodies as the model builder really builds them,
     crease shades and all */
  for (const id of Object.keys(F.MODELS)) {   // every body the game can draw, not the two it had first
    let outward = 0, mine = 0;
    for (const part of F.MODELS[id].parts) {
      const m = new F.MeshBuilder();
      const ao = part.boxAO || [];
      for (let i = 0; i < part.boxes.length; i++) {
        const b = part.boxes[i];
        m.box(b[0], b[1], b[2], b[3], b[4], b[5], [0.5, 0.5, 0.5], false, ao[i] || 1);
        c = [b[0] + b[3] / 2, b[1] + b[4] / 2, b[2] + b[5] / 2];
        const o = i * 36 * 3;        // three floats a vertex, 36 vertices a box
        for (let f = 0; f < 6; f++) for (const t of TRI) {
          mine++;
          if (side(m.pos, o, f, t) > 0) outward++;
        }
      }
    }
    tris += mine;
    if (outward !== mine) bad.push(`${id}: ${mine - outward} of ${mine} triangles wound inwards`);
  }
  console.log('绕序/背面剔除', bad.length ? '!! ' + bad.join(', ') : `OK 法线全部朝外，共查 ${tris} 个三角形`);
  if (bad.length) process.exitCode = 1;
}

/* No body carries a light of its own: the models nobody measures against a
   collision box are the ones that glow, and the valley draws none of them
   any more (docs/07 s1). Nothing you pick lends a body a light any more, so
   asking the models' parts is the whole question. */
{
  const bad = [];
  for (const id of Object.keys(F.MODELS))
    if (F.MODELS[id].parts.some(p => p.emis)) bad.push(`${id} glows`);
  console.log('自发光', bad.length ? '!! ' + bad.join(', ') : 'OK 模型不带光源');
  if (bad.length) process.exitCode = 1;
}

/* A flock is not a formation because every body of a kind is born with habits of
   its own: the pace it spends its errands at, the depth it hangs at in the water
   it was born in, and how fast that cycle runs (the creature constructor). The
   valley-side law is measured by play.js -- its ring window is handed five paces
   on purpose, so what that window reads is the law and not a draw -- so the draw
   itself is asked here, where it is made: two hundred bodies of the kind the
   valley drives, every value inside the band its field states, and the band
   actually covered, since a spread narrower than nine tenths of it is one line
   with a jitter on it. Two hundred draws of one uniform band leave a spread
   narrower than nine tenths of it about once in the tens of millions of runs;
   five draws of the same band -- what the ring window used to ask, of the five
   frogs the valley happened to be driving -- leave a spread that narrow often
   enough to be seen: one page of a series of runs came back with all five inside
   0.05 of one another, and that check went red with nothing in the game
   changed. */
{
  const bad = [];
  const sp = F.CREATURE_BY_ID.frog;
  const v = { pace: [], diveTo: [], diveRate: [] };
  for (let i = 0; i < 200; i++) {
    const c = new F.Creature(sp, 80, 14, 106);
    v.pace.push(c.pace); v.diveTo.push(c.diveTo); v.diveRate.push(c.diveRate);
  }
  /* The bands the creature constructor draws from, restated here as the bounds
     the field promises: a pace 0.85-1.25 times the cruise its row gives, a depth
     1.5-4 m under the level the water holds a resting body at, and that cycle
     turning on a 0.05-0.15 rad/s clock.

     The band is printed beside the share it is a share of, because the share
     alone answers no question. Both chapters that quote these used to pin the
     three percentages -- 99.6, 99.9, 99.7 -- and the constructor draws them
     with `Math.random`, so they are not a figure of this tree at all: pages run
     off it read the pace at 98.1, 99.6 and 99.6 and the cycle at 96.2, 99.2 and
     99.4, and the suite's own run reads 98.9 and 99.5 where the chapters said
     99.9 and 99.7. What holds from run to run is the band and the floor under
     it, so those are what is printed and what the chapters state. */
  const BANDS = { pace: [0.85, 1.25, 'x cruise'], diveTo: [1.5, 4, 'm'], diveRate: [0.05, 0.15, 'rad/s'] };
  const FLOOR = 90;  // % of the band the 200 draws have to cover; below it goes red
  const ask = (name) => {
    const [lo, hi, unit] = BANDS[name];
    const a = v[name];
    const out = a.filter(x => !(x >= lo && x <= hi));
    if (out.length) bad.push(`${name}: ${out.length}/${a.length} 个出生值落在 ${lo}-${hi} 之外`);
    const s = Math.max.apply(null, a) - Math.min.apply(null, a);
    const pct = (100 * s / (hi - lo)).toFixed(1);
    // a spread that does not cover the band is one line with a jitter on it
    if (s < (hi - lo) * FLOOR / 100) bad.push(`${name}: ${a.length} 次出生只铺到 ${pct}% 的带 (${s.toFixed(3)} / ${hi - lo})`);
    return `${name}=${lo}-${hi}${unit} 覆盖${pct}% 下限${FLOOR}%`;
  };
  const pct = ['pace', 'diveTo', 'diveRate'].map(ask);
  console.log('出生个体差异', pct.join(' '), bad.length ? '!! ' + bad.join(' ') : 'OK 每个身体带着自己的 pace/下潜深度/下潜周期');
  if (bad.length) process.exitCode = 1;
}

/* The frog's eyes sit at the corners of its skull. A human asked for them to be
   further apart, and a face tuned by eye is a face that walks straight back the
   moment anybody touches the model again, so the shape is pinned here: the two
   eye boxes are mirror images, each centre sits at least 0.6 of the skull's own
   half-width out from the centre line, the gap between them is at least three
   quarters of an eye's own width (it was barely a third), every eye still stands
   wholly on the skull it is drawn on, and each pupil stays inside the eye it sits
   on. The eye height the float law reads is a field of its own (`eye`), so this
   says nothing about it and everything about how the face is set. */
{
  const head = F.MODELS.frog.parts.find(q => q.name === 'head');
  const skull = head.boxes[0];
  const by = (c) => head.boxes.filter(b => b[6] === c).sort((p, q) => p[0] - q[0]);
  const eye = by('#e8e0a0'), pupil = by('#1a1208');
  const bad = [];
  if (eye.length !== 2 || pupil.length !== 2) bad.push('脸上少了一对部件');
  else {
    const mid = (b) => b[0] + b[3] / 2;
    const [el, er] = eye, [pl, pr] = pupil;
    const hw = skull[3] / 2, ew = el[3], gap = er[0] - (el[0] + el[3]);
    if (Math.abs(mid(el) + mid(er)) > 1e-9) bad.push('两眼不对称');
    if (Math.abs(mid(el)) < 0.6 * hw) bad.push(`眼太靠中线 ${mid(el).toFixed(2)}`);
    if (gap < 0.75 * ew) bad.push(`两眼太挤 ${gap.toFixed(2)} < ${(0.75 * ew).toFixed(2)}`);
    if (Math.abs(mid(el)) + ew / 2 > hw) bad.push('眼长在颅外');
    if (pl[0] < el[0] - 1e-9 || pl[0] + pl[3] > el[0] + el[3] + 1e-9 ||
        pr[0] < er[0] - 1e-9 || pr[0] + pr[3] > er[0] + er[3] + 1e-9) bad.push('瞳孔跑出眼睛');
    console.log('蛙脸', bad.length ? '!! ' + bad.join(', ')
      : `OK 眼距 ${gap.toFixed(2)} 眼宽 ${ew.toFixed(2)} 颅宽 ${skull[3].toFixed(2)} 眼心 ${mid(er).toFixed(2)}`);
  }
  if (bad.length) process.exitCode = 1;
}

const gl = {
  ARRAY_BUFFER: 1, STATIC_DRAW: 2, FLOAT: 3, UNSIGNED_BYTE: 4,
  createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, deleteBuffer() {}
};

/* The seed the authored square is built from. It is named here once because
   three things ask about it -- the world the rest of this file measures, the
   fresh array the island repeat is built in, and the pin the hash is held to --
   and a chapter that names the seed has to be able to read it off the run. */
const SEED = F.WORLD.seed;   // stated once in data/world.js; test/node-smoke.js holds that no file restates it

const t0 = Date.now();
const w = new F.World(F.WORLD.w, F.WORLD.h, F.WORLD.d);
F.generate(w, SEED);
const t1 = Date.now();

let tris = 0;
for (let ci = 0; ci < w.cx * w.cz; ci++) {
  const m = w.buildChunk(gl, ci);
  for (const mm of m) if (mm) tris += mm.count / 3;
}
const t2 = Date.now();

const counts = {};
for (const [id, fid] of Object.entries(F.FRUIT_BLOCK)) {
  let n = 0; const b = +id;
  for (let i = 0; i < w.blocks.length; i++) if (w.blocks[i] === b) n++;
  if (n) counts[fid] = n;
}
const sp = F.spawn;
const below = w.get(sp.x | 0, (sp.y | 0) - 1, sp.z | 0);
const at = w.get(sp.x | 0, sp.y | 0, sp.z | 0);

/* The opening view. The game turns the camera to yaw = pi (+Z) when it opens, so
   a spawn with a wall that way means the first frame of the game is a wall: the
   old search checked the column under the player and its two side columns, never
   the direction it faces, and landed half a block in front of the main cellar --
   91% of the first frame hit a block 0.6 m away at a mean brightness of 57/255.
   Three blocks of clear air at head height is the least that reads as standing
   somewhere rather than being pressed against something. */
{
  const head = (sp.y | 0) + 1;          // the body occupies y+1 and y+2 above the ground
  // the direction the game actually opens facing, which the spawn search picks
  const y0 = sp.yaw === undefined ? Math.PI : sp.yaw;
  const dx = Math.round(Math.sin(y0)), dz = -Math.round(Math.cos(y0));
  let clear = 0;
  while (clear < 8 && !w.solidAt((sp.x | 0) + dx * (clear + 1), head, (sp.z | 0) + dz * (clear + 1))) clear++;
  console.log('出生点面向方向净空', clear, '格', clear >= 3 ? 'OK' : '!! 出生点面对墙');
  if (clear < 3) process.exitCode = 1;
}

console.log('生成耗时', (t1 - t0) + 'ms  网格化耗时', (t2 - t1) + 'ms');
console.log('三角面总数', tris, ' 分块', w.cx * w.cz);
console.log('果实分布', counts);
console.log('出生点脚下方块', below, '身上方块', at, at === 0 ? 'OK' : '!! 出生点被埋');

const topAt = (x, z) => { for (let y = w.h - 1; y >= 0; y--) if (w.get(x, y, z)) return y; return -1; };
for (const p of F.POIS) console.log('POI', p.cn, 'topY=', topAt(p.x, p.z));

/* The four vertical layers the map chapter claims (docs 02 s4), measured off the
   generated world instead of remembered: the topmost solid block per column, with
   plants excluded for the ground and the ridge and leaves counted for the canopy.
   The chapter used to say "Canopy 20-28" and "Ashscale y33-45". Measured, the
   forest crowns reach 47 where they stand on the northern slopes, and the ridge
   tops out at 36. Printed so the next
   drift is visible, and guarded so it cannot drift again unnoticed. */
{
  const LEAF = { 7: 1, 8: 1, 9: 1, 27: 1, 28: 1 };
  const topSolid = (x, z, skipPlants) => {
    for (let y = w.h - 1; y >= 0; y--) {
      const b = w.get(x, y, z);
      if (!b || !F.BLOCKS[b].solid) continue;
      if (skipPlants && (b === 16 || LEAF[b] || b === 6 || b === 22)) continue;
      return y;
    }
    return -1;
  };
  const range = (pred, skipPlants) => {
    let lo = 999, hi = -1, n = 0, sum = 0;
    for (let x = 0; x < w.w; x += 2) for (let z = 0; z < w.d; z += 2) {
      if (!pred(x, z)) continue;
      const y = topSolid(x, z, skipPlants);
      if (y < 0) continue;
      n++; sum += y; if (y < lo) lo = y; if (y > hi) hi = y;
    }
    return n ? { lo, hi, mean: +(sum / n).toFixed(1), n } : null;
  };
  const leafTop = (pred) => {
    let hi = -1;
    for (let x = 0; x < w.w; x++) for (let z = 0; z < w.d; z++) {
      if (!pred(x, z)) continue;
      for (let y = w.h - 1; y >= 0; y--) if (LEAF[w.get(x, y, z)]) { if (y > hi) hi = y; break; }
    }
    return hi;
  };
  const inZone = (id) => {
    const zn = F.ZONE_BY_ID[id];
    return zn.kind === 'rect'
      ? (x, z) => x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1
      : (x, z) => Math.hypot(x - zn.cx, z - zn.cz) <= zn.r;
  };
  const floor = (x, z) => true;
  const ground = range(floor, true), ridge = range(inZone('mountains'), true);
  const town = range((x, z) => inZone('lanternrow')(x, z) || inZone('orchard')(x, z), true);
  const canopyFloor = leafTop(floor), canopyTown = leafTop(inZone('lanternrow'));
  let wlo = 999, whi = -1;
  for (let i = 0; i < w.blocks.length; i++) if (isLiquid(w.blocks[i])) { const y = (i / (w.w * w.d)) | 0; if (y < wlo) wlo = y; if (y > whi) whi = y; }
  console.log('层 地面', JSON.stringify(ground), '镇/果园', JSON.stringify(town));
  console.log('层 树冠', '谷地最高', canopyFloor, '镇上方', canopyTown, '水', `${wlo}..${whi}`);
  console.log('层 北岭', JSON.stringify(ridge));
  const bad = [];
  // what docs 02 s4 claims, in the same words the chapter uses
  if (wlo !== 4 || whi !== 14) bad.push(`water y${wlo}..${whi}, the chapter says 4..14`);
  if (canopyTown > 35) bad.push(`town canopy tops at ${canopyTown}, the chapter says 20-35`);
  if (canopyFloor < 45 || canopyFloor > 48) bad.push(`valley canopy tops at ${canopyFloor}, the chapter says 47`);
  if (ridge.lo < 22 || ridge.hi > 37) bad.push(`ridge surface y${ridge.lo}..${ridge.hi}, the chapter says 23-36`);
  if (bad.length) { console.log('!! 层表与地图不符:', bad.join('; ')); process.exitCode = 1; }
}

// key interaction points
const chest = w.get(136, 21, 134);
console.log('果窖箱(136,21,134) =', chest, chest === 78 ? 'OK' : '!!');

// water check
let water = 0; for (let i = 0; i < w.blocks.length; i++) if (isLiquid(w.blocks[i])) water++;
console.log('水方块', water);

/* The sunken tower: worldgen declares three rows of windows and then, a few lines
   later, hung the frog pear on the sills -- at the window cells, so two of the
   three rows were silently replaced by fruit and the tower came out with one
   window. Nothing in the suite looked at a block the generator had overwritten,
   so it shipped. This asks the general question for this one structure: is every
   cell the tower declares still the block it was declared to be? */
{
  const [tx, tz] = F.ZONE_BY_ID.mirrorlake.tower;
  const faces = [[-3, 0], [3, 0], [0, -3], [0, 3]];
  const want = [];
  for (const [dx, dz] of faces) {
    for (const y of [7, 10, 13]) want.push([tx + dx, y, tz + dz, 21, 'tower window']);
    for (const y of [9, 12]) want.push([tx + dx, y, tz + dz, F.FRUIT_BLOCK_REV['frogpear'], 'frog pear sill']);
  }
  const wrong = want.filter(([x, y, z, b]) => w.get(x, y, z) !== b)
    .map(([x, y, z, b, what]) => `${what} (${x},${y},${z}) wants ${b} got ${w.get(x, y, z)}`);
  console.log('沉塔窗/窗台', want.length, '格', wrong.length ? '!! ' + wrong.join('; ') : 'OK');
  if (wrong.length) process.exitCode = 1;
}

/* Mirrorlake is the valley's only body of water, and nothing in the build could
   see its shape: the zone asked for a circle of r34 and the terrain carved it 18
   deep, which measured as 2,029 water columns with a mean depth of 5.5 and 41%
   of them 4 or shallower -- a puddle you can wade across, in the middle of a
   wood. It is r38 carved 22 deep now: 2,969 columns, mean 7.4, 53% of it at 8 or
   deeper, deepest 11 (the surface is y14 and terrainH never returns below y3, so
   11 is the deepest column this world can hold). The other half of the question
   is what it must not become. The widened circle still has to leave the
   whisperwood, the town, the orchard and the keep island dry. And the sunken
   tower and the sunken huts are built at absolute heights, so every one of them
   needs ground under its floor: with the lake as it was three of the four huts
   hung 1-2 blocks above the bed, and deepening the lake without filling them in
   first would have hung all five 2-3 blocks. */
{
  const SEA = F.WORLD.sea, WW = F.WORLD.w, WH = F.WORLD.h, WD = F.WORLD.d;
  const solidUnder = (x, z, from) => {
    for (let y = from; y >= 0; y--) { const d = F.BLOCKS[w.get(x, y, z)]; if (d && d.solid) return y; }
    return -1;
  };
  const wet = new Uint8Array(WW * WD);
  let cols = 0, sum = 0, deepest = 0, deep8 = 0, minBed = 99;
  for (let z = 0; z < WD; z++) for (let x = 0; x < WW; x++) {
    let top = -1;
    for (let y = WH - 1; y > 0; y--) if (isLiquid(w.get(x, y, z))) { top = y; break; }
    if (top < 0) continue;
    const bed = solidUnder(x, z, top - 1);
    if (bed < 0 || top - bed <= 0) continue;
    wet[z * WW + x] = 1; cols++; sum += top - bed;
    deepest = Math.max(deepest, top - bed);
    if (top - bed >= 8) deep8++;
    minBed = Math.min(minBed, bed);
  }
  const wetIn = (test) => {
    let n = 0;
    for (let z = 0; z < WD; z++) for (let x = 0; x < WW; x++) if (test(x, z) && wet[z * WW + x]) n++;
    return n;
  };
  const wood = F.ZONE_BY_ID.whisperwood, town = F.ZONE_BY_ID.lanternrow;
  const orch = F.ZONE_BY_ID.orchard, keep = F.ZONE_BY_ID.starfall, M = F.ZONE_BY_ID.mirrorlake;
  const bad = [];
  if (cols < 2700 || cols > 3300) bad.push(`${cols} water columns, want 2700-3300 (r34 carved 2,029)`);
  if (sum / cols < 6.5) bad.push(`mean depth ${(sum / cols).toFixed(2)}, want 6.5 or more (r34 was 5.51)`);
  if (deepest < 11) bad.push(`deepest column ${deepest}, want 11 (y14 surface over the y3 floor)`);
  if (deep8 / cols < 0.45) bad.push(`${(deep8 / cols * 100).toFixed(0)}% of it 8 or deeper, want 45% or more (r34 was 31%)`);
  if (minBed < 3) bad.push(`a lakebed column reaches y${minBed}, below the y3 floor terrainH stops at`);
  const inWood = wetIn((x, z) => x >= wood.x0 && x <= wood.x1 && z >= wood.z0 && z <= wood.z1);
  if (inWood) bad.push(`${inWood} wet cells inside the whisperwood`);
  const inTown = wetIn((x, z) => x >= town.x0 && x <= town.x1 && z >= town.z0 && z <= town.z1);
  if (inTown) bad.push(`${inTown} wet cells inside Lanternrow`);
  const inOrch = wetIn((x, z) => Math.hypot(x - orch.cx, z - orch.cz) <= orch.r);
  if (inOrch) bad.push(`${inOrch} wet cells inside the orchard`);
  const inKeep = wetIn((x, z) => Math.hypot(x - keep.cx, z - keep.cz) <= 12);
  if (inKeep) bad.push(`${inKeep} wet cells on the keep island`);
  const [tx, tz] = M.tower;
  const rests = (x0, z0, x1, z1, floorY, what) => {
    let n = 0;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (solidUnder(x, z, floorY - 1) < floorY - 1) n++;
    if (n) bad.push(`${what}: ${n} of ${(x1 - x0 + 1) * (z1 - z0 + 1)} floor cells have nothing under them`);
  };
  rests(tx - 3, tz - 3, tx + 3, tz + 3, 6, 'sunken tower');
  for (const [hx, hz] of M.huts) rests(hx - 2, hz - 2, hx + 2, hz + 2, 7, `sunken hut (${hx},${hz})`);
  let kelp = 0, kelpBad = 0;
  for (let y = 1; y <= SEA; y++) for (let z = 0; z < WD; z++) for (let x = 0; x < WW; x++) {
    if (w.get(x, y, z) !== 75) continue;
    kelp++;
    const d = F.BLOCKS[w.get(x, y - 1, z)];
    if (!d || !d.solid) kelpBad++;
  }
  if (!kelp) bad.push('the lake grows no kelp at all: the bed of a lake is under water, so asking the cell above it to be empty never matches');
  if (kelpBad) bad.push(`${kelpBad} of ${kelp} kelp not standing on the lakebed`);
  console.log('镜湖', cols, '柱 均深', (sum / cols).toFixed(2),
    '最深', deepest, '深 8+', (deep8 / cols * 100).toFixed(0) + '%',
    '水草', kelp, bad.length ? '!! ' + bad.join('; ') : 'OK');
  if (bad.length) process.exitCode = 1;
}

/* The walk step gate is explained in docs/03 and in the comment on the gate itself
   by a census of the valley's wood, and no run printed it. OPEN-ISSUES 39 is that
   item: the census was stale -- no reading of "wood cell" gives its three numbers
   together on this tree -- and, worse, the buckets it sorted on were a hand-made
   scheme with what the gate would do inferred from them rather than asked. Twenty-
   four cells were left undescribed by its own three buckets.

   So this asks the gate. `stepColumn` in body.js IS the gate's per-column ask --
   moved out of entities.js for exactly this reason, and proved moved unchanged
   against an inline copy of the code it replaced over 153,600 asks before any of
   this was written -- and every trunk cell of the world the data generates at the
   game's own seed is put in front of it, as a body standing on the surface under
   that column would be.

   What it holds is the law the sentence was reaching for, and it is stronger than
   the sentence: **a body is walked into wood only where the wood is over its
   head.** `top` is the highest cell the gate asks about for a body of that height
   on that surface, so a trunk above it is open ground to that body and not a
   failure of the gate; a trunk at or below it that the gate let through is a hole
   in the gate, and this is the first thing in the tree that would say so.

   And the census is asked of two bodies rather than of "a body", because the
   answer is a body's own height and the old sentence stated one number that no
   body produces: a person 1.80 m tall walks into 1 trunk cell in the valley, a
   frog 0.43 m tall into 14, and every one of those is above its head. */
{
  const TRUNK = F.BLOCK_ID.trunk;
  const frog = F.CREATURE_BY_ID.frog;
  const bodies = [
    { name: '人形', tall: F.HUMAN_FORM.size[1] },
    { name: '蛙', tall: F.MODEL_H.frog * frog.scale }
  ];
  let trunks = 0;
  const cells = [];
  for (let x = 0; x < F.WORLD.w; x++) for (let z = 0; z < F.WORLD.d; z++) for (let y = 0; y < F.WORLD.h; y++)
    if (w.get(x, y, z) === TRUNK) { cells.push([x, y, z]); trunks++; }
  const wbad = [];
  const walked = [];
  if (!trunks) wbad.push('the valley grows no trunk at all: a census of wood that finds none is not a census');
  for (const b of bodies) {
    let in_ = 0;
    for (const [x, y, z] of cells) {
      /* the surface a body standing in this column would stand on, which is what
         the gate is asked from when a body steps toward the trunk */
      const gy = F.standY(w, x, z, y);
      if (F.stepColumn(w, x, z, gy, b.tall)) {
        in_++;
        const top = Math.floor(gy + b.tall);
        if (y <= top) wbad.push(`${b.name} walked into trunk (${x},${y},${z}) with its own top at ${top}`);
      }
    }
    walked.push(`${b.name} ${b.tall.toFixed(2)} m 走进 ${in_} 格`);
  }
  console.log('林木穿身', trunks, '格树干', walked.join('、'),
    '，其中在身体自己高度之内的', wbad.length,
    wbad.length ? '!! ' + wbad.slice(0, 4).join('; ') : 'OK 门没有放过一格低于头顶的木头');
  if (wbad.length) process.exitCode = 1;
}

/* The islands of the open sea. The ground past the authored square is a sea, and
   the user asked for it to hold land: more of it the nearer to this island, and
   thinner the further out --
   dense near the island the game is, thinning outward. That is a gradient, and
   the only rule that gives a gradient and still keeps the world fixed is an
   Archimedean spiral: seven islands to a turn of it, so the count per ring stays
   the same while the ring grows and the count per square kilometre falls as 1/r.
   The rule is asked here in both directions, because both are things the game
   needs: an island's id is its ordinal along the spiral and its place is computed
   from that (so a player meets the same island again from any direction, in any
   later session), and the islands standing at an address are found from the
   address alone (so the mesher can build a chunk without knowing any island's
   name). Between the two directions the whole island has to survive: its foot may
   not overlap its neighbour's or reach the authored island's shore -- what lies
   between two grounds is a channel, and a channel is what makes them two
   islands -- and its crown has to break the water by the height its kind states,
   which is the only difference between a sandbar and a ridge. Nothing is asked
   of a name here: the valley's own ground is compared, cell for cell, with the
   number this array hashed before any island rule existed. */
{
  const SEA = F.WORLD.sea, C = { x: F.WORLD.w / 2, z: F.WORLD.d / 2 };
  const ISLES = F.ISLES, bad = [];
  /* as far out as the game streams on its own, and no further: the numbers this
     prints are the numbers the map document quotes, so both stop where the
     player can actually walk. */
  const ORD = 70;
  const rows = [];
  for (let n = 1; n <= ORD; n++) rows.push(F.isleRecord(n));
  const raised = rows.filter(r => r.r > 0);

  // the same ordinal in another world of another seed, and in the other order
  const other = new F.World(F.WORLD.w, F.WORLD.h, F.WORLD.d);
  F.generate(other, 20261009);
  let leaked = 0;
  for (let n = ORD; n >= 1; n--) {
    const b = F.isleRecord(n), a = rows[n - 1];
    if (Math.abs(b.x - a.x) < 1e-9 && Math.abs(b.z - a.z) < 1e-9 && b.type === a.type) leaked++;
  }
  /* a world is built once, into ground that is empty: planting asks the cell it
     chose and moves on when something already stands there, so a second
     `generate` over the same array draws a different set of numbers and grows a
     different valley. The repeat is asked in a fresh array, which is also the
     only honest way to compare this world's ground with the one the game had
     before any island rule existed. */
  const again = new F.World(F.WORLD.w, F.WORLD.h, F.WORLD.d);
  F.generate(again, SEED);
  let moved = 0;
  for (let n = ORD; n >= 1; n--) {
    const b = F.isleRecord(n), a = rows[n - 1];
    if (Math.abs(b.x - a.x) > 1e-9 || Math.abs(b.z - a.z) > 1e-9 || b.r !== a.r || b.type !== a.type) moved++;
  }
  // and the place naming its own island
  let unnamed = 0;
  for (const isle of raised) {
    const mine = F.islesNear(Math.floor(isle.x), Math.floor(isle.z)).filter(q => q.id === isle.id);
    if (mine.length !== 1 || mine[0].r !== isle.r) unnamed++;
  }
  // separation, in both senses
  let worstPair = 1e9, worstShore = 1e9;
  for (const a of raised) {
    const d = Math.hypot(a.x - C.x, a.z - C.z);
    worstShore = Math.min(worstShore, d - F.shoreWater(Math.atan2(a.z - C.z, a.x - C.x)) - a.r);
    for (const b of raised) {
      if (b.id <= a.id) continue;
      worstPair = Math.min(worstPair, Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r);
    }
  }
  // the crown: above the water, and by the height the kind states
  let sunken = 0, wrongHeight = 0, leftStanding = 0;
  for (const isle of raised) {
    const crown = F.landHeight(Math.floor(isle.x), Math.floor(isle.z));
    if (crown <= SEA) sunken++;
    if (Math.abs((crown - SEA) - isle.crest) > 1.05) wrongHeight++;
    // at the foot the ground has to be the sea floor again: no cliff in the sea
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = Math.floor(isle.x + dx * (isle.r + 2)), z = Math.floor(isle.z + dz * (isle.r + 2));
      if (F.landHeight(x, z) - Math.round(F.seaFloorHeight(x, z)) > 0) leftStanding++;
    }
  }
  // the gradient, per band
  const bands = {};
  for (const isle of raised) bands[Math.floor(Math.hypot(isle.x - C.x, isle.z - C.z) / 1000)] = (bands[Math.floor(Math.hypot(isle.x - C.x, isle.z - C.z) / 1000)] || 0) + 1;
  const dens = Object.keys(bands).sort((a, b) => a - b).map(k =>
    bands[k] / (Math.PI * (Math.pow(+k + 1, 2) - Math.pow(+k, 2))));
  // and the valley: the array this world builds, cell for cell
  const hashOf = (W) => { let h = 0; for (let i = 0; i < W.blocks.length; i++) h = (Math.imul(h, 31) + W.blocks[i]) >>> 0; return h >>> 0; };
  const hashHere = hashOf(w), hashAgain = hashOf(again);
  /* Re-read this round, and the reason it moved is not the one this check is
     about: the island's lake is a block row of its own now and not the sea's, so
     every water cell of this square carries a different number. What the check
     holds is determinism -- two builds of one seed agreeing, and a change to the
     island rule not reaching the authored square -- and a pinned value only says
     which world was built and when the liquid rows were split. */
  const PINNED = 418283224;        // seed SEED, read on the tree that split sea from lake

  if (!raised.length) bad.push('no island is raised at all');
  if (leaked) bad.push(`${leaked} islands answered from the wrong world's seed`);
  if (moved) bad.push(`${moved} islands moved between sessions of the same world`);
  if (unnamed) bad.push(`${unnamed} islands not found from their own address`);
  if (worstPair < ISLES.keep) bad.push(`feet overlap: closest pair ${worstPair.toFixed(1)} m, want >= ${ISLES.keep}`);
  if (worstShore < ISLES.keep) bad.push(`an island reaches the authored shore: ${worstShore.toFixed(1)} m of water, want >= ${ISLES.keep}`);
  if (sunken) bad.push(`${sunken} islands stand under the water`);
  if (wrongHeight) bad.push(`${wrongHeight} islands of a height their kind does not state`);
  if (leftStanding) bad.push(`${leftStanding} columns left raised past an island's foot: a cliff standing in the sea`);
  for (let i = 1; i < dens.length; i++)
    if (dens[i] >= dens[i - 1]) bad.push(`band ${i} km holds ${dens[i].toFixed(2)} islands per km2, band ${i - 1} holds ${dens[i - 1].toFixed(2)}`);
  if (hashHere !== PINNED || hashAgain !== PINNED)
    bad.push(`the authored array changed: ${hashHere} now, ${hashAgain} in a second build of the same seed, where ${PINNED} was read out before the island rule`);
  /* The cell count, the seed, both builds and the pin are printed together:
     the chapter quotes all of them as one sentence, and a check that holds a
     figure without printing it leaves a reader nothing to read -- which is the
     same hole the birth shares above had, and for the same reason. */
  console.log('主数组', w.blocks.length, '格 seed', SEED, '哈希', hashHere, '二次构建', hashAgain, '基线', PINNED,
    hashHere === PINNED && hashAgain === PINNED ? 'OK' : '!!');
  const types = raised.reduce((m, r) => (m[r.type] = (m[r.type] || 0) + 1, m), {});
  console.log('外海岛屿', raised.length, '座已升起',
    Object.entries(types).map(([k, v]) => k + ' ' + v).join(' '),
    '最近', Math.round(Math.min(...raised.map(r => Math.hypot(r.x - C.x, r.z - C.z)))) + 'm',
    '与主岛之间最少', worstShore.toFixed(0) + 'm 水面',
    '岛间最窄', worstPair.toFixed(0) + 'm',
    '每 km2', dens.map(d => d.toFixed(2)).join('/'),
    bad.length ? '!! ' + bad.join('; ') : 'OK');
  if (bad.length) process.exitCode = 1;
}
/* What an island is made of. A kind used to state only the shape of a shore --
   how far the foot reaches, how high the crown stands -- and left its material
   to the height table: sand at and near the water line, soil under the crown,
   rock under that. For ground the land made, that is the truth. But a bar is a
   heap of sand the sea laid down and a reef is a rock it left standing: what
   they are made of is not a consequence of how high they happen to be. Measured
   on the tree before a kind stated its ground, over the 70 ordinals the reach
   holds: of the 15 sandbars 9 wore grass at their crown over soil and 6 sand,
   and all 16 reefs wore grass over soil -- a hill of earth standing in the sea,
   no different in the ground from an island. So a kind states the material of
   its pile and of its crown, and three things are held here: that the record
   says what the chapter's words say, that the crown cell of every island is the
   material its kind names, and that from under that crown down to the row the
   sea floor ends at the pile is one material throughout. Every column inside the
   foot of every island whose kind states a pile is walked out of the cells the
   world actually holds; for a kind that states none, the crown and the ground
   about it are walked instead, and there the height table's grass over soil over
   rock is the whole truth. One exception is not an island's rule at all: the sea
   lays a skin of its own sand at and near the water line of any shore in this
   world, and that skin comes first, so a rock shelf has sandy shallows round it
   for the same reason a hill of sand has a beach. */
{
  const SEA = F.WORLD.sea, TYPES = F.ISLE_TYPES, bad = [];
  const NAME = { 1: '草地', 2: '泥土', 3: '石头', 4: '沙', 5: '水', 15: '雪', 24: '山岩' };
  /* What the map document says the piles are, written here and not read out of
     the game's table. Read the expectation from the table and the check cannot
     fail: on this tree, turning a sandbar's crown from sand into grass moved the
     printed tally (grass x823, sand x1917) and the check still passed, because
     it was asking the world to agree with the number that had just been changed.
     So the claim is held twice: the game's table says what the words say, and the
     cells the world holds are that material. A bar is a heap of sand the sea
     laid; a cay is the same sand raised wide enough and high enough to keep a
     beach; a reef is a rock it left standing; and three of the kinds state no
     pile at all -- ground that never went under, so the height table's grass over
     soil over rock is the whole truth about them. */
  const SAYS = { sandbar: { pile: 4, crown: 4 }, reef: { pile: 3, crown: 3 },
    cay: { pile: 4, crown: 4 }, thicket: null, isle: null, ridge: null };
  for (const k of Object.keys(SAYS)) {
    const want = SAYS[k], has = TYPES[k].ground;
    if (want && (!has || has.pile !== want.pile || has.crown !== want.crown))
      bad.push(`${k} 的岛基/顶是 ${JSON.stringify(has)}，地图说的是 ${JSON.stringify(want)}`);
    if (!want && has) bad.push(`${k} 带着岛基 ${JSON.stringify(has)}，地图里它没有岛基`);
  }
  const islands = {}, asked = {}, crownTally = {};
  let columns = 0;
  const at = (isle, x, z) => {
    const under = F.islandUnder(x, z);
    if (!under) { bad.push(`岛 ${isle.id} 脚下 ${x},${z} 没有岛基`); return; }
    // where two domes overlap the higher one answers, and that column is its own island's
    if (under.isle.id !== isle.id) return;
    const says = SAYS[isle.type];
    const h = F.landHeight(x, z);
    const near = h <= SEA + 1;                 // the water line lays its own sand here
    columns++;
    asked[isle.type] = (asked[isle.type] || 0) + 1;
    const top = w.get(x, h, z);
    if (h > SEA) {
      const t = (crownTally[isle.type] = crownTally[isle.type] || {});
      t[top] = (t[top] || 0) + 1;
    }
    const wantTop = near ? 4 : says ? says.crown : (h > 34 ? 15 : 1);
    if (top !== wantTop)
      bad.push(`岛 ${isle.id}（${isle.type}）顶 ${x},${z} y${h} 是 ${NAME[top]}，要 ${NAME[wantTop]}`);
    // the pile: one material, from under the crown down to the row the floor ends at
    const floor = Math.max(2, Math.round(F.seaFloorHeight(x, z)));
    for (let y = h - 1; y > floor; y--) {
      const b = w.get(x, y, z);
      if (near && y > h - 4) {
        if (b !== 4) bad.push(`岛 ${isle.id}（${isle.type}）水面处的皮 ${x},${y},${z} 是 ${NAME[b]}，要 沙`);
        continue;
      }
      const want = says ? says.pile : (y > h - 4 ? 2 : 3);
      if (b !== want)
        bad.push(`岛 ${isle.id}（${isle.type}）${x},${y},${z} 是 ${NAME[b]}，要 ${NAME[want]}`);
    }
  };
  for (let n = 1; n <= 70; n++) {
    const isle = F.isleRecord(n);
    if (isle.r <= 0) continue;
    islands[isle.type] = (islands[isle.type] || 0) + 1;
    if (SAYS[isle.type]) {
      // every column the foot covers
      const R = Math.ceil(isle.r), cx = Math.floor(isle.x), cz = Math.floor(isle.z);
      for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx, z = cz + dz;
        if (Math.hypot(x + 0.5 - isle.x, z + 0.5 - isle.z) < isle.r) at(isle, x, z);
      }
    } else {
      // a kind that states none: the height table's own ground, at the crown and round it
      const cx = Math.floor(isle.x), cz = Math.floor(isle.z);
      for (const [dx, dz] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) at(isle, cx + dx, cz + dz);
    }
  }
  console.log('外海岛屿材质',
    Object.keys(TYPES).map(k => `${k} 座${islands[k] || 0}` +
      (TYPES[k].ground ? ` 基${NAME[TYPES[k].ground.pile]}/顶${NAME[TYPES[k].ground.crown]}` : ' 高度表') +
      ` 查${asked[k] || 0}柱 顶` + Object.entries(crownTally[k] || {}).map(([b, c]) => `${NAME[b]}x${c}`).join('/')).join(' | '),
    `${columns} 柱`,
    bad.length ? '!! ' + bad.slice(0, 4).join('; ') + `（共 ${bad.length} 处不对）` : 'OK');
  if (bad.length) process.exitCode = 1;
}

/* A fruit that grows in a kind of ground. The valley's fruit stands in the soil
   the height table makes; the second fruit the data carries grows nowhere in that
   table -- it grows on the dry sand at the crown of a sand bar, which is a kind
   of island and not a place. One rule plants it (worldgen.js `cropAt`), asked by
   the only code that runs out there, and it asks two questions of the column: is
   the ground dry, and is it the ground the record names. What is held here is
   that claim over the whole reach the map chapter states -- every column of every
   one of the 70 islands, read out of the cells the world builds for them:
   the dry columns each kind has, the fruit cells each kind has, that every one of
   the bars carries some of it, that no other kind carries any of it, that the
   nearest bar to this island carries some of it, and that the authored square --
   this island's own ground, counted by the census at the top of this file --
   holds none of it. The last of those is the other half of the claim: the ground
   the map authored keeps growing only the fruit that grows in ground. */
{
  const SEA = F.WORLD.sea, TYPES = F.ISLE_TYPES, bad = [];
  const BY_BLOCK = {};
  for (const f of F.FRUITS) if (f.bear) BY_BLOCK[F.FRUIT_BLOCK_REV[f.id]] = f;
  const kind = {}, perBar = [];
  let cols = 0, dry = 0, crop = 0, onWet = 0;
  for (let n = 1; n <= 70; n++) {
    const isle = F.isleRecord(n);
    if (isle.r <= 0) continue;
    const t = kind[isle.type] = kind[isle.type] || { isles: 0, cols: 0, dry: 0, crop: {} };
    t.isles++;
    const R = Math.ceil(isle.r), cx = Math.floor(isle.x), cz = Math.floor(isle.z);
    let mine = 0, mineDry = 0;
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, z = cz + dz;
      if (Math.hypot(x + 0.5 - isle.x, z + 0.5 - isle.z) >= isle.r) continue;
      const under = F.islandUnder(x, z);
      if (!under || under.isle.id !== isle.id) continue;   // an overlapping dome owns this column
      cols++; t.cols++;
      const h = F.landHeight(x, z);
      if (h <= SEA) continue;                       // the foot: under the sea, nothing bears
      dry++; t.dry++; mineDry++;
      const b = w.get(x, h + 1, z);
      if (isLiquid(b)) { onWet++; continue; }       // a dry crown with water over it: never
      const f = BY_BLOCK[b];
      if (!f) continue;
      crop++; mine++; t.crop[f.id] = (t.crop[f.id] || 0) + 1;
      /* the cell it stands on is the crown the kind states, and the kind is one
         the record names: both halves of the rule in one place */
      const says = TYPES[isle.type].ground;
      if (says && w.get(x, h, z) !== says.crown && h > SEA + 1)
        bad.push(`结果 ${x},${z} 脚下 y${h} 是 ${w.get(x, h, z)}，${isle.type} 的顶是 ${says.crown}`);
      if (f.habitat.indexOf(isle.type) < 0)
        bad.push(`${f.cn} 长在 ${isle.type} 上，它的记录只写 ${f.habitat.join('/')}`);
    }
    if (isle.type === 'sandbar') {
      perBar.push({ n, at: [cx, cz], ex: isle.x, ez: isle.z, foot: +isle.r.toFixed(1), dry: mineDry, crop: mine });
      if (!mine) bad.push(`沙洲 ${n}（${cx},${cz}）顶上是干的（${mineDry} 柱）却没有结果`);
    }
  }
  /* the nearest bar to this island, and what it carries */
  let near = null;
  for (const b of perBar) {
    const d = Math.hypot(b.ex - F.COAST.cx, b.ez - F.COAST.cz);
    if (!near || d < near.d) near = { n: b.n, at: b.at, foot: b.foot, d: Math.round(d), crop: b.crop };
  }
  if (near && !near.crop) bad.push(`最近的沙洲 ${near.n} 上没有结果`);
  for (const f of F.FRUITS) {
    if (!f.bear || !f.habitat.some(h => TYPES[h])) continue;      // grows in ground, not in a kind
    if (counts[f.id]) bad.push(`主岛上长了 ${counts[f.id]} 个 ${f.cn}`);
  }
  const show = k => `${k} 岛${kind[k].isles} 柱${kind[k].cols} 干${kind[k].dry} 结果` +
    (Object.keys(kind[k].crop).length ? Object.entries(kind[k].crop).map(([i, c]) => `${i}x${c}`).join('/') : '0');
  console.log('外海结果', Object.keys(TYPES).map(show).join(' | '),
    `共 ${crop} 格（${cols} 柱里 ${dry} 干柱；水面上的结果 ${onWet}）`,
    `每座沙洲 干柱/结果 ${perBar.map(b => `${b.n}:${b.dry}/${b.crop}`).join(' ')}`,
    `最近沙洲 ${near.n} @${near.at} 脚${near.foot}m 距${near.d}m 结果${near.crop}`,
    `主岛 ${Object.entries(counts).map(([i, c]) => `${i}x${c}`).join(' ')}`,
    bad.length ? '!! ' + bad.slice(0, 4).join('; ') + `（共 ${bad.length} 处不对）` : 'OK');
  if (bad.length) process.exitCode = 1;
}

/* Palms grow on the beach of a sand cay and on no other ground out there. That
   is a claim about ground, so it is asked of ground: every column of every
   island in the reach is looked at where a trunk would have to begin -- the
   first cell above that column's own ground -- and what has to come back is
   that every trunk found stands on the kind that states sand, on ground that is
   dry and in the band the sea's own sand lies in, that the trunk is one whole
   run of the height the rule states with leaves above its top, that every cay
   carries some, and that no other kind carries one. The crown is asked of the
   built world too: every leaf cell standing in the row above a trunk's top is
   looked for the trunk it belongs to -- a trunk whose own top is in that row,
   standing within the reach the rule states -- and the furthest leaf any trunk
   owns is printed beside that reach. A crown that fell short of the reach it
   states is as much a lie as one that went past it, so both are failures. Each
   cay's own beach is counted beside it, because the chapter prints what stands
   on one. */
{
  const SEA = F.WORLD.sea, ID = F.BLOCK_ID, bad = [];
  const REACH = 2.6, WALK = Math.ceil(REACH);   // the crown's reach, in metres -- and a metre is a column
  const perCay = [];
  let trunks = 0, cayBeach = 0, crownCells = 0, crownFar = 0;
  for (let n = 1; n <= 70; n++) {
    const isle = F.isleRecord(n);
    if (isle.r <= 0) continue;
    const span = Math.ceil(isle.r), cx = Math.floor(isle.x), cz = Math.floor(isle.z);
    let mine = 0, mineStrand = 0;
    const standing = new Map();                 // this island's trunks: the column, and how high its top stands
    for (let dz = -span; dz <= span; dz++) for (let dx = -span; dx <= span; dx++) {
      const x = cx + dx, z = cz + dz;
      if (Math.hypot(x + 0.5 - isle.x, z + 0.5 - isle.z) >= isle.r) continue;
      const under = F.islandUnder(x, z);
      if (!under || under.isle.id !== isle.id) continue;
      const h = F.landHeight(x, z);
      const onBeach = h > SEA && h <= SEA + 1;
      if (onBeach) mineStrand++;
      if (w.get(x, h + 1, z) !== ID.trunk) continue;      // a tree that does not begin at the ground is not standing on it
      trunks++; mine++;
      if (isle.type !== 'cay')
        bad.push(`树 ${x},${z} 长在 ${isle.type} 上，海上只有沙岛的沙滩长棕榈`);
      if (!onBeach) bad.push(`棕榈 ${x},${z} 脚下的地 y${h} 不在沙滩那一段`);
      else if (w.get(x, h, z) !== 4) bad.push(`棕榈 ${x},${z} 脚下 y${h} 是 ${w.get(x, h, z)}，不是该岛自己说的沙`);
      let top = h + 1;
      for (let y = h + 2; y < F.WORLD.h; y++) { if (w.get(x, y, z) === ID.trunk) top = y; else break; }
      if (top - h < 6 || top - h > 9) bad.push(`棕榈 ${x},${z} 的干是 ${top - h} 格，棕榈的干是 6-9 格`);
      if (w.get(x, top + 1, z) !== ID.leaf) bad.push(`棕榈 ${x},${z} 的干顶 y${top + 1} 上没有叶子`);
      /* One trunk, standing whole. A palm's own crown may not eat the trunk of
         the palm next to it: the wood goes on up through a neighbour's fronds. */
      for (let y = top + 2; y < F.WORLD.h; y++)
        if (w.get(x, y, z) === ID.trunk) { bad.push(`棕榈 ${x},${z} 的干在 y${y} 又出现了：它的干断在 ${top} 上`); break; }
      standing.set(x + ',' + z, top);
    }
    for (const [key, top] of standing) {
      const at = key.split(','), x = +at[0], z = +at[1], row = top + 1;
      for (let dz = -WALK; dz <= WALK; dz++) for (let dx = -WALK; dx <= WALK; dx++) {
        const lx = x + dx, lz = z + dz;
        if (w.get(lx, row, lz) !== ID.leaf) continue;
        crownCells++;
        let own = -1;
        for (let uz = -WALK; uz <= WALK; uz++) for (let ux = -WALK; ux <= WALK; ux++) {
          if (standing.get((lx + ux) + ',' + (lz + uz)) !== top) continue;   // only a crown in this row owns this leaf
          const d = Math.hypot(ux, uz);
          if (own < 0 || d < own) own = d;
        }
        if (own < 0) { bad.push(`叶子 ${lx},${lz} y${row} 离每一棵棕榈都远过 ${REACH} m，树冠没有这么大的`); continue; }
        if (own > REACH) bad.push(`叶子 ${lx},${lz} y${row} 离自己的干 ${own.toFixed(2)} m，树冠只到 ${REACH} m`);
        if (own > crownFar) crownFar = own;
      }
    }
    if (isle.type === 'cay') {
      cayBeach += mineStrand;
      perCay.push({ n, at: [cx, cz], foot: +isle.r.toFixed(1), beach: mineStrand, palms: mine });
      if (!mineStrand) bad.push(`沙洲岛 ${n} 没有沙滩：它顶上没有一个地方是干地又在水面那一段`);
      if (!mine) bad.push(`沙洲岛 ${n} 的沙滩上一棵棕榈也没有`);
    }
  }
  if (!crownCells) bad.push('海上没有一片树冠的叶子：棕榈的树冠没有建出来');
  else if (crownFar < 2) bad.push(`最远的一片叶子离自己的干只有 ${crownFar.toFixed(2)} m，树冠没有铺到它说的 ${REACH} m`);
  console.log('外海棕榈', trunks + ' 棵', perCay.length + ' 座沙岛的沙滩共', cayBeach, '柱',
    `树冠 ${crownCells} 格叶子，最远的一片离自己的干 ${crownFar.toFixed(2)} m（说的是 ${REACH} m）`,
    perCay.map(c => `${c.n}:${c.beach}柱/${c.palms}棵`).join(' '),
    bad.length ? '!! ' + bad.slice(0, 4).join('; ') + `（共 ${bad.length} 处不对）` : 'OK');
  if (bad.length) process.exitCode = 1;
}

/* The shore is the ground a body walks up out of the sea. The rule that used to
   cap the ground past the island's shore at two metres under the surface
   flattened the blend against the cap from its first metre, so every shore came
   out a wall: ten to thirteen metres of ground in three metres of walk, on every
   bearing, and nothing walked up it. What the rule states now is a slope --
   COAST.grade is the steepest shore this world runs into anywhere, and shoreRun
   derives the run a drop needs from it -- and the question asked back is the one
   the complaint was made in: standing in the water, how tall is the tallest step
   of ground between here and the island's interior? The sea floor's own band is
   measured too, because that cap was also (badly) protecting it: the floor the
   sea rests on stays under water, never shallow enough to be land and never deep
   enough to be invisible. */
{
  const C = { x: F.COAST.cx, z: F.COAST.cz }, SEA = F.WORLD.sea, CL = F.COAST;
  const g = (x, z) => F.landHeight(Math.floor(x), Math.floor(z));
  const shoreBad = [];
  let worstStep = 0, worstAt = null, waterLo = 1e9, waterHi = 0, climbLo = 1e9, climbHi = 0;
  let worstGrade = 0, floorLo = 1e9, floorHi = -1e9;
  for (let deg = 0; deg < 360; deg += 3) {
    const th = deg * Math.PI / 180;
    const wr = F.shoreWater(th);
    if (wr < CL.min) shoreBad.push(`bearing ${deg}: water inside the authored map`);
    if (wr < F.coastRadius(th)) shoreBad.push(`bearing ${deg}: the water stands inside the shore line`);
    /* the profile: from open water, up the shore, to the island's own ground */
    const prof = [];
    for (let d = wr + 25; d >= CL.r - 40; d--) prof.push({ d, h: g(C.x + Math.cos(th) * d, C.z + Math.sin(th) * d) });
    // (a) the shore's own reach: open water to the shore line, step by step
    for (let i = 1; i < prof.length; i++) {
      if (prof[i].d < F.coastRadius(th)) break;          // inland: the land's own relief, reported only
      const step = prof[i].h - prof[i - 1].h;
      if (step > worstStep) { worstStep = step; worstAt = { deg, d: prof[i].d }; }
      if (i >= 20) {                                     // a 20 m window: the rounding has somewhere to hide
        const gr = (prof[i].h - prof[i - 20].h) / (prof[i - 20].d - prof[i].d);
        if (gr > worstGrade) worstGrade = gr;
      }
    }
    if (prof[0].h >= SEA) shoreBad.push(`bearing ${deg}: dry ground 25 m out to sea`);
    // (b) the sea floor, past the end of every shore's run
    for (let d = CL.r + CL.apron + 220; d <= CL.r + CL.apron + 260; d += 10) {
      const x = C.x + Math.cos(th) * d, z = C.z + Math.sin(th) * d;
      const h = g(x, z);
      if (h > SEA - 2) shoreBad.push(`bearing ${deg}: a sea floor at y${h}, 2 m or less under the surface`);
      if (h < SEA - 12) shoreBad.push(`bearing ${deg}: a sea floor at y${h}, deeper than this world states`);
      floorLo = Math.min(floorLo, h); floorHi = Math.max(floorHi, h);
    }
    waterLo = Math.min(waterLo, wr); waterHi = Math.max(waterHi, wr);
    const climb = prof[prof.length - 1].h - prof[0].h;
    climbLo = Math.min(climbLo, climb); climbHi = Math.max(climbHi, climb);
  }
  if (worstStep > 1) shoreBad.push(`a shore step of ${worstStep} m at bearing ${worstAt.deg}, r ${worstAt.d}`);
  /* The figure the whole island's ground is held to is the height of a riser,
     because that is the figure a body answers: the world's own minimum riser is
     one metre, and a body climbs one metre with the launch its record states and
     stops at anything above it. A wall -- the 11-13 m of ground in 3 m of walk
     this rule used to make -- is uncrossable for the same reason.
     `grade` bounds the descent the shore rule itself makes. The ground it carries
     keeps its own relief, since an island's shore cannot be gentler than the
     island, so the composed figure measured over a 20 m window sits above 0.25;
     the bound below is that measured figure with room in it, and it is the one
     that would have gone red on the wall (the wall ran 4 m of ground per m). */
  if (worstGrade > 0.45) shoreBad.push(`a 20 m window of shore running ${worstGrade.toFixed(2)} m of ground per m`);
  console.log('主岛海岸 水面半径', waterLo.toFixed(0) + '-' + waterHi.toFixed(0) + 'm',
    '岸上最高一步', worstStep + 'm', '坡比最大', worstGrade.toFixed(3),
    '水面到岛内升高', climbLo + '-' + climbHi + 'm', '外海床 y', floorLo + '-' + floorHi,
    shoreBad.length ? '!! ' + shoreBad.join('; ') : 'OK');
  if (shoreBad.length) process.exitCode = 1;
}

/* A roof has to point up, and it has to keep the rain out. The roofs were
   written by walking a ring at a fixed angle step and raising the height with
   the radius: `y0 + r` grows outward, so the cone came out upside down -- a rim
   of tiles standing above a low centre, the point at the bottom -- and the arc
   between two samples is r*da, so a step that is tight at r=1 skips whole cells
   by r=4. Every house had two or three columns open to the sky, and from the
   street the roof read as a band of black squares against the sky. No
   coordinate is named here: the roofs are found in the world, and each one is
   asked two questions -- is its footprint whole, and is its high point in its
   middle? */
{
  const TILE = 13;
  const top = new Map();                       // column -> the highest tile in it
  for (let y = 0; y < w.h; y++) for (let z = 0; z < w.d; z++) for (let x = 0; x < w.w; x++)
    if (w.get(x, y, z) === TILE) top.set(x + ',' + z, y);
  const has = new Set(top.keys()), seen = new Set(), roofs = [];
  for (const start of has) {
    if (seen.has(start)) continue;
    seen.add(start);
    const stack = [start], group = [];
    while (stack.length) {
      const k = stack.pop(); group.push(k);
      const [x, z] = k.split(',').map(Number);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = (x + dx) + ',' + (z + dz);
        if (has.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); }
      }
    }
    if (group.length >= 12) roofs.push(group);
  }
  const bad = [];
  for (const g of roofs) {
    const cs = g.map(s => s.split(',').map(Number));
    const x0 = Math.min(...cs.map(c => c[0])), x1 = Math.max(...cs.map(c => c[0]));
    const z0 = Math.min(...cs.map(c => c[1])), z1 = Math.max(...cs.map(c => c[1]));
    // the high point of a roof is its apex, so it belongs in the middle of the
    // footprint; if the high tiles are the outer ones the cone is upside down
    const mx = cs.reduce((a, c) => a + c[0], 0) / cs.length;
    const mz = cs.reduce((a, c) => a + c[1], 0) / cs.length;
    const h = (c) => top.get(c.join(','));
    let hi = cs[0], lo = cs[0];
    for (const c of cs) { if (h(c) > h(hi)) hi = c; if (h(c) < h(lo)) lo = c; }
    const hlo = h(lo);
    // an empty column inside the outline is a hole: flood the empty columns in
    // the bounding box from its edge, and whatever the flood cannot reach is
    // closed off -- a hole you would see the sky through. A column counts as
    // closed if it carries a tile or anything solid above the eaves: the bell
    // tower's apex is glowstone, not a tile, and that is a roof, not a hole.
    const inG = new Set(g), closedAbove = (x, z) => {
      for (let y = hlo + 1; y < w.h; y++) { const b = w.get(x, y, z); if (b && F.BLOCKS[b] && F.BLOCKS[b].opaque) return true; }
      return false;
    };
    const reach = new Set(), st = [];
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
      if (inG.has(x + ',' + z) || closedAbove(x, z)) continue;
      if (x > x0 && x < x1 && z > z0 && z < z1) continue;
      st.push(x + ',' + z); reach.add(x + ',' + z);
    }
    while (st.length) {
      const [x, z] = st.pop().split(',').map(Number);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz, k = nx + ',' + nz;
        if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
        if (inG.has(k) || reach.has(k) || closedAbove(nx, nz)) continue;
        reach.add(k); st.push(k);
      }
    }
    let holes = 0;
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++)
      if (!inG.has(x + ',' + z) && !reach.has(x + ',' + z) && !closedAbove(x, z)) holes++;
    if (holes) bad.push(`roof near ${g[0]}: ${holes} columns open to the sky`);
    const out = (c) => Math.hypot(c[0] - mx, c[1] - mz);
    if (h(hi) - h(lo) < 2) bad.push(`roof near ${g[0]}: flat, apex ${h(hi)} eave ${h(lo)}`);
    if (out(hi) > out(lo))
      bad.push(`roof near ${g[0]}: upside down, the high tile ${h(hi)} at ${hi} sits further out than the low tile ${h(lo)} at ${lo}`);
  }
  console.log('屋顶', roofs.length, '座', bad.length ? '!! ' + bad.join('; ') : 'OK');
  if (bad.length) process.exitCode = 1;

  // the cellar dome is brick, not tile, so it is not in that set: the one
  // structure the POI table already names gets asked the simpler question --
  // stand in the room and look straight up
  const cell = F.POIS.find(p => p.id === 'cellar');
  let wet = 0;
  for (let z = cell.z - 3; z <= cell.z + 3; z++) for (let x = cell.x - 3; x <= cell.x + 3; x++) {
    let y = cell.y + 1;
    while (y < w.h) { const b = w.get(x, y, z); if (b && F.BLOCKS[b] && F.BLOCKS[b].opaque) break; y++; }
    if (y >= w.h) wet++;
  }
  console.log('果窖穹顶', wet ? '!! ' + wet + ' 列漏天' : 'OK');
  if (wet) process.exitCode = 1;
}

/* The box a sea turtle is kept in, and what it costs the animal in this valley
   (OPEN-ISSUES 30). A worn turtle body is 1.5 m across and 0.45 m tall -- the form
   states that square -- while the animal inside it is 0.850 m across to the shell
   and 0.813 m to the reach of its own flippers, so `size` states a span with a body
   a little over half it inside. That is not wrong and nothing was retuned: the box
   is what the water's hold, the collision and the camera's framing all read, and one
   number sizing a body is the standing rule. What was never counted is the price.
   The world's gaps are whole blocks, so a gap narrower than a 1.5 m box is a gap of
   exactly one cell -- and one cell is wider than the shell, so the band between the
   two is precisely the one-cell gaps. This counts them over the water this animal
   swims, at the heights its own dip works over, and reports the share. A valley that
   grew full of one-cell slots would start charging the animal for a box its eye does
   not see, and this is where that would show. */
{
  const row = F.CREATURE_BY_ID.turtle;
  const tall = F.MODEL_H[row.model] * row.scale;
  const box = F.FRUITS.find(f => f.id === 'turtlemelon').form.size[0];
  const liquid = (x, y, z) => { const b = w.get(x, y, z); return !!(b && F.BLOCKS[b] && F.BLOCKS[b].liquid); };
  const rock = (x, y, z) => { const b = w.get(x, y, z); return !!(b && F.BLOCKS[b] && !F.BLOCKS[b].liquid); };
  /* the column's own numbers, asked once: the film, the ground under it, the level
     the animal's row hangs it at and the floor the water holds a body of its shape
     at. A column with no room is a shore shelf the animal stands on, not water it
     swims in, and it is not counted. */
  const col = new Map();
  for (let x = 1; x < w.w - 1; x++) for (let z = 1; z < w.d - 1; z++) {
    let film = -1;
    for (let y = w.h - 1; y >= 0; y--) if (liquid(x, y, z)) { film = y; break; }
    if (film < 0) continue;
    let bed = -1;
    for (let y = film; y >= 0; y--) if (rock(x, y, z)) { bed = y; break; }
    if (bed < 0) continue;
    const hang = F.floatLevel(film + 1, tall, F.hoverOf(row));
    const floor = hang > bed ? F.bedFloor(bed, tall) : bed + 0.05;
    if (hang <= floor) continue;
    col.set(x + ',' + z, { film, bed, hang, floor, lo: Math.ceil(floor), hi: Math.floor(hang) });
  }
  /* the open span through a cell along one axis: how many consecutive empty cells
     run through it before a solid, counted both ways from the cell itself. */
  const span = (x, y, z, dx, dz) => {
    let n = 0;
    for (let s = 0; s < 8; s++) { if (rock(x + dx * s, y, z + dz * s)) break; n++; }
    for (let s = 1; s < 8; s++) { if (rock(x - dx * s, y, z - dz * s)) break; n++; }
    return n;
  };
  const swim = (x, y, z) => {
    const c = col.get(x + ',' + z);
    return !!c && liquid(x, y, z) && y >= c.lo && y <= c.hi;
  };
  let cells = 0, tight = 0;
  for (const [k, c] of col) {
    const [x, z] = k.split(',').map(Number);
    for (let y = c.lo; y <= c.hi; y++) {
      if (!liquid(x, y, z)) continue;
      cells++;
      if (Math.min(span(x, y, z, 1, 0), span(x, y, z, 0, 1)) < box) tight++;
    }
  }
  /* and the region the animal can actually be in, flooded from the middle of the
     sea: a slot sealed off from it is a place nothing is ever asked to pass
     through, and counting it would make the number mean less than it reads. */
  const cx = w.w >> 1, cz = w.d >> 1;
  const seen = new Set(), stack = [];
  for (let y = 0; y < w.h; y++) if (swim(cx, y, cz)) { stack.push([cx, y, cz]); seen.add(cx + ',' + y + ',' + cz); }
  while (stack.length) {
    const [x, y, z] = stack.pop();
    for (const [dx, dy, dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= w.w || ny >= w.h || nz >= w.d) continue;
      const k = nx + ',' + ny + ',' + nz;
      if (seen.has(k) || !swim(nx, ny, nz)) continue;
      seen.add(k); stack.push([nx, ny, nz]);
    }
  }
  let reach = 0, reachTight = 0;
  for (const k of seen) {
    const [x, y, z] = k.split(',').map(Number);
    reach++;
    if (Math.min(span(x, y, z, 1, 0), span(x, y, z, 0, 1)) < box) reachTight++;
  }
  const pct = +(100 * reachTight / reach).toFixed(2);
  console.log('海龟的盒子', box + 'm 宽  动物高', tall.toFixed(3) + 'm',
    ' 可游水列', col.size, ' 泳高水格', cells,
    ' 窄于盒子的格', tight, ' 可达水格', reach, ' 其中窄于盒子', reachTight,
    ' 占', pct + '%', pct < 1 ? 'OK' : '!! 一格宽的缝隙多到值得重新看这个盒子');
  if (!(reach > 0 && pct < 1)) process.exitCode = 1;
}

/* What the picking reach costs, and what a reach of a body's own size would cost
   (OPEN-ISSUES 23). `rayTarget()` in game.js bounds its answer with one constant --
   5.5 m from the body, in every direction, for every body -- and a frog's arm is not
   5.5 m. Nothing was changed for that: a reach belongs on a body record and that is
   a decision about every body in the valley. What item 23 says is worth measuring
   first is what a reach of a body's own size would cost, and no rig read it.
   The body asked of is the one worn from the frog's fruit, because `rayTarget` reads
   the body you wear: 0.5 m tall with its own eye at 0.42 m up from its feet.
   Two readings had to be got right before the count means anything, and both are the
   game's own:
     - the cells a body can stand on are asked of every cell -- air, rock under it and
       room over it. `groundY` answers "the highest solid thing in this column", which
       for a column with a spruce in it is the top of the tree, ten metres above a
       fruit hanging at the foot of the trunk; and a scan from the top of a column
       cannot see the floor of a room. That is the read 03 says the walk gate does not
       use, and using it here would have called 26 fruit unreachable that are not.
     - the line to a fruit meets nothing solid, which is what `raycast` does: leaves
       are solid to a ray, so a fruit inside a crown is not seen from outside it. */
{
  const FR = F.FRUITS.find(f => f.id === 'frogpear');
  const tall = FR.form.size[1];
  const eye = Math.min(F.MODELS.frog.eye, tall - 0.08);
  const REACH = 5.5;
  const own = tall;
  const isFruit = new Set();
  for (const id of Object.keys(F.FRUIT_BLOCK)) if (F.BLOCKS[+id]) isFruit.add(+id);
  const solid = (x, y, z) => !!w.solidAt(x, y, z);
  const liquid = (x, y, z) => { const b = w.get(x, y, z); return !!(b && F.BLOCKS[b] && F.BLOCKS[b].liquid); };
  const fruit = [];
  for (let x = 0; x < w.w; x++) for (let z = 0; z < w.d; z++) for (let y = 0; y < w.h; y++) {
    const b = w.get(x, y, z);
    if (b && isFruit.has(b)) fruit.push([x, y, z]);
  }
  const stands = [];
  for (let x = 0; x < w.w; x++) for (let z = 0; z < w.d; z++) for (let y = 1; y < w.h - 1; y++) {
    if (solid(x, y, z) || liquid(x, y, z)) continue;
    if (!solid(x, y - 1, z) || F.TREE_BLOCK[w.get(x, y - 1, z)]) continue;
    if (solid(x, y + 1, z)) continue;
    stands.push([x, y, z]);
  }
  const sees = (sx, sy, sz, fx, fy, fz) => {
    const dx = fx - sx, dy = fy - sy, dz = fz - sz;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-6) return true;
    const n = Math.ceil(d / 0.25);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (solid(Math.round(sx + dx * t), Math.round(sy + dy * t), Math.round(sz + dz * t))) return false;
    }
    return true;
  };
  const R = Math.ceil(REACH);
  let pickable = 0, ownPickable = 0, walled = 0;
  for (const [fx, fy, fz] of fruit) {
    let best = 1e9, ownBest = 1e9, seen = false;
    for (const [sx, sy, sz] of stands) {
      const dx = sx - fx, dz = sz - fz;
      if (dx * dx + dz * dz > R * R) continue;
      const d = Math.hypot(dx, sy + eye - fy, dz);
      if (d > REACH || !sees(sx, sy + eye, sz, fx + 0.5, fy + 0.5, fz + 0.5)) continue;
      seen = true;
      if (d < best) best = d;
      if (d <= own && d < ownBest) ownBest = d;
    }
    if (best < 1e9) pickable++;
    if (ownBest < 1e9) ownPickable++;
    if (!seen) walled++;
  }
  const pct = +(100 * pickable / fruit.length).toFixed(1);
  const ownPct = +(100 * ownPickable / fruit.length).toFixed(1);
  console.log('采摘 Reach', REACH + 'm（每个身体同一个数）',
    ' 果实块', fruit.length, ' 可站的格', stands.length,
    ' 摘得到的', pickable, ' 占', pct + '%', pct >= 75 ? 'OK' : '!! 谷里的果大部分摘不到',
    ' 身体自身尺度(' + own + 'm)摘得到的', ownPickable, ' 占', ownPct + '%',
    ' 砌死看不到线的', walled);
  if (!(fruit.length > 0 && stands.length > 0 && pct >= 75)) process.exitCode = 1;
}

/* The two pose angles a body the water carries shows -- the lean into its turn and
   the nose along the course it is actually taking. Both laws live in `body.js`
   (`leanInto`, `tiltInto`) and both bodies read them, so the question can be asked
   of the law itself rather than of one body in the valley: what does a heading rate
   under `BEND_DEAD` produce, how much lean does that band hide at the speeds this
   valley actually turns at, and does a body the law does not allow hold still. */
{
  const N = window.FRUTARIA;
  const DT = 1 / 60, FRAMES = 120;          // two seconds, long enough to converge
  const leanRun = (rate, spd) => {
    const body = { bend: 0, bank: 0 };
    let peak = 0;
    for (let i = 0; i < FRAMES; i++) {
      N.leanInto(body, 0, rate * DT, spd, true, DT);
      peak = Math.max(peak, Math.abs(body.bank));
    }
    return { peak: +peak.toFixed(4), bend: +body.bend.toFixed(4) };
  };
  const under = leanRun(N.BEND_DEAD - 0.02, 2);
  const over = leanRun(0.9, 2);
  /* how much lean the band hides: its own top, over the speeds a body turns at.
     The floor of the law is the speed below which a heading rate is not read at
     all; the two other numbers are the frog's own row. */
  const FROG = N.CREATURES.find(c => c.id === 'frog');
  const hide = s => +Math.atan(N.BEND_DEAD * s / N.LEAN_G).toFixed(4);
  const tiltRun = (climb, spd, allowed) => {
    const body = { tilt: 0 };
    for (let i = 0; i < FRAMES; i++) N.tiltInto(body, climb, spd, allowed, DT);
    return +body.tilt.toFixed(4);
  };
  const noseUp = tiltRun(0.5, 2, true);     // a body climbing while it does 2 m/s
  const onFeet = tiltRun(0.5, 2, false);    // the same climb, a body on its feet
  const clamped = tiltRun(20, N.TILT_SPD_FLOOR, true);
  console.log('姿态 law', '低于 dead band 的倾斜', under.peak, '带上的 bend', under.bend,
    ' 0.9 rad/s 的倾斜', over.peak,
    ' 带藏住的倾斜@' + N.BEND_SPD_MIN + 'm/s', hide(N.BEND_SPD_MIN),
    '@' + FROG.speed + 'm/s', hide(FROG.speed), '@' + FROG.swimSpeed + 'm/s', hide(FROG.swimSpeed),
    ' 抬头', noseUp, ' 脚在地上', onFeet, ' 钳住', clamped,
    (under.peak === 0 && over.peak > under.peak && onFeet === 0
      && Math.abs(clamped) <= N.TILT_MAX && Math.abs(clamped) > N.TILT_MAX - 0.01)
      ? 'OK' : '!! 倾斜律不成立');
  /* the ease converges on the clamp and never lands on it, so the clamp is
     asked for as reached-and-not-exceeded rather than as equal. */
  if (!(under.peak === 0 && over.peak > under.peak && onFeet === 0
        && Math.abs(clamped) <= N.TILT_MAX && Math.abs(clamped) > N.TILT_MAX - 0.01)) process.exitCode = 1;
}
/* The heading rate the pose reads is eased too, and this holds it. `leanInto` eases
   the bank a body leans into a turn at and the tilt its nose takes along the course,
   and it used to assign `bend` -- the signed rate of heading, which is what the draw
   hands the model as `turn` -- outright. A rate can flip sign in a frame, and the two
   limbs that exist to answer a turn were the two that jumped when it did: measured on
   a sea turtle wandering a deep column of the authored square, the largest one-frame
   step of `bend` was **1.2 rad/s** (-0.6 to +0.6 as the body came about) and the
   rudder it drives came **0.40 rad** round in that one frame, on flippers whose whole
   swing is 0.30; a frog's largest step was **0.9**, the whole of its own row, and the
   turn kick **0.22 rad**.

   So the worst case is asked for directly rather than waited for: a heading that
   reverses every frame at the widest rate either row states. Two things have to hold
   -- the figure may not step by more than the ease allows, and the ease must not eat
   the signal, so it still has to arrive at the rate it is asked for. */
{
  const N = window.FRUTARIA;
  const DT = 1 / 60;
  const worstRow = Math.max(...N.CREATURES.map(c => c.turn || 0));
  const body = { bend: 0, bank: 0 };
  let prev = 0, worst = 0, peak = 0;
  /* the heading reverses every frame: `leanInto` is handed the two ends of one
     frame's turn, so the gap it has to close is the whole of the swing */
  let sgn = 1;
  for (let i = 0; i < 600; i++) {
    const rate = sgn * worstRow;
    N.leanInto(body, 0, rate * DT, 4.6, true, DT);
    const d = Math.abs(body.bend - prev);
    if (d > worst) worst = d;
    if (Math.abs(body.bend) > peak) peak = Math.abs(body.bend);
    prev = body.bend;
    if (i === 300) sgn = -sgn;            // come about halfway through
  }
  /* and the same figure asked of a heading held steady, which is what has to arrive */
  const steady = { bend: 0, bank: 0 };
  for (let i = 0; i < 600; i++) N.leanInto(steady, 0, worstRow * DT, 4.6, true, DT);
  const allowed = 2 * worstRow * N.ease(N.POSE_EASE, DT);
  const ok = worst <= allowed + 1e-9 && Math.abs(steady.bend - worstRow) < 1e-3;
  console.log('航向律', '最大一帧', worst.toFixed(4), '<=', allowed.toFixed(4),
    ' 稳态到达', steady.bend.toFixed(4), '对', worstRow, ok ? 'OK' : '!! 航向率没有跟着姿态一起缓动');
  if (!ok) process.exitCode = 1;
}

/* The seed this world opens with, stated once. It stood in five files before this:
   the game's constructor, `init`, the boot call in main.js, and a copy in each of
   the browser-free tests -- so the world the tests generate and the world the game
   opens with were two numbers that happened to agree, and moving one of them left
   the other measuring a valley nothing runs. `data/world.js` states it and every
   reader reads it from there. This holds the line, and it strips comments first: a
   sentence about a measurement is prose, and not a second constant wearing the
   same digits.

   Four rigs in this file were still generating a world at a seed of their own --
   the same number written four times and named nowhere -- so they measured a valley
   the game never opens. That is the defect one file in and this guard could not see
   it, because the guard only looks for the GAME's digits and 20261223 is not them.
   They read the record now. Whether they still measure what each was built to
   measure was asked rather than assumed, and the answer is that three of the four
   do not depend on the seed at all: the crouch signal, the water's two eased
   signals and the one that asks what a body entering water costs it print the same
   figures on either world, to the digit, across runs. The fourth -- the one that
   asks a body's speed of the ground it covers -- does move, and NOT because of
   this: it leaves the random draws to chance the way a run leaves them, so its
   count of frames in which a body reported a speed differs between runs of ONE
   world (897, 868 and 898 across three runs of this one) as much as between two
   seeds. No check pins that count; what it holds is that none of those frames was
   a body standing still, and that holds on every reading. */
{
  const fs = require('fs');
  const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const lit = String(F.WORLD.seed);
  const re = new RegExp('(?<!\\d)' + lit + '(?!\\d)');
  const bad = [];
  for (const d of ['src', 'test']) {
    const dir = path.join(base, d);
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.js')) continue;
      code(fs.readFileSync(path.join(dir, f), 'utf8')).split('\n').forEach((L, i) => {
        if (re.test(L)) bad.push(d + '/' + f + ':' + (i + 1));
      });
    }
  }
  console.log('世界 seed', lit, bad.length ? '!! 第二份常数 ' + bad.join(', ') : 'OK 只写在 data/world.js');
  if (bad.length) process.exitCode = 1;
}

/* The tables the data builds answer every record that indexes them. A lookup that
   misses does not fail loudly: `N.MODEL_H[spec.model] * spec.scale` with a model the
   table does not carry is `undefined` times a scale, which is NaN, and a NaN height
   is a body the world cannot place; and a rarity the table does not carry handed back
   `undefined` for an item's freshness. Both of those lookups used to carry a number
   in front of them -- `|| 4` on the model height and `|| 9999` on a freshness -- and
   neither number belonged to any record, so a miss produced a body of the wrong
   height or an item that never spoils rather than a failure. This asks instead: every
   animal's model is answered by `MODEL_H`, every fruit's and plant's rarity by
   `RARITY`, and every fruit names an animal that has a row. It lives here and not in
   `test/reach.js` because the first table is built by `src/models.js`, which that
   file does not load. */
{
  const miss = [];
  /* the lookups, and what each table has to carry to answer them */
  for (const c of F.CREATURES) {
    if (!F.MODEL_H[c.model]) miss.push(`creature ${c.id}: MODEL_H has no ${c.model}`);
    if (!F.MODELS[c.model]) miss.push(`creature ${c.id}: MODELS has no ${c.model}`);
    if (F.MODELS[c.model] && F.MODELS[c.model].eye === undefined) miss.push(`model ${c.model}: states no eye`);
  }
  for (const f of F.FRUITS) {
    if (!F.RARITY[f.rarity]) miss.push(`fruit ${f.id}: RARITY has no ${f.rarity}`);
    if (F.RARITY[f.rarity] && F.RARITY[f.rarity].fresh === undefined) miss.push(`rarity ${f.rarity}: states no fresh`);
    if (f.creature && !F.CREATURES.some(o => o.id === f.creature)) miss.push(`fruit ${f.id}: creature ${f.creature} has no row`);
  }
  for (const p of (F.PLANTS || [])) if (!F.RARITY[p.rarity]) miss.push(`plant ${p.id}: RARITY has no ${p.rarity}`);
  /* and the two keys the code asks for that no record names: the body the run starts
     in, and the eye height `eyePos()` reads off it */
  if (!F.MODEL_H.human) miss.push('MODEL_H has no human');
  if (!F.MODELS.human) miss.push('MODELS has no human');
  if (F.MODELS.human && F.MODELS.human.eye === undefined) miss.push('model human: states no eye');
  console.log('外键 lookup', miss.length ? '!! ' + miss.join(', ') : 'OK',
    ' animals', F.CREATURES.length, ' fruits', F.FRUITS.length, ' plants', (F.PLANTS || []).length,
    ' MODELS', Object.keys(F.MODELS).map(k => k + '@' + F.MODELS[k].eye).join(' '),
    ' MODEL_H', Object.keys(F.MODEL_H).join('/'), ' RARITY', Object.keys(F.RARITY).join('/'));
  if (miss.length) process.exitCode = 1;
}
/* The water's two signals are eased, and read as a SHARE. Both halves of that were
   missing on one side or the other, and each half is a defect on its own.

   The animals did not ease at all: `held` and `stroking` were assigned `? 1 : 0`
   every frame, so the frame a frog crossed into water the draw was handed a pose
   **0.85 rad** further round at its front leg than the frame before it, and a sea
   turtle **0.53 rad** at its wing. The body you wear has always eased these two,
   and its own comment said why -- a pose that snaps at the waterline shows the
   seam -- so the two bodies were answering the same water differently.

   And the share was read as a switch. `strokeOf` returned the whole stroke for
   any nonzero `stroking`, and an ease read as a switch does no easing: measured on
   the body you wear, out of deep water and walking on dry land, sixty seconds
   later the draw was still being handed a **0.96** stroke, because the ease had
   settled at 1.9e-165 and 1.9e-165 is truthy. That is a frog paddling down a path
   with its legs never stopping.

   So: one ease for both bodies (`waterSignal`, which settles onto the want rather
   than creeping toward it forever, because a body out of the water is not held up
   by 1.9e-165), and the stroke scaled by it. What this holds is the two things
   that follow -- no frame may step these signals by more than the ease allows, and
   a body at rest has to read exactly what the water answers. */
{
  const N = window.FRUTARIA, DT = 1 / 60;
  const W = new N.World(N.WORLD.w, N.WORLD.h, N.WORLD.d);
  N.generate(W, N.WORLD.seed);
  const isL = (x, y, z) => { const b = W.get(x, y, z); return !!(b && N.BLOCKS[b] && N.BLOCKS[b].liquid); };
  const depth = (x, z) => { let n = 0; for (let y = 0; y < W.h; y++) if (isL(x, y, z)) n++; return n; };
  const topSolid = (x, z) => { for (let y = W.h - 1; y >= 0; y--) if (W.get(x, y, z) && !isL(x, y, z)) return y; return -1; };
  let deep = null, dry = null;
  for (let x = 3; x < W.w - 3; x++) for (let z = 3; z < W.d - 3; z++) {
    const d = depth(x, z);
    if (d >= 6 && !deep) deep = { x, z };
    if (d === 0 && topSolid(x, z) > 20 && !dry) dry = { x, z };
  }
  if (!deep || !dry) { console.log('水势门 !! 找不到深水柱或干地柱'); process.exitCode = 1; }
  else {
    const bad = [];
    const notes = [];
    for (const id of Object.keys(N.CREATURE_BY_ID)) {
      const sp = N.CREATURE_BY_ID[id];
      const pl = new N.Player(W);
      const c = new N.Creature(sp, deep.x + 0.5, topSolid(deep.x, deep.z) + 1.2, deep.z + 0.5);
      const g = { time: 0, creatures: [c], player: pl, particles: null };
      let prev = null, worstStep = 0, settleAt = -1;
      /* 3 s in the water the column holds, then 3 s on dry land: both crossings
         are where the snap was, and the second is where the leak was */
      for (let i = 0; i < 360; i++) {
        const inDeep = i < 180;
        const at = inDeep ? deep : dry;
        c.x = at.x + 0.5; c.z = at.z + 0.5;
        c.y = inDeep ? W.liquidSurfaceAt(at.x, at.z) - 1 : topSolid(at.x, at.z) + 1.05;
        c.update(DT, pl, W, g); g.time += DT;
        if (prev) {
          const st = Math.max(Math.abs(c.held - prev.held), Math.abs(c.stroking - prev.stroking));
          if (st > worstStep) worstStep = st;
        }
        prev = { held: c.held, stroking: c.stroking };
        if (i >= 180 && c.stroking === 0 && settleAt < 0) settleAt = i - 180;
      }
      const onLand = { held: c.held, stroking: c.stroking };
      /* the ease allows this much in one frame, and no more */
      const allowed = N.waterSignal(0, 1, DT);
      if (worstStep > allowed + 1e-9) bad.push(`${id} 一帧跳了 ${worstStep.toFixed(4)}`);
      if (onLand.held !== 0 || onLand.stroking !== 0)
        bad.push(`${id} 上岸后 held=${onLand.held} stroking=${onLand.stroking}`);
      notes.push(`${id} 最大一帧 ${worstStep.toFixed(4)}<=${allowed.toFixed(4)} 上岸归零@${settleAt}`);
    }
    console.log('水势门', notes.join(' | '), bad.length ? '!! ' + bad.join(', ') : 'OK');
    if (bad.length) process.exitCode = 1;
  }
}
/* A body that hops off the bank into water the water is holding it up used to lose
   its air pose in ONE frame, because the animal's water branch pinned `airAmt` to
   zero while the body you wear has always eased it -- `(grounded || inWater) ? 0 : 1`
   through `airInto`, over a comment saying a pose that hiccups looks like a seizure.
   The air pose is what the legs hold while they are off the ground and the draw adds
   it ON TOP of whatever the water is holding the leg in, so pinning the signal takes
   the whole of it out at once while the swim pose is still easing in behind it: the
   shin's air turn is 1.4 rad and a body crossing with the signal at 0.95 lost it
   whole, measured at **1.2874 rad in 1/60 s** -- 73 degrees of knee, on the frame a
   frog enters the lake, twenty-eight times what the same body's settled stroke
   steps.
   So the law is asked of the crossing itself rather than of a frog that happens to
   hop in at the right moment: a body carrying the air pose into held water is put
   there with the signal where a hop leaves it, one frame is run, and the largest
   single-frame step of any angle in that body is asked for. `airInto`'s own out-rate
   is what sets the allowance -- 11 a second is 18.3% of what is left a frame, and
   the widest air turn in the valley is the shin's 1.4 -- so the bound is the ease's
   own arithmetic and not a number copied from a run. */
{
  const N = window.FRUTARIA, DT = 1 / 60;
  const rnd = Math.random;
  Math.random = () => 0.5;                 // one dive depth, one cadence, every run
  try {
    const W = new N.World(N.WORLD.w, N.WORLD.h, N.WORLD.d);
    N.generate(W, N.WORLD.seed);
    const isL = (x, y, z) => { const b = W.get(x, y, z); return !!(b && N.BLOCKS[b] && N.BLOCKS[b].liquid); };
    const depth = (x, z) => { let n = 0; for (let y = 0; y < W.h; y++) if (isL(x, y, z)) n++; return n; };
    let deep = null;
    for (let x = 3; x < W.w - 3 && !deep; x++) for (let z = 3; z < W.d - 3; z++)
      if (depth(x, z) >= 6) { deep = { x, z, n: depth(x, z) }; break; }
    const notes = [];
    let bad = 0;
    for (const id of Object.keys(N.CREATURE_BY_ID)) {
      const sp = N.CREATURE_BY_ID[id];
      if (!sp.swimSpeed) continue;                     // a body with no swim has no crossing
      const pl = new N.Player(W);
      const c = new N.Creature(sp, deep.x + 0.5, W.liquidSurfaceAt(deep.x, deep.z) - 1.5, deep.z + 0.5);
      const g = { time: 0, creatures: [c], player: pl, particles: null };
      const parts = N.MODELS[sp.model].parts.map(q => ({ part: q, pivot: q.pivot || [0, 0, 0] }));
      const angles = () => {
        const st = { t: g.time, gait: c.gait || 0, move: N.walkMove(c.speed, sp.speed),
          air: c.airAmt || 0, off: c.off === undefined ? 1 : c.off, crouch: c.crouch || 0,
          phase: c.phase || 0, swim: c.swim || 0, held: c.held || 0, turn: c.bend || 0 };
        return parts.map(e => { const a = N.partAngles(e, st, 0); return [a.rx, a.ry, a.rz]; });
      };
      // let the water take it first, so the frame measured is the crossing and not
      // the arrival: the body is settled, then put back in the air with the signal
      // a hop leaves it at, and the one frame after that is the crossing
      for (let i = 0; i < 120; i++) { c.update(DT, pl, W, g); g.time += DT; }
      const held = c.held || 0;
      c.airAmt = 0.95; c.vy = 2;                        // where a hop leaves it
      const before = angles();
      c.update(DT, pl, W, g); g.time += DT;
      const after = angles();
      let d = 0, who = '';
      for (let k = 0; k < after.length; k++) for (let j = 0; j < 3; j++) {
        const s = Math.abs(after[k][j] - before[k][j]);
        if (s > d) { d = s; who = parts[k].part.name; }
      }
      // the ease's own arithmetic: 18.3% of the signal a frame, over the widest air
      // turn any part in the valley carries. The 0.10 on the end is not tuning, it
      // is the other thing moving in that same frame -- the swim pose arriving
      // underneath at the water's own ease, 9.5% of its gap a frame -- and it is
      // stated here as a stated allowance rather than solved for, because solving
      // it would mean reading the stroke table from a gate about the air pose.
      // It leaves the teeth where they need to be: pinned, the reading is 1.2874
      // against this bound, three and a half times over it.
      let widest = 0;
      for (const q of N.MODELS[sp.model].parts) if (q.air) widest = Math.max(widest, Math.abs(q.air[0]), Math.abs(q.air[1]), Math.abs(q.air[2]));
      const allow = 0.95 * DT * 11 * widest + 0.10;
      if (held < 0.5) { notes.push(id + ' 未被水托住，跳过'); continue; }
      if (d > allow) {
        bad++;
        console.log('!! 入水律', id, 'the air pose moved', d.toFixed(4), 'rad in one frame at', who,
          'against an allowance of', allow.toFixed(4));
      }
      notes.push(id + ' 入水一帧 ' + d.toFixed(4) + '(' + who + ') <= ' + allow.toFixed(4)
        + ' 最宽air ' + widest.toFixed(2));
    }
    console.log('入水律', notes.join(' | '), bad ? '!! ' + bad + ' 处超过' : 'OK');
    if (bad) process.exitCode = 1;
  } finally { Math.random = rnd; }
}
/* A body's speed is the ground it is COVERING, not the ground it is asking for.
   `spd` is `ask` -- the rate the animal wants to travel at -- and the resolver above
   refuses a step without telling anyone: a body whose column answers no ground keeps
   `ask` and covers nothing. `this.speed` used to be handed that figure outright, and
   `speed` is what the draw turns into `move`, the amplitude of the whole walk cycle,
   so a body the ground had refused stood there with its legs held at whatever point
   of the swing the frozen phase left them. `walkGait` already refuses to advance the
   phase on those frames -- it takes the lesser of the ground covered and `spd * dt` --
   so the pose was a stride stuck halfway through.

   Measured over twelve thirty-second trials of a sea turtle in the deepest column of
   the authored square: it covered **73.3%** of the ground its own speed claimed, on
   runs as bad as 15.4%, claiming motion on **23.6%** of its frames and not getting
   it. The frog on the same water covered 99.7% and missed on 0.3%. With the figure
   asked of the ground actually covered, both read **1.000** and neither misses a
   frame.

   What this holds is the invariant, frame by frame, for every animal: a body whose
   speed is not nothing has covered ground this frame. It is proved against the code
   it replaces rather than asserted -- with `this.speed = spd` restored this prints a
   nonzero count and goes red. */
{
  const N = window.FRUTARIA, DT = 1 / 60;
  const W = new N.World(N.WORLD.w, N.WORLD.h, N.WORLD.d);
  N.generate(W, N.WORLD.seed);
  const isL = (x, y, z) => { const b = W.get(x, y, z); return !!(b && N.BLOCKS[b] && N.BLOCKS[b].liquid); };
  const depth = (x, z) => { let n = 0; for (let y = 0; y < W.h; y++) if (isL(x, y, z)) n++; return n; };
  const topSolid = (x, z) => { for (let y = W.h - 1; y >= 0; y--) if (W.get(x, y, z) && !isL(x, y, z)) return y; return -1; };
  let deep = null;
  for (let x = 3; x < W.w - 3 && !deep; x++) for (let z = 3; z < W.d - 3; z++)
    if (depth(x, z) >= 6) { deep = { x, z }; break; }
  const bad = [], notes = [];
  for (const id of Object.keys(N.CREATURE_BY_ID)) {
    const sp = N.CREATURE_BY_ID[id];
    const pl = new N.Player(W);
    const c = new N.Creature(sp, deep.x + 0.5, topSolid(deep.x, deep.z) + 1.2, deep.z + 0.5);
    const g = { time: 0, creatures: [c], player: pl, particles: null };
    let lying = 0, moving = 0, still = 0;
    for (let i = 0; i < 900; i++) {
      const px = c.x, pz = c.z;
      c.update(DT, pl, W, g); g.time += DT;
      const covered = Math.hypot(c.x - px, c.z - pz);
      if ((c.speed || 0) > 1e-9) {
        moving++;
        if (covered <= 1e-9) lying++;         // claims a rate and covered nothing
      } else still++;
    }
    if (lying) bad.push(`${id} 有 ${lying} 帧报着速度却没动`);
    notes.push(`${id} 报速度的帧 ${moving} 其中没动 ${lying}`);
  }
  console.log('步速律', notes.join(' | '), bad.length ? '!! ' + bad.join(', ') : 'OK');
  if (bad.length) process.exitCode = 1;
}
