/* figurescan.js -- which bold figures in a chapter does no current run print?
 *
 * The standing rule is that a figure belongs in a chapter only if a committed
 * check prints it. Nothing in the suite reads prose against a frame buffer, so
 * that rule has never been enforced by anything that runs: `docs-drift.js`
 * guards the data against the prose, and a figure a chapter states and no check
 * prints simply drifts, quietly, one round at a time.
 *
 * This is the instrument that finds them. It reads a chapter, takes every bold
 * number in it, and asks whether any log the suite has written this session
 * carries that number. It reports; it does not fail, and it is not a gate --
 * the question it asks cannot be answered by a machine alone, because a figure
 * is one of three things and only a reader can tell them apart:
 *
 *   printed    -- a current run carries it, and the chapter is honest about it.
 *   history    -- the sentence says what was measured when a defect was found
 *                 or fixed, and says so. "used to pay", "the same spot let go",
 *                 "after: none". A history figure is not stale; it is a record.
 *   stale      -- stated as what the game does now, and no run prints it. That
 *                 one is the defect, and it is re-pinned from a green run.
 *
 * Three things the first versions of this got wrong, and the code below is why
 * they are not wrong now:
 *
 *   a log prints a JSON number, so `0.180` in a chapter is `0.18` in a log and
 *   a literal search called it missing. Trailing zeros are tried both ways.
 *   A bare substring search calls `0.18` found inside `0.181`, which is a
 *   different number, so every candidate is matched as a whole token.
 *   The whole-token rule cuts the other way too, and that one was found by
 *   reading a chapter rather than by running the scan: `**172.1**` in 03 is the
 *   rounding of what `soakTheValley` prints at `laneRule.min`
 *   (172.1046193453273), so the digit after the figure is a digit and the scan
 *   called a figure printed by the step that owns it missing. Every decimal a
 *   log carries is now asked for at the precision the chapter wrote it at, and
 *   `--owner` answers the rounding the same way, so the two questions cannot
 *   disagree about a figure.
 *
 * Usage: node tools/figurescan.js [chapter] [--all]
 *   chapter   the file under docs/ (default 07-art-audio-technical.md), with or
 *             without a leading `docs/`
 *   --all     every chapter in docs/
 *   --owner N --owner N ...   the other question, asked the other way round: for
 *             each figure given, which step of which log prints it and under
 *             which key. This is the question the scan above cannot answer, and
 *             the reason it only reports: a figure that is found *anywhere* in
 *             the logs is not a figure that is printed *by the step that owns
 *             the claim*. Two runs of one tree printed 372,297 and 372,298 for
 *             the pixels bluer than red, and 0.74 -- the share this chapter
 *             states -- is nowhere in any log at all, yet a substring search
 *             finds 0.74 in a frog's wind speed. Presence is not ownership.
 * Logs are read from /tmp/frutaria-*.log, which is what `all.sh` writes.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const args = process.argv.slice(2);
const all = args.includes('--all');
/* --owner=N and --owner N are the same request spelled two ways, and both are
   accepted: one is what a loop writes and the other what a hand types. */
const ownerOf = [];
for (let i = 0; i < args.length; i++) {
  const v = args[i] === '--owner' ? parseFloat(args[++i])
    : args[i].startsWith('--owner=') ? parseFloat(args[i].slice(8)) : NaN;
  if (!Number.isNaN(v)) ownerOf.push(v);
}
const which = args.filter(a => !a.startsWith('--'));

let logs = '';
const logFiles = fs.readdirSync('/tmp').filter(f => /^frutaria-.*\.log$/.test(f));
for (const f of logFiles) logs += fs.readFileSync(path.join('/tmp', f), 'utf8') + '\n';
if (!logs) { console.error('no /tmp/frutaria-*.log to read -- run the suite first'); process.exit(2); }

/* The other question, and the harder one. Every log line is one step's record,
   and a record is a tree of numbers under names, so a figure can be asked not
   "is it anywhere" but "who prints it, and under what key". A figure whose only
   owner is a step that does not own the claim is a figure the scan above calls
   printed and that nothing checks. */
