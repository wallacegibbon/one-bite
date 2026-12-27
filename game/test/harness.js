/* The rig every browser-free-adjacent suite in this directory needs, and the
 * part of it that has nothing to do with the valley: launch chrome, hand the page
 * the game, wire the two error channels, wait for the world to exist, start it,
 * and hand back the three things a suite is made of -- `step`, which runs one
 * measured block in the page and records what it returned; `check`, which puts a
 * failure in the same list a console error goes to; and `finish`, which prints
 * the record and sets the exit code.
 *
 * It was the first 181 lines of test/play.js. They are moved, not rewritten: the
 * body below is copied byte for byte from the file that used to hold it, because
 * a harness that is retyped during a move is a harness whose numbers can drift --
 * and every one of those numbers is a bound a check in play.js rests on. The
 * reasons for each piece are in the comments attached to it, and they are the
 * reasons the file this came from has always carried.
 *
 * What is NOT here, and stays with the suite that needs it: the steps, the
 * checks, and anything about fruit, water, save files or palettes. */
const puppeteer = require('puppeteer-core');
const path = require('path');
const { sim } = require('./simwait');

module.exports = { boot };

async function boot() {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    /* the steps that walk a whole day of the valley run for minutes of page time
       on a loaded machine, and the default 3 minutes is not minutes enough: a
       step that overruns it takes the whole run, and every number the run had
       collected with it. */
    protocolTimeout: 600000,
    args: ['--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 560 });
  const errs = []; const seen = new Set();
  page.on('pageerror', e => { const k = e.message; if (!seen.has(k)) { seen.add(k); errs.push('PAGEERROR: ' + k + '\n' + (e.stack || '').split('\n').slice(0, 3).join('\n')); } });
  page.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (!seen.has(t)) { seen.add(t); errs.push('CONSOLE: ' + t); } } });
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.game && window.game.ready', { timeout: 120000 });
  await page.evaluate(() => window.startGame());
  // half a second of the game's own clock, not of the wall's (see simwait.js)
  await sim(page, 0.5);

  const log = [];
  /* `args` are handed to the step the way page.evaluate hands them on: a step
     that needs to know what an earlier step measured takes it as a plain value
     instead of going out and measuring the world all over again. */
  const step = async (name, fn, ...args) => {
    /* the wall time each step takes, in the line itself: the file's own log
       says where a run's minutes went without a separate instrument. */
    const t0 = Date.now();
    /* the game's own loop used to keep running in the wall time between two
       steps, and in that time it eased the camera on, stood the lens, and
       moved the world clock by a number of clamped frames that came out
       different every run -- so the state a step started from carried it, and
       the same step measured a different frame on every green run. One
       clamped frame (dt 0.05, the loop's own cap), replayed through the
       game's own update-and-render at every boundary, puts the start state
       back inside the run-to-run spread the baseline's own twenty-four green
       runs showed, and the cull render keeps the frame at a few
       milliseconds. The render runs so the frame it shot is consumed the way
       the loop consumed it, and the basis it left in R is the one the step
       reads. */
    await page.evaluate(() => {
      const g = window.game;
      g.update(0.05);
      g.render();
    });
    const r = await page.evaluate(fn, ...args);
    log.push(name + ' [' + (Date.now() - t0) + 'ms]: ' + JSON.stringify(r));
    return r;
  };
  // value assertions (the file used to fail only on console/page errors)
  const check = (name, cond, detail) => { if (!cond) errs.push('CHECK FAILED: ' + name + ' ' + JSON.stringify(detail)); };

  /* One throw in the three-hundredth step used to take the whole run's record
     with it: the file prints what it measured only at the end, so the reader
     was left with a stack and nothing about the two hundred and ninety-nine
     steps that had gone before. A run that cannot finish still prints its
     record, then the throw, then fails. */
  process.on('uncaughtException', e => {
    console.log(log.join('\n'));
    console.log('--- RUN ABORTED, THE RECORD ABOVE IS INCOMPLETE ---\n' + ((e && e.stack) || e));
    if (errs.length) console.log('--- ERRORS ---\n' + errs.join('\n'));
    browser.close().catch(() => {});
    process.exit(1);
  });

  /* The software rasterizer draws one full frame of the valley at the cost
     this file used to wait for: minutes, for the whole of it. Almost none of
     those frames is ever measured -- a frame that settles a camera, one that
     flushes a pipeline, the game's own loop rendering between the steps --
     and a frame that is never read can stand where nothing is visible: the
     lens out past the far plane, where every chunk is culled as one and the
     pass draws the sky and the bodies and nothing of the world, in a few
     milliseconds. The bodies are what the matrix-reading steps capture, and
     a body the lens is behind is still drawn: the draw is not the view.
     The one frame a check reads is the exception, and it gets the whole
     valley: readPixels below gives the real lens back, with the very camera
     the last frame was shot with, and reads that. A step that measures the
     draw calls themselves -- which meshes reach the frame at all -- opts
     out with g._fullNext(), because for it the culling is the measurement. */
  await page.evaluate(() => {
    const g = window.game;
    const M4 = window.FRUTARIA.M4;
    const realRender = g.render.bind(g);
    let lastCam = null, fullNext = false, fullAt = -1, renders = 0;
    const cull = { x: 80, y: 10000, z: 10000, yaw: 0, pitch: 0, fov: 76, d: 0, inBody: false };
    /* a cull frame leaves the cull lens standing in R: the matrices it set,
       the planes it culled with, the vectors it drew the sky with. A step that
       reads the basis after the render -- the frame's own vectors, its frustum,
       its eye -- would read the cull lens, and a ray it casts from that basis
       casts from nowhere. So after a cull frame the real lens's basis stands
       in R again: the same math R.begin ran, without a second draw. The buffer
       keeps the cull frame; the basis is the frame the step measured. */
    const basis = (cam) => {
      const R2 = g.R;
      M4.persp(R2.proj, cam.fov * Math.PI / 180, R2.aspect, 0.06, g.env.far);
      M4.lookYaw(R2.view, cam.x, cam.y, cam.z, cam.yaw, cam.pitch);
      M4.mul(R2.mvp, R2.proj, R2.view);
      const m = R2.mvp, P = R2.planes;
      const rows = [[m[0], m[4], m[8], m[12]], [m[1], m[5], m[9], m[13]],
                    [m[2], m[6], m[10], m[14]], [m[3], m[7], m[11], m[15]]];
      const put = (i, v) => { const L = Math.hypot(v[0], v[1], v[2]) || 1; const p = P[i]; for (let k = 0; k < 4; k++) p[k] = v[k] / L; };
      const R3 = rows[3];
      const add = (r, c, s) => [r[0] + s * c[0], r[1] + s * c[1], r[2] + s * c[2], r[3] + s * c[3]];
      put(0, add(R3, rows[0], 1)); put(1, add(R3, rows[0], -1));
      put(2, add(R3, rows[1], 1)); put(3, add(R3, rows[1], -1));
      put(4, add(R3, rows[2], 1)); put(5, add(R3, rows[2], -1));
      R2.camPos = [cam.x, cam.y, cam.z];
      const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      R2.fwd = [sy * cp, sp, -cy * cp];
      R2.right = [cy, 0, sy];
      R2.up = [R2.right[1] * R2.fwd[2] - R2.right[2] * R2.fwd[1],
               R2.right[2] * R2.fwd[0] - R2.right[0] * R2.fwd[2],
               R2.right[0] * R2.fwd[1] - R2.right[1] * R2.fwd[0]];
      R2.cam = cam; R2.env = g.env;
    };
    g._fullNext = () => { fullNext = true; };
    g.render = function () {
      lastCam = this._camFrame || this.shootCamera(this.player);
      renders++;
      if (fullNext) { fullNext = false; fullAt = renders; this._camFrame = lastCam; return realRender(); }
      cull.fov = lastCam.fov; this._camFrame = cull;
      const r = realRender();
      basis(lastCam);
      return r;
    };
    const gl = g.R.gl, realRP = gl.readPixels.bind(gl);
    gl.readPixels = function (x, y, w, h, f, t, dst) {
      // the render consumes the frame it was given (game.js sets _camFrame back
      // to null), so the camera the step's frame was shot with has to be put
      // back by hand: re-shot, it would be one ease step on from the one that
      // drew, and the frame read would not be the frame measured
      if (fullAt !== renders) { g._camFrame = lastCam; fullNext = true; g.render(); }
      return realRP(x, y, w, h, f, t, dst);
    };
    /* Two liquids live in this valley, so the absorption a face attenuates by and
       the index a face turns by are asked off the mesh that holds that face (see
       the "which liquid a lens stands in" block in game.js). Any control that
       takes the water's treatment of light away therefore has to say it to the
       meshes, not only to the frame: the draw hands the mesh's answer before the
       frame's, and a control that edits only the frame changes nothing at all.
       Measured on the current code, an "off" record and an "on" record came out
       field by field identical -- a control with no teeth. Both of these are held
       until the caller has read the frame it is meant to be reading: a step that
       did not draw (the camera a control shot with was culled) draws its frame
       when the pixels are asked for, and a mesh put back before then puts the
       water into the frame the asserts read. Steps run in their own scope, so
       these are hung on the page for them to reach. */
    const everyMesh = (g) => {
      const out = [];
      for (const m of g.world.chunks) if (m) out.push(m);
      for (const c of g.world.far.values()) if (c.mesh) out.push(c.mesh);
      return out;
    };
    /* Nothing the water's own face is drawn with, and no liquid for a face to
       absorb through: the bed as the dry ground it is on the shore. */
    const withDryMeshes = (g) => {
      const held = [];
      for (const m of everyMesh(g)) {
        if (m.liq || (m[2] && m[2].count)) held.push([m, m.liq, m[2] ? m[2].count : 0]);
        if (m[2]) m[2].count = 0;
        m.liq = null;
      }
      return () => { for (const [m, l, c] of held) { m.liq = l; if (m[2]) m[2].count = c; } };
    };
    /* The same for the index, where the control is "the surface turns nothing". */
    const withAirMeshes = (g, v) => {
      const held = [];
      for (const m of everyMesh(g)) {
        if (!m.liq || m.liq.ior === v) continue;
        held.push([m, m.liq.ior]); m.liq.ior = v;
      }
      return () => { for (const [m, old] of held) m.liq.ior = old; };
    };
    window.__noWaterInFrame = { dry: withDryMeshes, air: withAirMeshes };
  });
  return {
    browser, page, errs, log, step, check, sim,
    /* the record, then the verdict. A suite that gets here has run; whether it
       passed is the length of the error list, and that is the whole of the
       question. */
    finish: async () => {
      console.log(log.join('\n'));
      console.log(errs.length ? '--- ERRORS ---\n' + errs.join('\n') : '--- no errors ---');
      process.exitCode = errs.length ? 1 : 0;
      await browser.close();
    }
  };
}
