/* ==========================================================================
 *  particles.js -- the mote buffer behind bubbles and spray. A body moving
 *  through water leaves motes, each held under the surface by the water it
 *  rose through; the depth is measured at the moment of drawing, not at spawn,
 *  because a mote rises and the water it left is gone by the time the frame is
 *  drawn.
 * ========================================================================== */
(function (N) {
  /* ============================ particles ============================ */
  /* How far under the surface of its own water a mote sits, in metres: 0 when
     the cell it is inside is not liquid. The renderer cannot answer this -- it
     does not know where the water is -- and the shader cannot ask the world, so
     the depth arrives as an attribute the way the static world's does. It is
     measured at the moment of drawing rather than at spawn because a bubble
     rises: the lake it has climbed out of is gone by the time the frame is
     drawn, and a mote that has reached the air is seen through no water at all. */
  function waterAbove(W, x, y, z) {
    const xi = x | 0, yi = y | 0, zi = z | 0;
    if (!W.liquidAt(xi, yi, zi)) return 0;
    return Math.max(0, W.liquidTopAt(xi, yi, zi) - y);
  }

  class Particles {
    constructor(gl, max) {
      this.gl = gl; this.max = max || 900; this.n = 0;
      this.px = new Float32Array(this.max); this.py = new Float32Array(this.max); this.pz = new Float32Array(this.max);
      this.vx = new Float32Array(this.max); this.vy = new Float32Array(this.max); this.vz = new Float32Array(this.max);
      this.life = new Float32Array(this.max); this.max_life = new Float32Array(this.max);
      this.col = new Uint8Array(this.max * 4); this.size = new Float32Array(this.max);
      /* Downward acceleration per particle, in m/s^2. One gravity for all of
         them was wrong: bubbles fell out of the lake and fireflies sank into
         the ground inside their own lifetime. Negative is buoyant, 0 hovers
         (motes, dust, fireflies), the default is the old 1.2 for embers. */
      this.grav = new Float32Array(this.max);
      this.bPos = gl.createBuffer(); this.bCol = gl.createBuffer(); this.bSize = gl.createBuffer();
      this.bUnder = gl.createBuffer();
      this.fBuf = new Float32Array(this.max * 3);
      this.sBuf = new Float32Array(this.max);
      this.cBuf = new Uint8Array(this.max * 4);
      this.uBuf = new Float32Array(this.max);
    }
    spawn(x, y, z, vx, vy, vz, life, col, size, grav) {
      if (this.n >= this.max) return;
      const i = this.n++;
      this.px[i] = x; this.py[i] = y; this.pz[i] = z;
      this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
      this.life[i] = life; this.max_life[i] = life;
      this.grav[i] = grav === undefined ? 1.2 : grav;
      this.col[i * 4] = col[0] * 255; this.col[i * 4 + 1] = col[1] * 255; this.col[i * 4 + 2] = col[2] * 255; this.col[i * 4 + 3] = 255;
      this.size[i] = size;
    }
    update(dt, world) {
      for (let i = 0; i < this.n; i++) {
        this.life[i] -= dt;
        /* A mote is drawn, not walked. It has no size and no mass, and the frame
           it is added into has already been depth-tested, so a mote inside a block
           is not seen *through* the block -- it is simply not there, for as long as
           it is in there, holding a slot off the 900 and fading where nobody can
           see it. The valley was spending a great deal of its light that way, and
           `play.js` measures it at four spots, following every mote it is given for
           the whole of a life. Standing on a lake shore at night: **703** of
           **12,917** mote-samples inside a block. A spark burst thrown at the
           ground it stands on: **286** of **4,109**
           samples under that ground; thrown up under a crown: **426** of **4,080**
           inside the needles over its own head. And the ring the night's motes
           are scattered over reaches eighteen metres out from the body, which
           near the edge of the valley's square lies past the square -- and past
           the square is ground, the same island the square sits on, asked for by
           address: standing eight blocks in from that edge, **80-106** of the
           **586-590** fireflies that spawner lets go are out past the square and
           **23,112-27,124** of the **82,369-87,584** samples are spent there,
           over ground with ground under them (the ring is an unseeded draw, so
           those two counts are a range over two runs; the zeros are not). What that
           question used to be asked of was the map, and `get` answered "air" for
           a place nobody had asked for: the same spot then let go **85** of
           **682** fireflies off the map and spent **21,863** of **149,080**
           samples (**14.7%**) glowing at nothing.
           So the world is a wall to a mote the same way it is a wall to a body: the
           move into a solid is refused and the mote spends itself against the face
           it reached -- one read, the same one the bubble rule below already pays.
           A mote that is *already* inside one keeps its move, so it can still
           work its way out (**19** frames out of a needle). */
        const nx = this.px[i] + this.vx[i] * dt;
        const ny = this.py[i] + this.vy[i] * dt;
        const nz = this.pz[i] + this.vz[i] * dt;
        /* The step is computed in double, but the position arrays are float32,
           and that is the whole of the wall question: a destination a hair
           below a cell boundary in double stores as the boundary itself, so a
           mote asked of the double sees the near face and is left standing on
           the far side of the wall it was let through. The canopy of a crown is
           that wall one run in a while: a mote born in the air below it, rising
           at 0.5 m/s, crossed the face of a leaf cell whose double destination
           was still the air cell under it, the stored position was the leaf, and
           the rule below then kept its move (a mote the world has closed around
           keeps its move) so it walked through the canopy it was let into and
           spent the rest of its life inside it. The wall is therefore asked of the cell the
           mote is *stored* in: the move is made first (the store is the
           rounding), and a mote that was not already inside a block is put
           back where it stood and spends its speed where the stored cell is
           solid or is not a place at all -- the height the world has, and a
           finite place on the ground. It used to ask "is this cell in the
           valley's array", which was the same question only while the array was
           the world: a mote drifting past the edge of the array was treated as
           having left the world, and **21,863** of **149,080** mote-samples
           (**14.7%**) were spent off the map at a body standing eight blocks in
           from the edge, before the spawner was kept on the map at all. */
        if (world) {
          const curSolid = world.solidAt(this.px[i] | 0, this.py[i] | 0, this.pz[i] | 0);
          const ox = this.px[i], oy = this.py[i], oz = this.pz[i];
          this.px[i] = nx; this.py[i] = ny; this.pz[i] = nz;
          if (!curSolid &&
              (!world.place(this.px[i] | 0, this.py[i] | 0, this.pz[i] | 0) ||
               world.solidAt(this.px[i] | 0, this.py[i] | 0, this.pz[i] | 0))) {
            this.px[i] = ox; this.py[i] = oy; this.pz[i] = oz;
            this.vx[i] = this.vy[i] = this.vz[i] = 0;
          }
        } else {
          this.px[i] = nx; this.py[i] = ny; this.pz[i] = nz;
        }
        this.vy[i] -= this.grav[i] * dt;
        this.vx[i] *= 1 - 0.6 * dt; this.vz[i] *= 1 - 0.6 * dt;
        /* A bubble is a bubble only inside water. It is the one buoyant thing
           the valley spawns (grav < 0 -- motes and dust hover at 0, embers fall
           at 1.2), and it used to rise straight out of the lake and go on
           floating through the open air for the rest of its life: a body
           standing on a four metre shelf let go **1,455** of **3,261**
           particle-samples above the surface it was born under, the highest of
           them **3.68** m over the water. A bubble pops where it reaches the
           surface, and the cell test is the whole rule -- one read, and it pops
           a bubble that was let go in the air as well, which the spawner does:
           it spawns at the body's feet plus a random two metres, and those two
           metres reach over the surface more often than not. */
        if (this.life[i] > 0 && this.grav[i] < 0 && world &&
            !world.liquidAt(this.px[i] | 0, this.py[i] | 0, this.pz[i] | 0)) this.life[i] = 0;
        if (this.life[i] <= 0) {
          const j = --this.n;
          if (j !== i) {
            this.px[i] = this.px[j]; this.py[i] = this.py[j]; this.pz[i] = this.pz[j];
            this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j]; this.vz[i] = this.vz[j];
            this.life[i] = this.life[j]; this.max_life[i] = this.max_life[j];
            this.size[i] = this.size[j]; this.grav[i] = this.grav[j];
            this.col[i * 4] = this.col[j * 4]; this.col[i * 4 + 1] = this.col[j * 4 + 1];
            this.col[i * 4 + 2] = this.col[j * 4 + 2]; this.col[i * 4 + 3] = this.col[j * 4 + 3];
          }
          i--; continue;
        }
      }
    }
    draw(R, world) {
      if (!this.n) return;
      const gl = this.gl;
      const f = this.fBuf, s = this.sBuf, c = this.cBuf, und = this.uBuf;
      for (let i = 0; i < this.n; i++) {
        const a = Math.max(0, Math.min(1, this.life[i] / this.max_life[i]));
        f[i * 3] = this.px[i]; f[i * 3 + 1] = this.py[i]; f[i * 3 + 2] = this.pz[i];
        s[i] = this.size[i] * (0.5 + a * 0.5);
        c[i * 4] = this.col[i * 4]; c[i * 4 + 1] = this.col[i * 4 + 1];
        c[i * 4 + 2] = this.col[i * 4 + 2]; c[i * 4 + 3] = (a * 255) | 0;
        und[i] = world ? waterAbove(world, this.px[i], this.py[i], this.pz[i]) : 0;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bPos); gl.bufferData(gl.ARRAY_BUFFER, f.subarray(0, this.n * 3), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bCol); gl.bufferData(gl.ARRAY_BUFFER, c.subarray(0, this.n * 4), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bSize); gl.bufferData(gl.ARRAY_BUFFER, s.subarray(0, this.n), gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bUnder); gl.bufferData(gl.ARRAY_BUFFER, und.subarray(0, this.n), gl.DYNAMIC_DRAW);
      R.drawParticles({ pos: this.bPos, col: this.bCol, size: this.bSize, under: this.bUnder }, this.n);
    }
  }
  N.Particles = Particles;

})(window.FRUTARIA = window.FRUTARIA || {});
