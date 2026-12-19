/* Drift test: inject known errors into docs/ and confirm docs-sync.js reports each one. */
const { execSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
/* Where this process plants its drift and keeps the copy it restores from. Set
   when this process is one of the shards below, and then both point inside a copy
   of the chapters made for it -- which is the reason the shards can run beside
   each other at all: the chapters in the tree are never the ones a shard drifts,
   so a shard cannot undo an edit made to a chapter while the suite is running, and
   a shard that is killed cannot leave planted drift in the tree. */
const SHARD = process.env.FRUTARIA_DRIFT_SHARD;
const DOCS = SHARD ? process.env.FRUTARIA_DOCS : path.join(ROOT, 'docs');
const BAK = SHARD ? process.env.FRUTARIA_BAK : path.join(ROOT, '.docs-backup');

const files = fs.readdirSync(DOCS).filter(f => f.endsWith('.md'));
fs.rmSync(BAK, { recursive: true, force: true });
fs.mkdirSync(BAK);
for (const f of files) fs.copyFileSync(path.join(DOCS, f), path.join(BAK, f));

/* Only the files this script actually touched are ever copied back. Restoring
   every chapter from the copy taken at startup -- which is what this did --
   quietly undoes any edit made to a chapter while the script is running: two
   corrections to the technical chapter, made while a full suite was in its
   stride, went missing that way and had to be written again. The copy of a
   chapter that was only *read* is of no use here, and it is a small hazard: a
   file is stale the moment anyone else writes it. */
const touched = new Set();
/* Files this script *creates* rather than edits, and which therefore have no copy
   to be restored from: a stray markdown file in docs/ is one of the injections, and
   a run killed while it is there leaves a file the chapters are not allowed to have. */
const created = new Set();
const restore = () => {
  if (!fs.existsSync(BAK)) return;             // the backups are taken away at the end of a run
  for (const f of touched) fs.copyFileSync(path.join(BAK, f), path.join(DOCS, f));
  for (const f of created) { try { fs.unlinkSync(path.join(ROOT, 'docs', f)); } catch (e) { /* already gone */ } }
};
/* A run that does not reach its end must not leave the chapters carrying planted
   drift, and the only thing that used to put them back was the last line of this
   file. Confirmed, not argued: `timeout -s TERM 25 node game/test/docs-drift.js`
   left `docs/05-backpack-and-storage.md` carrying a wrong slot count in the tree,
   and the next run of `docs-sync` would have called that a drift in the chapters
   rather than a plant of this one. `all.sh` gives this step 600 seconds because a
   loaded machine takes 2m56s for it, which is a timeout that can be hit -- and the
   two injections that *remove* a chapter would have left one missing. So the put
   back is registered against the signals that end a run, and against a throw. */
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { restore(); process.exit(1); });
}
process.on('uncaughtException', (e) => {
  console.log(e && e.stack ? e.stack : String(e));
  restore();
  process.exit(1);
});
process.on('exit', () => { try { restore(); } catch (e) { /* the backups may be gone */ } });
const plant = (p, text) => { touched.add(path.basename(p)); fs.writeFileSync(p, text); };
const run = () => {
  /* The directory docs-sync reads is handed to it rather than assumed, so a shard
     asks the checker about the copy it planted drift in and the parent asks about
     the chapters in the tree. Same checker, same rules, one knob. */
  try {
    const out = execSync('node game/test/docs-sync.js', { cwd: ROOT, encoding: 'utf8',
      env: Object.assign({}, process.env, { FRUTARIA_DOCS: DOCS }) });
    return { code: 0, out };
  } catch (e) { return { code: e.status, out: (e.stdout || '') + (e.stderr || '') }; }
};
/* A checker that died is not a checker that reported. `docs-sync` prints its
   report, and when it has problems a line beginning with the cross followed by
   one line per problem. A run that threw exits non-zero all the same, with a
   stack trace and no report -- which is how this file used to score a missing
   chapter as caught, when the truth was that the checker had crashed before it
   could say anything at all. So detection is asked for what it is: a report that
   names the drift. */
