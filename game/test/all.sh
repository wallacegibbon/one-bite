#!/usr/bin/env bash
# Run every non-screenshot test; exits non-zero if any of them fails.
cd "$(dirname "$0")/../.."
fail=0

# The suites used to run one after another, which paid for all of them: 8m03s on
# this tree. `docs-drift` has since been cut from 2m54s to 1m06s by running its
# fifty-four table injections four at a time in a copy of the chapters each, so
# what is left is `input` (2m27s) and `play` (1m47s), and they are not the same
# kind of work either.
#
# What the measurement says, and why the schedule is shaped the way it is:
#   - `docs-drift` is the only suite that computes. It used to be the whole run's
#     longest pole at 2m54s; it is now 1m06s and no longer sets the pace.
#   - `input` is the opposite. It spends 2m30s of wall time on **2.2 seconds of
#     CPU**, because it waits for the world to live about 40 seconds of game time
#     and the page hands it 0.4-0.7 of a world-second per wall-second -- measured
#     at 13.6 fps idle and 7.7-9 fps while it holds a key, and the frame rate does
#     not move with the viewport (13.6 at 900x560, 16 at 320x200), so it is not
#     pixels. Its wall time is the machine's frame rate, and it takes almost no CPU
#     from anything running beside it.
#   - `play` holds ceilings on wall milliseconds, and those are figures of the
#     machine: fired beside the computing suites `usPerColumn` read 4.3 against the
#     4 it is held to and the check went red with nothing in the game changed.
# So the suite that computes runs beside the ones that only wait, and `play` gets
# the wave whose only neighbour is the short ones.
#
# Concurrency is bounded, and that is not a formality: fired nine at once,
# `docs-drift` went from 2m54s to 5m19s, because the suites beside it were taking
# the CPU it budgets each frame's meshing with.
#
# What may not run together is one chain and only one: `docs-drift` plants drift
# into the chapters and `docs-sync` is the check that has to report it, so
# `docs-sync` runs to completion before `docs-drift` is let go. Everything else is
# independent -- `docs-drift` and `shots.js` are the only suites that write to the
# tree at all, and `shots.js` is not in here -- so each keeps its own log and its
# own verdict file and nothing else.
#
# The seconds each suite took are printed beside its verdict: this file used to say
# only which run was slow, and a timeout that is about to be hit is invisible until
# it is hit. Those seconds now include whatever ran beside the suite, so a suite
# that went slow under this schedule shows up as a slow number rather than a mystery.
VERDICTS=/tmp/frutaria-verdicts
rm -rf "$VERDICTS"; mkdir -p "$VERDICTS"

run() {
  local name=$1 tmo=${2:-260} t0=$SECONDS
  if timeout "$tmo" node "game/test/$name.js" >"/tmp/frutaria-$name.log" 2>&1; then
    printf 'PASS  %ss\n' "$((SECONDS - t0))" >"$VERDICTS/$name"
  else
    printf 'FAIL  %ss\n' "$((SECONDS - t0))" >"$VERDICTS/$name"
  fi
}

# the chain first, and alone: the checker has to see the chapters as they are
run docs-sync 60

# Wave one: the suite that computes, beside the ones that only wait. `input` is
# given more than it measures because its wall time is a frame rate rather than a
# cost; its own inner guards -- the page's 120 s to come up, the 60 s a `sim` wait
# is capped at -- are what catch a page that has stopped, and this timeout only
# catches one that has stopped for good.
run docs-drift 600 &
run input 420 &
run save 300 &
run upgrade 220 &
run lang 220 &
wait

# Wave two: `play` with the short ones beside it, and node-smoke finished in the
# first seconds of it, so the clock its ceilings are measured against is nearly quiet.
run play 900 &
run node-smoke 60 &
run probe 60 &
run reach 60 &
wait

for s in node-smoke probe reach docs-sync docs-drift play save upgrade input lang; do
  printf '%-14s%s\n' "$s" "$(cat "$VERDICTS/$s")"
  if ! grep -q '^PASS' "$VERDICTS/$s"; then
    fail=1
    # The head of a log is the least useful part of a failure. Every suite here
    # prints its record as it goes and its verdict at the END: the checks that
    # went red, and for the ones that cannot finish, the throw and the stack that
    # stopped them. Printing the first twelve lines -- which is what this did --
    # showed a reader the first twelve steps of a suite that had run two hundred,
    # and hid the one line that said what happened. A run that failed this way was
    # reported as a failure with no red check and no error anywhere in what was
    # printed, which reads as a harness bug and is not one. So: the red checks,
    # then the tail, which is where the answer is.
    log="/tmp/frutaria-$s.log"
    red=$(grep -c '^CHECK FAILED' "$log" 2>/dev/null || true)
    echo "  [$red check(s) red]"
    grep '^CHECK FAILED' "$log" 2>/dev/null | cut -c1-200
    grep -n 'RUN ABORTED' "$log" 2>/dev/null | head -3
    tail -25 "$log" 2>/dev/null | cut -c1-200
  fi
done
exit $fail