#!/usr/bin/env bash
# Run every non-screenshot test; exits non-zero if any of them fails.
cd "$(dirname "$0")/../.."
fail=0
# The seconds each suite took are printed beside its verdict: this file used to say
# only which run was slow, and a timeout that is about to be hit is invisible until
# it is hit. `docs-drift` was the one that was -- it runs `docs-sync` sixty times
# over, and on a loaded machine it took 2m56s against the 180 it was given, so a
# green run and a red one were a matter of what else was running.
run() {
  printf '%-14s' "$1"
  local t0=$SECONDS
  if timeout "${2:-260}" node "game/test/$1.js" >/tmp/frutaria-$1.log 2>&1; then
    echo "PASS  $((SECONDS - t0))s"
  else
    echo "FAIL  $((SECONDS - t0))s"; sed -n '1,12p' "/tmp/frutaria-$1.log"; fail=1
  fi
}
run node-smoke 60
run probe 60
run reach 60
run docs-sync 60
run docs-drift 600
# the day-long steps in play.js take minutes on a loaded machine (8 min at a
# load average of 38, 1.5 min idle), and killing the run mid-step loses every
# number it had collected: the timeout has to be wider than the slowest machine
run play 900
# docs-drift is the same argument and worse than it was: sixty runs of docs-sync,
# and a kill part-way through leaves the chapters carrying planted drift, because
# that file only puts back what it touched at the end of a run that reached the end.
run save 300
run upgrade 220
run input 300
run lang 220
exit $fail