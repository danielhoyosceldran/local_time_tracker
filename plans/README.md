# Animation plans

Written by `improve-animations` on 2026-12-19, at commit `ea1b3d2`. The earlier
circular/orange-disc reveal for the timer tile was dropped at the product owner's
request (its commits were undone before being pushed).

| # | Plan | Severity | Status |
| --- | --- | --- | --- |
| 001 | [Slide the timer tile between "timer" and "add interval"](001-timer-tile-slide.md) | MEDIUM | DONE |

## Execution order

001 alone; no dependencies.

## Result

Executed in ada4bb8. The browser check found that the fixed 280 ms queue timer
could fire while a slow frame kept the slide running (Angular then dropped the
moving faces), and that an entering face alone was not clipped. Fixed in
85df9ac: a mid-slide click waits for the slide animations to finish, and the
tile clips while any face moves. Measured in Chrome: 1/2/3/4 rapid clicks end on
the right face; 247 frames, 0 unclipped, 0 with a gap; median frame 16.7 ms.