if (ownerOf.length) {
  const want = ownerOf.slice();
  const owners = new Map(want.map(w => [w, []]));
  const near = new Map(want.map(w => [w, []]));
  const plain = new Map(want.map(w => [w, []]));
  for (const file of logFiles) {
    for (const line of fs.readFileSync(path.join('/tmp', file), 'utf8').split('\n')) {
      const cut = line.indexOf(' [');
      if (cut < 0 || !line.includes('{')) {
        /* Not every log is a record of numbers under names: `docs-sync` prints its
           verdicts and its censuses as sentences, and a figure it compares as a
           rounded integer is printed in one of those sentences. Asking only the
           JSON lines would say no step prints a figure the scan counts as printed,
           which is the disagreement this mode was extended to prevent, so a plain
           line is asked for the figure as text and named as one. */
        for (const w of want) {
          const bare = String(w).replace(/,/g, '');
          const dec = bare.includes('.') ? bare.split('.')[1].replace(/0+$/, '').length : 0;
          const forms = [bare];
          if (dec) { const t = Math.min(6, dec); forms.push(parseFloat(bare).toFixed(t)); }
          const re = forms.map(f => new RegExp('(?<![0-9.])' + f.replace(/\./g, '\\.') + '(?![0-9])')).find(r => r.test(line));
          if (re) {
            /* the window around the figure rather than the head of the line: a
               verdict line is long and the figure is usually near its end. */
            const at = re.exec(line).index;
            const from = Math.max(0, at - 46);
            plain.get(w).push(`${file}  ...${line.trim().slice(from, at + 52)}...`);
          }
        }
        continue;
      }
      const step = line.slice(0, cut);
      let rec;
      try { rec = JSON.parse(line.slice(line.indexOf('{'), line.lastIndexOf('}') + 1)); } catch (e) { continue; }
      const walk = (v, p) => {
        if (Array.isArray(v)) { v.forEach((x, k) => walk(x, p + '[' + k + ']')); return; }
        if (v && typeof v === 'object') { for (const k in v) walk(v[k], p ? p + '.' + k : k); return; }
        if (typeof v !== 'number') return;
        for (const w of want) if (Math.abs(v - w) < 1e-9) owners.get(w).push(`${file}  ${step}  ${w} = ${p}`);
        /* and the rounding the scan asks about, so the two questions cannot
           disagree: a figure the scan counts as printed because a step prints a
           longer number that rounds to it has to be answerable here too, or
           `--owner` says no step prints it while the scan says it is printed. */
        for (const w of want) {
          const bare = String(w).replace(/,/g, '');
          if (!bare.includes('.')) continue;
          const dec = bare.split('.')[1].replace(/0+$/, '').length;
          if (!dec) continue;
          const t = Math.min(6, dec);
          if (Math.abs(v).toFixed(t) === parseFloat(bare).toFixed(t))
            near.get(w).push(`${file}  ${step}  ${v} rounds to ${w} at ${p}`);
        }
      };
      walk(rec, '');
    }
  }
  for (const w of want) {
    const hits = owners.get(w);
    if (!hits.length) {
      const n = near.get(w);
      if (n.length) {
        console.log(`${w}: no step prints it exactly, but the scan counts it as a rounding of what these print --`);
        for (const h of n.slice(0, 3)) console.log('  ' + h);
        if (n.length > 3) console.log(`  ${n.length} places round to it, the first 3 above`);
      } else if (plain.get(w).length) {
        console.log(`${w}: no record prints it as a number, but these plain lines carry it --`);
        for (const h of plain.get(w).slice(0, 3)) console.log('  ' + h);
        if (plain.get(w).length > 3) console.log(`  ${plain.get(w).length} plain lines carry it, the first 3 above`);
      } else console.log(`${w}: no step prints it`);
    } else for (const h of hits.slice(0, 8)) console.log(h);
    if (hits.length > 8) console.log(`${w}: ${hits.length} places carry it, the first ${8} above`);
  }
  console.log('\na figure is only checked by the step whose claim it is, and a name with');
  console.log('no line above it is printed by no step at all -- which is the question the scan cannot ask.');
  process.exit(0);
}

