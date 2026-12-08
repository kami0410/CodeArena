# Contributing to Ashen Isles · CodeArena

Thank you for your interest in contributing! This project intentionally maintains **zero third-party runtime dependencies** (pure Node.js 22+ ES Modules + vanilla browser ES Modules).

## Before Submitting a PR

Run the full local verification suite:

```bash
npm test
node citystate/scripts/selftest.js
npm run test:props
node citystate/scripts/invariants.js 30
node scripts/invariants.js 10
```

## Ways to Contribute

1. **Add a New Arena Mode**
   - Implement a deterministic engine in `modes/<id>.js` exporting `{ id, name, tagline, description, tickRate, maxTicks, create, step, observe, isOver, result, snapshot, header, report, docs }` and register it in `modes/index.js`.
   - Add a renderer in `web/js/render/<id>.js` and register it in `web/js/render/index.js`.
   - Add built-in `bots/<id>/{rookie,veteran,opus}.js` (and optional `nn.js`).
   - Verify determinism, mirror fairness, and zero-NaN invariants via `npm test` and `node scripts/invariants.js 10 --mode=<id>`.

2. **Improve or Train Neural-Network Bots**
   - Use `npm run train:nn -- <mode>`, `npm run train:brawl`, or `npm run train:emperor`.
   - Add adversarial archetypes to `scripts/sparring.js` or `citystate/scripts/emperor-archetypes.js` to prevent overfitting.
   - Only submit updated weights that pass the held-out A/B gate with **0 errors / 0 timeouts** under the 30ms tick budget.

3. **Add Citystate Scenarios or Era Laws**
   - Scenarios live in `citystate/engine/scenarios.js` (remember to update `SCENARIO_COUNT` in `shared/achievements.js` and scenario count checks in `citystate/scripts/selftest.js`).
   - Era Laws live in `ERA_LAWS` inside `citystate/engine/constants.js` and must keep `'none'` 100% backward-compatible.

4. **Bug Fixes → Property Tests**
   - Whenever you fix an engine, AI, or storage bug, please add a randomized property test in `tests/props/` so it can never regress.
