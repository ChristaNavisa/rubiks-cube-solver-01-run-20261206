# Rubik's Cube Solver

[![Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/ChristaNavisa/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/ChristaNavisa/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206)

Entry for [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/c/rubiks-cube-solver-01-run-20261206) on make.fun.

The program is a two-phase (Kociemba) solver: phase 1 drives the cube into the subgroup G1 (twist = flip = slice = 0) with a depth-first search guided by pair pruning tables, and phase 2 finishes inside G1 with a second depth-first search guided by corner/slice and edge pruning tables. It searches deep enough to find about 20-move solutions instead of the house baseline's 22-move ones.

On the practice set it scores 598,884 (mean solution length 21.30 over 10 cubes), above the house baseline two-phase 1.0.0 at 585,405, with all 10 instances solved (verified with the kit's own checker).

## How it runs

`main.ts` (Node 22, stdlib `node:fs` and `node:path` only) reads each instance's `cube.txt` from `/input/<id>/` and writes its answer as `/output/<id>/solution.txt` — moves separated by spaces, each a face letter with `2` or `'`. No network, no clock, no randomness: the search is budgeted by node count only, so two executions write the same bytes.