const seen = (r) => r.code !== 0 && /^✘/m.test(r.out) && /^ {2}- /m.test(r.out);
const linesOf = (r) => r.out.split('\n').filter(l => l.trim().startsWith('- '));
/* One place says what a run found, and it is the place that counts. A site that
   forgot to count itself is therefore impossible: the total at the end of this
   file is the length of the list this writes to, and every injection the run
   printed is in it by construction. */
const made = [];
const tally = (label, r) => {
  made.push(label);
  const ok = seen(r);
  console.log(`${ok ? 'caught ' : 'MISSED '} [${label}] exit=${r.code}`);
  if (!ok) missed++;
  else console.log('        ' + linesOf(r).slice(0, 3).join(' | '));
};
/* An injection that could not be planted is this file's own fault -- the text it
   means to drift is no longer where it says it is -- but it is an attempt made
   all the same, so it is counted here rather than by a second bookkeeping line.
   Without this the total below and the "not detected" count could disagree, and
   a count that cannot add up is worse than no count. */
const failed = (label, why) => { made.push(label); missed++; console.log(`SETUP FAIL: ${why} [${label}]`); };

const DRIFTS = [
  ['04-fruit-and-transformation.md', '| legendary | 传说 | **12** |', '| legendary | 传说 | **11** |', 'legendary slots'],
  ['05-backpack-and-storage.md', '| **96** |', '| **90** |', 'cellar slots'],
  ['05-backpack-and-storage.md', '| Min distance | 20 m |', '| Min distance | 21 m |', 'cellar-tree min distance'],
  ['02-map-and-scenes.md', '| `cellar` | Main Cellar | (136,134) | 20 |', '| `cellar` | Main Cellar | (136,134) | 21 |', 'POI y'],
  ['02-map-and-scenes.md', '| `mirrorlake` | Mirrorlake | 镜湖 | circle r38 | (78,106) |', '| `mirrorlake` | Mirrorlake | 镜湖 | circle r30 | (78,106) |', 'zone radius'],
  ['03-characters-and-creatures.md', '| `cellarseed` | 窖树种 | Cellar Stone |', '| `cellarseed` | 窖树种 | Cellar Seed |', 'plant name coverage'],
  // the creature table: every number in the chapter's row is copied out of
  // game/data/creatures.js by hand, and one of those cells had been copied as a
  // different fact (the population of the valley in place of the record's herd)
  ['03-characters-and-creatures.md', '| 0.9 | 12 | 8 | Frog Pear |', '| 0.9 | 12 | 5 | Frog Pear |', 'the herd the creature table prints'],
  ['03-characters-and-creatures.md', '| 1.8 (swim 4.6, hop 6.0–7.4) |', '| 1.8 (swim 4.6, hop 6.0–7.0) |', 'the two launches of a hop the creature table prints'],
  ['03-characters-and-creatures.md', '| frog | 0.13 |', '| frog | 0.16 |', 'the scale the creature table prints'],
  ['05-backpack-and-storage.md', 'press F to use', 'press Q to use', 'unbound key claim'],
  // each phrase in the docs-sync `cut` list gets its own injection, so deleting
  // one entry from that list makes exactly one of these four go MISSED
  ['04-fruit-and-transformation.md', '### 5.1 The time bar', '### 5.1 The time bar\n\nThe magic stomach also applies.', 'cut design back in (magic stomach)'],
  ['04-fruit-and-transformation.md', '### 5.1 The time bar', '### 5.1 The time bar\n\nA mixed stomach lets both bodies act at once.', 'cut design back in (mixed stomach)'],
  ['04-fruit-and-transformation.md', '### 5.1 The time bar', '### 5.1 The time bar\n\nA mixed form is possible with the right talent.', 'cut design back in (mixed form)'],
  ['04-fruit-and-transformation.md', '### 5.1 The time bar', '### 5.1 The time bar\n\nBeast residue accumulates per form.', 'cut design back in (beast residue)'],
  ['00-overview-and-design-pillars.md', '| Fruits | 2 | 12–16 |', '| Fruits | 3 | 12–16 |', 'scale table fruit count'],
  ['00-overview-and-design-pillars.md', '| Creatures | 2 species (2 with a fruit) |', '| Creatures | 3 species (2 with a fruit) |', 'scale table species count, and how many of them carry a fruit'],
  // the map chapter's heights, which only the world built from data/ can answer.
  // Each of these is a number the chapter carries as a measurement; none of them
  // appears in game/data/, so the table checks above cannot see any of them.
  ['02-map-and-scenes.md', 'Windows on all four faces at **y7/y10/y13**', 'Windows on all four faces at **y7/y10/y12**', 'sunken tower window rows'],
  ['02-map-and-scenes.md', 'over all 2,958 water columns', 'over all 2,959 water columns', 'lake water-column census'],
  ['02-map-and-scenes.md', 'the deepest at (72,83) where the water runs y4..y14', 'the deepest at (72,84) where the water runs y4..y14', 'which column is the lake\'s deepest'],
  ['02-map-and-scenes.md', 'surface is **y23–36** (mean 30', 'surface is **y23–37** (mean 30', 'ridge surface band'],
  // the sea's islands: the rule's constants and the counts of what it built
  ['02-map-and-scenes.md', '| sandbar | 22-45 m | 1.2-2.4 m |', '| sandbar | 22-45 m | 1.2-3.4 m |', 'the crown a kind of island states'],
  // what the piles are made of: a kind states its material now, the chapter names
  // it in words, and test/node-smoke.js walks the cells those blocks end up in
  ['02-map-and-scenes.md', '| reef | 30-70 m | 2.5-4.5 m | rock from that floor to its crown', '| reef | 30-70 m | 2.5-4.5 m | soil from that floor to its crown', 'what a reef is made of'],
  ['02-map-and-scenes.md', '| isle | 70-125 m | 8-14 m | a piece of land that never went under: grass over soil', '| isle | 70-125 m | 8-14 m | a piece of land that never went under: bare sand', 'what a kind that states no pile is made of'],
  ['02-map-and-scenes.md', 'its seven centres actually stand **389-778 m** out', 'its seven centres actually stand **389-798 m** out', 'where the first turn of the spiral actually stands'],
  ['02-map-and-scenes.md', '**70** of 70 ordinals', '**71** of 70 ordinals', 'how many of the spiral\'s ordinals stand as ground'],
  ['02-map-and-scenes.md', '| kinds | 12 sandbars, 12 cays', '| kinds | 13 sandbars, 12 cays', 'what kinds the mix built'],
  ['02-map-and-scenes.md', '**3.50** in the 0-1 km band', '**3.60** in the 0-1 km band', 'the island density gradient the rule exists for'],
  ['02-map-and-scenes.md', 'foot **70 m** — has had its whole footprint (**15,421** columns)', 'foot **70 m** — has had its whole footprint (**15,422** columns)', 'the footprint of the island counted cell by cell'],
  ['02-map-and-scenes.md', 'takes 95% of the contrast off at **231 m**', 'takes 95% of the contrast off at **321 m**', 'the range at which the air gives up its contrast'],
  ['02-map-and-scenes.md', '**Greenhouse** y21', '**Greenhouse** y23', 'the row the keep greenhouse marker stands on'],
  // the sea's own kinds bear fruit now: the census of what the piles carry, the
  // spread over the bars, and the nearest bar this island has are all stated as
  // counts in the chapter, and every one of them is a number only the world
  // built from data/ can answer
  ['02-map-and-scenes.md', '**1,286,325** of them, **300,346** standing above the water line', '**1,286,325** of them, **300,347** standing above the water line', 'the crop census: how many columns were walked and how many stand dry'],
  ['02-map-and-scenes.md', 'the **2,154** dry columns of the **12** bars', 'the **2,155** dry columns of the **12** bars', "the crop census: the bars' dry sand and how many bars there are"],
  ['02-map-and-scenes.md', 'from **4** cells on the least (a bar, ordinal **1**, **107** columns', 'from **4** cells on the least (a bar, ordinal **1**, **108** columns', 'the least one of the sandy islands carries, and which one it is'],
  ['02-map-and-scenes.md', 'from **5** on the least of them (ordinal **40**, foot **58.9 m**)', 'from **5** on the least of them (ordinal **40**, foot **59.9 m**)', "the foot of the cay carrying the fewest palms -- the palm census is not just a count"],
  ['02-map-and-scenes.md', 'The nearest island to this one is one of the bars: ordinal **1**, foot **26.5 m**', 'The nearest island to this one is one of the bars: ordinal **2**, foot **26.5 m**', 'which island is the nearest one, and that it is a bar'],
  ['02-map-and-scenes.md', 'it carries **4** of that fruit over **107** columns of', 'it carries **4** of that fruit over **108** columns of', 'what the nearest bar actually carries'],
  // the fruit chapter states the same census in its own words. It went stale once
  // already doing that, so its figures are injected here as well as claimed there
  ['04-fruit-and-transformation.md', 'of all **70** ordinals walked', 'of all **71** ordinals walked', 'how far the melon census reaches'],
  ['04-fruit-and-transformation.md', '**12** sand cays, **27,040** dry columns, **1,564** melons', '**12** sand cays, **27,041** dry columns, **1,564** melons', 'what the beach-bearing kind of the sea\'s sand bears'],
  ['04-fruit-and-transformation.md', 'to **232** cells (a cay, ordinal **22**, **3,958** columns)', 'to **233** cells (a cay, ordinal **22**, **3,958** columns)', 'the most one island bears, and which island that is'],
  ['04-fruit-and-transformation.md', 'this island\'s own authored ground: **0** of it, and **49** cells', 'this island\'s own authored ground: **1** of it, and **49** cells', 'that none of the sea\'s fruit grows on this island, and how much of the other one does'],
  // the turtle row: the same cells the frog row is checked on, and the one row
  // this round added
  ['03-characters-and-creatures.md', '| 1.45 (swim 6.4; no hop at all) |', '| 1.45 (swim 6.5; no hop at all) |', 'the swim speed the turtle row prints'],
  ['03-characters-and-creatures.md', '| turtle | 0.25 |', '| turtle | 0.26 |', 'the scale the turtle row prints'],
  ['03-characters-and-creatures.md', '| 0.6 | 16 | 3 | Turtle Melon |', '| 0.6 | 16 | 2 | Turtle Melon |', 'the herd the turtle row prints'],
  // the shore shelf: the number of lake columns that are one cell of water over
  // ground, which is the line `waterHoldsUp` is written at. No table carries it;
  // only the world the data generates answers it, and the movement chapter and
  // seven comments in the entity code both state it
  ['03-characters-and-creatures.md', 'Mirrorlake has **138** of those columns out of the **2,958**', 'Mirrorlake has **137** of those columns out of the **2,958**', 'the one-block shore shelf the movement chapter counts'],
  ['03-characters-and-creatures.md', 'finds **2,958** water columns, all of them the lake', 'finds **2,959** water columns, all of them the lake', 'that the lake is all the water the authored map holds'],
  ['07-art-audio-technical.md', 'the shore of Mirrorlake is 138 such columns', 'the shore of Mirrorlake is 137 such columns', 'the one-block shelf count quoted in the technical chapter'],
  // what the island under that door holds, and the room the town's door does
  // open onto: the chapter states both as counts, and the counts are what say
  // which of the two places may carry the word for a room
  ['02-map-and-scenes.md', "the keep's **441** columns, from y0 to y21, hold **9,702** cells and **0** of them are air", "the keep's **441** columns, from y0 to y21, hold **9,703** cells and **0** of them are air", 'how much of the island under the keep door is air'],
  ['02-map-and-scenes.md', '9x9 of dark brick with air at y21, y22 and y23, three rows of it', '9x9 of dark brick with air at y21, y22 and y24, three rows of it', 'the room the town cellar door opens onto'],
  ['02-map-and-scenes.md', '**5×5 glass box, from y22 to y26**', '**5×6 glass box, from y22 to y26**', 'the keep glass case plan'],
  ['02-map-and-scenes.md', 'standing 6.3 m from that door', 'standing 7.3 m from that door', 'how far the case stands from its door'],
  ['02-map-and-scenes.md', 'of its 27 inner cells, 16 are the keep\'s own city brick', 'of its 27 inner cells, 15 are the keep\'s own city brick', 'what fills the inside of the keep glass case'],
  // the names the POI table prints: the y, the icon and the coordinates of a
  // marker were compared and its name was not, so a display name could grow a
  // word the world refuses that place and stay green
  ['02-map-and-scenes.md', '| `greenhouse` | Fruit Greenhouse | (78,110) | 21 |', '| `greenhouse` | Fruit Greenhouse (cellar) | (78,110) | 21 |', 'a marker name claiming a room the island has no air for'],
  ['02-map-and-scenes.md', '| `frogshall` | Frogshall | (92,120) | 7 |', '| `frogshall` | Frogshale | (92,120) | 7 |', 'a marker name nothing else in the chapter mentions'],
  // the life chapter's two text columns: the game never prints these strings
  // (a deed carries no text), but the chapter copies the names out of game.js
  // and the handovers out of the data -- a name or a handover the data no
  // longer matches is drift
  ['06-quests-and-progression.md', '| `lake` | Swimming Mirrorlake | Deep Pouch |', '| `lake` | Swimming the mirror lake | Deep Pouch |', 'a deed name the data no longer matches']
];

