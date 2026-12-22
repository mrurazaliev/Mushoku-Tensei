# Ruinsong

A single-player destruction sandbox: a mage in a long blue coat, a ruined castle on a floating island, six spells and 650 breakable stones.
Three.js, React, TypeScript, Rapier physics, Vite. Every texture, model, sound and effect is generated in code.

## Run

Needs Node 22 or later.

```sh
npm install
npm run dev       # development server
npm run build     # type-check, then write one self-contained dist/index.html
npm run preview   # serve the build
npm run smoke     # headless check of all spells and rebuild (needs `playwright` resolvable, see below)
```

`scripts/smoke.mjs` drives the built game in Chromium. Playwright isn't a dependency; use a global install with
`NODE_PATH=$(npm root -g) npm run smoke`. `scripts/smoke-all.sh` runs the same checks in three browsers at once.
Add `--shots` to save screenshots to `shots/`. `scripts/mend.mjs` checks that rebuilding mid-collapse restores every stone.

## Controls

| Input | Action |
| --- | --- |
| W A S D, mouse | Move, aim |
| Space, Shift | Jump, dash |
| 1 to 6, wheel, or the spell bar | Choose a spell (press its key again to cast) |
| Left click | Cast |
| Right click or Q | Lock on to a ruin |
| R | Rebuild the ruins |
| G, M, H | Graphics quality, sound, controls panel |

Touch devices get a drag-to-move, drag-to-aim layout with buttons. If a page blocks mouse capture, the game falls back
to steering with the visible cursor, turning when it nears an edge.

## Layout

```
src/
  main.tsx                entry
  game/   Game.ts         loop, camera, aim, lock-on, resources, adaptive resolution
          Player.ts       kinematic character: run, jump, dash
          Input.ts        keyboard, pointer lock and fallback, touch
          audio.ts        synthesised sound effects
  world/  Ruins.ts        ruin blueprints (add structures here)
          masonry.ts      carved stone shapes, chipping, stone shader, outlines
          Destruction.ts  stones, support solver, shatter / slice / dissolve, rebuild
          Terrain.ts      island mesh, painted ground shader, scorch map
          Foliage.ts      grass, wildflowers, trees, shrubs, mountains, distant islands
  spells/ spells.ts       the six spells: cost, cooldown, behaviour (tune here)
  vfx/    Particles.ts    GPU particles
          Effects.ts      sigils, golden seals, judgment columns, bolts, orbs, katana cuts, shockwaves
  hero/   sculpt.ts       lofted, skinned surface builder
          body.ts         the mage, staff and katana, sculpted from curves
          Hero.ts, Cloth.ts   skeleton, animation, face, coat tails and scarf
  render/ Pipeline.ts     HDR, bloom, god rays, impact frames, grading
          toon.ts, Sky.ts, shared.ts
  ui/     App.tsx, icons.tsx, store.ts, styles.css
```

## How destruction works

- Standing stones are fixed bodies, so untouched ruins cost the physics engine almost nothing.
- A spell releases, launches, splits, slices or dissolves the stones it reaches. Heavy falling stones knock others loose.
- After each hit a support solver walks the contact graph and drops whatever no longer has something beneath it.
  Arches need every crown stone; long beams need support under their centre.
- Katana cuts split each stone along the actual blade plane, with wedge colliders to match.
- While the ruins rebuild, support checks wait until every stone is home.
- Rubble has a fixed budget (420 pieces in High, 170 in Performance). Old pieces sink away first.
