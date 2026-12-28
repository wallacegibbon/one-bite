/* ==========================================================================
 *  body.js -- the body library: the water's hold and the arc a hop flies, the
 *  ground a body stands on and the room it has, and the gait that carries it.
 *  These are the laws the two bodies in entities.js are driven by, kept here so
 *  the classes read as behaviour rather than as arithmetic. entities.js reaches
 *  them by destructuring N, which this file populates.
 * ========================================================================== */
(function (N) {

  /* The speed a body that does nothing about it falls at. */
  const MAX_FALL = 42;
  const GRAVITY = 23;
  /* The pull a body works against when it leans into a turn. The game's own
     gravity is 23 m/s^2 because an arcade fall has to feel like one; the tilt a
     body shows is not about whether it holds the arc (the code holds the arc),
     it is about how much of the turn the body shows, and at these speeds a real
     body shows atan(sideways / 9.8). */
  const LEAN_G = 9.8;
  /* A heading read twice a frame off a body crawling through water and bumping
     its banks jitters by a degree or two, and a lean built on that jitter would
     have the body weaving its shoulders while it swam dead straight. Below this
     many rad/s of heading there is no turn at all. */
  const BEND_DEAD = 0.12;   // rad/s

  /* The lean a body takes into its turn, and the ease it is eased toward it at.
     One rule and one set of numbers, for the player's body and for every animal's
     alike -- which is what docs/07 says they are, and what the code did not do
     for a long while: the rule was written out twice, once in each body, with the
     same numbers in both copies and no name on any of them. A reader could change
     one body's lean and not the other's, which is the defect the second copy's own
     comment describes -- a frog crossing the lake with its heading swinging through
     ninety degrees and the body dead level.

     The band is applied to the rate the lean is built from, and not only to the
     rate the pose reads. It used to be the second only: `body.bend` was zeroed
     below `BEND_DEAD` and handed to the renderer, while the lean was built from the
     raw rate. So a body brushing its banks wove its shoulders by the amount the
     band exists to hide, while swimming dead straight, and its legs stood still
     beside it -- the two signals told different stories about the same heading.
     The band is small enough that nothing real is lost to it, and how small is
     printed rather than claimed: `test/node-smoke.js` asks this law for the lean
     the band hides at the speeds a body actually turns at. */
  const BANK_MAX = 0.45;     // rad: the fullest lean a body shows into a turn
  const POSE_EASE = 4.5;     // rad/s: how fast either pose angle eases toward its want
  const BEND_SPD_MIN = 0.3;  // m/s: below this a heading rate is not a turn
  function leanInto(body, hd0, hd1, spd, carried, dt) {
    const raw = spd > BEND_SPD_MIN ? N.angleDelta(hd0, hd1) / Math.max(dt, 0.001) : 0;
    const rate = Math.abs(raw) < BEND_DEAD ? 0 : raw;
    /* Eased, at the rate the bank below it and the tilt beside it are eased at.
       `bend` was the one angle the draw reads that was not: it is the signed rate
       of heading, and a rate can flip sign in a frame. Measured on a sea turtle
       wandering a deep column of the authored square, the largest one-frame step of
       it is **1.2 rad/s** -- -0.6 to +0.6 as the body comes about -- and the rudder
       it drives came **0.40 rad** round in that one frame, on a pair of flippers
       whose whole swing is 0.30. A frog's largest step is **0.9**, the whole of its
       own row, and the turn kick it drives **0.22 rad**. So the two limbs that
       exist to answer a turn were the two that jumped when the turn started.
       The lean below is still built from the rate itself and not from the eased
       figure, so nothing about how far a body leans moves; what moves is only the
       rate the pose is handed, which is the thing that was jumping. */
    body.bend += (rate - body.bend) * N.ease(POSE_EASE, dt);
    const lean = carried
      ? Math.max(-BANK_MAX, Math.min(BANK_MAX, Math.atan(rate * spd / LEAN_G)))
      : 0;
    body.bank += (lean - body.bank) * N.ease(POSE_EASE, dt);
  }

  /* The other half of the same paragraph: the nose a body points along the course
     it is actually taking. The same machinery -- a sideways push over the pull of
     the earth, clamped, and eased at the same rate -- turned ninety degrees, and
     it was written out twice as well, in each body, with the clamp and the speed
     floor in both copies. The two bodies do NOT ask the same question to get the
     gate, and that is left visible rather than smoothed over: the player's body
     asks whether it is on foot and in the water and doing anything at all, and
     the animal's asks whether the water is holding it up. What is shared is the
     shape of the answer and the three numbers in it. */
  const TILT_MAX = 0.6;       // rad: the fullest nose-down the law shows
  const TILT_SPD_FLOOR = 0.5; // m/s: the speed the climb rate is divided by, never less
  function tiltInto(body, climbRate, spd, allowed, dt) {
    const want = allowed
      ? Math.max(-TILT_MAX, Math.min(TILT_MAX, Math.atan2(-climbRate, Math.max(spd, TILT_SPD_FLOOR))))
      : 0;
    body.tilt += (want - body.tilt) * N.ease(POSE_EASE, dt);
  }

  /* How far off the ground a body is, as the draw is allowed to know it. Eased and
     not snapped: a body resting on the ground flickers out of contact for a frame
     at a time, and a pose that hiccups with it looks like a seizure rather than
     than a breath. In at 7 a second and out at 11 -- the body leaves the ground
     slower than it comes back to it, which is what a landing reads as. What the
     body is asking about is its own: the player's body asks whether it is in
     contact or in the water, and the animal's asks whether it is above the ground
     its feet would stand on. */
  const AIR_EASE_IN = 7, AIR_EASE_OUT = 11;
  function airInto(body, want, dt) {
    body.airAmt += (want - body.airAmt) * Math.min(1, dt * (want ? AIR_EASE_IN : AIR_EASE_OUT));
  }

  /* The weight of a crouch, and the one direction it used to be allowed to move.

     `air` above is eased in and out, and the crouch is the signal beside it -- the
     other half of the same transition, since a body that is off the ground is not
     loading a jump and a body loading one is not off the ground. Both bodies
     compute the two from one condition, four lines apart, and ease one of them.
     The crouch went the other way: `wind` ramps up over a fifth of a second while
     the feet are down, and on the frame the legs push off it is put to zero in no
     frames at all.

     Measured over 900 frames of a frog crossing flat dry ground, reading the
     angles every part takes off the same function the draw calls: the largest
     single-frame step of ANY angle in that body was **1.1168 rad**, at the knee,
     on the frame `crouch` went 1.000 -> 0.000 with `air` at 0.119. That is 64
     degrees of knee in 1/60 s, it is the push-off, and it is the most conspicuous
     frame of the animal's whole land motion -- a frog spends 40% of its time on
     dry ground in the air. Both switches this was landed beside were smaller and
     both were fixed: 0.85 rad at the water gate, 0.40 rad at a rudder. The
     comment over the air pose in models.js already argues this law for the pose
     next door -- "the pose has to arrive as the ground goes away and leave before
     the ground comes back, which is also what an animal does" -- and the crouch
     was the one pose that broke it.

     So it eases down at the rate it was loaded at, and that is one number for
     both directions and both bodies: a hop is loaded over `HOP_LOAD` seconds and
     spent over the same. Up it goes as fast as the caller asks, because the
     caller's own ramp is already the ease. */
  const HOP_LOAD = 0.18;      // seconds to load a hop, and to spend one
  function hopWeight(have, want, dt) {
    return want >= have ? want : Math.max(want, have - dt / HOP_LOAD);
  }

  /* The two signals the draw reads to decide whether the water is carrying this
     body: whether it is holding it up (`held`), and whether the body has water in
     front of it to push (`stroking`). One ease, for both bodies alike -- the same
     argument `leanInto` above is unified for, and for the same reason.

     Both are facts about a place, and both change in a single frame: a body
     crosses the surface, the column under it stops carrying its weight, or its
     feet reach the bottom. A pose that switches with them snaps, and the snap is
     not small. Measured across that one frame, with the game's own signals and
     the draw's own state builder, the pose a frog is handed came **0.85 rad**
     further round at its front leg than the frame before it, and a sea turtle
     **0.53 rad** at its wing -- a front leg of a frog swinging half a radian in
     1/60 s is a flinch, and a turtle's wing snapping is a wing coming off.

     The player's body already eased these two and the animal's did not, which is
     how the two came to disagree about the same water: the player's own comment
     on that ease says a pose that snaps at the waterline shows the seam. So this
     is the seam the animals were still showing.

     It settles onto the want instead of creeping toward it forever. An
     exponential approaches its target without arriving, and these two are read
     as facts rather than as angles -- a body out of the water is not held up by
     1.9e-165 -- so a body at rest has to read exactly what the water answers. */
  const WATER_EASE = 6;      // per second
  const WATER_SETTLE = 1e-3;
  function waterSignal(have, want, dt) {
    const next = have + (want - have) * N.ease(WATER_EASE, dt);
    return Math.abs(want - next) <= WATER_SETTLE ? want : next;
  }

  /* The rate the squash a body landed with is given back. The landing's squash is
     spent, not stored: the frame the feet arrive is the frame the body is at its
     flattest, and the frames after are the legs standing back up -- so this runs
     before the arrival sets the figure, in both bodies, and running it after took
     a quarter of the figure off the one frame it belongs to. */
  const SQUASH_DECAY = 3.2;    // per second

  /* How flat a body is when its feet arrive, and one number for both bodies to use.
     `squash` is a scale applied to the whole body -- the share of its own height the
     arrival takes out of it -- so it cannot depend on WHICH body arrived, and it did:
     the body you wear divided the arrival rate by **55** and the animal's divided by
     **60**. Both were written in the same commit (`29a8d8d`, "Give the bodies joints,
     and let the physics drive the pose"), neither is explained anywhere, and neither
     has been revisited since. The player's own comment next to its 55 quotes a
     measurement -- a body worn from a frog arriving at 4.02 m/s drawing 0.073, which is
     4.02/55 -- so 55 is the arrival rate the figure was taken against and 60 is the one
     that was never checked against anything.
     Measured over 1800 frames of a frog crossing flat dry ground with the random held
     still: it lands **30** times, the squash fires on exactly **30** frames -- one per
     landing, which is what it should be -- and the widest is **0.0479** at 60 against
     **0.0522** at 55. Nine percent, on a body half a metre tall: about four millimetres
     of flatten. That is not a rescue, it is two numbers for one law, and the law is
     written here so the next body does not get a third. */
  const LAND_RATE = 55;
  function landSquash(rate) { return Math.min(0.3, Math.max(0, -rate) / LAND_RATE); }

  /* How far under the surface a body that cannot trim itself lies, measured to
     the **crown** of that body and not to its feet: the waterline of a cork. It
     is the default an animal's own record falls back on (`hoverOf` below) when
     the row states no depth of its kind, and it is what the wild animals of the
     valley are held at when they have no number to ask with.
     The reference point is the whole of the matter. This used to be measured to
     the feet, and a body half a metre tall therefore hung with its head 20 cm out
     of the water: seen from the bank it was a cork with four legs under it, and
     the eyes of the body you wear -- 0.42 m up from its own feet -- sat 12 cm
     *above* the surface, so the animal built for the lake looked at the shore and
     never once into it. Measured to the crown, the same 30 cm is what the comment
     always said it was -- how far a floating back sits under the surface -- and
     the body hangs the way a body that breathes water hangs: all of it in, eyes
     38 cm down, back 30 cm down, feet 80 cm down. The depth is the body's own
     height plus that 30 cm, so a bigger water animal hangs deeper by exactly its
     own size and nobody has to remember a new number. */
  const FLOAT_UNDER = 0.3;
  /* The level at which the surface of a column would float a body: the surface of
     the column, less the height of that body, less the 30 cm its crown hangs
     under the surface. A height, not a cell -- see `liquidSurfaceAt` in world.js.
     This is what the water does for a body that cannot trim itself: it holds such
     a body up at one level and no other, which is the whole of how a cork behaves
     and none of how a fish does. An animal built for water trims its own gas to
     the depth it has taken, so the depth it lies at is its own; `hover` on the
     animal's record is that choice, and this function turns the choice into a
     height in the column the animal is standing in. That is all it answers now.
     The body you wear is not pulled back to this level: a body the water is
     holding up keeps the depth it was moved to, and that is the sentence the
     water branch of `Player.update` states. What is left here is the animal's own
     level -- the level a wild frog hangs at, the top of the band its dive cycle
     runs between, and the shallow end of what the herd shows of itself. It is the
     top of that band and not a place the body stands at: the depth is closed at a
     rate and capped at the speed the animal swims, so the body eases up to the
     level and stops short of it -- measured, a frog whose level is 12.971 lies at
     12.894 to 12.947 at the top of its band, and never above it.
     The depth term is allowed to be negative, and a row that makes it negative is
     an animal that does not hang under the film but rides it: the sea turtle's row
     does, because it is a lung and lies at the top of the water with its head
     out. The one bound on the number is `surfCeiling` a few lines below -- the
     level an animal lies at has to stay under the highest point a body the water
     is holding can climb, or the two ends of this law change places and the animal
     is asked to sit above the reach of its own stroke. Both animal rows are asked
     whether they keep that bound in test/play.js. */
  function floatLevel(wSurf, tall, hover) { return wSurf - tall - (hover === undefined ? FLOAT_UNDER : hover); }
  /* The depth an animal's own row states, or the 30 cm a body hangs under the
     surface when its row states none. Asked as a function because a row that
     forgets the number must not hand a NaN to a body's height: the height goes
     straight into the model, and a NaN angle is not an error message, it is a
     leg that quietly stops being drawn. */
  function hoverOf(sp) { return sp.hover === undefined ? FLOAT_UNDER : sp.hover; }
  /* The top a body the water is holding up can climb to: the surface of its own
     column, less half the height of that body. The water holds a body up from
     under it, and a body that has worked its way up until only half of it is in
     the water is not being held up by water any more -- it is standing on the
     lake, on a surface that is not there. Measured off the body worn from the
     frog, with the up key held for 5 s over a column 7 m deep, the old
     ceiling -- the surface less a hair -- let the feet come to **14.98** against
     a surface of **15**, which for a body **0.5 m** tall is **96%** of it over
     the water: a frog standing on the middle of a lake. Against this ceiling the
     same body stops with its feet **25 cm** in, half of it over the film and its
     eyes **17 cm** over it, which is still the head out of the water the animal
     needs, and it stays there when the key comes off. Half the body is the
     collision box's half, asked in the same units as `bedFloor` below, so the two
     ends of the water's hold are one pair and a bigger water animal is carried up
     just as far over the film as it is kept off the floor under it.
     Whether a body is in the water at all is decided by its feet being under the
     surface (`inWater`, far above), and this leaves them half a body under it, so
     that answer cannot change its mind on the frame the body stops climbing. */
  function surfCeiling(wSurf, tall) { return wSurf - tall * 0.5; }
  /* The bottom a body the water is holding up dives to: the top of the ground
     under it, plus half the height of that body. The water holds a body up from
     under it, the ground holds one up from under that, and a body against the
     ground has feet -- the collision reports them, the draw reads them, and the
     stroke stops with them -- so a dive that runs into the bottom stops being a
     dive and becomes a body sliding along the mud with still legs. Half the body,
     asked in just the units `surfCeiling` is asked in, so the two ends of the
     water's hold are one pair: a bigger water animal is kept as far off the floor
     as it is carried over the film. And the hold is a hold only where those two
     ends are in the right order -- the ceiling above the floor -- which is the
     same thing as the water standing deeper over that ground than the body is
     tall. A pool shallower than the body has no hold to keep: there the ground is
     a ground to stand on, feet and all. The body you wear is asked that question
     of its own two ends; the herd's bodies ask the older form of it, their own
     level against the ground, because an animal does have a level of its own
     (`hover`, and the water branch of `Creature.update`). Both ask it of the same
     ground, so neither is held up in water the other stands in. */
  function bedFloor(bedTop, tall) { return bedTop + tall * 0.5; }
  /* Whether the water of a column is holding a body up, rather than being a
     bottom it stands on: the film of it has to stand at least **two whole
     blocks** over the surface that body's feet would find there. One block is a
     shore shelf -- 138 columns of Mirrorlake are that shelf -- and a body
     standing in one has feet: it wades, it walks, it pushes off with its legs.
     Two is water a body can hang in: deeper than a body has to be to be wholly
     inside it and clear of the bottom. The count is asked of the place and never
     of where the body happens to sit in it, because a rule that turns on the
     body's own depth switches the force law back and forth as the body crosses
     its own equilibrium and builds a sawtooth out of nothing -- that was the
     bug the water branch of this file was last fixing.
     Four readers ask it and they are one law: whether a water animal may be
     born and live in a column (`waterColumn`), whether the body you wear is
     held up or stands (`heldUp` in `Player.update`), whether the animal's own
     body is (`held`, and the water branch of its altitude), and whether a body
     is on its feet when it meets a bank (`legs` in the step gate). The last of
     those is what says an animal climbs out of the lake the way it moves
     everywhere else: a body whose row states a hop is never lifted up a bank on
     straight legs, in water or out of it. Both heights are heights and not cell
     indices -- see `liquidSurfaceAt` and `groundY` in world.js, and the cell
     convention restated where each reader stands. */
  function waterHoldsUp(surface, bedTop) { return surface - bedTop >= 2; }

  /* How hard this body pushes off the ground with its feet, in m/s of launch.
     A body that jumps states that as `jump`; a body that hops states it as
     `hop.up`, because for it the two are the same event -- the animal pushing
     off with the same legs, whether it was asked to or decided to. There is no
     third case: a body with neither has no legs that push (a lamp), and the
     caller does not ask it. */
  function launchOf(L) { return L.jump !== undefined ? L.jump : (L.hop ? L.hop.up : 0); }

  /* The top a launch reaches, in metres over the feet, and the same law read
     backwards. This is the height the frame-stepped flight of the body actually
     reaches -- the same integration the bodies below run, gravity taken off in
     the frame before the one the height is written in, so the top is `up x dt/2`
     under what the parabola states (6 cm at this animal's fullest launch). Every
     ask that is asked of a height is asked of THIS number, the same as every ask
     that is asked of ground is asked of `arcGround` below: a step sized from the
     parabola is a step the body is a hand's width too low to get onto, and a
     roof sized from the parabola is a roof it does not need to duck. */
  function arcApex(up, dt) {
    const k = Math.max(0, Math.floor(up / (GRAVITY * dt)));   // frames of rising
    return k * up * dt - GRAVITY * dt * dt * k * (k + 1) / 2;
  }
  function launchForApex(apex, dt) {
    if (!(apex > 0)) return 0;
    let lo = Math.sqrt(2 * GRAVITY * apex) * 0.5, hi = Math.sqrt(2 * GRAVITY * apex) * 3;
    for (let i = 0; i < 24 && hi - lo > 1e-4; i++) {
      const m = (lo + hi) / 2;
      if (arcApex(m, dt) < apex) lo = m; else hi = m;
    }
    return Math.abs(arcApex(lo, dt) - apex) <= Math.abs(arcApex(hi, dt) - apex) ? lo : hi;
  }

  /* A step is climbed with the legs a body has, and a body that hops has one
     kind of leg: it either leaves the ground or it does not. For a body that
     walks there is a middle answer -- the feet lift the body onto a low surface
     without a jump, and that is what the animal's step gate does for a body
     whose row states no arc. A hopper has no such thing, so the step in front
     of it is a question about its launch instead: how hard do the legs push to
     land on that surface?
     `hop.up` is the everyday launch, the one an animal gives a hop it has no
     reason to size; `hop.max`, where a row states one, is the fullest extension
     of the same legs, asked only when the ground the body wants to stand on is
     above the ground it is standing on. Neither number is a second kind of jump:
     the arc is the same arc, and the row of one animal says both, because the
     body worn from that animal's fruit climbs with the same legs.
     STEP_CLEAR is the room a body needs above a step top to be STANDING on it
     rather than arriving exactly level with its face, and it is asked of the
     height the flight delivers (`arcApex`), not of the parabola's. A riser above
     the fullest extension less that is not a step at all: it is a wall, and both
     bodies of an animal that hops are stopped by it in the same way. */
  const STEP_CLEAR = 0.10;
  function hopReach(hop, dt) { return hop && hop.max ? arcApex(hop.max, dt) - STEP_CLEAR : 0; }
  /* 0 for "the everyday launch, or no launch at all -- this is not a step the
     legs can take": the caller already has `hop.up` and asks for the difference. */
  function hopLaunch(hop, rise, dt) {
    if (!hop) return 0;
    if (rise <= arcApex(hop.up, dt) - STEP_CLEAR) return hop.up;
    return rise <= hopReach(hop, dt) ? launchForApex(rise + STEP_CLEAR, dt) : 0;
  }
  /* Whether a rise above the water line is ground this body's record will stand
     on. A `habitat` that names kinds of the sea's ground -- keys of ISLE_TYPES in
     src/worldgen.js, the same words the fruit records of that animal use -- says
     two things at once: the ground this animal climbs up on, and, because it
     names it, the ground it does not. The sea such an animal swims is not a place
     it may leave onto anything: ground above the water line belongs to it only
     where the pile the world raised there is of a kind the record names, and
     anywhere else the beach is a wall and the contour below takes the body round
     it the way it takes any other wall round. Descent and level walking are not
     asked, so nothing this law stops is ever trapped by it: it stops going up.
     A record that names no kind of sea ground -- every animal of the valley's
     land, whose `habitat` names places -- is not asked at all, and walks the
     valley exactly as it always did. */
  function dryGroundNamed(sp, x, z) {
    const kinds = [];
    for (const h of sp.habitat || []) if (N.ISLE_TYPES[h]) kinds.push(h);
    if (!kinds.length) return true;
    const pile = N.islandUnder(x, z);
    return !!pile && kinds.indexOf(pile.isle.type) >= 0;
  }
  /* ---------------- the arc: one reading, both bodies ----------------
     A body whose record says its legs are an arc covers ground in arcs and
     nowhere else. There are three ways a body of that shape moves, a frame is
     in exactly one of them, and which one it is is a fact about the frame and
     not a blend of two:
       - Its feet are on the ground and its legs are not extended: it stands,
         and it covers nothing. This is the half that was missing, and it is the
         half the game shows a player: a body whose position is advanced by
         something other than its own legs while those legs are folded is a body
         sliding along on frozen legs. `models.js` gives this animal's parts no
         stride at all (`anim:'walk', stride:0`), because there is no walk cycle
         for it to have -- the legs it has are the arc -- so the only honest way
         for it to cover ground is the one that costs those legs a movement.
       - The legs have thrown it. In the air there is nothing to push against,
         so the rate it left the ground with is the rate it keeps until it
         arrives, in both directions. The row states the launch as the rate
         *up* -- that is the number every height here is asked with (`arcOf`,
         `hopReach`, the roof below) -- and a body that is going somewhere
         leaves the ground at that same rate along the ground: 45 degrees, the
         flattest take-off that still reaches the height the row states. So the
         ground the arc reaches is `arcGround` -- the legs' own, and nothing to
         do with how fast the body was already going -- measured in the frames
         this body has, which is what the launch is sized with: see the flight
         below. The answer used to be `speed x air time`, which made the arc
         the air's and not the legs': a body standing still could not reach the
         step in front of it at all, and a body already moving could not stop.
       - The water is holding it up. The water carries the body at the rate its
         row swims at and no leg is involved. Which frames those are is asked of
         the column and not of the body's height -- `waterHoldsUp`, read as
         `carried` by both bodies below -- and the same answer that excuses the
         legs from the step gate excuses them from the ground: a body the water
         is not holding up is a body standing on its feet, at the shore or at
         the bottom of a one-block shelf, and it goes the way its feet go.
     What the legs are asked FOR is what the body is asking for. `period` is a
     cadence: the seconds from one push-off to the next, the air inside it,
     because up there is nothing to push against. An animal crossing ground at
     `want` metres a second and pushing off every `period` wants `want x period`
     metres from the arc, and `launchForGround` is the launch whose flight covers
     exactly that: small hops when it is pottering, big ones when it is running,
     and over a whole number of cycles it covers the rate its row states -- which
     is what lets a `speed` in a creature row be a promise the animal keeps
     rather than a rate its body is slid along at while its legs are folded.
     Between two arcs the feet are down for the rest of the cycle and nothing
     else: no part of it is subtracted twice, and no part of it is added.
     `hop.up` caps it -- the fullest launch the legs give with nothing in front
     of them. A step in front asks the launch for a height instead (`hopLaunch`,
     `hop.max`) and a roof overhead asks it for less (`roofLaunch`). A body with
     nothing it is asking for has no arc, and a body the legs cannot throw
     anywhere stands up out of the way instead of shivering along. */
  const MIN_HOP_GROUND = 0.12;   // metres: below this the legs are only holding the body up
  const ARC_PROBE = 0.15;        // metres: how the ground in front is walked back

  /* The ground a probe's step answered for, refined. The probe's step is how the
     search is made and not what the ground is: bisected between the landing that
     answered and the one a step further that refused, the answer is the ground
     that is actually there. Left coarse a body stopped a probe's width short of
     the face it was walking to -- 0.46 m off a wall its own box stands 0.25 m
     from -- and the last part of the way was missing for no reason the world
     gives. Both bodies of an animal that hops ask this of their own hedge and it
     was written out twice, with the same two numbers in both copies; the test is
     the caller's, because each body asks a different question of the ground.
     Four bisections close a probe's 0.15 m to under a hundredth, so the cap of
     six is a ceiling and not the path a search usually takes. */
  const ARC_REFINE = 6;          // bisections, the ceiling on the search
  const ARC_REFINE_TOL = 0.01;   // metres: close enough that the ground is the ground
  function arcRefine(lo, hi, answers) {
    for (let k = 0; k < ARC_REFINE && hi - lo > ARC_REFINE_TOL; k++) {
      const m = (lo + hi) / 2;
      if (answers(m)) lo = m; else hi = m;
    }
    return lo;
  }
  /* The flight a body of these legs performs. The parabola the launch states is
     `2 up / g` of air and `2 up^2 / g` of ground; a body whose height is stepped
     at `dt`, and which is taken back by the ground the frame the parabola would
     touch it, spends two of those frames on the ground instead -- the frame it
     pushes off on, where the legs give the height and the ground rate is not
     taken up until the movement at the top of the next frame, and the frame it
     lands on. So its flight is `ceil(2 up / g dt) - 2` frames and not the
     parabola's `2 up / g dt`: two to three frames of the arc's own rate, which
     at 60 frames a second is 0.13 m off the 3.13 m the everyday launch of these
     legs would have covered and 0.20 m off the 4.76 m the fullest extension
     would have. The share is the same at either end, so nothing about the animal
     changes with the frame rate; what changes is whether the row's rate is the
     one the body keeps. `flightFrames` counts that flight in the frames this
     body has and `arcGround` is the ground it covers; the launch is SIZED with
     these numbers and the ground is SPENT with these numbers, which is what makes
     the ground a body covers over a cycle of its own cadence the rate its row
     states at any frame rate rather than the rate the parabola would have given
     it at some other one. The parabola is their limit as the frame goes to
     nothing. */
  function flightFrames(up, dt) { return Math.max(0, Math.ceil(2 * up / (GRAVITY * dt)) - 2); }
  function arcGround(up, dt) { return flightFrames(up, dt) * up * dt; }
  /* The rate the legs throw a body along the ground with: their own rate when
     the body is going somewhere, and nothing when it is not. A push key with no
     direction in it is a body asking for height, and it gets the arc straight
     up. */
  function arcCarry(up, want) { return want > 0 ? up : 0; }
  /* The ground an arc covers at the rate its legs threw it along the ground with,
     over the flight that launch performs. This is the ground the push-off OWES,
     and it is paid only by ground the body actually covered: see `arcLeft` in
     both bodies below, and the brace paragraph above `hopLaunchNow`. */
  function arcSpan(up, carry, dt) { return carry * flightFrames(up, dt) * dt; }
  /* The launch whose arc covers a given stretch of ground: the inverse of
     `arcGround`. Below `MIN_HOP_GROUND` of ground the legs are only holding the
     body up, and there is no arc to count.
     The frame count is a step, so there is no closed form; `arcGround` is
     monotone in `up` all the same, so the launch is bisected for it. A jump of
     one frame at either side of the step is the closest any launch gets, and
     either side is asked for the same ground, so the answer is whichever side of
     the jump lands nearer the ground that was asked for. */
  function launchForGround(ground, dt) {
    if (!(ground >= MIN_HOP_GROUND)) return 0;
    /* at most a frame's flight of extra frames, and at least the parabola's own
       answer, are what a launch covering `ground` can be */
    let lo = Math.sqrt(GRAVITY * ground / 2) * 0.5, hi = Math.sqrt(GRAVITY * ground / 2) * 3;
    for (let i = 0; i < 24 && hi - lo > 1e-4; i++) {
      const m = (lo + hi) / 2;
      if (arcGround(m, dt) < ground) lo = m; else hi = m;
    }
    return Math.abs(arcGround(lo, dt) - ground) <= Math.abs(arcGround(hi, dt) - ground) ? lo : hi;
  }
  /* The launch the legs give for the body's own ask: `want` metres a second over
     the seconds between push-offs is the ground an arc has to cover for the
     animal's rate to be the rate its row states, and `launchForGround` is the
     launch that covers it. `hop.up` caps it -- the fullest the legs give with
     nothing in front of them -- and `cap`, when the caller has one, caps it
     further: the ground that is actually there to land on. */
  function cruiseLaunch(hop, want, period, dt, cap) {
    if (!hop || !(want > 0) || !(period > 0)) return 0;
    return launchForGround(Math.min(want * period, cap === undefined ? Infinity : cap,
      arcGround(hop.up, dt)), dt);
  }
  /* The launch that fits under a roof: the highest arc whose top stays clear of
     the lowest underside over the columns the arc is spent over. A frog in a low
     passage does not stop and does not fold itself into the beam: it takes a
     low hop. Below `MIN_HOP_GROUND` of ground there is no hop that fits and the
     body stands up out of the way until the roof goes. */
  function roofLaunch(hop, roomUp, dt) {
    if (!hop || !(roomUp > 0)) return 0;
    const up = launchForApex(Math.max(0, roomUp - 0.05), dt);
    return arcGround(up, dt) < MIN_HOP_GROUND ? 0 : up;
  }
  /* The step in front of a body: the first face of ground above its own feet
     along the way it is heading, and how far off that face is. Read from the
     feet it has, so a body in the middle of an arc reads the same ground as the
     one it pushed off. The crown of a column is `terrainY`'s question -- rock,
     wood and leaves excused -- read from the highest row the body's own legs
     could land on: a column whose rock runs above that is a wall, and the
     answer it gives is above the feet either way, which the filter below reads
     as a riser too tall for the legs and the caller answers as a wall. */
  function riseAhead(w, x, z, y, ux, uz, reach, up) {
    for (let d = 0.1; d <= reach + 1e-6; d += 0.1) {
      const t = terrainY(w, Math.floor(x + ux * d), Math.floor(z + uz * d),
        Math.floor(y + up));
      if (t > y + 0.05) return { rise: t - y, d: d };
    }
    return null;
  }
  /* The launch the legs give right now, and the ground rate they throw it along
     with -- `{up, carry}`, or null when there is no ground for an arc to land on
     (a wall, and the caller's law for a wall).
     With open ground it is the launch the body's own ask wants by its next
     push-off (`cruiseLaunch`): a pottering animal hops short and a running one
     hops long, and neither is thrown the escape leap for no reason, and the
     ground rate is the legs' own (`arcCarry`).
     With a step in front of them that they can land on it is the launch that
     reaches that height (`hopLaunch`) and the same rate along the ground the legs
     give it (`arcCarry`): one push, one arc, at the angle one push gives,
     whatever the arc is for.
     A body standing against a face it could land on top of is stopped by it, not
     defeated by it, and the difference is between the ground an arc was OWED and
     the ground it has PAID. The face takes back the ground: the resolver of the
     body you wear stops the move at the first cell that would put the box inside,
     and the ground gate of the animal refuses the place with no ground to land
     on. Neither takes back the push. While the legs are still extending against
     the ground under the body, the rate they gave is there the frame the body is
     above the top of the face, and the body crosses the edge then -- so the
     ground an arc was launched with (`arcSpan`) is spent only by ground the body
     actually covered, frame by frame, in both bodies: see `arcLeft` here and in
     `Creature.update`. Measured before that rule, at a bank of one metre with a
     body worn from a frog standing against it: the same launch given three times
     in three seconds, the face taking the rate back at 0.28 m of height each
     time, and the body coming down at the foot of its own bank three times --
     three arcs that each paid the face for ground the face never let them have.
     `cap`, when the caller has one, is the ground that is actually there to land
     on: the animal's own step gate asked that question of the body's rectangle a
     few hundred lines earlier in this same frame (see `arcFit` in
     Creature.update), and the body worn from that animal asks it of the columns
     its own heading passes over (see `arcFit` in Player.update). An arc cannot
     land on ground that is not there. A body
     with a wall along its side is heading a few degrees into it, and the ground
     it was asked for ends with its own shoulders inside the wall; asked at the
     wanted arc alone it takes no arc at all and stands pressed against the face
     for the rest of the afternoon, and asked with the cap it hedges the arc the
     way it hedges the step when it is walking, and goes along the wall. The wall
     rig of test/play.js is what keeps that honest.
     The look-ahead that finds a face is asked over the ground THIS launch covers,
     `arcGround(plain, dt)`, and not over the ground the fullest extension could
     cover: a face that far off is ground the body is standing its way to, not
     ground it is about to land on. A wall at the end of the next arc is met by
     that arc's landing and the frame after it, when the face IS inside the next
     arc's ground and the wall law answers. Nothing is lost by this: a body never
     begins an arc that collides, because the arc it begins is the one the
     look-ahead was asked over. */
  function hopLaunchNow(hop, w, x, z, y, ux, uz, want, period, dt, cap, roomUp, front) {
    if (!hop) return null;
    /* Two different asks, and one of them is not about ground at all. A body
       going somewhere asks the legs for the ground its ask wants by the next
       push-off (`cruiseLaunch`), capped by the ground there actually is to land
       on (`cap`). A body asking only for height -- the push key held with
       nowhere to go -- asks the legs for all of the extension they give with
       nothing in front of them, and gets the arc straight up. A body that was
       asked neither is not pushing off at all. */
    const asked = want > 0 ? cruiseLaunch(hop, want, period, dt, cap) : hop.up;
    /* The room over the body's own head is asked here, next to the ground, and
       not put as a lid on an arc that has already been chosen. The order is the
       law: a roof that takes height out of an arc takes the ground that arc
       covers with it, and an arc lowered onto the face of the step it was sized
     for is an arc that ends inside the rock. Measured on a frog in a passage
     with a ceiling one cell over its floor and a step closing the end -- the
     ceiling leaves 0.57 m of headroom, the step asks 1.0 m of rise -- the arc
     the lid allowed (0.52 m of rise) put the body on top of the step anyway:
     the ground under a body mid-arc that turns out to be above its feet is the
     ground it lands on, and the arc never needed to reach it. Ask the room with
     the ground and the launch the room leaves is the cap the legs work under,
     and a step that asks more than that is not a step this body can take. */
    const roofCap = roomUp === undefined ? Infinity : roofLaunch(hop, roomUp, dt);
    const plain = Math.min(asked, roofCap);
    if (!(plain > 0)) return null;
    const face = riseAhead(w, x, z, y, ux, uz, arcGround(plain, dt),
      Math.max(hop.up, hop.max || hop.up));
    if (!face) return { up: plain, carry: arcCarry(plain, want) };
    /* The height the step asks of the legs, and the rate they give with it: the
       rate is their own whatever the arc is for, and the launch never asks more
       than the fullest extension the row states. A riser beyond that extension
       is not a step: for a body on an errand it is a wall, and the caller's law
       for a wall answers it; for a body only asking for height it is nothing,
       because a body told to jump jumps. */
    const up = hopLaunch(hop, face.rise, dt);
    /* A riser beyond the fullest extension of these legs is not a step: for a
       body on an errand it is a wall. It is answered with the arc the body's own
       ask wants, which the cap above has already shortened to the ground there
       actually is -- so the body comes up to a face it cannot climb instead of
       stopping a whole arc short of it and standing there. For a body only
       asking for height the face is nothing: a body told to jump jumps. */
    if (!up) return { up: plain, carry: arcCarry(plain, want) };
    if (!(want > 0)) return { up: Math.min(up, roofCap), carry: 0 };
    // height asked for, and no ground with it
    /* The room takes the step: the arc the step asks does not fit under it, and
       the body takes the arc its ask wants, which the ground above already
       settled has a landing for. It comes up to the face and stands there --
       the same answer a wall the legs cannot size gets. */
    if (up > roofCap) {
      /* The room takes the step. The arc the ask wants has its landing on the far
         side of this face -- the ground above settled that -- but the arc the room
         leaves cannot reach that far up, and a body set down on ground above the
         top of its own arc has been lifted, not landed. So the arc is asked for
         the ground that stops short of the face instead: the same hedge the walk
         gate makes at a wall, made here with the face in hand. Short of the face
         means short of the face of the body's own box, which is what `front`
         carries: an arc that leaves the point the feet stand on a hand's width
         shy of the face while the shoulders are through it is the same body
         inside the rock, and it was found a cell higher in one frame -- the
         shape the `pops` guard of test/play.js exists for. */
      const short = launchForGround(Math.max(MIN_HOP_GROUND,
        face.d - (front || 0) - ARC_PROBE), dt);
      const upShort = Math.min(plain, short);
      return { up: upShort, carry: arcCarry(upShort, want) };
    }
    return { up, carry: arcCarry(up, want) };
  }
  /* How much sky the arc a body is about to push off into has over its head, in
     metres above the highest point of that body. Negative says the roof is
     already inside it.
     The roof is not the cell over the body's head: an arc goes forward as far
     as it goes up -- the legs' own rate carries it `up*up/g` metres of ground
     before its top -- so a launch read only over the column a body stands in
     lets it hop out of open sky into a column whose beam is over its head while
     it stands and through its body at the top of the arc. Measured on one frog
     walked at a trunk block two cells over a shelf at 24: 14 of its 480 frames
     with its head 0.16 m inside that block and its nearest wood at 0.31 m,
     having launched in the open column next door -- 26 airborne frames spent
     inside the column that block stands over, and not one push-off from it. That is
     the reading from before this law; the same rig answers 0 frames with any part of
     the body inside wood at the height of its own body -- 61 frames in the column
     the block stands over, 17 of them airborne, one push-off in it, 6.9 m of ground
     covered -- and a block that far over the head of a body whose errand arcs top
     0.161 m is a roof to neither material, of trunk or of crown. What asks this law
     today is the passage rig of `test/play.js`, a low ceiling over three cells with
     a step closing the end; docs/03 s3 has the readings both ways. So
     the roof is the lowest underside over the columns the arc is spent over: one
     column ahead for each metre the arc will have travelled by its top, and the
     cells the body's own box reaches into at push-off, because the centre can
     stand a hand's width past the edge of a low ceiling with half the body
     still under it.
     Leaves are excused by the material table and a trunk is not: a body under a
     crown hops, and a body under a beam does not (see `N.FOLIAGE` in world.js).
     The one thing the two bodies in this file cannot share is the list of cells
     a body stands across -- an animal stands in a rectangle turned by its own
     heading, and the body you wear stands in the axis-aligned box its record
     gives it -- so each of them hands that list over and the rest of the law is
     one reading. What the answer is used for is one thing too: the launch is
     lowered to the highest arc the room has (`roofLaunch`), and where the room
     has no arc worth taking the legs are not loaded for one at all -- the
     wind-up is held to the same answer, and the body stands up out of the way
     until the roof goes. */
  function arcRoofRoom(w, x, y, z, tall, fx, fz, carry, up, cols) {
    const cx = Math.floor(x), cz = Math.floor(z), over = Math.floor(y) + 1;
    const span = Math.max(0, Math.ceil((carry || 0) * up / GRAVITY));
    let roof = roofY(w, cx, cz, over, w.h, N.FOLIAGE);
    for (let k = 1; k <= span; k++)
      roof = Math.min(roof, roofY(w, cx + Math.round(fx * k), cz + Math.round(fz * k),
        over, w.h, N.FOLIAGE));
    for (const c of cols) roof = Math.min(roof, roofY(w, c[0], c[1], over, w.h, N.FOLIAGE));
    return roof - y - tall;
  }

  /* ============================ player ============================ */
  /* The walk clock. A body's gait is where it is in its own stride, and it is
     advanced by the ground the body covered and not by the clock: one cycle of
     the legs carries the body exactly as far as its own feet reach, which is what
     lets a foot that has reached the ground stay there instead of being dragged
     along it under the body. Where that reach comes from is argued, and measured
     off the model, in the stride block of models.js.
     The distance is the body's own displacement and not its velocity times the
     frame: a body pushing on a wall covers no ground, and its legs have to stop
     with its body instead of running on the spot against it. And the ground a
     body covers while the water is holding it up does not count either -- a
     frog swimming across the lake is not walking across it.
     A body with no leg that walks reaches nowhere: a frog hops, and its gait
     is left unset, which is how the draw knows there is
     no stride for that body to ride. */
  function walkGait(body, modelId, sc, move, dx, dz, spd, dt) {
    const len = N.gaitStride(modelId, sc, move);
    if (len <= 0) return;
    /* The ground the body covered, and never more of it than the body's own
       speed says it could cover in this frame. A body that has come up against
       a wall creeps the last couple of millimetres of it with its speed already
       come to nothing, and the stride a body takes at no speed is nothing
       either: the quotient of those two is a stride count of 1e13, and the legs
       of a person standing against a wall go through ten trillion steps. */
    const walked = Math.min(Math.hypot(dx, dz), spd * dt) * (1 - (body.airAmt || 0));
    if (walked <= 0) return;
    body.gait = (body.gait || 0) + walked / len;
  }
  function groundY(w, x, z, from) {
    for (let y = from; y > 0; y--) if (w.solidAt(x, y, z)) return y + 1;
    return 1;
  }
  /* The one statement of which cells are ground to a body: solid, and not part
     of a tree. Every rule that asks "is this a bank" rather than "is this a
     wall the body's shoulders go through" asks it here -- the crown of a column
     below, the riser in front of the feet, the roof over a step top, the cell a
     body is standing inside, the cell a body is asked to leave. Wood and leaves
     are excused because a body on foot walks through a bush with its shoulders
     in it and walks under a crown (docs/03 s5), and neither is ground to be
     pushed off. The other table, `FOLIAGE`, excuses only the leaf and is used
     where a trunk is a wall: the span a walker is refused, and the roof a hop is
     refused. Which of the two a rule uses is a decision about the rule, and each
     of them says so where it stands. */
  function rockAt(w, x, y, z) {
    return w.solidAt(x, y, z) && !N.TREE_BLOCK[w.get(x, y, z)];
  }
  /* The same column read again, but this time for the ground rather than for
     the highest thing in the way. A crown and the trunk that holds it up are
     solid -- a body can climb a tree and stand on it, and the player does --
     but they are not the surface of the valley, and an animal put down on one
     is an animal in a tree. The spawn code scans from the top of the world, and
     without this it found a canopy instead of the ground in 509 of 600 tries:
     bodies standing on spruce crowns at y=45 and frogs in the leaves. */
  function terrainY(w, x, z, from) {
    const bx = x | 0, bz = z | 0;
    for (let y = from; y > 0; y--) {
      if (rockAt(w, bx, y, bz)) return y + 1;
    }
    return 1;
  }
  /* The surface a body on foot actually stands on. Two things the plain column
     read gets wrong, and a body walking the ridge met both. `groundY` answers
     "the highest solid thing in this column", and a crown is solid, so foliage
     at feet level reads as a step: the body took the step, found the next block
     of the same crown at its new feet, took that step too, and climbed the tree
     -- measured over a day, one walker spent 22061 of 25200 frames standing on
     leaves 12 m above the ground, and went up 105 m and back down 114 m riding
     the crowns along the ridge. And the altitude used to look up 4 m while the
     step test looked up 3, so a needles block five blocks over its head answered
     to the altitude and not to the step, and lifted it there.
     So: the ground, with the crown over it ignored, read at the height of the
     feet rather than from the top of the column. A body stands on the top of
     the highest block level with its feet or a step above them, and walks
     through the bush with its shoulders in it. The bound is exact: a surface at
     most `LIFT_REACH` above the feet is the top of a block at most
     `floor(y + STAND_SCAN)`, which is what the step test implies -- when that
     test lets a step through, the two answers are the same block. */
  /* How far above its own feet a body may be raised onto the ground it is
     standing in front of. Six places ask it, and they are one law and not six
     numbers: the gate that decides a column is walkable, the gate that decides a
     riser is a step and not a wall, the read of the step in front of the feet,
     the test that a climb already begun is still worth finishing, the test that
     the body is standing on its own ground rather than floating over it, and the
     place that asks whether another body could be put down here at all. It is
     not the reach of a hop -- `hopReach` is that, and it is asked of the legs a
     row states instead -- and it is what bounds the column read above, which is
     written as its own literal because `LIFT_REACH - 1` is not `0.6` in binary
     floating point and that row is the difference between reading a block and
     not reading it. */
  const LIFT_REACH = 1.6;
  const STAND_SCAN = 0.6;
  /* How fast, as opposed as to how far. A body the world is holding inside itself
     is raised out of it at a rate, and there is one such rate for a frame and not
     one per rule that notices. Two gates find that body: the ground read, which
     sees ground above a body's feet, and the correction further down the same step,
     which sees rock at the body's own height. They agree about what the world is
     (`rockAt` in both, with crowns and trunks out of both) and about the surface to
     reach -- the ground read answers the top of the very cell the correction lifts
     to, or a higher one -- so they are one act asked at two addresses, and a frame
     that let both have their way would raise the body at twice the rate either
     states. It is not the animal's walking rate: a body inside a bank has no ground
     to walk on. Where the walk gate has asked for the step in front of it there is
     already a rate, and a body whose legs are an arc never has such an ask -- the
     gate clears it for every hopper, because a hopper takes a step with an arc and
     not by rising in place -- so those bodies fell through to a lift that closed a
     fraction of what was left, and a hopper standing in the sand of Mirrorlake was
     raised 0.325 m in its first frame, 19.5 m/s, before this was written. */
  const UNSETTLE_RATE = 6;
  function standY(w, x, z, y) {
    return terrainY(w, x, z, Math.floor(y + STAND_SCAN));
  }
  /* What ground a body's own box would be standing on: the highest ground of all
     the columns the box reaches. A body does not rest on the ground under its
     middle -- a wide body straddling a trough rests on the lip, and the world's
     own collision says so: the vertical part of `axis` takes the top of the
     highest solid layer its `colAt` footprint came into, over the same rectangle
     of columns this walks. So this is that reading, one law asked by the water
     too: the depth a column has to hold to carry a body (`waterHoldsUp`) and the
     floor a dive stops above (`bedFloor`) are both about the ground this body
     would stand on, and a body whose collision reads one ground and whose buoyancy
     reads another is one body with two floors -- which is what a 1.5 m body at a
     column of Mirrorlake had: the centre column answered a bed at 6.00 and the
     box answered a lip at 7.00, and the body was told to stop a quarter of a
     metre above a floor it was already standing a metre above.
     A body whose collision is this box is the only body with this box to ask.
     The herd's bodies stand in a rectangle turned by their own heading, and they
     ask the ground cell by cell at the places their own asks are about -- the
     step gate over every column that turned rectangle covers, the water and the
     altitude at the cell the body is standing in (03 s3) -- so they are asked
     where they are asked, and not through this function. What is one between the
     two bodies is the law, not the footprint: the floor of a dive is the ground
     *that* body's own feet would stand on, and a 1.5 m body and a 0.5 m body at
     one column have different feet. */
  function groundUnder(w, x, z, half, y) {
    const x0 = Math.floor(x - half), x1 = Math.floor(x + half);
    const z0 = Math.floor(z - half), z1 = Math.floor(z + half);
    /* The scan starts at the cell the feet are in, which is where the floor read
       of `axis` starts it and for the reason it gives there: "layers above the
       feet are a ceiling, not a floor". `standY` is the step's read and starts
       `STAND_SCAN` above the feet because a body is told about ground it is
       about to be lifted onto; asked of the ground a body is standing over, that
       slack reads the block over its head as its floor. It is not a corner case
       the water never reaches: a frogpear body stood at 6.50 over a bed whose
       face is at 6, with one block of stone let down so its face is at the
       body's crown, is told by that scan that its ground is 8.00 and its floor
       8.25 -- 1.75 m above where it stands, and above the top of the block: the
       lift below takes a body to the floor it is told about, so that is where it
       would put it, through the stone. Asked from the feet the same body reads
       the bed at 6, stops at 6.25 under the block, and never enters it. */
    const top = Math.floor(y + 0.001);
    let best = -1;
    for (let zz = z0; zz <= z1; zz++) for (let xx = x0; xx <= x1; xx++) {
      const g = terrainY(w, xx, zz, top);
      if (g > best) best = g;
    }
    return best;
  }
  /* Whether a water animal may be in this column at all -- the same test the
     spawn code makes, and the same `waterHoldsUp` every other reader asks: the
     column has to hold at least two blocks of water, so there is somewhere to
     hover. Testing one cell at the animal's feet instead
     rejects an animal that bobs, and testing only "is there water anywhere"
     lets it climb a one-block shelf, stand above the surface, and walk out of
     the lake on its own feet. Returns the water top, or -1 for "not water".
     The bottom of the water is searched from the water, not from over the film.
     It used to be searched from two cells over the film, which is the same
     answer wherever nothing stands in the column and a different answer
     wherever something does: the brick of the sunken tower pokes up through the
     film of the lake it stands in, the scan hits brick, and the column answers
     that there is no water in it at all. Twenty-five columns inside the disc
     the lamps belong to read that way -- film at 15, lakebed at 7, **8 metres**
     of water each -- and the field the lamps made sat exactly in the outline
     of that tower. One answer decides four things here: where a swimming body may
     be put, where it may be sent, which way it may swim, and the height it
     hangs at. So a bell that gets into one of those columns -- a shove from its
     own kind asks only about solid and stone -- is pinned on the lakebed under
     the tower for as long as it stands there, its crown **6.27 m** under the
     film over ten seconds and **7.11 m** at the deepest, for a body whose row
     says **1.2**; and of 90,000 lamp-frames in a five minute watch not one
     stood in such a column, because the picker and the step gate below kept
     the field out of columns they believed were dry. The field was therefore
     not in the outline the dex gives it, and any body the crowd put there was
     lost in it. Asking for the bed from the topmost water cell, rather than
     from two cells over the film, asks what a column of water actually
     answers, which is how deep the water is: **8 m**, and a bell hangs in it
     **1.2 m** under the film, under the brick and off the bed. */
  function waterColumn(w, x, z) {
    const wt = waterTop(w, Math.floor(x), Math.floor(z), w.h - 1);
    if (wt < 0) return -1;
    const gy = groundY(w, Math.floor(x), Math.floor(z), wt);
    return waterHoldsUp(wt + 1, gy) ? wt : -1;
  }
  /* How far a body's nose reaches from its own centre, in metres: the forward
     extent of the model at the scale the species draws at. Every model faces
     +z (see M4.faceY), so the farthest box the model carries along its own
     fore-and-aft axis is the nose. The step gate below asks it of the ground
     the nose is about to enter, because the centre column can stay wet while
     the nose is already in the brick: the snout of the lanternfish, when the
     valley still kept one, stood 1.6
     of its own units ahead of the centre (the tip of the snout box), 0.256 m
     at its 0.16 scale, and a column is a metre wide -- the centre stood in
     the wet column next door while the snout was drawn inside the brick of
     the sunken tower. Read off the model rather than kept as a constant here,
     because the claim is about the nose the model draws -- and off the species's
     own line, not off the body: the model a body carries is the one it is worn
     as, and a wild body is worn as nothing, so the step above read the nose of
     every wild body as 0 and asked the brick the snout stood in -- 0.31 m ahead
     of the frog's centre at the scale the frog draws at -- nothing at all. */
  const _nose = {};
  function noseReach(sp) {
    const r = _nose[sp.model];
    if (r !== undefined) return r * (sp.scale || 0.2);
    let reach = 0;
    const m = N.MODELS[sp.model];
    if (m) for (const p of m.parts) for (const b of (p.boxes || []))
      reach = Math.max(reach, b[2] + b[5]);
    _nose[sp.model] = reach;
    return reach * (sp.scale || 0.2);
  }
  /* The height a body of this kind hangs at in the column it stands in, in one
     place: the surface of that column less the body's own height less the depth
     its row states (plus any drift it rides on), and never through the bottom.
     The animal's own branch asks this every frame; the spawn code asks it once,
     because a body that swims has to be **born in the water**. It was not: the
     ten lamps of Mirrorlake were born standing on the lakebed under their own
     water, and their
     first frames were spent being pulled up to it -- the crown read **8.73 m**
     under the film at the animal's very first update, the height closed at
     **0.72 m a frame**, which is 14.4 m/s against the 2.2 m/s their own row
     swims at. A lamp born on the bottom and shot to the surface is not what a
     lamp does, and it made the depth a lamp hangs at depend on how long the page
     had been alive: read a few seconds after the world was made, the field's
     crown sat 3.4 m under the film (226 of 60000 lamp-frames over the 2.0 m the
     row and its bob allow), and read minutes later, 1.89 m and no frames over. */
  function hoverLevel(sp, w, x, z, tall, fromY, extra) {
    const wt = waterColumn(w, x, z);
    const gy = groundY(w, Math.floor(x), Math.floor(z),
      fromY === undefined ? w.h - 1 : Math.floor(fromY));
    return Math.max(gy + 0.35, floatLevel(wt + 1, tall, hoverOf(sp) + (extra || 0)));
  }
  /* The lowest thing a body could put its head through in the column it stands
     in: the underside of a roof, the beam of a room, the glass of a tower. The
     search starts over the body's own cell and answers `top` when it finds
     nothing, which is what the sky's own roof is: for a body in the open that is
     the top of the world, one block under the top of the grid, so a body is not
     allowed to stand with its head through the ceiling of the valley. Foliage is
     not in it -- a body on foot walks through a bush with its shoulders in it
     and through a crown (docs/03 s5).
     Which blocks a body is allowed through is a second question, and the two
     gates that ask this one answer it differently. `soft` is what the caller
     says this body may put its head through: the lift above asks out of the
     whole of `TREE_BLOCK`, because a body lifted over its own floor is a body
     on foot, and a crown is what a body on foot walks under; the hop gate asks
     out of `N.FOLIAGE`, because a frog hopping under a trunk is not hopping
     into the trunk -- which is what stops a hopper at the underside of a trunk
     rather than here.
     Left at one table for both, the ceiling over a body's own floor was asked out
     of `TREE_BLOCK` and read as open sky: a 0.43 m frog standing under a trunk
     block set two cells over that floor found room for an arc there, hopped, and
     put its head 0.16 m into that block in 14 of 480 frames, its nearest wood at
     0.11 m. The walk gate beside it does not answer this -- 14 frames before that
     gate was fixed and 14 with only that gate fixed, 0 once this one was asked.
     The arc that does not fit is not launched at all now, which is what the law
     beside it already said a frog under a low roof does: it walks. And it is the
     material that decides it, not the height, which is only visible where the
     block stands -- and only where the height is what decides. Counted in the
     column the block stands over, with nothing in front of the body's feet, that
     control now reads the same for both materials, because the launch has begun to
     be sized by what is in front of the legs: such a block leaves
     0.57 m of headroom over this 0.43 m body and an arc of these legs never gets
     that body more than 0.161 m off its floor on an errand of its own, so a ceiling
     an arc passes half a metre under is a roof to nothing -- crown and trunk, one
     body, one draw, one geometry, agreeing in every figure the rig takes (11 frames
     in that column, 10 arcs, 110 airborne frames, 6.18 m of ground). What does
     separate them is a passage: three cells with that ceiling over them, rock walls
     either side, and a step of a metre closing the end, so the only way out is an
     arc and the only thing that decides whether these legs can give it is the room
     over the body's own head. Under the crown that body takes the launch the step
     asks -- 6.924 m/s, the 7.307 of `launchForApex(1.10, dt)` less the frame that
     spends gravity -- stands on the step, and is gone (81 frames up there, 418 of
     the window spent more than a metre from where it started, 7.36 m of ground
     covered). Under the same geometry of trunk it never gets a foot on that step,
     spends every one of the window's 480 frames in the column the block stands
     over, and covers 0.43 m: the room leaves 5.088 m/s (4.705 recorded) and the step
     asks 7.307 (6.924 recorded), so that step is not a step these legs may take
     there, and the body is thrown its face-hedge instead -- an arc sized on the
     ground short of the face, of which there is none, so the ask falls to its floor
     of 0.12 m and the shortest arc these legs give, 0.958 m/s, is nine of the ten
     launches that window records. The headroom and the riser are identical both
     times; only the material decides whether the room counts. */
  function roofY(w, x, z, from, top, soft) {
    const allow = soft || N.TREE_BLOCK;
    for (let y = from; y < w.h; y++)
      if (w.solidAt(x, y, z) && !allow[w.get(x, y, z)]) return y;
    return top;
  }
  /* The cell convention: which cell holds the top of the water, or -1 where the
     column holds none. Most of this file wants the cell -- how deep the column
     is, whether the bottom is within reach, whether the body can stand on it --
     but the surface itself is a *height*, the top face of that cell, and the two
     conventions are one apart: the world answers that one (`liquidSurfaceAt` in
     world.js), and both say -1 for no water. The float level used to be taken
     off the cell index, which set every body the water holds a full block under
     the surface: the wild frogs of Mirrorlake hang just under the surface and
     down into deeper water (see the dive cycle below) and at (56.5,94.5) they
     were 1.3 m down and 4 m down, and the body you wear with them. Three reads
     have now been pulled off this index and onto the film: the level a body of
     that shape would float at, and the level a wild aquatic animal hovers at -- each of
     which subtracts or compares a number of metres, and each of which was
     therefore a block wrong while it was reading a cell. Anything that counts
     blocks or asks about a cell keeps using this one. */
  function waterTop(w, x, z, from) {
    for (let y = from; y >= 0; y--) if (w.liquidAt(x, y, z)) return y;
    return -1;
  }
  /* The part of the day a species is out (docs/03 s3: day / night / both /
     dusk). `night` is the curve the sky already runs on: 1 at midnight, 0 at
     noon. A dusk animal is out at both ends of the day and asleep at noon and
     at midnight -- no species in the valley uses 'dusk' right now, but the word
     is part of the setting, so the branch stays for the next animal. */
  function outAt(sp, night) {
    switch (sp.active) {
      case 'night': return night >= 0.35;
      case 'day':   return night < 0.65;
      case 'dusk':  return night > 0.3 && night < 0.85;
      default:      return true;                 // 'both', and anything unknown
    }
  }
  /* Two bodies in the same place. Each one's footprint is the rectangle its own
     trunk is carved from (MODEL_W), turned by its heading: the pair is in one
     place when no direction separates the two rectangles, and the direction they
     overlap least along is the way out -- the shortest way, and the one that
     fights the way either of them is going least. A body is not a circle: a
     person is 0.41 m side by side and 0.29 m nose to nose, and a frog 0.34 and
     0.41, so the distance that keeps two of them apart depends on the way they
     stand to one another.
     TOUCH is how far into a neighbour a body may get at all: two lamps drifting
     against one another touched, and a body that has been pushed into one is let
     back out the way it came rather than refused every place it could go. */
  const TOUCH = 0.02;
  function bodyClash(a, ax, az, b) {
    /* Two bodies share a space only where they also stand at one height. The
       height they have in common has to be more than a graze before it counts:
       a lamp riding on the crown of another's bell was on top of it, not inside
       it, and pushing the pair apart sideways for a 5 mm graze moves a body half
       a metre for nothing. Measured against the shorter of the two bodies, so
       the rule is the same for a frog and for a person. */
    const vOver = Math.min(a.y + a.tall, b.y + b.tall) - Math.max(a.y, b.y);
    if (vOver <= 0.15 * Math.min(a.tall, b.tall)) return null;
    const s = Math.sin(a.yaw), k = -Math.cos(a.yaw);       // a's forward; its right is (-k, s)
    const s2 = Math.sin(b.yaw), k2 = -Math.cos(b.yaw);
    const axc = ax + s * a.oz - k * a.ox, azc = az + k * a.oz + s * a.ox;
    const bxc = b.x + s2 * b.oz - k2 * b.ox, bzc = b.z + k2 * b.oz + s2 * b.ox;
    const dx = axc - bxc, dz = azc - bzc;
    let pen = 1e9, ux = 0, uz = 0;
    for (const c of [[s, k], [-k, s], [s2, k2], [-k2, s2]]) {
      const ra = a.hw * Math.abs(-k * c[0] + s * c[1]) + a.hl * Math.abs(s * c[0] + k * c[1]);
      const rb = b.hw * Math.abs(-k2 * c[0] + s2 * c[1]) + b.hl * Math.abs(s2 * c[0] + k2 * c[1]);
      const d = dx * c[0] + dz * c[1];
      const p = ra + rb - Math.abs(d);
      if (p <= 0) return null;                    // a direction separates them
      if (p < pen) { pen = p; ux = c[0]; uz = c[1]; }
    }
    if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) {
      /* Dead on top of one another: every way out is the same distance, and two
         bodies that both pick the same one never part. Each picks its own. */
      const t = ux; ux = -uz; uz = t;
    } else if (dx * ux + dz * uz < 0) { ux = -ux; uz = -uz; }
    return { pen, ux, uz };
  }
  /* The columns a body's own rectangle stands across. A body is not a point and
     this file has never treated it as one: `N.MODEL_W` gives every model the
     rectangle its trunk is drawn from, the constructor keeps it on the body as
     `hl`/`hw` with the model's own centre offset as `ox`/`oz`, the keep-apart law
     above moves bodies apart by exactly that pair, and `arcRoofClear` is handed it
     when a launch is asked what is over it. What was missing is the ground. The
     step gate asked the single column under the body's centre, and an animal was
     drawn through every wall it was stopped by: at a bank two metres tall the
     rectangle the model draws was inside the bank in **220** frames of a 420-frame
     window, the deepest corner **0.208 m** through the face, which is half a frog;
     at the same bank with a shore of water in front of it, **308** frames and
     **0.226 m**; at walls three, five and nine cells long, walked at with an
     errand held past the far end of them, **74** and **158** frames of 2400 in the
     face at the two longer ones -- the three-cell wall was added to the rig to ask
     whether the length of the wall changed the answer, and it never stood inside one
     either way -- **69** and **156** of those a centimetre or more through the face,
     the deepest **0.232** and **0.228 m** -- while the column its feet stood in was
     inside the rock in **0** frames of every one of those runs, which is the whole
     of why the gate never saw it. Asking the ground of the rectangle instead takes
     every one of those counts to **0**, and leaves the road the body takes where it
     was: the same way round every wall, half a second later at each length, because
     the body now stands off the face instead of in it. Both measurements are in
     test/play.js -- the bank rig and the wall rig -- and the count of the first
     version of that measure, which read **222** frames before and after the change
     because it asked a rectangle 3.6 cm ahead of the one the model draws, is told
     there too.
     The centre of that rectangle is not the position, either -- `ox`/`oz` are where
     the model's boxes sit about the position -- and the half-spans are taken along
     and across the heading and turned back into the axes, which is the same pair
     of lines the roof ask carries and the keep-apart law carries as `ra`/`rb`. */
  function bodyCells(c, x, z) {
    const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw);
    const cx = x + fx * c.oz - fz * c.ox;
    const cz = z + fz * c.oz + fx * c.ox;
    const hx = c.hl * Math.abs(fx) + c.hw * Math.abs(fz);
    const hz = c.hl * Math.abs(fz) + c.hw * Math.abs(fx);
    const cells = [];
    for (let bx = Math.floor(cx - hx); bx <= Math.floor(cx + hx); bx++)
      for (let bz = Math.floor(cz - hz); bz <= Math.floor(cz + hz); bz++) cells.push([bx, bz]);
    return cells;
  }
  /* Can this body be put at (x, z) at the height it is at? The same question the
     body's own movement asks of a step, asked of a place it has already been
     pushed into by another body: a body that cannot leave the water needs a
     column with somewhere to hover; a body on foot needs a surface under its
     feet that is not a wall it cannot climb. The world keeps the last word: a
     body is never shoved into a bank or out of the lake it cannot leave,
     because another body was standing where it wanted to be. */
  function bodyRoom(w, c, x, z) {
    const bx = Math.floor(x), bz = Math.floor(z);
    if (bx < 7 || bz < 7 || bx > w.w - 7 || bz > w.d - 7) return false;
    /* A body that cannot leave the water is asked the water's own question --
       the same one its movement asks, and the same one its spawn makes: is this
       a column with somewhere to hover. Asking it instead about the single cell
       at the body's feet refuses a body that bobs at the surface, which is every
       one of them: the shove out of a neighbour was refused in every direction
       for a lamp riding high in its column, and it stayed 0.49 m inside the
       other lamp for as long as they both rode there. And the cell the body
       would occupy must not be stone: the shove is the one movement that never
       asks where the body is going to stand, and a column can answer wet with
       the body's cell solid -- a pocket under the stone rim of the island, the
       same pocket the step gate's cell ask refuses; see there. */
    if (c.isAquatic()) return waterColumn(w, x, z) >= 0 && !bodyInSolid(w, c, x, z);
    /* A body on foot is asked the same question its own movement asks of a step:
       the surface it would stand on may not be a wall it cannot climb. The drop
       is not part of the question -- a body walks off a ledge the same way it is
       pushed off one, and the ground takes the answer from there. Bounding the
       drop as well (the first version did) refused every shove for a frog
       floating a metre and a half over the bed of the lake, which is where every
       frog in Mirrorlake spends the afternoon.
       The seam, stated rather than hidden: this ask is still the body's point, and
       the step gate above it is now its rectangle. A shove is not a step -- it is
       the undoing of an overlap that already exists, into whichever of the places
       about it the world will have -- and no rig on this tree measures what a box
       would cost here, which is the honest reason it was left: the failure the
       paragraph above is written around is an ask that refused more places than it
       should have. What every other ask of the world now shares is the
       rectangle: `bodyClash` asks one body's box of another's, `arcRoofClear` is
       handed the cells an arc is spent over, the step gate asks the ground of the
       body's own rectangle, and only this destination is still asked of a point. */
    const gy = standY(w, bx, bz, c.y);
    return gy - c.y < LIFT_REACH && !w.solidAt(bx, Math.floor(gy + 0.2), bz);
  }
  /* May a body of this height stand in THIS COLUMN, asked from the height it is at?
     This is the walk step gate's own ask, one column of it, and it lives here so
     that the gate and anything that asks the same question are one rule and not
     two copies of it -- `test/node-smoke.js` counts the valley's wood with it, and
     a census that re-wrote the gate would be a census of a gate nobody runs.

     Three questions, in the order the gate asks them, and the order is the reason
     the gate looked innocent for as long as it did:

       the surface under the column, which may not be a wall the body cannot be
       lifted onto (`standY` answers the ground UNDER a tree rather than the tree,
       so a trunk column is asked about the ground a body would stand on beneath
       it);
       the cell at the body's feet, which may not be solid -- one cell over the
       surface is the whole of the difference between a wall and air for a walker;
       and the room over that surface, feet cell up to the top of the room this
       body's own height covers, where anything solid that is not foliage refuses
       the step. Leaves are excused by the material table and not by a second list
       kept here: a body on foot walks through a crown with its shoulders in it.

     The room is asked of the body's height and not of a fixed span, which is what
     keeps the answer about the body rather than about the block: the same trunk
     one cell over a walker's head is walked under, and one cell over a frog's is
     over its head too. `bodyRoom` above is a different question -- whether a body
     that has already been shoved somewhere may stay there -- and it deliberately
     does not ask the room, because a shove is not a step. */
  function stepColumn(w, bx, bz, y, tall) {
    const gy = standY(w, bx, bz, y);
    if (gy - y >= LIFT_REACH) return false;
    const feet = Math.floor(gy + 0.2);
    if (w.solidAt(bx, feet, bz)) return false;
    const top = Math.floor(gy + tall);
    for (let k = feet + 1; k <= top; k++)
      if (w.solidAt(bx, k, bz) && !N.FOLIAGE[w.get(bx, k, bz)]) return false;
    return true;
  }

  /* The cell a body would be standing in at a place, asked of the body's own
     height rather than of the ground under it. `bodyRoom` above answers the
     question of a body on its feet -- may it stand here, is the surface within a
     step and clear above it -- and that answer is the wrong one for a body that
     is not standing, or for a column whose bank runs up past its head: a frog
     floating 1.2 m off a lakebed next to a shore of stone gets "yes, that ground
     is one step up and nothing over it" while the cell it is put in is the stone.
     Foliage is not in this, for the same reason it is not in the law that keeps a
     body out of the world: a body on foot walks through a bush with its shoulders
     in it, and a crown is not a wall. */
  function bodyInSolid(w, c, x, z) {
    const bx = Math.floor(x), by = Math.floor(c.y), bz = Math.floor(z);
    return rockAt(w, bx, by, bz);
  }
  /* ---- the public surface ---- */
  N.groundY = groundY;
  N.terrainY = terrainY;
  N.standY = standY;
  /* and the same read asked of a body rather than of a column: the ground its own
     box would stand on. Exported because the water's floor and the world's
     collision are one law, and a rig that wants to know which ground a body is
     being told about has to ask the body, not a column. */
  N.groundUnder = groundUnder;
  /* And the cell a body would be standing in at a place, asked of the body's own
     height rather than of the top of the column: the second half of the one test
     that decides where a body that swims may be sent (the first is `waterColumn`).
     Exported for the same reason that one is: a reader that wants to know which
     arc a patrol refused has to ask *this* question, and a restatement over
     `solidAt` and the ground column asks a different one -- the column's floor,
     not the cell the body is in -- which is the difference that makes a column
     answer wet and hold a body up while the cell this body, at the depth it is
     really at, would be sent into is the lake's own sand. */
  N.bodyInSolid = bodyInSolid;
  /* `UNSETTLE_RATE` is exported once, under the name the law is carried by. It
     used to be exported twice -- here as `unsettleRate` and below as
     `UNSETTLE_RATE` -- and the one a rig read was the camelCase one, behind a
     `|| 0`: a law with two names is a law a reader can pick the wrong one of, and
     a fallback to zero turns a missing export into a bound of zero rather than an
     error. The bound a rig asks of a body's frame is this number times the frame
     plus the animal's own stroke, and a rig that guessed it would be checking its
     own guess -- which is what reading the wrong name would have been. */
  N.waterTop = waterTop;
  N.hoverLevel = hoverLevel;
  /* The two ends of the water's hold, as numbers rather than as a private
     matter of this file. They are exported because they are one pair: the level
     a body of a given height and a given `hover` hangs at, and the gap that same
     body keeps off the bottom when it asks to go down (`bedFloor`). Anything
     that asks whether a column of water can hold a diving animal -- a test rig
     laying out a lane, a place deciding where an animal may be born -- has to ask
     *this* inequality, because it is the inequality the step answers with. A
     reader who restates it from the words in the chapter gets it wrong by the
     `hover` term, and "wrong by the hang depth" is a body swimming with its legs
     against the bed. */
  N.floatLevel = floatLevel;
  N.hoverOf = hoverOf;
  N.bedFloor = bedFloor;
  /* and the top of the same hold, for the same reason: the two ends of it are
     one pair, and anything that asks whether an animal's row describes a body
     that can lie in this water has to ask whether the level it lies at is under
     the height its own stroke can carry it to. A row that puts them the other
     way round describes an animal that rests above its own reach. */
  N.surfCeiling = surfCeiling;
  /* and the one test that decides whether a column of water may hold a swimming
     body at all -- where an animal is born, where it may be sent, which way it
     may swim and the height it hangs at. Asked for from outside because the count
     of how much of a lake is like that has to be a count of what this game
     accepts, and a census that restates the two-block line from the words in a
     chapter is a second reading of one law: it is how a probe came to report a
     shore shelf as water and a body standing in it as a body swimming. */
  N.waterColumn = waterColumn;
  N.ARC_PROBE = ARC_PROBE;
  N.BEND_DEAD = BEND_DEAD;
  N.BANK_MAX = BANK_MAX;
  N.POSE_EASE = POSE_EASE;
  N.BEND_SPD_MIN = BEND_SPD_MIN;
  N.TILT_MAX = TILT_MAX;
  N.TILT_SPD_FLOOR = TILT_SPD_FLOOR;
  N.ARC_REFINE = ARC_REFINE;
  N.ARC_REFINE_TOL = ARC_REFINE_TOL;
  N.AIR_EASE_IN = AIR_EASE_IN;
  N.AIR_EASE_OUT = AIR_EASE_OUT;
  N.SQUASH_DECAY = SQUASH_DECAY;
  N.arcRefine = arcRefine;
  N.leanInto = leanInto;
  N.tiltInto = tiltInto;
  N.landSquash = landSquash;
  N.LAND_RATE = LAND_RATE;
  N.airInto = airInto;
  N.hopWeight = hopWeight;
  N.HOP_LOAD = HOP_LOAD;
  /* exported so a check can ask the ease itself rather than keep a second copy of
     the rate and the settle -- see the water gate in test/node-smoke.js */
  N.waterSignal = waterSignal;
  N.WATER_EASE = WATER_EASE;
  N.GRAVITY = GRAVITY;
  N.LEAN_G = LEAN_G;
  N.LIFT_REACH = LIFT_REACH;
  N.MAX_FALL = MAX_FALL;
  N.MIN_HOP_GROUND = MIN_HOP_GROUND;
  N.TOUCH = TOUCH;
  /* and the rate that ground is raised out of: the bound a rig asks of a body's
     frame is this number times the frame plus the animal's own stroke. */
  N.UNSETTLE_RATE = UNSETTLE_RATE;
  N.arcApex = arcApex;
  N.arcCarry = arcCarry;
  N.arcGround = arcGround;
  N.arcRoofRoom = arcRoofRoom;
  N.arcSpan = arcSpan;
  N.bodyCells = bodyCells;
  N.bodyClash = bodyClash;
  N.bodyRoom = bodyRoom;
  /* and the walk step gate's own ask of one column, exported because the census of
     the valley's wood in test/node-smoke.js asks it of every trunk cell there is:
     a gate whose only reader is the movement code is a gate nobody can measure. */
  N.stepColumn = stepColumn;
  N.cruiseLaunch = cruiseLaunch;
  N.dryGroundNamed = dryGroundNamed;
  N.hopLaunchNow = hopLaunchNow;
  N.hopReach = hopReach;
  N.launchOf = launchOf;
  N.noseReach = noseReach;
  N.outAt = outAt;
  N.rockAt = rockAt;
  N.roofY = roofY;
  N.walkGait = walkGait;
  N.waterHoldsUp = waterHoldsUp;

})(window.FRUTARIA = window.FRUTARIA || {});