let missed = 0;
/* How many of these run at once. Each one is a whole `docs-sync` run -- about 2.9s
   of it spent asking the world the data generates -- and 54 of them in a row was
   2m54s, the longest single suite in the run. Four is what the machine takes:
   they are all computing, so a fifth would only queue behind the others. */
const SHARDS = 4;

const plantDrift = ([file, from, to, label]) => {
  const p = path.join(DOCS, file);
  const md = fs.readFileSync(p, 'utf8');
  if (!md.includes(from)) { failed(label, `"${from}" is not in ${file}`); return; }
  plant(p, md.replace(from, to));
  const r = run();
  tally(label, r);
  restore();
};

if (SHARD) {
  /* A copy that is not sound would make every run below fail for a reason that has
     nothing to do with the drift planted in it -- and `seen` scores a run that
     merely says something as caught. So the copy is asked to be consistent before
     anything is planted in it, and a copy that is not is a setup failure for every
     injection in it rather than a result. */
  const clean = run();
  const mine = DRIFTS.filter((_, i) => i % SHARDS === +SHARD);
  if (!(clean.code === 0 && clean.out.includes('全部一致'))) {
    for (const d of mine) failed(d[3], 'the copy this shard was given is not consistent');
    console.log(`SHARD_JSON ${JSON.stringify({ shard: +SHARD, made, missed })}`);
    process.exitCode = 1;
    return;
  }
  for (const d of mine) plantDrift(d);
  console.log(`SHARD_JSON ${JSON.stringify({ shard: +SHARD, made, missed })}`);
  process.exitCode = missed ? 1 : 0;
  return;   // the copy is thrown away by the parent; there is nothing to restore
}

