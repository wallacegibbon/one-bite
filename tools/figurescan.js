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
 * Two things the first version of this got wrong, and the spellings below are
 * why they are not wrong now:
 *
 *   a log prints a JSON number, so `0.180` in a chapter is `0.18` in a log and
 *   a literal search called it missing. Trailing zeros are tried both ways.
 *   A bare substring search calls `0.18` found inside `0.181`, which is a
 *   different number, so every candidate is matched as a whole token.
 *
 * Usage: node tools/figurescan.js [chapter] [--all]
 *   chapter   the file under docs/ (default 07-art-audio-technical.md)
 *   --all     every chapter in docs/
 * Logs are read from /tmp/frutaria-*.log, which is what `all.sh` writes.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');
const args = process.argv.slice(2);
const all = args.includes('--all');
const which = args.filter(a => !a.startsWith('--'));

let logs = '';
const logFiles = fs.readdirSync('/tmp').filter(f => /^frutaria-.*\.log$/.test(f));
for (const f of logFiles) logs += fs.readFileSync(path.join('/tmp', f), 'utf8') + '\n';
if (!logs) { console.error('no /tmp/frutaria-*.log to read -- run the suite first'); process.exit(2); }

const files = all ? fs.readdirSync(DOCS).filter(f => f.endsWith('.md')).sort()
  : (which.length ? which : ['07-art-audio-technical.md']);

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

const has = (fig) => spellings(fig).some(sp =>
  new RegExp('(?<![0-9\\.])' + sp.replace(/\./g, '\\.') + '(?![0-9])').test(logs));

let total = 0, printed = 0, multi = 0;
const missing = [], ranges = [];
for (const name of files) {
  const lines = fs.readFileSync(path.join(DOCS, name), 'utf8').split('\n');
  const seen = new Map(), spans = new Map();
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/\*\*([0-9][0-9,\.]*)\*\*/g)) {
      if (!seen.has(m[1])) seen.set(m[1], []);
      seen.get(m[1]).push(i + 1);
    }
    for (const m of line.matchAll(SPAN)) {
      const nums = m[1].match(NUM) || [];
      if (nums.length < 2) continue;                       // one figure, already asked
      if (!spans.has(m[1])) spans.set(m[1], []);
      spans.get(m[1]).push(i + 1);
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