const files = all ? fs.readdirSync(DOCS).filter(f => f.endsWith('.md')).sort()
  : (which.length ? which.map(f => f.replace(/^docs\//, '')) : ['07-art-audio-technical.md']);

/* A bold span is not always one figure. "15.3-17.5" is a range written in one pair
   of stars, and the figure pattern below does not match it at all -- so a scan that
   only takes single figures under-counts, and its list is a floor and not a ceiling.
   Ranges are taken separately: every number inside such a span is asked for on its
   own, and the span is reported when either end is missing. */
const SPAN = /\*\*([0-9][0-9,\.]*[^*]{0,14})\*\*/g;
const NUM = /[0-9][0-9,\.]*[0-9]/g;

/* every spelling a run could print of one figure: as written, without the
   group commas, and with the trailing zeros a JSON number drops */
const spellings = (f) => {
  const bare = f.replace(/,/g, '');
  const out = new Set([bare]);
  if (bare.includes('.')) {
    const [a, b] = bare.split('.');
    let t = b.replace(/0+$/, '');
    if (t) out.add(a + '.' + t);
    out.add(bare.replace(/0+$/, '').replace(/\.$/, ''));
  } else out.add(bare);
  return [...out];
};

/* The other half of the same hole, and it was found by reading rather than by
   the scan: a chapter writes **172.1** and the step prints 172.1046193453273, so
   the token search -- which needs a non-digit after the figure -- called a figure
   printed by the step that owns it *missing*. `soakTheValley` prints the whole of
   `shoreWater`'s range over the bearings and 03 rounds both ends of it, and the
   scan reported both as unowned. So every decimal number a log carries is put
   into a set at each precision down to six places, and a figure is asked whether
   it is one of those roundings at its own precision. Integers are not asked this
   way: a log prints an integer exactly, and admitting 2,684 for a printed 2,683.6
   would let a coincidence stand in for a figure. */
const ROUNDED = new Set();
for (const tok of (logs.match(/[0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?/g) || [])) {
  if (!tok.includes('.')) continue;
  const v = Math.abs(parseFloat(tok.replace(/,/g, '')));
  if (!isFinite(v)) continue;
  const dec = Math.min(6, tok.split('.')[1].length);
  for (let d = 1; d <= dec; d++) ROUNDED.add(v.toFixed(d));
}
const roundsTo = (fig) => {
  const bare = fig.replace(/,/g, '');
  if (!bare.includes('.')) return false;
  const dec = bare.split('.')[1].replace(/0+$/, '').length;
  if (!dec) return false;
  return ROUNDED.has(parseFloat(bare).toFixed(Math.min(6, dec)));
};

const has = (fig) => spellings(fig).some(sp =>
  new RegExp('(?<![0-9\\.])' + sp.replace(/\./g, '\\.') + '(?![0-9])').test(logs))
  || roundsTo(fig);

let total = 0, printed = 0, multi = 0;
const missing = [], ranges = [];
for (const name of files) {
  const lines = fs.readFileSync(path.join(DOCS, name), 'utf8').split('\n');
  const seen = new Map(), spans = new Map();
  /* One pattern, and it takes every bold span: the numbers inside it are asked for,
     and the span is a range only when it carries more than one. The pattern this
     replaced asked for `**0.42**` and nothing else, so a figure written with its unit
     inside the stars -- `**7.05 s**` -- was taken by neither: the single-figure pattern
     needs the stars to close right after the number, and the span pattern threw the
     span away for carrying one number. Three crossing times in 03 were written that
     way, all three of them stale, and the scan called none of them missing. */
  lines.forEach((line, i) => {
    for (const m of line.matchAll(SPAN)) {
      const nums = m[1].match(NUM) || [];
      if (!nums.length) continue;
      if (nums.length === 1) {
        if (!seen.has(nums[0])) seen.set(nums[0], []);
        seen.get(nums[0]).push(i + 1);
      } else {
        if (!spans.has(m[1])) spans.set(m[1], []);
        spans.get(m[1]).push(i + 1);
      }
    }
  });
  for (const [fig, at] of seen) {
    total++;
    if (has(fig)) printed++;
    else missing.push({ file: name, fig, at });
  }
  for (const [span, at] of spans) {
    multi++;
    const nums = span.match(NUM) || [];
    const gone = nums.filter(n => !has(n));
    if (gone.length) ranges.push({ file: name, span, gone, at });
  }
}

console.log(`logs read: ${logFiles.length} files, ${logs.length} bytes`);
console.log(`bold figures: ${total}, printed by a current run: ${printed}, not printed: ${missing.length}`);
for (const m of missing) console.log(`  ${m.file}:${m.at.join(',')}  **${m.fig}**`);
console.log(`bold ranges: ${multi} spans carry more than one number, and ${ranges.length} of them have an end no run prints`);
for (const r of ranges) console.log(`  ${r.file}:${r.at.join(',')}  **${r.span}**  (missing ${r.gone.join(', ')})`);
console.log('\nwhat each one is (printed / history / stale) is a reader\'s question;');
console.log('a sentence that says "used to", "let go" or "after: none" is a record, not a claim.');