/* The parent: a copy of the chapters per shard, the shards beside each other, and
   the tally the chapters quote. What may NOT run beside them is the one injection
   further down this file that mutates `game/src/body.js` rather than a chapter --
   a shard running `docs-sync` at the same moment would read the mutated source and
   be scored as having caught its own drift when it had caught somebody else's. */
const copies = [];
for (let i = 0; i < SHARDS; i++) {
  const dir = path.join(os.tmpdir(), `frutaria-drift-${process.pid}-${i}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(DOCS, f), path.join(dir, f));
  copies.push(dir);
}
process.on('exit', () => {
  for (const dir of copies) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* already gone */ } }
});
/* The shards are let go together and collected at the end: `spawnSync` blocks, so
   a loop of it ran the four one after another and bought nothing -- 2m57s for the
   same 54 runs. Started together they overlap, and the injections below run in
   this process while they do, because those five touch the chapters in the tree
   and a shard touches its own copy, so the two cannot see each other. */
const shards = copies.map((dir, i) => new Promise((resolve) => {
  const bak = `${dir}-bak`;
  const child = spawn(process.execPath, [path.join(__dirname, 'docs-drift.js')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      FRUTARIA_DRIFT_SHARD: String(i), FRUTARIA_DOCS: dir, FRUTARIA_BAK: bak
    })
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', () => resolve({ i, out, bak }));
  child.on('error', (e) => resolve({ i, out: String(e && e.stack ? e.stack : e), bak }));
}));

/* Two chapters taken away, and a different one each time: the first injection
   asks whether the checker survives a chapter that is not on disk, the second
   asks whether it survives the same thing in a chapter other readers read too.
   It used to answer both by dying -- `docs-sync` handed `undefined` to
   `path.join`, threw, and exited non-zero, which this file scored as caught. */
const drop = (f, label) => {
  touched.add(f);
  fs.unlinkSync(path.join(DOCS, f));
  const r = run();
  tally(label, r);
  restore();
};
drop('07-art-audio-technical.md', 'missing chapter 07');
drop('04-fruit-and-transformation.md', 'missing chapter 04');

// a stray markdown file left directly in docs/ (the eight numbered docs are the only .md that belong there)
{
  fs.writeFileSync(path.join(ROOT, 'docs', 'stray.md'), '# stray\n');
  created.add('stray.md');          // no copy to restore from, so it is tracked as created
  const r = run();
  tally('loose md in docs/', r);
  fs.unlinkSync(path.join(ROOT, 'docs', 'stray.md'));
}

// a fixed protagonist name must never come back
{
  const f = '03-characters-and-creatures.md', p = path.join(DOCS, f);
  const bak = fs.readFileSync(p, 'utf8');
  plant(p, bak.replace('### The forager (16) — the name is the player\'s', '### Linnaeus (the forager, 16) — the name is the player\'s'));
  const r = run();
  tally('fixed protagonist name', r);
  plant(p, bak);
}

// identity numbers in the English docs must match IDENTITY
{
  const f = '03-characters-and-creatures.md', p = path.join(DOCS, f);
  const bak = fs.readFileSync(p, 'utf8');
  plant(p, bak.replace('nameMax 16 characters', 'nameMax 20 characters'));
  const r = run();
  tally('nameMax drift', r);
  plant(p, bak);
}

Promise.all(shards).then((results) => {
  for (const r of results) {
    const out = (r.out || '').trim();
    if (out) console.log(out);
    const j = out.match(/SHARD_JSON (\{.*\})/);
    if (!j) { failed(`shard ${r.i}`, 'the shard printed no tally'); continue; }
    const parsed = JSON.parse(j[1]);
    for (const label of parsed.made) made.push(label);
    missed += parsed.missed;
    try { fs.rmSync(r.bak, { recursive: true, force: true }); } catch (e) { /* already gone */ }
  }

  /* The shore shelf quoted by the code that leans on it: the water law in body.js
     and the two bodies in entities.js state how many lake columns are one cell of
     water over ground, and docs-sync asks every one of those numbers of the world.
     Mutating one of them in the source -- not in a chapter -- is the only way to
     show that guard has teeth. The water law's quote is the one mutated here.

     This one runs after the shards and alone, and the reason is not tidiness: it
     drifts a file every other run reads, so a shard running `docs-sync` at the same
     moment would read the drifted source, say something, and be scored as having
     caught its own drift when it had caught this one instead. */
  {
    const p = path.join(ROOT, 'game', 'src', 'body.js');
    const bak = fs.readFileSync(p, 'utf8');
    const drifted = bak.replace('138 columns of Mirrorlake are that shelf', '137 columns of Mirrorlake are that shelf');
    if (drifted === bak) failed('the one-block shore shelf the entity code quotes', 'the shelf count is not where body.js states it');
    else {
      let r;
      fs.writeFileSync(p, drifted);
      try { r = run(); } finally { fs.writeFileSync(p, bak); }
      tally('the one-block shore shelf the entity code quotes', r);
    }
  }

  fs.rmSync(BAK, { recursive: true, force: true });

  const clean = run();
  console.log(`\nafter restore: exit=${clean.code}`);
  /* A clean tree has to be reported consistent, not merely silent: a run that
     throws exits non-zero like any failure, and a checker that has said nothing
     cannot have found anything. The total is the length of the list `tally` writes
     to, so the number any document quotes is a number this run counted rather than
     one written down by hand. */
  const cleanSaid = clean.code === 0 && clean.out.includes('全部一致');
  console.log(`${made.length} injections made, ${made.length - missed} of them reported by name, ${missed} not detected`);
  console.log(missed ? `\n\u2718 ${missed} drift(s) not detected` : '\n\u2714 every injected drift was detected');
  process.exitCode = (missed || !cleanSaid) ? 1 : 0;
});
