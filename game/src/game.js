/* ==========================================================================
 *  game.js -- game state: time/day-night, fruit backpack, storage, transformation, deeds, interaction
 * ========================================================================== */
(function (N) {
  const RAR = N.RARITY, FRU = N.FRUIT_BY_ID, PLANT = N.PLANT_BY_ID, STO = N.STORAGE, IDEN = N.IDENTITY;

  const DAY_LEN = 420;          // one in-game day = 7 minutes of real time
  // v3: fruit blocks are numbered by position in data/fruits.js (40 + index), so
  // cutting a fruit renumbers the world. An old save would plant the wrong fruit
  // in someone's orchard, which is a worse surprise than losing the world.
  // v2 was the roster cut to four fruits; v3 is the cut to three (the jellyfish
  // body is gone), which moved frog pear and bruin fig down one block each. The
  // two cuts after v3 -- the owl, then the bruin fig -- left one fruit block in
  // the world, the frog pear at 40.
  const SAVE_KEY = 'frutaria.save.v3';

  /* The lens that films the body when the game films it from outside has one
     job: the body keeps the size on screen that the body is. So the rule is
     stated as a share of the frame -- the body's own height fills this fraction
     of the frame's vertical angular extent -- and the distance comes out of the
     body's height and the field of view the frame is really using. The
     calibration is the shot every frame measurement in docs/07 is written
     against, a person (1.8 m) at 5.55 m in a frame 84 degrees tall: for that
     body the distance is bit for bit what it was, so no number taken off a
     person's frame moves.

     It replaces `1.5 + 2.25 * height`, which held that share for nobody. A
     constant term is nearly all of the distance for a small body: the old law
     gave a person 5.55 m and a frog-shaped body (0.5 m tall) 2.63 m, and the
     frame's field of view is the worn body's own eye plus 8 degrees -- 108 for
     the frog's wide eye against the person's 84 -- which shrinks the subject
     again. Counted off the pixels of a 1280x720 frame taken by this lens: the
     person's body stood 136 px tall and owned 5236 px of it, the animal's 45 px
     and 2020 px -- 0.46 of the person's share of the frame, where this rule
     claims 1. Held to the share instead: 108 px and 10110 px, with 1651 colour
     edges inside the body where the old shot held 684, and the person's numbers
     unmoved by a single pixel. `game/test/play.js` reads the same thing out of a
     frame every run, and holds the animal to the person's size rather than to a
     third of it. The rule is exported because it had been copied eight times over:
     six in the tests, one restated inside a test comment, one in docs/07 -- and a
     copy of a rule is how a rule drifts while every copy of it still passes. One
     of those copies, `1.5 + 2.25 * p.bodyScale()[1]`, was NaN, because
     bodyScale() is one number and not a size, and that rig had been filming with
     a lens that had no distance in it at all. */
  const FRAME_SHARE = 2 * Math.atan(0.9 / 5.55) / (84 * Math.PI / 180);
  N.CAM = {
    share: FRAME_SHARE,
    fovBump: 8,
    shotFor: (h, fov) => ({ fov, d: h / (2 * Math.tan(FRAME_SHARE * fov * Math.PI / 360)) })
  };

  /* A save is data the browser hands back forever, not data the game is holding
     in memory: it can be the shape some other build wrote, a value a browser put
     down wrong, or something a person typed into the console. Everything in it
     lands in a slot the game indexes into, and none of the ways that goes wrong
     are polite: a position that is a string never lands and the body is nowhere
     at all, a clock that is a string stops the day, a queue holding a null throws
     inside update() every frame and freezes the valley with nothing on screen to
     say so, and a body wearing a fruit the valley no longer has throws on the
     getter every frame reads. So the save is read through four questions -- is it
     an object, is it a number, is it a list, is this a row of four numbers -- and
     what cannot be answered is left at its default instead of being carried in.
     These guard shapes, not values: a number a player typed for themselves is
     their own business, and the game has no reason to police it. */
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v, d) => Number.isFinite(v) ? v : d;
  const list = v => Array.isArray(v) ? v : [];
  const rows = v => list(v).filter(plain);
  const cell = v => Array.isArray(v) && v.length === 4 && v.every(n => Number.isFinite(n));

  /* A fruit / plant / pit has no name of its own in the interface: it is read
     off the record in data/fruits.js, which carries a cn/en pair. */
  function itemName(id) { return N.disp(FRU[id] || PLANT[id] || { cn: id, en: id }); }
  /* A store has no name either -- the interface calls it by kind, so switching
     language cannot freeze a translated string inside a save file. */
  function storeName(s) { return N.t('store.' + (s.kind === 'tree' ? 'tree' : 'cellar')); }
  /* How much of a stroke a body built for water is doing this frame: the speed
     it is actually making through the water over the speed its own record swims
     at, and nothing at all when the body has no water to push -- out of it, or
     standing on the bottom of it. A stroke is the thing that pushes water behind
     a body, so it is sized by the water the body is actually pushing: a body that
     is going nowhere does not kick at the lake, and a body standing on the
     lakebed has work for its legs that has nothing to do with swimming.
     The gate used to be the water's hold (`held`), and for every body the valley
     had that was the same question, answered twice: what the water holds up is in
     it and off its bottom. It stopped being the same question the day the valley
     held an animal that breathes air and swims under its own power. The sea does
     not hold a turtle up -- the water's hold is a property of the column and the
     breathing is a property of the body, and a body that breathes air is not held
     up by a column it cannot breathe -- and its wings are the only thing keeping
     it off the bottom. A stroke gated on the hold would send a turtle the length
     of the sea with its wings still. So the gate is the body's own answer to the
     one question a stroke asks: `stroking`, in the water and off its bottom. For
     the body you wear it is eased, which is what keeps a stroke coming and going
     over frames rather than in one; both drawn bodies ask the same question, and
     it used to be answered twice and differently, with a floor under the
     creature's answer that kept a hovering frog stroking at a lake it was not
     moving through.

     And the gate is a SHARE, not a switch. It used to be read as one --
     `stroking ? full : nothing` -- while both bodies eased it, and an ease that
     is read as a switch does no easing at all: every value from 1 down to the
     last representable one handed the pose the whole stroke, and the stroke then
     fell off a cliff on the frame the signal reached zero. Measured on the body
     you wear, out of deep water and walking: sixty seconds later the draw was
     still being handed a **0.96** stroke on dry land, because the ease had
     settled at 1.9e-165 and 1.9e-165 is truthy. That is a frog paddling down a
     path with its legs never stopping, and it is the same complaint the old floor
     above was removed for, arriving by the other door. Scaled by the share, the
     stroke winds down over the frames the ease takes -- which is what "a body
     coasting to a stop strokes less and less as it coasts" has always meant. */
  function strokeOf(stroking, spd, swimSpeed) {
    return (stroking && swimSpeed) ? Math.min(1, spd / swimSpeed) * stroking : 0;
  }
  /* The water a drawn body stands in, for the shader. The static world carries
     its depth under the surface in with it -- the mesher measures it once when
     the mesh is built -- but a body's vertices are rebuilt every frame, so the
     draw has to be handed the surface of the column the body is in instead. It
     comes from the body, not from the lens: a frog hovering three metres down
     is three metres down whether or not the one looking at it has its head in
     the water. A body with no water in its column hands over nothing, and the
     shader's answer for "nothing" is the same one air gives.
     The coefficient comes out of the same column as the surface does, because
     they are one fact: how far the light has come down, and through what. The
     valley holds two of that "what" -- the sea eats the green of daylight at
     under a third of the rate the island's lake does -- and a body wading one
     is not lit like a body swimming the other. */
  function bodyWater(c, W) {
    if (c.wSurf < 0) return {};
    const row = W.liquidRowUnder(c.x, c.wSurf, c.z);
    return { waterY: c.wSurf, waterK: row ? row.fogK : [0, 0, 0] };
  }

  class Game {
    constructor(canvas) {
      this.canvas = canvas;
      this.R = new N.Renderer(canvas);
      this.world = new N.World(N.WORLD.w, N.WORLD.h, N.WORLD.d);
      this.player = new N.Player(this.world);
      this.creatures = [];
      this.particles = null;
      this.time = DAY_LEN * (7 / 24);      // start at 07:00
      this.day = 1;
      this.log = [];
      this.inv = [];                       // backpack
      this.stashes = [];                   // storage (the first entry is the main fruit cellar)
      this.growQueue = [];                 // planting growth
      this.regrow = [];                    // fruit regrowth
      this.diffs = [];                     // block edits (for saving)
      this.seen = {};                      // codex
      this.dexFruit = {};
      this.deeds = [];                   // what the valley has seen you do (docs/06 s2)
      this.mode = 'play';                  // play | cellar | journal | help | dead
      this.openStash = null;
      this.hover = null;                   // the block the crosshair is aimed at, when the hand can do something to it (docs/04 s6)
      this.aim = null;                     // the same answer in full: a store, an animal, or a block to pick
      this.prompt = '';
      this.thirdPerson = false;
      // the shot: the distance and the field of view are state, eased every frame
      this.cam = { d: 0, fov: 76 };      // yaw and pitch are the player's, never a copy
      this.camReady = false;
      this.dt = 0.016;
      this.creatureMeshes = {};
      this.env = null;
      this.night = 0;
      this.stats = { harvested: 0, eaten: 0, reverted: 0, deaths: 0 };
      this.progress = 0;
      this.ready = false;
      this.drops = [];
      this.sel = 0; this.invSel = 0; this.stashSel = 0;
      this.upg = { pouch1: false, pouch2: false, divider: false };
      this.input = {};
      this.seed = N.WORLD.seed;         // the seed this world opens with, stated once in data/world.js
    }

    /* ------------------------- init ------------------------- */
    init(seed) {
      this.seed = seed || N.WORLD.seed;
      const t0 = performance.now();
      N.generate(this.world, this.seed);
      this.particles = new N.Particles(this.R.gl, 900);
      // storage. A store has no name of its own: the interface calls it by kind,
      // so switching language mid-save cannot freeze a translated string in it.
      // The town cellar belongs to the valley rather than to the save file, so it
      // is rebuilt from the map data and every lookup that means "the town" uses
      // cellar() instead of an index.
      this.stashes.push(this.makeCellar());
      // spawn
      const sp = N.spawn;
      this.player.x = sp.x; this.player.y = sp.y; this.player.z = sp.z;
      /* Which way the game opens is the world's business, not the camera's: the
         spawn search only accepts a column whose opening frame has sky in it, and
         it records the direction that frame looks. The old code turned the lens to
         +Z whatever was standing there, and in Lanternrow that was the main
         cellar's north wall. */
      this.player.yaw = sp.yaw === undefined ? Math.PI : sp.yaw;
      this.player.pitch = -0.1;
      // creatures
      this.spawnCreatures();
      // identity: the protagonist has no fixed name. id is stable, the epithet is
      // earned by deeds, the name is the player's own (docs/03 section 6).
      this.id = IDEN.idPrefix + Math.random().toString(36).slice(2, 2 + IDEN.idBytes);
      this.name = IDEN.nameDefault;
      // deeds: what the valley has seen you do. There is no quest list in the
      // game -- no checklist, no hint, no "done" line in the log -- only two
      // consequences: the storage the valley hands you (checkDeeds) and the
      // name it starts to use for you (epithet, docs/06 s2). A deed carries
      // no text the player reads, so nothing of it is ever stored or
      // translated.
      this.deeds = [
        { id: 'cellar',     cn: '存果',     en: 'Storing fruit', done: false },
        { id: 'lake',       cn: '泅镜湖',   en: 'Swimming Mirrorlake', done: false },
        { id: 'greenhouse', cn: '到温室',   en: 'Reaching the greenhouse', done: false }
      ];
      // which epithet the valley has already been heard using. This is read off
      // the deed list, so it has to be taken after the deeds exist.
      this.epithetSeen = this.epithet();
      this.meshTotal = this.world.cx * this.world.cz;
      this.meshDone = 0;
      this.logMsg(N.t('log.welcome'), 'good');
      return this;
    }

    /* progressive meshing (called while loading) */
    buildSomeChunks(budgetMs) {
      const t0 = performance.now();
      while (this.meshDone < this.meshTotal) {
        this.world.buildChunk(this.R.gl, this.meshDone++);
        if (performance.now() - t0 > budgetMs) break;
      }
      this.progress = this.meshDone / this.meshTotal;
      if (this.meshDone >= this.meshTotal) this.ready = true;
      return this.ready;
    }

    spawnCreatures() {
      /* Two numbers, two facts (OPEN-ISSUES 18). `herd` on a species record is
         about the animal: how gregarious it is, how many of its own it keeps
         together, which is why a stray walks back towards the middle of its kind
         instead of standing alone by the water. This map is about this place: how
         many of them the valley at your feet holds. A valley of five frogs holds
         five whether its animals' herds run at eight or at three, and a record
         that carried the valley's population would be saying something about the
         map inside a file that knows nothing about maps. The chapters print the
         record's herd under a column named for the field and say what this number
         is, and `docs-sync` compares that row against the record -- so the two
         cannot be read as one fact again. */
      const counts = { frog: 5, turtle: 3 };
      for (const sp of N.CREATURES) {
        const n = counts[sp.id] || 0;
        for (let i = 0; i < n; i++) {
          /* A body is born where a body of its own kind is not already standing.
             A loop that took the first clear sample answered a crowd the ground
             cannot hold with the worst of the throws: two of them were once born
             9 cm apart, and the pair spent the afternoon inside one another,
             because they started that way and the lake never gave them a reason
             to part. So of the places the species will accept, the one taken is
             the one furthest from its own kind -- the same rule the animal
             follows when it picks somewhere to swim to. What the water cannot
             hold it still cannot hold, and that is what the test reports,
             rather than a number made to pass a bound. */
          const mw = N.MODEL_W[sp.model] || [0.5, 0.5, 0, 0];
          const room = (Math.max(mw[0], mw[1]) * (sp.scale || 0.2)) * 2 + 0.4;
          let p = null, bestGap = -1;
          for (let t = 0; t < 10; t++) {
            const q = this.sampleHome(sp);
            if (!q) break;
            let gap = 1e9;
            for (const c of this.creatures) {
              if (c.sp.id !== sp.id) continue;
              const d = Math.hypot(c.x - q.x, c.z - q.z);
              if (d < gap) gap = d;
            }
            if (gap >= room) { p = q; break; }
            if (gap > bestGap) { bestGap = gap; p = q; }
          }
          if (!p) continue;
          const c = new N.Creature(sp, p.x, p.y, p.z);
          /* A body born in water has to be **born in the water**. The sample puts
             its feet on the ground of the column, and an animal of the water born
             on the bottom would spend its first updates being yanked up to the
             depth its row states -- the lamps paid it once, at 14.4 m/s against
             the 2.2 m/s they swam, and their depth reading came to depend on how
             long the page had been alive. The sampler now says which of its points
             are water, which is the honest test: an animal that lives in a lane of
             the open sea is an amphibian by the way it moves and a water animal by
             the place it is put in, and asking it which of the two it is gets the
             wrong answer. */
          if (p.water || c.isAquatic()) c.y = N.hoverLevel(sp, this.world, p.x, p.z, c.tall);
          this.creatures.push(c);
        }
      }
    }
    /* An animal is born in the place its own record states. A zone is a place,
       and `samplePos` draws a point out of one; a lane of water off the island's
       own shore is not a zone, and drawing it from one would answer with the
       forest -- `samplePos` falls back to a zone when the name it is given is
       not one. So a lane is asked of the one rule that knows where the water
       stands along a bearing, the same rule the map's coast polygon is drawn from
       and the same one the animal's own errands are aimed with a few hundred
       lines away in entities.js. What comes back is a point in the lane, and the
       `water` on it says so: an animal born in water has to be born *in* it, at
       the level it hangs at, and not on the bottom of it. */
    sampleHome(sp) {
      if (!sp.orbit || sp.orbit.at !== 'coast') return this.samplePos(sp.habitat[0]);
      const W = this.world;
      for (let t = 0; t < 60; t++) {
        const th = Math.random() * Math.PI * 2;
        const r = N.shoreWater(th) + sp.orbit.r0 +
                  Math.random() * (sp.orbit.r1 - sp.orbit.r0);
        const x = N.COAST.cx + Math.cos(th) * r, zz = N.COAST.cz + Math.sin(th) * r;
        const surf = W.liquidSurfaceAt(Math.floor(x), Math.floor(zz));
        if (surf === undefined || surf < 0) continue;          // dry ground: not this lane
        const top = N.landHeight(Math.floor(x), Math.floor(zz));
        if (surf - top < 2) continue;                          // the two cells the water's own hold asks
        return { x, y: top, z: zz, water: true };
      }
      return null;
    }
    samplePos(zoneId) {
      const z = N.ZONE_BY_ID[zoneId] || N.ZONE_BY_ID.whisperwood;
      const W = this.world;
      for (let t = 0; t < 300; t++) {
        let x, zz;
        if (z.kind === 'circle') {
          const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * z.r;
          x = z.cx + Math.cos(a) * r; zz = z.cz + Math.sin(a) * r;
        } else if (z.kind === 'rect') {
          x = z.x0 + Math.random() * (z.x1 - z.x0); zz = z.z0 + Math.random() * (z.z1 - z.z0);
        } else { // border
          const side = (Math.random() * 4) | 0;
          if (side === 0) { x = 8 + Math.random() * (W.w - 16); zz = 9; }
          else if (side === 1) { x = 8 + Math.random() * (W.w - 16); zz = W.d - 10; }
          else if (side === 2) { x = 9; zz = 8 + Math.random() * (W.d - 16); }
          else { x = W.w - 10; zz = 8 + Math.random() * (W.d - 16); }
        }
        x = Math.max(8, Math.min(W.w - 8, x)); zz = Math.max(8, Math.min(W.d - 8, zz));
        /* The ground, not the crown above it -- see terrainY. And the ground
           cell itself has to be air: an animal put down inside a trunk is an
           animal standing in a tree. */
        const gy = N.terrainY(W, Math.floor(x), Math.floor(zz), W.h - 1);
        if (W.solidAt(Math.floor(x), gy, Math.floor(zz))) continue;
        const water = W.liquidAt(Math.floor(x), gy, Math.floor(zz));
        if (z.id === 'mirrorlake') {
          let depth = 0; for (let y = gy; y < W.h && W.liquidAt(Math.floor(x), y, Math.floor(zz)); y++) depth++;
          if (depth >= 2) return { x, y: gy + 1, z: zz };
          continue;
        }
        if (water) continue;
        if (gy < 3) continue;
        return { x, y: gy, z: zz };
      }
      return null;
    }

    /* ------------------------- time / environment ------------------------- */
    get hour() { return (this.time / DAY_LEN * 24) % 24; }
    updateEnv() {
      const h = this.hour;
      const ang = (h / 24) * Math.PI * 2 - Math.PI / 2;
      const el = Math.sin(ang);                       // sun elevation
      const day = Math.max(0, Math.min(1, el * 1.6 + 0.22));
      const dusk = Math.max(0, 1 - Math.abs(el) * 4);
      this.daylight = 0.16 + day * 0.84;
      this.night = 1 - day;
      const sunDir = [Math.cos(ang) * 0.42, el, Math.sin(ang) * 0.35 - 0.3];
      const L = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
      sunDir[0] /= L; sunDir[1] /= L; sunDir[2] /= L;
      const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const nightZen = [0.035, 0.05, 0.10], dayZen = [0.30, 0.52, 0.86];
      const nightHor = [0.10, 0.12, 0.20], dayHor = [0.72, 0.82, 0.92];
      const duskHor = [0.95, 0.52, 0.30];
      let zenith = mix(nightZen, dayZen, day);
      let horizon = mix(nightHor, dayHor, day);
      horizon = mix(horizon, duskHor, dusk * 0.75);
      let fogCol = mix(horizon, zenith, 0.35);
      let fogDen = 0.0075 + this.night * 0.006;
      /* The dark of a night is not a grey. The only light a night has is the sky
         itself, so a surface lit by nothing else has to keep the sky's colour and
         stay near the sky's own brightness: multiplied by the night's 16%, a dark
         material -- conifer 0.14/0.30/0.20, dark leaf, roof tile -- lands at
         luminance 7..10 while the night sky behind it is 17..21, and a tree or a
         roof reads as a hole cut in the sky. Measured on four night frames: 4..42%
         of the frame below luminance 12, darkest surface 6.8, against a sky of
         17.3..21.3; the same four frames at 13:00 have 0% below 12.
         The term is **added**, not multiplied, because that is the shape the
         problem has: it lifts a dark surface by most of its own value and a
         bright one by hardly anything.
         The gate is asked of the sun's light on the ground -- `day` -- and not of
         how far the sun's disc has sunk. The gate this used opens at el = 0 and
         closes at el = -0.2, which on this clock is 18:00 and 18:46; but the
         sun's light on the ground is down to 22% at 18:00 and gone at 18:32, and
         the sky is at its **brightest** across those hours, because `dusk` peaks
         as the sun crosses the horizon and pushes it to 0.95/0.52/0.30. So
         through the whole of dusk the ground was lit by a fraction of the sun's
         light and by none of the sky's, and the HUD calls 18:00 night (night
         0.78 > 0.55): the game named it night while drawing the blackest ground
         it has. Measured at 18:00 on four lenses aimed at the horizon, the share
         of the frame that is geometry below luminance 24 against a sky of 61..75
         was town 38.4%, grove 30.4%, ridge 38.4%, lake 2.6%, and the darkest 1%
         of that geometry was 0.21..0.31 of the sky's mean. Asked of `1 - day`
         instead, all four hold 0% and the ratio is 0.62..0.80. The two ends of
         the clock do not move: `day` is 1 from 08:00 to 16:00, where the term was
         and stays zero, and it is 0 from 18:32 to 05:28, where the term is the
         0.42 the heart of the night has always had; what changes is the hour on
         either side of dusk and dawn. A stronger ceiling was tried and refused:
         at 0.60 the darkest 1% at midnight rises to 0.97..1.11 of the sky and the
         night flattens into a grey. */
      const gone = 1 - day;
      const skyLight = mix(zenith, horizon, 0.5);
      const ambK = gone * gone * (3 - 2 * gone) * 0.42;
      /* The sky below the horizon is not the sky. It is the far terrain the
         world is fading into at the edge of sight, so it has to be the colour
         the world fades into -- the fog -- not a grey of its own. The grey
         this had, `mix(horizon, [0.25,0.22,0.2], 0.5)`, was tuned while the
         sun was up: by day the horizon behind it is 0.72/0.82/0.92 and the
         grey lands at luminance ~132, the same order the day's lit terrain
         has, so a silhouette against it is a silhouette. By night the
         horizon is 0.10/0.12/0.20 and the same grey lands at luminance 44
         while the whole of the night world -- tuned above against the
         horizon and zenith bands, 17..31 -- lands at 10..38. Measured at
         23:29 on the lake, lens in the water at the island's west wall:
         the sky below the horizon read 44, the wall that fills the frame
         reads 25 (human) to 38 (frog, whose eye is built for the dark), the
         far shore's silhouette 17..27. Every surface at the horizon is
         darker than the sky it stands against, so the wall and the shore
         come back as black blocks cut into a pale band -- "black blocks in
         the sky", the frame the user drew: a dark band with a 1 m stepped
         edge across the middle of the frame and, on the other side of it,
         the smooth blue of the night. The gate is `night`, the sky's own
         darkness: in the sun `night` is 0 and the grey is exactly what it
         always was, and from 18:32 to 05:28 the band becomes the fog
         colour, luminance ~25, the same order the world sits at, so a
         silhouette fades into the band instead of being cut out of it.
         The fog the blend asks of is the fog **after** the lens has had its
         say -- the water the lens is sitting in has already moved it --
         because that is the fog the world at the edge
         of sight is fading into. */
      const groundDay = mix(horizon, [0.25, 0.22, 0.2], 0.5);
      const W = this.world, p = this.player;
      /* The water the **lens** is sitting in, not the water the body is standing
         in. In third person the lens trails the body, and it trails it down: a
         body standing in the lake with its head in the air has its lens 0.2 m
         under the surface as soon as the view tilts up, and it is the lens that
         draws the frame. The body keeps breath, wetness and the bubbles -- those
         are not a view. The lens read here is one frame old, because render()
         takes the frame update() handed it; that is the same lag the body's own
         head test had, since the environment is built before the player moves. */
      const lens = this._lens || { x: p.x, y: p.eyePos(), z: p.z };
      const wf = W.liquidFogAt(Math.floor(lens.x), Math.floor(lens.y), Math.floor(lens.z));
      /* What the stuff the lens is sitting in does to **light**, as opposed to
         what it does to the view: the haze above is the view, these two are the
         light, and all of them come off the block row that says what the stuff
         is made of. Air is the default -- 0.75 of a lamp's glow survives the
         haze, daylight stays white, and there is no surface overhead -- so a
         frame drawn in air is bit for bit what it was. */
      let emisKeep = 0.75, waterK = [0, 0, 0], waterY = 0, hazeK = [0, 0, 0], hazeOn = 0, inWater = 0;
      const lrow = W.liquidRowAt(Math.floor(lens.x), Math.floor(lens.z));
      if (wf) {
        if (wf.emis !== undefined) emisKeep = wf.emis;
        /* A liquid that states a per-colour law replaces the air's haze outright
           -- the law, and the colour the haze fades to: the haze over a lake is
           the lake's own colour, the same colour the water puts into the light
           climbing out of it. One colour and one law, and the law it states for
           the lens is the one applied to the light coming back up through the
           surface -- which is the whole of why the lake is the same water seen
           from either side of the skin. A liquid that states only a density
           keeps the air's shape and takes the density instead. */
        if (wf.k) { waterK = wf.k; hazeK = wf.k; hazeOn = 1; fogCol = wf.c; }
        else { fogCol = mix(fogCol, wf.c, wf.t); fogDen = wf.den; }
        inWater = 1;
        waterY = W.liquidTopAt(Math.floor(lens.x), Math.floor(lens.y), Math.floor(lens.z));
      }
      /* Night vision belongs to the eye, not to the sky. `daylight` and `night`
         stay what the sky is -- animals and the HUD read those -- and only the
         rendered brightness changes, so a frog and a human standing in the same
         dark see two different rooms. The cost the frog's fruit lists is the
         same eye seen from the other side: one built for the dark is
         overwhelmed by daylight, so in the sun the world washes out white. */
      let eyeDay = this.daylight;
      const nv = p.formDef.nightVision;              // stated by every form, including the one you start in
      if (nv > 0) {
        eyeDay = Math.min(1, eyeDay + this.night * nv * 0.6);
        const glare = day * nv;
        fogDen += glare * 0.010;
        fogCol = mix(fogCol, [0.92, 0.93, 0.96], glare * 0.55);
      }
      this.env = {
        time: this.time, day: eyeDay, night: this.night,
        fogCol, fogDen, zenith, horizon, ground: mix(groundDay, fogCol, this.night),
        ambient: [skyLight[0] * ambK, skyLight[1] * ambK, skyLight[2] * ambK],
        emisKeep, waterK, waterY, hazeK, hazeOn, inWater,
        /* The one colour a veil of this liquid paints over the view. The haze
           the lens is inside and the surface the lens looks through are the same
           stuff, so they get the same colour out of the same block row -- and
           one more thing is the same about them: both are that water seen at the
           end of a long road, so whatever the eye itself does to a far distance
           (the night-built eye washed out by the sun, above) is in both or in
           neither. It was in one and not the other: 4 m under an open sea at
           noon, wearing that eye, the water under the eye line read a median of
           81 and that water's own mirror above it 56 -- one horizon painted
           across a frame that has none. The step in game/test/play.js asks both
           halves of the same frame and holds them within 8 of each other; for an
           eye with nothing worn they were equal already, which is why no rig had
           seen it. Out of the water the lens is in a different stuff, and the
           air's answer stays the air's. */
        /* What the water at this place is made of: the rate at which it eats the
           daylight coming back out of a surface, and the angle that surface's own
           face closes the sky behind it. The haze above is keyed to the cell the
           lens stands in, because that is a fact about the lens; these are facts
           about the water, and the world has two of them -- the island's lake and
           the open sea, three times apart in how fast they eat green. Out of the
           water the two questions part company: a lens standing on the shore of
           Mirrorlake is in air, and the faces it draws are the lake's. So this is
           asked of the place, with the one rule the generator fills a column with
           (`worldgen`), and it does not need a wet lens to be answerable.
           The colour the water lays over the view keeps the eye in it: a lens
           standing inside a liquid is shown that liquid's own haze, which already
           came out of its row (the haze is keyed to the lens's cell), and a lens
           outside one is handed the raw colour of the water at this place. The
           faces themselves are asked a rate and an index per chunk, which are not
           eye-dependent and do not need a fallback (`World.buildChunk`); this
           frame-level answer is what the sky's background and the motes get.
           A frame that can see both waters at once -- they are never nearer than
           about 120 m here, and past that the air has taken almost all the
           contrast off -- gets one answer for the veil, the background and the
           motes. That is the limit of the current design and it is held open in
           OPEN-ISSUES rather than argued away. */
        veil: inWater ? fogCol : (lrow ? lrow.fogC : [0, 0, 0]),
        liqK: lrow ? lrow.fogK : [0, 0, 0],
        liqIor: lrow ? lrow.ior : 1,
        sunDir, sunCol: mix([0.4, 0.5, 0.8], [1.0, 0.95, 0.8], Math.max(0, el * 2)),
        far: 260
      };
    }

    /* ------------------------- log ------------------------- */
    logMsg(text, kind) {
      this.log.push({ text, kind: kind || '', t: 0 });
      if (this.log.length > 40) this.log.shift();
      if (this.ui) this.ui.onLog();
    }

    /* ------------------------- storage ------------------------- */
    /* The town cellar is a place in the valley, not a thing the player owns: it
       is always present, at the cellar door the map names. Field stores (the
       cellar trees) are the player's and come from the save file. */
    makeCellar() {
      const poi = N.POIS.find(p => p.id === 'cellar') || { x: 136, z: 134, y: 20 };
      return { id: 'cellar', kind: 'cellar', slots: STO.cellar.slots, decay: STO.cellar.decay,
               items: [], x: poi.x, y: poi.y + 1, z: poi.z };
    }
    cellar() { return this.stashes.find(s => s.id === 'cellar') || this.stashes[0]; }
    /* Merge a saved store list without ever losing the town cellar: an old or
       partial save may hold only the trees, and then stashes[0] would be a tree
       while every "the town" lookup still expects the cellar. */
    mergeStashes(saved) {
      const kept = rows(saved).filter(s => s.id);
      const cellar = kept.find(s => s.id === 'cellar') || this.makeCellar();
      cellar.kind = 'cellar';
      return [cellar].concat(kept.filter(s => s.id !== 'cellar'));
    }

    /* ------------------------- backpack ------------------------- */
    /* capacity = base 24 + pouches earned; the silver divider makes rare-and-above cost 1 slot less */
    cap() {
      let c = STO.backpack.slots;
      for (const u of STO.backpack.upgrades) if (this.upg[u.id]) c += u.slots;
      return c;
    }
    divider() { return !!this.upg.divider; }
    used(items) {
      let u = 0;
      for (const it of (items || this.inv)) u += this.slotOf(it);
      return u;
    }
    slotOf(it) {
      const d = it.kind === 'fruit' ? FRU[it.id] : it.kind === 'pit' ? FRU[it.id] : PLANT[it.id];
      if (!d) return 1;
      let s = it.kind === 'pit' ? Math.max(1, Math.ceil(RAR[d.rarity].slots / 2)) : RAR[d.rarity].slots;
      if (this.divider() && RAR[d.rarity].tier >= 3) s = Math.max(1, s - 1);
      return s;
    }
    canFit(items, it, extra) {
      return this.used(items) + this.slotOf(it) <= (extra || this.cap());
    }
    addItem(kind, id, fresh) {
      const d = kind === 'fruit' ? FRU[id] : kind === 'pit' ? FRU[id] : PLANT[id];
      if (!d) return false;
      /* Both lookups answer: every rarity in the table states its own freshness, so
         the 9999 was a number no record carries and a miss would have handed back
         an item that never spoils instead of failing. `test/node-smoke.js` holds
         the line that every fruit's and plant's rarity is answered by the table. */
      const it = { kind, id, fresh: fresh !== undefined ? fresh : RAR[d.rarity].fresh, maxFresh: RAR[d.rarity].fresh };
      if (!this.canFit(this.inv, it)) { this.logMsg(N.t('log.packFull', { u: this.used(), c: this.cap() }), 'bad'); return false; }
      this.inv.push(it);
      this.dexFruit[id] = true;
      return true;
    }
    /* One item, one decay step, one rule: pits and plants do not spoil, and a
       fruit that runs out goes dormant instead of going negative (the storage
       panel clamps at zero, which is how this stayed invisible). */
    decayOne(it, dt, rate) {
      if (it.kind === 'pit' || it.kind === 'plant') return false;
      it.fresh -= dt * rate;
      if (it.fresh > 0) return false;
      it.fresh = 0;              // dormant, not "infinitely expired"
      it.kind = 'pit';
      this.logMsg(N.t('log.dormant', { n: itemName(it.id) }), 'warn');
      return true;
    }
    decayItems(dt) {
      for (const it of this.inv) this.decayOne(it, dt, STO.backpack.decay);
      for (const s of this.stashes) for (const it of s.items) this.decayOne(it, dt, s.decay);
    }

    /* ------------------------- interaction ------------------------- */
    /* The crosshair is the lens. In first person the two are the same line, so
       the ray leaves the eye. In third person it has to leave the lens, or the
       highlighted box is not the box E picks: the lens sits several metres behind
       the head and points along the same direction from a different place.
       `reach` still belongs to the body, not to the lens -- the block has to be
       within reach of the body you are wearing, and in front of it. */
    rayTarget() {
      const p = this.player, REACH = 5.5;
      const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
      const dx = Math.sin(p.yaw) * cp, dy = sp, dz = -Math.cos(p.yaw) * cp;
      const ey = p.eyePos();
      const c = this.thirdPerson ? this._camFrame : null;
      if (!c) return this.world.raycast(p.x, ey, p.z, dx, dy, dz, REACH);
      const back = Math.hypot(c.x - p.x, c.y - ey, c.z - p.z);
      const t = this.world.raycast(c.x, c.y, c.z, dx, dy, dz, back + REACH);
      if (!t) return null;
      const hx = c.x + dx * t.t, hy = c.y + dy * t.t, hz = c.z + dz * t.t;
      if (Math.hypot(hx - p.x, hy - ey, hz - p.z) > REACH) return null;   // out of the body's reach
      if ((hx - p.x) * dx + (hy - ey) * dy + (hz - p.z) * dz < 0) return null;   // behind the body
      return t;
    }
    /* What the crosshair is on, in the sense of a thing worth doing something
       to. The prompt, the highlight box and the E key all read this one answer.
       `rayTarget` answers where a line from the lens stops; that is not the same
       question and only one of them is a promise. A block of stone, dirt, trunk
       or glass stops the ray constantly -- every time a body stands at a wall --
       and the hand has nothing to do to it: there is no dig, no break, no push
       in this game, and `interact()` ends without acting. Boxed anyway, the
       third-person frame is a bright rectangle drawn round the player's own
       animal, because the lens is behind the body and the box is in front of it.
       Measured at the face of a crater wall a frog body had walked up to and
       been stopped by -- its own nose 0.02 m past the face, the metre of wall it
       was boxed in running from **1.5 m** to **2.5 m** out from a lens standing
       **1.19 m** behind it -- that box is **237 px** wide in a **1920 px**
       frame, and pressing E to it did nothing at all. The order here is the order
       `interact()` has always had -- a store at hand, then an animal in front of
       the body, then the block the ray stops at -- because the marker that is
       drawn has to be the thing the key would take. */
    aimed() {
      const p = this.player;
      for (const s of this.stashes) {
        if (Math.hypot(s.x + 0.5 - p.x, s.y + 1 - p.y, s.z + 0.5 - p.z) < 3.2) return { kind: 'store', store: s };
      }
      const c = this.nearestCreature(4.5);
      if (c) return { kind: 'creature', creature: c };
      const t = this.rayTarget();
      if (!t) return null;
      const b = this.world.get(t.x, t.y, t.z);
      const bd = N.BLOCKS[b];
      if (!bd) return null;
      if (N.FRUIT_BLOCK[b] || N.PLANT_BLOCK[b]) return { kind: 'pick', at: t, block: b };
      if (bd.store) return { kind: 'store', at: t };
      return null;
    }
    nearestCreature(r) {
      let best = null, bd = r;
      const p = this.player;
      for (const c of this.creatures) {
        const d = Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    }
    /* The key and the marker are one answer: `aimed()` decides what the
       crosshair is on, and this does the one thing there is to do to it. */
    interact() {
      const a = this.aimed();
      if (!a) return;
      if (a.kind === 'store') { this.openStashUI(a.store || this.cellar()); return; }
      if (a.kind === 'creature') { this.observe(a.creature); return; }
      this.harvest(a.at.x, a.at.y, a.at.z, a.block);
    }
    harvest(x, y, z, b) {
      const fid = N.FRUIT_BLOCK[b], pid = N.PLANT_BLOCK[b];
      let ok;
      if (fid) ok = this.addItem('fruit', fid);
      else if (pid) ok = this.addItem('plant', pid);
      if (!ok) return;
      this.setBlock(x, y, z, 0);
      this.stats.harvested++;
      const d = fid ? FRU[fid] : PLANT[pid];
      this.logMsg(N.t('log.pick', { n: N.disp(d), r: N.disp(RAR[d.rarity]), s: RAR[d.rarity].slots }), 'good');
      if (fid) this.regrow.push({ x, y, z, b, t: RAR[d.rarity].regrow * DAY_LEN * (0.8 + Math.random() * 0.4) });
      if (this.deeds) this.checkDeeds();
    }
    setBlock(x, y, z, b) {
      this.world.set(x, y, z, b);
      this.diffs.push([x, y, z, b]);
    }

    /* observe a creature -> codex */
    observe(c) {
      const first = !this.seen[c.sp.id];
      this.seen[c.sp.id] = true;
      const att = c.attitudeTo(this.player.form);
      this.logMsg(N.t('log.observe', {
        n: N.disp(c.sp),
        new: first ? N.t('log.observeNew') : '',
        f: this.player.form ? N.disp(FRU[this.player.form].form) : N.t('log.humanShape'),
        a: N.t('att.' + att)
      }), first ? 'good' : '');
      if (first && this.ui) this.ui.onLog();
    }

    /* ------------------------- transformation ------------------------- */
    useSelected() {
      const p = this.player;
      const it = this.inv[this.sel || 0];
      if (!it) { this.logMsg(N.t('log.noSel'), 'warn'); return; }
      if (it.kind === 'fruit') this.eat(it.id, this.sel);
      else if (it.kind === 'plant') this.usePlant(it, this.sel);
      else if (it.kind === 'pit') this.plantPit(it, this.sel);
    }
    eat(fruitId, slotIdx) {
      const f = FRU[fruitId];
      if (!f || !f.duration) { this.logMsg(N.t('log.notEdible'), 'warn'); return; }
      const p = this.player;
      /* The body you are about to wear has to fit where you are standing. docs
         04 s4 makes the collision box a hard gate -- a person at 0.62 x 1.8 does
         not fit the 0.5 x 0.5 crevice a frog does -- and a body that cannot fit
         cannot be worn, so the fruit is not spent and the valley says why. A body that
         ends on a timer cannot be refused, so `unstick` is still the net under
         revert, death and load. */
      const was = p.form;
      p.form = fruitId;
      const noRoom = p.hits(p.x, p.y, p.z);
      p.form = was;
      if (noRoom) { this.logMsg(N.t('log.noRoomForm', { f: N.disp(f.form) }), 'warn'); return; }
      // One body at a time: a second fruit simply replaces the body you are
      // wearing. There is no organ that holds two magics, so there is nothing
      // to churn and no counter of how many you have swallowed -- the cost is
      // the body you end early and the fruit you spent (docs/00 P3).
      if (p.form) this.logMsg(N.t('log.overwrite', { a: N.disp(FRU[p.form].form), b: N.disp(f.form) }), 'warn');
      p.form = fruitId;
      p.formT = f.duration; p.formMax = f.duration;
      p.unstick();          // the new body may not fit where the old one stood
      this.inv.splice(slotIdx, 1);
      this.stats.eaten++;
      this.dexFruit[fruitId] = true;
      this.logMsg(N.t('log.eat', { n: N.disp(f), f: N.disp(f.form), c: f.cost.length ? N.t('log.eatCost', { c: N.costList(f) }) : '' }), 'good');
      this.particleBurst(p.x, p.y + 1, p.z, N.RARITY[f.rarity].color, 40);
      this.ensureModel(f.creature);
      if (this.deeds) this.checkDeeds();
    }
    revert(why) {
      const p = this.player;
      if (!p.form) return;
      p.form = null; p.formT = 0;
      p.unstick();          // ... and neither may the body you come back to
      this.stats.reverted++;
      this.logMsg(N.t('log.revert', { w: why || N.t('log.revertTime') }), '');
    }
    usePlant(it, slotIdx) {
      const pl = PLANT[it.id];
      // one plant is left in the valley and it builds: the cellar tree.
      // (The powers you used to eat -- light, jump, silence, guard -- are
      // cut, so there is no buff branch any more; unknown ids are dropped by
      // the loader, so this is the whole of using a plant.)
      if (pl && pl.effect === 'build') { this.buildCellarTree(); this.inv.splice(slotIdx, 1); return; }
    }
    plantPit(it, slotIdx) {
      const p = this.player;
      const bx = Math.floor(p.x), bz = Math.floor(p.z);
      const by = N.groundY(this.world, bx, bz, Math.floor(p.y + 3));
      if (by < 1) return;
      this.setBlock(bx, by, bz, N.BLOCK_ID.trunk);
      this.growQueue.push({ x: bx, y: by, z: bz, t: 120, fruit: it.id });
      this.inv.splice(slotIdx, 1);
      this.logMsg(N.t('log.plantPit', { n: itemName(it.id) }), 'good');
    }
    buildCellarTree() {
      const p = this.player;
      const trees = this.stashes.filter(s => s.kind === 'tree').length;
      if (trees >= STO.treestash.max) { this.logMsg(N.t('log.treeCap', { n: STO.treestash.max }), 'warn'); return; }
      const bx = Math.floor(p.x), bz = Math.floor(p.z);
      const by = N.groundY(this.world, bx, bz, Math.floor(p.y + 3));
      if (by < 1) return;
      // roots must not overlap: the same rule the docs state as a minimum distance
      for (const s of this.stashes) {
        if (s.kind !== 'tree') continue;
        if (Math.hypot(bx - s.x, bz - s.z) < STO.treestash.minDist) {
          this.logMsg(N.t('log.treeNear', { n: STO.treestash.minDist }), 'warn');
          return;
        }
      }
      for (let y = 1; y <= 4; y++) this.setBlock(bx, by + y, bz, N.BLOCK_ID.cellarTrunk);
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++)
        for (let dy = 4; dy <= 6; dy++)
          if (dx * dx + dz * dz + (dy - 5) * (dy - 5) < 7 && !(dx === 0 && dz === 0 && dy < 4)) this.setBlock(bx + dx, by + dy, bz + dz, N.BLOCK_ID.darkLeaf);
      this.setBlock(bx, by, bz, N.BLOCK_ID.cellarCore);
      const id = 'tree' + (this.stashes.length);
      this.stashes.push({ id, kind: 'tree', slots: STO.treestash.slots, decay: STO.treestash.decay, items: [], x: bx, y: by, z: bz, owner: this.id });
      p.unstick();          // the trunk grows up through the body that planted it
      this.logMsg(N.t('log.treeBuilt', { s: STO.treestash.slots }), 'good');
    }

    /* ------------------------- storage UI ------------------------- */
    openStashUI(s) {
      this.openStash = s; this.mode = 'cellar';
      this.logMsg(N.t('log.openStore', { n: storeName(s), d: s.decay }), 'good');
      if (this.ui) this.ui.showCellar(true);
    }
    // the other half of openStashUI. The panel itself is the UI's business, but
    // the shelf it was showing belongs to the game: closing the panel must not
    // leave a stash open behind it.
    closeStashUI() { this.mode = 'play'; this.openStash = null; }
    moveItem(dir) {
      const s = this.openStash; if (!s) return;
      const from = dir === 'in' ? this.inv : s.items;
      const to = dir === 'in' ? s.items : this.inv;
      const idx = dir === 'in' ? (this.invSel || 0) : (this.stashSel || 0);
      const it = from[idx]; if (!it) return;
      const capTo = dir === 'in' ? s.slots : this.cap();
      if (this.used(to) + this.slotOf(it) > capTo) { this.logMsg(N.t('log.noRoom'), 'bad'); return; }
      from.splice(idx, 1); to.push(it);
      if (this.deeds) this.checkDeeds();
    }

    /* ------------------------- damage / status ------------------------- */
    damage(a, cause) {
      const p = this.player;
      p.vital -= a;
      if (p.vital <= 0) this.die(cause);
    }
    onCreatureTouch(c, dt) {
      const p = this.player;
      /* The one place the valley puts fright into a body. The rate is a figure of
         this body and is stated on its record, not here (`fright.fill`,
         data/player.js); see that record for what the two ends of this state are
         worth and for the one call site that reaches this line. */
      p.fright = Math.min(1, p.fright + dt * N.HUMAN_FORM.fright.fill);
      this.damage(dt * 0.5, N.disp(c.sp));
      if (Math.random() < dt * 2) this.logMsg(N.t('log.chased', { n: N.disp(c.sp) }), 'bad');
    }
    die(cause) {
      const p = this.player;
      this.stats.deaths++;
      // stop the rest of this tick: whatever is still mid-update is holding a
      // form and a position that just stopped describing this body
      p.dead = true;
      this.logMsg(N.t('log.died', { z: this.zoneName(), c: cause }), 'bad');
      // fruit scatters
      const W = this.world;
      const sx = Math.floor(p.x), sy = Math.floor(p.y), sz = Math.floor(p.z);
      /* The fruit lies on the surface of the place it lands: the ground, or the
         top of the water over it, because fruit that sinks to the floor of a
         lake 18 m down is fruit nobody can dive for on one breath -- and
         "retrievable" is the whole point of scattering it rather than deleting
         it (docs/06 s6). A crown is not ground (see terrainY), and a column
         whose surface is not level with the place the body fell is a column the
         fruit cannot be picked back up from, so it lands at the body's feet.
         Before this the fruit simply stayed a metre above the height the body
         died at: measured, from a lake shore all 8 landed under water and one
         of them 29 m down; on a roof all 8 hung in the air, up to 3 m above the
         ground beside it; in a forest 1 of 8 inside a trunk. */
      const restY = (x, z) => {
        const bx = Math.floor(x), bz = Math.floor(z);
        const gy = N.terrainY(W, bx, bz, W.h - 1);
        /* Both answers are heights -- the top face of the ground, the film of the
           water -- so they are compared as what they are. `waterTop` answers the
           index of the topmost water block, which is one block under the film:
           compared against a height it loses a metre to the ground in exactly the
           shallow water where the two are closest. */
        const wSurf = W.liquidSurfaceAt(bx, bz);
        const y = wSurf >= gy ? wSurf : gy;
        return W.solidAt(bx, y, bz) ? null : y;
      };
      const home = restY(p.x, p.z);
      const feet = home === null ? sy : home;
      for (const it of this.inv) {
        const dx = sx + (Math.random() * 3 - 1.5), dz = sz + (Math.random() * 3 - 1.5);
        const y = restY(dx, dz);
        const ok = y !== null && Math.abs(y - feet) <= 2;
        this.drops.push({ x: ok ? dx : p.x, y: ok ? y : feet, z: ok ? dz : p.z, item: it, t: 600 });
      }
      this.inv = [];
      p.vital = N.HUMAN_FORM.life; p.air = p.maxAir(); p.fright = 0; p.form = null; p.formT = 0;
      const s = this.cellar();
      p.x = s.x + 2; p.y = s.y + 1; p.z = s.z + 2; p.vx = p.vy = p.vz = 0;
      this.mode = 'dead';
      if (this.ui) this.ui.showDead(true);
    }

    /* ------------------------- deeds -------------------------
       Three things the valley has seen you do, and only three. Sealing a deed
       is silent: the log line is the handover itself (the upgrade), which the
       valley says in its own voice -- a thank-you, or a finding, not a
       completion announcement (docs/06 s1). */
    checkDeeds() {
      const p = this.player;
      const d = (id) => this.deeds.find(x => x.id === id);
      const seal = (dd) => { if (dd && !dd.done) dd.done = true; };
      /* One pass over the backpack and every shelf. This used to filter the
         same arrays eight times over, once per deed, and it ran every frame. */
      const have = {};
      for (const it of this.inv) if (it.kind === 'fruit') have[it.id] = (have[it.id] || 0) + 1;
      for (const s of this.stashes) for (const it of s.items) have[it.id] = (have[it.id] || 0) + 1;
      const n = id => have[id] || 0;
      // backpack upgrades: cap() changes the moment one is granted, and it is announced once
      const grant = (uid) => {
        if (this.upg[uid]) return;
        const u = STO.backpack.upgrades.find(x => x.id === uid);
        if (!u) return;
        this.upg[uid] = true;
        this.logMsg(N.t('log.upgrade', { n: N.disp(u), e: u.slots ? N.t('log.upgSlots', { n: u.slots }) : N.t('log.upgRare'), d: N.descOf(u) }), 'good');
      };
      if (this.cellar().items.length > 0) { seal(d('cellar')); grant('pouch1'); }
      if (n('frogpear') >= 1) { seal(d('lake')); grant('pouch2'); }
      // the greenhouse deed: stand at the door the generator marks at the keep
      const gh = N.POIS.find(x => x.id === 'greenhouse');
      if (gh && Math.hypot(p.x - gh.x, p.z - gh.z) < 6 && p.y > gh.y - 6 && p.y < gh.y + 10) { seal(d('greenhouse')); grant('divider'); }
      this.checkEpithet();
    }
    /* The HUD asks for this every frame. The answer only changes when the player
       crosses into another place, so it is cached on a metre of grid -- and the
       locale is part of the key, because the name itself is translated. */
    zoneName() {
      const p = this.player;
      const k = (p.x | 0) + ',' + (p.y | 0) + ',' + (p.z | 0) + ',' + N.locale();
      if (k === this._zoneKey) return this._zoneName;
      const name = this.zoneNameAt(p);
      this._zoneKey = k; this._zoneName = name;
      return name;
    }
    /* where the body is standing, said as the place it is standing in */
    zoneNameAt(p) {
      /* The sea answers first, because it is the larger fact: beyond the
         island's shore there is no named place, and pretending otherwise -- the
         old fallback called everything outside a zone "the wilds" -- is a map
         lying about water. The shore is the one the generator drew. */
      if (N.beyondCoast(p.x, p.z) > 0) return N.t('log.openSea');
      let best = null, score = -1e9;
      for (const z of N.ZONES) {
        if (z.kind === 'circle') {
          const d = Math.hypot(z.cx - p.x, z.cz - p.z);
          if (d < z.r) { const s = (z.r - d) / z.r * 100 + (z.id === 'starfall' ? 40 : 0); if (s > score) { score = s; best = z; } }
        } else if (z.kind === 'rect') {
          if (p.x > z.x0 && p.x < z.x1 && p.z > z.z0 && p.z < z.z1) { const s = 60; if (s > score) { score = s; best = z; } }
        }
      }
      return best ? N.disp(best) : N.t('log.wilderness');
    }

    particleBurst(x, y, z, col, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, s = Math.random() * 3;
        this.particles.spawn(x, y + Math.random(), z, Math.cos(a) * s, Math.random() * 3, Math.sin(a) * s, 1.2 + Math.random(), col, 0.35);
      }
    }

    /* ------------------------- model cache ------------------------- */
    ensureModel(id) {
      if (!this.creatureMeshes[id]) this.creatureMeshes[id] = N.buildModelMeshes(this.R.gl, N.MODELS[id]);
      return this.creatureMeshes[id];
    }
    /* ------------------------- main loop ------------------------- */
    update(dt) {
      if (!this.ready) return;
      this.player.dead = false;      // the stop sign a death raised lasts exactly one tick
      /* A second clamp of a number the loop has already clamped: `src/main.js` hands
         `update` `Math.min(0.05, frame)`, so the physics -- the player, the herd, the
         particles, and the world clock at `this.time += dt` -- already runs on a frame
         step no larger than this one. What `this.dt` is for is the camera: `shootCamera`
         reads it and nothing else does. The clamp is doing its work and the cost of it
         is not here: below 20 fps the world lives fewer seconds than the wall does, and
         the height a hop delivers falls with the frame step -- the frog's fullest
         extension delivers **1.012 m** at this step against **1.129 m** at 1/60 s, and a
         one-metre riser is past it (OPEN-ISSUES 38). */
      this.dt = Math.min(dt, 0.05);
      this.frames = (this.frames || 0) + 1;
      this._fpsT = (this._fpsT || 0) + dt; this._fpsN = (this._fpsN || 0) + 1;
      if (this._fpsT > 1) { this.fps = this._fpsN / this._fpsT; this._fpsT = 0; this._fpsN = 0; }
      this.time += dt;
      if (this.hour < 0.01 && this.lastHour !== undefined && this.lastHour > 20) this.day++;
      this.lastHour = this.hour;
      this.updateEnv();

      const playing = this.mode === 'play';
      if (playing) this.player.update(dt, this.input || {}, this);
      else this.player.moveAmt = 0;

      // form timer
      const p = this.player;
      if (p.form) {
        let rate = 1;
        const f = FRU[p.form].form;
        // A body that breathes water is weakened out of it -- unless it is
        // amphibian, which pays with drying skin instead (docs/04 s3).
        if (f.breatheAir === false && !f.dryTimer && !this.player.headWater) rate = 2;
        if (p.fright > 0.3) rate += p.fright;                                 // fright drains the timer
        p.formT -= dt * rate;
        if (p.formT <= 0) this.revert();
      }

      // creatures. The middle of a herd is worked out once a tick for the whole
      // valley, not once per animal per neighbour.
      this.herdCentres = {};
      for (const c of this.creatures) {
        const h = this.herdCentres[c.sp.id] || (this.herdCentres[c.sp.id] = { x: 0, z: 0, n: 0 });
        h.x += c.x; h.z += c.z; h.n++;
      }
      for (const id in this.herdCentres) { const h = this.herdCentres[id]; h.x /= h.n; h.z /= h.n; }
      for (const c of this.creatures) {
        /* Every body the frame can draw is a body the world simulates. This radius
           was **160** -- a number from the first commit of the project, appearing
           nowhere else in the file, explained nowhere -- against a far plane of
           **260** (`env.far` below), so a hundred metres of the valley at the edge
           of what is drawn was drawn and not updated: an animal out there hangs
           motionless in full view and starts moving again the instant the player
           comes within 160 m of it. Three separate rigs read exactly that as a
           dead animal rather than a culled one, which is what it took to find it.

           So the two numbers are one number now, and the cost of saying so is
           measured rather than assumed: the whole valley's animals -- eleven of
           them, the frogs and the sea turtles -- cost **0.12 ms a frame** between
           them, **0.012%** of the 16.7 ms a frame is given. There was nothing to
           save.

           What the band was worth hiding is also measured, and it is why this is a
           tidiness and not a rescue: at 226 m the sea turtle this was found on is
           **1.4 px** across in a 900 px frame at the game's own 76 degree lens and
           sits under **89%** fog (0.0096 a metre, `exp(-0.0096 x 226)`), and in
           the frame it was looked for in the line of sight to it was a wall. Nobody
           was seeing a frozen turtle. They were seeing nothing, and a rig with no
           eye in it could not tell the two apart. */
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < this.env.far) c.update(dt, p, this.world, this);
      }
      // particles (fireflies / bubbles)
      this.ambient(dt);
      this.particles.update(dt, this.world);

      // fruit regrowth
      for (let i = this.regrow.length - 1; i >= 0; i--) {
        const r = this.regrow[i]; r.t -= dt;
        if (r.t <= 0) { if (!this.world.get(r.x, r.y, r.z)) this.setBlock(r.x, r.y, r.z, r.b); this.regrow.splice(i, 1); }
      }
      // planting growth
      for (let i = this.growQueue.length - 1; i >= 0; i--) {
        const g = this.growQueue[i]; g.t -= dt;
        if (g.t <= 0) {
          for (let y = 1; y <= 4; y++) this.setBlock(g.x, g.y + y, g.z, N.BLOCK_ID.trunk);
          for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 4; dy <= 6; dy++)
            if (dx * dx + dz * dz + (dy - 5) * (dy - 5) < 6) this.setBlock(g.x + dx, g.y + dy, g.z + dz, N.BLOCK_ID.leaf);
          const fb = N.FRUIT_BLOCK_REV[g.fruit];
          if (fb) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1]]) if (this.world.get(g.x + dx, g.y + 5, g.z + dz) === N.BLOCK_ID.leaf) this.setBlock(g.x + dx, g.y + 5, g.z + dz, fb);
          this.growQueue.splice(i, 1);
          this.player.unstick();   // ... and a pit that reaches your height grows past you, not through you
          this.logMsg(N.t('log.sapling'), 'good');
        }
      }
      // picking up scattered fruit
      if (this.drops) {
        for (let i = this.drops.length - 1; i >= 0; i--) {
          const d = this.drops[i]; d.t -= dt;
          if (d.t <= 0) { this.drops.splice(i, 1); continue; }
          if (Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z) < 1.6) {
            if (this.addItem(d.item.kind, d.item.id, d.item.fresh)) { this.drops.splice(i, 1); this.logMsg(N.t('log.pickUp', { n: itemName(d.item.id) }), 'good'); }
          }
        }
      }
      this.decayItems(dt);

      // geometry catches up with the world: harvesting, planting, regrowth and
      // cellar trees all edit blocks, and each edit flags its chunk
      if (this.world.anyDirty()) this.world.rebuildDirty(this.R.gl, 6);

      /* Ground that is not part of the valley's own square comes in as the body
         walks towards it and goes out again behind it. It is asked for on the
         same millisecond budget the block edits already have, and it is asked
         again on the following frames until the ring round the body is complete,
         so a ring cannot be left with a hole in it. The demand is small: a 16 m
         chunk at a swimming body's speed is one chunk every three seconds, and a
         chunk of open sea costs about 1.6 ms to fill and mesh. */
      const W2 = this.world, chx = Math.floor(p.x / W2.cs), chz = Math.floor(p.z / W2.cs);
      if (chx !== this._chx || chz !== this._chz || this._streamLeft) {
        this._chx = chx; this._chz = chz;
        this._streamLeft = W2.stream(this.R.gl, chx, chz, 6);
        W2.unload(this.R.gl, chx, chz);
      }

      /* The frame's camera is worked out here, before the picking ray, so the
         crosshair, the highlight box and E all agree on one line -- and on one
         answer, since all three now read `aimed()`. render() uses this frame
         instead of computing a second one, which would ease the distance and the
         field of view twice per frame. */
      this._camFrame = this.shootCamera(p);

      // what the crosshair is on, and the sentence that says what E would do to it
      this.prompt = '';
      const aim = this.aim = playing ? this.aimed() : null;
      this.hover = aim && aim.at ? aim.at : null;
      if (aim && aim.kind === 'pick') {
        const fid = N.FRUIT_BLOCK[aim.block], pid = N.PLANT_BLOCK[aim.block];
        this.prompt = N.t(fid ? 'log.promptPickFruit' : 'log.promptPickPlant', { n: N.disp(fid ? FRU[fid] : PLANT[pid]) });
      } else if (aim && aim.kind === 'creature') {
        this.prompt = N.t('log.promptObserve', { n: N.disp(aim.creature.sp) });
      } else if (aim && aim.at) {
        this.prompt = N.t('log.promptCellar');
      } else if (aim && aim.store) {
        this.prompt = N.t('log.promptOpen', { n: storeName(aim.store) });
      }
      /* Deeds are a fact, not a poll. Everything that can seal one (harvest,
         moving an item into a store) already calls checkDeeds() the moment it
         happens; the periodic pass is only there for the one that depends on
         where the player is standing, and four times a second notices that as
         well as every frame does. */
      this._deedT = (this._deedT || 0) - dt;
      if (this._deedT <= 0) { this._deedT = 0.25; this.checkDeeds(); }
    }

    ambient(dt) {
      const p = this.player, P = this.particles;
      if (!this.ambTimer) this.ambTimer = 0;
      this.ambTimer -= dt;
      if (this.ambTimer > 0) return;
      this.ambTimer = 0.12;
      const n = this.night;
      // fireflies (forest at night). A firefly flies in the air, and the column
      // read answers "the highest solid thing in this column" -- over a lake
      // that is the lakebed, so the old span put **25** of **71** fireflies
      // under the surface of Mirrorlake, and **33%** of the night's motes ended
      // up glowing through as much as **9.4 m** of lake: the same strange bright
      // dot the lakebed used to be. The surface of the water is the floor to
      // lift off from where there is one, and a column with no room above its
      // highest solid -- a cliff that goes on past the search height -- leaves
      // the mote unmade rather than buried (**11** of **71** were buried).
      if (n > 0.4 && Math.random() < 0.7) {
        const a = Math.random() * 6.283, r = 4 + Math.random() * 14;
        const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        const fx = Math.floor(x), fz = Math.floor(z);
        const surf = this.world.liquidSurfaceAt(fx, fz);
        const ground = N.groundY(this.world, fx, fz, Math.floor(p.y + 6));
        /* and the column has to be a place where a firefly would be. The ring
           motes are scattered over reaches eighteen metres out from the body; out
           past the island's shore that ring lies on open sea, where there is
           nothing for an insect to be, and a mote let go there is a light on the
           water for no reason. Over the island's own water the old rule stands:
           the surface is the floor a firefly lifts off, because that is where
           reeds are, and the lake at night is exactly the place they swarm.
           (The question used to be asked of the map instead: is this cell in the
           array. Near the edge of the map that ring is off the map, where `get`
           answers "air" to a question that was never asked: standing eight blocks
           in from the edge, **85** of **682** fireflies were let go at x = -0.3
           and the like, and **21,863** of **149,080** mote-samples (**14.7%**)
           were spent outside the valley, glowing at nothing. The edge of the
           array was never the edge of anything.) */
        if (surf >= 0 && N.beyondCoast(fx, fz) > 0) return;
        const gy = Math.max(ground, surf) + 0.6;
        if (this.world.place(fx, gy | 0, fz) && !this.world.solidAt(fx, gy | 0, fz))
          P.spawn(x, gy, z, (Math.random() - 0.5) * 0.6, 0.2 + Math.random() * 0.3, (Math.random() - 0.5) * 0.6, 3 + Math.random() * 3, [0.7, 1, 0.45], 0.16, 0);
      }
      // bubbles off a body that is swimming under. They are born under the
      // surface and pop at it, so the span they are scattered over is the water
      // the body stands in, not two metres straight up from its feet: measured
      // over ten seconds of a body on a four metre shelf, **55%** of the bubbles
      // the old span let go were already out in the open air at the moment they
      // were born, and a bubble born in the air is not a bubble at all
      if (p.headWater && Math.random() < 0.6) {
        const a = Math.random() * 6.283, r = 1 + Math.random() * 6;
        const hi = (p.wSurf >= 0 ? p.wSurf - 0.25 : p.y + 2);
        P.spawn(p.x + Math.cos(a) * r, p.y + Math.random() * Math.max(0.4, hi - p.y), p.z + Math.sin(a) * r,
          0, 0.8 + Math.random(), 0, 2.5, [0.5, 0.85, 1], 0.14, -0.5);
      }
    }

    /* ------------------------- camera -------------------------
       You are both the actor and the subject of the shot, so the lens never
       cuts. Pressing V pushes it out instead of switching views, changing
       form widens it gradually, and terrain pulls it in. Every value is eased
       as a rate-per-second (N.ease), so the shot feels identical at 30 or 144 fps.

       The lens points exactly where the mouse points, in both views. What
       trails behind is the body (`faceYaw`), which has mass. A trailing lens
       was the bug: it meant W ran off in a direction the screen was not pointing
       at, and the crosshair sat over a block the picking ray was not pointing at. */
    shootCamera(p) {
      const dt = this.dt || 0.016;
      const cam = this.cam, sz = p.size(), h = sz[1], w = sz[0];
      const fovWant = p.fov() + (this.thirdPerson ? N.CAM.fovBump : 0);
      const dWant = this.thirdPerson ? N.CAM.shotFor(h, fovWant).d : 0;
      if (!this.camReady) { cam.d = dWant; cam.fov = fovWant; this.camReady = true; }
      cam.d += (dWant - cam.d) * N.ease(5.5, dt);
      cam.fov += (fovWant - cam.fov) * N.ease(3.5, dt);

      // the direction from the subject to the lens (a unit vector)
      const cp = Math.cos(p.pitch);
      const ox = -Math.sin(p.yaw) * cp, oz = Math.cos(p.yaw) * cp, oy = -Math.sin(p.pitch);
      const eyeY = this.thirdPerson ? p.y + h * 0.68 : p.eyePos();
      let d = cam.d;
      /* Never let terrain stand between the subject and the lens. The lens is
         backed off to the **face** of the block in the way. Sampling points along
         the line and stepping back a fixed 0.35 m from the first sample that
         landed inside a block left the lens buried in a hillside: a sample
         inside a block says nothing about where that block's surface is.
         The pull-back then had two holes of its own. The floor: `max(0.55, t-0.2)`
         drove to 0.55 m whenever the face was nearer than 0.75 m, so a face at
         0.3 m stood the lens 0.25 m **inside** the block, where back-face
         culling (engine, CULL_FACE) throws the near face away and the wall
         simply vanishes from the frame -- orbiting the body beside a wall, a
         trunk, or the tower was the way to meet it. And the 0.2 m gap: a face
         that close behind the subject is the whole frame on any down-glance.
         So the wall stands 0.55 m behind the subject when it can, and when it
         cannot the lens hugs 0.08 m ahead of the face -- never inside it, and
         never so close that the face crosses the 0.06 m near clip (the engine's
         persp), below which it stops being drawn and the wall you are pressed
         to vanishes instead of filling the frame. */
      if (this.thirdPerson) {
        const hit = this.world.raycast(p.x, eyeY, p.z, ox, oy, oz, cam.d, true);
        if (hit) d = Math.min(cam.d, Math.max(0.08, hit.t - 0.55));
      }
      const x = p.x + ox * d, y = eyeY + oy * d, z = p.z + oz * d;
      /* pulled in this far, the lens is inside the body it is filming: the world
         is drawn, the body is not, or you look at the inside of your own skull */
      const inBody = this.thirdPerson &&
        Math.abs(x - p.x) < w * 0.5 + 0.12 && Math.abs(z - p.z) < w * 0.5 + 0.12 &&
        y > p.y - 0.12 && y < p.y + h + 0.12;
      /* the lens this frame drew, for the next frame's environment: what the
         lens is looking through is a property of the lens (see updateEnv) */
      this._lens = { x, y, z };
      return { x, y, z, yaw: p.yaw, pitch: p.pitch, fov: cam.fov, d, inBody };
    }

    /* ------------------------- render ------------------------- */
    render() {
      const R = this.R, p = this.player, env = this.env;
      // the frame update() prepared, or a fresh one when update() did not run
      // (the start screen, ?freeze): the lens must not be a frame behind
      const cam = this._camFrame || this.shootCamera(p);
      this._camFrame = null;
      R.begin(cam, env);

      const IDENT = N.M4.create();
      // world. Glass is collected here and drawn later, after the bodies: the
      // depth they wrote decides whether a body shows through a window
      const W = this.world;
      const glass = [];
      const drawChunk = (cx, cz, m) => {
        // a chunk is a box 16 x 48 x 16, and it is culled as one
        if (!R.visibleBox(cx * W.cs, 0, cz * W.cs, cx * W.cs + W.cs, W.h, cz * W.cs + W.cs)) return;
        /* The depth of water over a face of this chunk was measured out of the
           columns it stands in when the mesh was built; so is the rate at which
           that water eats the light coming down through it, and it travels with
           the mesh (`World.buildChunk`). The environment's own answer is the
           water the *lens* is standing in, which is a different question out
           here on the shore, and the wrong one for a lakebed seen from its bank. */
        const k = m.liq ? m.liq.k : [0, 0, 0];
        R.drawMesh(m[0], IDENT, { liqK: k });
        R.drawMesh(m[1], IDENT, { liqK: k, emisBoost: 0.15 });
        R.drawMesh(m[3], IDENT, { liqK: k });
        R.drawMesh(m[4], IDENT, { liqK: k, emisBoost: 0.2 });
        if (m[5]) glass.push(m[5]);
      };
      for (let cz = 0; cz < W.cz; cz++) for (let cx = 0; cx < W.cx; cx++) {
        const m = W.chunks[cz * W.cx + cx];
        if (m) drawChunk(cx, cz, m);
      }
      // and the ground that is not part of the valley's own square: held by
      // address, built as the lens walks towards it, let go when nothing is near
      for (const c of W.far.values()) if (c.mesh) drawChunk(c.cx, c.cz, c.mesh);
      /* highlight (wireframe, not a solid cube). It is drawn on `hover`, which
         is the block `aimed()` answered -- a block the hand does something to --
         and never on a block that merely stopped the ray: at a wall that is a
         metre of the valley with nothing to do to it, and in third person the
         box is drawn over the player's own body, since the lens is behind it.
         The twelve bars are built once,
         around the origin, and the block they are aimed at rides in the model
         matrix -- which is how a dropped fruit is already drawn. They used to be
         rebuilt in world coordinates every frame and thrown away again: 12 box
         calls, 432 vertices and 4,752 array pushes a frame, 0.035 ms of a 0.74 ms
         render pass, and while the crosshair was moving that also meant three GL
         buffers deleted and three made again every frame -- 360 uploads in 360
         frames. Aimed at one block the box is the same twelve bars at the same
         world positions; only the matrix carrying them there is different. */
      if (this.hover && this.mode === 'play') {
        if (!this._hl) {
          const mb = new N.MeshBuilder();
          const e = 0.05, h = e / 2, L = 1 + e, S = 1 - e;
          const c = [1, 0.92, 0.62];
          for (const a of [0, 1]) for (const b of [0, 1]) {
            mb.box(-h, a - h, b - h, L, e, e, c, true, 1);   // along X (includes the corners)
            mb.box(a - h, h, b - h, e, S, e, c, true, 1);    // along Y (inset, so edges never overlap)
            mb.box(a - h, b - h, h, e, e, S, c, true, 1);    // along Z (inset)
          }
          this._hl = mb.upload(R.gl);
        }
        const t = this.hover;
        const m = N.M4.create();
        N.M4.trans(m, t.x, t.y, t.z);
        R.drawMesh(this._hl, m, { noCull: true });
      }
      // scattered fruit (dropped on death, can be recovered)
      if (this.drops.length) {
        if (!this._dropMesh) {
          const mb0 = new N.MeshBuilder();
          mb0.box(-0.25, -0.25, -0.25, 0.5, 0.5, 0.5, [1, 1, 1], false, 1);
          this._dropMesh = mb0.upload(R.gl);
        }
        for (const d of this.drops) {
          const col = N.RARITY[(FRU[d.item.id] || PLANT[d.item.id] || { rarity: 'common' }).rarity].color;
          const m = N.M4.create();
          N.M4.trans(m, d.x, d.y + 0.35 + Math.sin(this.time * 2 + d.x) * 0.08, d.z);
          /* A dropped fruit is not baked either, so it is asked the same
             question as a body: the surface of the column it is lying in, and
             what the water of that column is made of. A fruit that fell into the
             lake is lit through the lake. */
          const dc = W.liquidColumnAt(Math.floor(d.x), Math.floor(d.z));
          const dSurf = dc ? dc.surf : 0, dK = dc ? dc.row.fogK : [0, 0, 0];
          R.drawMesh(this._dropMesh, m, { tint: col, tintA: 1, emisBoost: 0.5, day: Math.max(0.6, this.daylight),
            waterY: dSurf, waterK: dK });
        }
      }
      // creatures
      for (const c of this.creatures) {
        const d = Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z);
        if (d > 90) continue;
        if (!R.visible(c.x, c.y + 1, c.z, 4)) continue;
        const parts = this.ensureModel(c.sp.model);
        const sc = c.sp.scale;
        const base = N.M4.create();
        N.M4.trans(base, c.x, c.y, c.z);
        const ry = N.M4.create(); N.M4.faceY(ry, c.yaw);
        N.M4.mul(base, base, ry);
        if (Math.abs(c.bank || 0) > 0.002) {    // the same lean the player's body gets
          const rz = N.M4.create(); N.M4.rotZ(rz, c.bank);
          N.M4.mul(base, base, rz);
        }
        if (Math.abs(c.tilt || 0) > 0.002) {    // and the same nose along the path
          const rx = N.M4.create(); N.M4.rotX(rx, c.tilt);
          N.M4.mul(base, base, rx);
        }
        // a body that just landed is briefly shorter and wider: the cheapest
        // thing in the world that makes a hop look like a hop
        const sq = c.squash || 0;
        const sm = N.M4.create(); N.M4.scale(sm, sc * (1 + sq * 0.5), sc * (1 - sq), sc * (1 + sq * 0.5));
        N.M4.mul(base, base, sm);
        const st = {
          t: this.time + c.phase,
          // the stride this body is in, and how hard it is asking for one: both
          // are measured by the body's own update, off the ground it covered
          gait: c.gait, move: N.walkMove(c.speed, c.sp.speed),
          air: c.airAmt || 0, crouch: c.crouch || 0, phase: c.phase,
          /* how far above the ground it would stand on this body is, in its own
             body heights. A limb the body stands on has to be where its feet
             will land, so its off-ground pose waits for the ground to get out
             of the way -- see partAngles in models.js, and the `stands` flag. */
          off: Math.max(0, Math.min(1,
            (c.y - N.groundY(W, Math.floor(c.x), Math.floor(c.z), Math.floor(c.y))) / (N.MODEL_H[c.sp.model] * sc))),
          // only a body the data gives a swim speed to is stroked by the water
          swim: strokeOf(c.stroking, c.speed, c.sp.swimSpeed),
          held: c.held || 0,
          // signed rad/s of heading: the outside leg of a turn does the work
          turn: c.bend || 0
        };
        const wopt = bodyWater(c, W);
        for (const e of parts) {
          const m = N.partMatrix(N.M4.create(), base, e, st, parts);
          R.drawMesh(e.mesh, m, wopt);
        }
      }
      /* The body being filmed rides in the same place as every other body: with
         the creatures, before the glass and the water. Drawn after the water it
         sat on top of the lake's own blend, so a body standing in the lake with
         the lens above the surface kept a dry colour from its feet to its head:
         at (51.5,105.5) with the lens 5.6 m out over the water, the 371 pixels
         of the body below the surface line changed by 0 between a frame with the
         water meshes and a frame without them, while the lakebed behind them
         moved by 148 on average. The water writes no depth, so it cannot hide
         the body -- it only tints what is already behind it. */
      if (this.thirdPerson && !cam.inBody) {
        const parts = this.ensureModel(p.modelId);
        const sc = p.bodyScale();
        const base = N.M4.create();
        N.M4.trans(base, p.x, p.y, p.z);
        const ry = N.M4.create(); N.M4.faceY(ry, p.faceYaw);
        N.M4.mul(base, base, ry);
        if (Math.abs(p.bank) > 0.002) {          // lean into the turn, like a filmed one
          const rz = N.M4.create(); N.M4.rotZ(rz, p.bank);
          N.M4.mul(base, base, rz);
        }
        if (Math.abs(p.tilt || 0) > 0.002) {     // and nose along the path it is taking
          const rx = N.M4.create(); N.M4.rotX(rx, p.tilt);
          N.M4.mul(base, base, rx);
        }
        const sq = p.squash || 0;
        // rising fast stretches the body the way landing flattens it
        const stretch = p.grounded ? 0 : Math.min(0.1, Math.abs(p.vy) / 220);
        const sm = N.M4.create();
        N.M4.scale(sm, sc * (1 + sq * 0.5 - stretch * 0.3), sc * (1 - sq + stretch), sc * (1 + sq * 0.5 - stretch * 0.3));
        N.M4.mul(base, base, sm);
        const st = {
          t: this.time,
          gait: p.gait, move: p.walkMove(),
          air: p.airAmt || 0, crouch: p.crouch || 0, phase: 0,
          // the same clearance the creatures' bodies get: see above
          off: Math.max(0, Math.min(1,
            (p.y - N.groundY(W, Math.floor(p.x), Math.floor(p.z), Math.floor(p.y))) / (N.MODEL_H[p.modelId] * sc))),
          /* One question, asked the same way for both drawn bodies: does this
             body's record give it a speed through water, and how much of it is it
             pushing? The answer used to be two questions -- the creatures asked
             their own row, the player asked its form for a `swim` multiplier --
             and the two disagreed about what a body was capable of. The pose
             still belongs to the model: a human in the lake does not kick because
             the human's legs carry no stroke (no `swimKick`, no `swimPose` --
             see models.js), not because a form record said so, and the frog's
             legs do. And this is the one body in the valley whose hold is eased,
             so a stroke comes in over a few frames and goes out the same way
             instead of in one. */
          swim: strokeOf(p.stroking, Math.hypot(p.vx, p.vz), p.moveDef.swimSpeed),
          held: p.held || 0,
          // signed rad/s of heading: the outside leg of a turn does the work
          turn: p.bend || 0
        };
        // The body's own water.
        const bw = bodyWater(p, W);
        for (const e of parts)
          R.drawMesh(e.mesh, N.partMatrix(N.M4.create(), base, e, st, parts),
            { waterY: bw.waterY, waterK: bw.waterK });
      }
      // glass, drawn over the world and the bodies it is in front of. It writes
      // no depth (blend does that), so what shows through it is decided by the
      // depth the opaque pass and the bodies already left behind
      for (const gm of glass) R.drawMesh(gm, IDENT, { blend: true });
      // water. The mesh is the surface: one quad per face where water meets
      // air, and the mesher bakes into each one how much water stands under
      // that face. Nothing about the veil is a constant here -- the block row
      // says what the stuff is made of and the shader works out what that does
      // to the light on its way through it.
      /* What the water does to the light of a lakebed is not drawn here at all:
         it is asked of the lakebed, in the vertex shader, and of the water the
         lens is sitting in, in the haze. What this face carries is what only the
         face knows -- how much of the view the surface throws back, and the
         water between the lens and whatever lies behind it, which is the case
         of looking up at the sky out of a lake. It goes on in two passes because
         that survival is per colour and a blend scales the frame by one number:
         the first scales, the second adds. Together they are why a lake is a
         mirror from the bank and a window from a boat. */
      /* The surface is one quad per block face, so seen from underneath it is a
         back face, and the culler threw it away: a lens under the water line
         looked straight through the lake at the sky. Standing in the lake in
         third person with the lens 0.2 m under the surface, every one of 64,000
         sampled rays hit water first and 38,958 of them rendered as open sky.
         A lake is a closed volume and the mesher only ever emits a face where
         water meets air, so no pixel can ever see both sides of one quad --
         un-culling it costs nothing in blending and adds no geometry. */
      const drawWater = (cx, cz, m, lq) => {
        if (!R.visibleBox(cx * W.cs, 0, cz * W.cs, cx * W.cs + W.cs, W.h, cz * W.cs + W.cs)) return;
        /* This face is one water's skin and not the other's: the rate at which
           the light it lets through has been eaten on the way up, and the fan of
           sky its own index closes, are facts about the water this chunk holds,
           and they travel with the mesh (`World.buildChunk`) -- and so does the
           depth of the floor under this chunk's own water, which is the only
           thing a lens inside the liquid can have on the far side of a ray the
           surface turns back. What the face adds
           of its own does not travel: that colour carries what the eye standing
           here has been through, and only the environment knows that, so it
           stays one answer per frame -- the same limit the sky's background and
           the motes share, held open in OPEN-ISSUES. */
        const k = lq ? lq.k : [0, 0, 0], ior = lq ? lq.ior : 1, bed = lq ? (lq.bed || 0) : 0;
        /* The wave is a fact about the surface, and the surface now answers for
           it: the vertex shader writes the slope of the same two sines at the
           vertex it displaces, and the pane is asked that normal -- how hard the
           ray meets it, which way the light goes back, and where the fan the
           water's index closes ends. What the wave is still not given is a lens
           standing inside the liquid, and the reason is not the shading. A lens
           over the water meets its surface once along any ray. A lens under it
           can meet the same interface twice and a third time: a ray along the
           eye line of a lens 7 m under the sea climbs 3 cm per metre, and the
           wave moves the surface 8 cm up and down about every 9 m of it, so that
           ray crosses it several times within a few metres. The near crossing is
           the one that hides the others, and this frame has no way to know that:
           the pane writes no depth, its two passes multiply and then add, and
           every crossing it is handed lays the water's colour over the last.
           Measured at a lens standing on the floor of the open sea, with the
           wave on that face: hundreds of pixels along its eye line over the
           colour of the water it stands in where the level face has not one, and
           its brightest tens above that level frame's brightest -- a dotted
           line, twice the colour of the sea, at the height of its own eye.
           (game/test/play.js draws that lens with and without the wave, holds
           that count and that ceiling, and with and without the edge.) So a lens
           inside the liquid is shown the interface this frame can compose: a
           flat one, and a flat one whose shading agrees with it. Flat, and
           turned: the same index that closes
           that 48.6 degree fan is Snell's law, and the pane reads it the other
           way as well -- every ray of a lens inside the liquid that gets out is
           bent on the way, so the whole sky above the water stands inside that
           fan for such a lens, and the horizon of the world along its rim.
           Where a bend is found the first pass multiplies the frame by nothing,
           because a turned ray did not come from the pixel it lands in, and the
           second pass, told that the lens stands inside the liquid, lays the
           turned sky down itself. A body standing out there in that sky is
           therefore not in the window: the scene is drawn once, from the
           straight lens, and there is no second lens to ask. */
        const wv = !env.inWater;
        /* Which job the second pass has depends on which side of the surface the
           lens stands: above it the face gives back a reflection of the sky and
           nothing else; inside the liquid it gives back that reflection and the
           window the bend opens. The pass is told rather than left to work it
           out per pixel -- not because telling it saves anything, since it does
           not: measured, a pass told one way and a pass left to test the same
           thing per pixel cost the same, because the instructions run whichever
           way the test goes. It is told because which side of the surface the
           lens is on is a fact the whole frame shares, and this function has
           had it since before a single pixel was drawn. */
        R.drawMesh(m, IDENT, { pane: 1, wave: wv, noCull: true, liqK: k, ior: ior, bed: bed });
        R.drawMesh(m, IDENT, { pane: env.inWater ? 3 : 2, wave: wv, noCull: true, liqK: k, ior: ior, bed: bed });
      };
      for (let cz = 0; cz < W.cz; cz++) for (let cx = 0; cx < W.cx; cx++) {
        const m = W.chunks[cz * W.cx + cx];
        if (m && m[2]) drawWater(cx, cz, m[2], m.liq);
      }
      for (const c of W.far.values()) if (c.mesh && c.mesh[2]) drawWater(c.cx, c.cz, c.mesh[2], c.mesh.liq);
      // particles: the world goes along, because what eats a mote's light is
      // the water it sits in, and only the world knows where the water is
      this.particles.draw(R, this.world);
    }

    /* ------------------------- identity (docs/03 section 6) ------------------------- */
    // the valley's name for you: the last sealed deed wins.
    // The HUD reads this every frame and the answer only moves when a deed
    // does, so it is cached on the deed flags themselves -- a test that flips
    // a `done` by hand still gets a fresh answer, because the flags changed.
    epithet() {
      const flags = this.deeds.map(q => q.done ? 1 : 0).join('');
      if (flags === this._epFlags) return this._ep;
      this._epFlags = flags;
      const met = id => id === 'all' ? this.deeds.every(q => q.done)
                                     : !!(this.deeds.find(q => q.id === id) || {}).done;
      let cur = IDEN.epithetDefault;
      for (const e of IDEN.epithets) if (met(e.deed)) cur = e;
      this._ep = cur;
      return cur;
    }
    // the player's own name: mutable, not unique, never used by fiction text
    setName(s) {
      const raw = String(s == null ? '' : s).trim();
      this.name = raw.slice(0, IDEN.nameMax);
      if (raw.length > IDEN.nameMax) this.logMsg(N.t('log.nameTooLong', { n: IDEN.nameMax }), 'warn');
      this.logMsg(this.name
        ? N.t('log.named', { n: this.name })
        : N.t('log.unnamed', { e: N.disp(this.epithet()) }), 'good');
      return this.name;
    }
    // announce a change of epithet once, when the valley starts using it.
    // The comparison is on the record itself, not on its text: switching
    // language mid-session must not read as the valley having renamed you.
    checkEpithet() {
      const e = this.epithet();
      if (e !== this.epithetSeen) { this.epithetSeen = e; this.logMsg(N.t('log.epithet', { e: N.disp(e) }), 'good'); }
    }

    /* ------------------------- save ------------------------- */
    hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }
    clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* nothing to clear */ } }
    /* What the start screen quotes back, without loading anything. A save that is
       not an object is not offered back at all: the screen would otherwise promise
       "walk back to where you left off" over a valley it cannot give. */
    saveInfo() {
      try {
        const s = JSON.parse(localStorage.getItem(SAVE_KEY));
        if (!plain(s)) return null;
        return {
          day: num(s.day, 1),
          hour: Math.floor((num(s.time, 0) / DAY_LEN * 24) % 24),
          items: list(s.inv).length,
          trees: rows(s.stashes).filter(x => x.kind === 'tree').length
        };
      } catch (e) { return null; }
    }

    /* Everything that would otherwise be lost on a reload is written here: the
       block diff rather than the voxels, the queues (regrowth, planting, fruit
       scattered on death), the stores, the identity and the clock.
       Nothing translated is stored -- a store is named by its kind, and a
       deed is a flag, not a sentence: there is no text to store. */
    save() {
      try {
        const p = this.player;
        const s = {
          id: this.id, name: this.name,
          time: this.time, day: this.day, seed: this.seed,
          /* a body's own clocks are part of the valley it was left in: how much
             of it is left to stand on, how much of itself it has left to hold,
             how long that skin has been out of water, and which body is being
             worn and for how much longer. A day of diving is bought with the
             seconds spent breathing, so a save that forgot the reserve would
             hand back a day nobody paid for (`test/save.js`, and 03 s3). */
          p: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, vital: p.vital, air: p.air,
               form: p.form, formT: p.formT, formMax: p.formMax, dry: p.dry },
          inv: this.inv,
          stashes: this.stashes.map(s2 => ({ id: s2.id, slots: s2.slots, decay: s2.decay, items: s2.items, x: s2.x, y: s2.y, z: s2.z, kind: s2.kind, owner: s2.owner })),
          diffs: this.diffs, seen: this.seen, dex: this.dexFruit,
          regrow: this.regrow, growQueue: this.growQueue, drops: this.drops,
          deeds: this.deeds.map(q => [q.id, q.done]), stats: this.stats, upg: this.upg
        };
        localStorage.setItem(SAVE_KEY, JSON.stringify(s));
        this.logMsg(N.t('log.saved'), 'good');
      } catch (e) { this.logMsg(N.t('log.saveFail', { m: e.message }), 'bad'); }
    }
    load() {
      let s;
      try { s = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { s = null; }
      if (!plain(s)) return false;
      // identity: keep the saved id (the world's memory is keyed on it), never a name we invented
      this.id = typeof s.id === 'string' ? s.id : this.id;
      this.name = typeof s.name === 'string' ? s.name : '';
      this.time = num(s.time, this.time); this.day = num(s.day, this.day);
      // items the valley no longer grows wake up as nothing: a save written
      // before the plant cut may still carry a mushroom the world does not
      // have any more, and an unknown id must not reach usePlant or slotOf
      const keeps = it => it && it.id && (it.kind === 'plant' ? PLANT[it.id] : FRU[it.id]);
      this.inv = rows(s.inv).filter(keeps);
      this.stashes = this.mergeStashes(s.stashes);
      for (const st of this.stashes) st.items = (st.items || []).filter(keeps);
      this.seen = plain(s.seen) ? s.seen : {};
      this.dexFruit = plain(s.dex) ? s.dex : {};
      this.stats = plain(s.stats) ? s.stats : this.stats;
      /* A diff row is four numbers and a place in the world: anything else
         either plants a block at no cell at all (a null passes a `>= 0` test and
         lands at cell 0) or names a block the block table has no colour for, and
         the mesher then throws over the chunk it was written into. The place is
         asked of the world and not of the valley's array: fruit picked off an
         island in the sea is a real edit, and refusing it would lose it. Only the
         rows that were applied are kept, so a save cannot go on writing what the
         game refused. */
      const kept = [];
      for (const d of list(s.diffs)) {
        if (!cell(d) || !this.world.place(d[0], d[1], d[2]) || !N.BLOCKS[d[3]]) continue;
        const c = [d[0] | 0, d[1] | 0, d[2] | 0, d[3] | 0];
        this.world.set(c[0], c[1], c[2], c[3]);
        kept.push(c);
      }
      this.diffs = kept;
      this.regrow = rows(s.regrow);
      this.growQueue = rows(s.growQueue);      // a planted pit must still be growing after a reload
      this.drops = rows(s.drops);              // fruit scattered on death stays recoverable
      const p = this.player, sp = plain(s.p) ? s.p : {};
      Object.assign(p, { x: num(sp.x, p.x), y: num(sp.y, p.y), z: num(sp.z, p.z),
        yaw: num(sp.yaw, p.yaw), pitch: num(sp.pitch, p.pitch),
        vital: num(sp.vital, p.vital),
        /* the reserve of breath travels with the body, and nothing converts it
           here: a save names the body it was written in, and the number it
           carries is that body's own seconds of holding. The bound that keeps a
           body from holding more of them than its own record states is asked of
           every frame, where the clock is kept, and not of this list of fields
           (the ceiling in the breathing block of `entities.js`). A save written
           before this line carries no such number: the body wakes holding what
           the body it woke in was already holding -- on the Continue path, what
           a body the run starts in holds -- and fills toward its own record at a
           second to the second of breathing. */
        air: num(sp.air, p.air),
        // a body wearing a fruit the valley no longer has wakes up as itself: the
        // day, the pack, the cellar and the codex all come back, which is the part
        // a player would actually miss, and the getter every frame reads is safe
        form: FRU[sp.form] ? sp.form : null, formT: num(sp.formT, p.formT),
        formMax: num(sp.formMax, 0) || num(sp.formT, 0) || 1, dry: num(sp.dry, 0) });
      // the block diffs are applied above, so a cellar tree may have grown into
      // the spot the save was written at: the body it restores has to fit again
      p.unstick();
      // deeds; a save written before the cut carries the quest list they used
      // to be -- the names changed, the memory does not (q1/q4/q6 map onto the
      // three deeds)
      const OLD_DEEDS = { q1: 'cellar', q4: 'lake', q6: 'greenhouse' };
      for (const q of list(s.deeds || s.quests)) {
        if (!Array.isArray(q)) continue;
        const dd = this.deeds.find(x => x.id === (OLD_DEEDS[q[0]] || q[0]));
        if (dd) dd.done = !!q[1];
      }
      if (plain(s.upg)) Object.assign(this.upg, s.upg);
      // read off the restored deeds, so it has to come after them
      this.epithetSeen = this.epithet();
      this.lastHour = this.hour;               // a loaded clock must not read as a new day
      // the diffs above flagged their chunks; the budgeted rebuild in update()
      // re-meshes exactly those, so loading does not stall on a full remesh
      this.meshDone = this.meshTotal; this.ready = true;
      this.logMsg(N.t('log.loaded'), 'good');
      return true;
    }
  }

  N.Game = Game;
  N.DAY_LEN = DAY_LEN;
  N.SAVE_KEY = SAVE_KEY;      // the tests write a save by hand; they must use the same key

})(window.FRUTARIA = window.FRUTARIA || {});
