# HARD! HARD!

[![make.fun bounty](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/bigD90girth/hard-hard-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/bigD90girth/hard-hard-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

Entered in the make.fun bounty at
https://make.fun/bounty/best-curling-game-20261228-2125 — play it in the
browser at https://bigd90girth.github.io/hard-hard-curling/game/

Every curling game lets you sweep to make the stone go farther. This one
lets you sweep to make it turn.

Hold the brush below the running stone and the stone bends down the sheet.
Hold it above and the stone bends up. That is the whole trick, and it
changes every shot: a guard that was in the way becomes a door you can
steer around, and a takeout that was drifting wide can still be dragged
back onto the nose. The catch is stamina. Your sweepers are two people,
not a slider, and they tire. Spend them early on a stone that did not need
help and the last rock of the end runs naked.

The ice changes under you, too. Fresh pebble grips and the stone runs
fairly straight. Sixteen stones later the pebble is worn smooth and
everything curls late and hard, exactly when the end is being decided.
You can watch it happen: the lanes the stones actually run turn amber as
they wear, and a stone in a worn lane curls harder than one out wide.

Sweeping has a rhythm now. While the stone still has pace, hard brushing
in that window stacks a combo — let go and it drains away. Release the
throw in the white heart of the timing bar and it counts as perfect.
And when a stone stops a hand's width from counting, the game tells you
exactly how close it was, against the best stone already sitting there.
No fake near-misses. The number is the number.

8 ends · 8 stones a side · 5 shot calls · 6 rinks · 12 practice shots · 4 cameras

## How a shot works

Pick a call first — draw, guard, takeout, freeze, or raise — and the skip
puts the broom where that shot wants to finish. Move the mouse to move the
broom. Arrow keys set the weight, Q and E flip the turn so the stone curls
up or down the sheet. Then hold space: a needle sweeps across a timing
bar while your thrower slides out of the hack. Let go in the green and the
release is clean; the white stripe in the middle is perfect. Early is light, late is heavy, and both wobble.

Once the stone is away, the game is the brush. Hold the mouse beside the
stone — above it to bend up, below it to bend down — and the farther from
the stone you hold it, the harder they sweep. Sweeping also carries the
stone farther, the way it should. A and D work if you would rather keep
your hand on the keyboard.

## The match

Eight ends, eight stones each, hammer to whoever did not score, and a
blank end keeps the hammer where it is. The free guard zone is real: for
the first five stones of an end, an opponent guard between the hog line
and the tee cannot be removed. Break it and the position is restored and
your stone is burned, which stings the way it should. Stones that stop
short of the far hog line without touching anything come off too.

Across the sheet is a skip who thinks the way you do. The AI builds
candidate shots from the same five calls, runs every one through the same
physics you are playing on, and keeps the position it likes best. Club
skips try a handful of lines and miss like club skips. World skips try a
small phone book of them.

## The ladder

Six rinks, each with a named skip, quicker ice, and a sharper brain
opposite you. Pondside is a friendly club sheet. The House at World's End
is glass, and Ingrid Voss has seen your freeze before you have thrown it.
Beat a skip and their rink stays beaten; progress is saved in the browser.
There is also a local two-player mode, because curling arguments are
better settled in person, and twelve called practice shots — come-arounds,
hit-and-stays, a double, a freeze dead on the button — for the days you
just want to throw one perfect stone.

The overhead camera pushes in on its own as your stone nears the house,
so the bend happens big. C cycles the rest: broadcast, house close-up,
and a chase cam that rides with the stone. P pauses, M mutes the granite and the crowd,
H is help, R restarts.

## Running it

The game is plain static files with no network requests and no assets —
every pebble, pine, and crowd member is drawn in code. Serve the folder
and open `game/`:

```sh
python3 -m http.server 8080
# then http://localhost:8080/game/
```

Physics and rules are pure modules, so they test in node:

```sh
node tests/logic.test.mjs
```

Screenshot scenes are deterministic: `game/?shot=cover`, `?shot=aim`,
`?shot=house`, and `?shot=ladder`, with `&seed=` to change the dice.

<sub>Entered on [make.fun](https://make.fun/?ref=kk8gvjx9&utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>
