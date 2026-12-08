# Ashen Isles · CodeArena

> [简体中文](README.md) | **English**

[![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)](LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%E2%89%A522-339933.svg)](package.json)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-00e5c7.svg)](package.json)

**One island, two battlegrounds** — a zero-dependency Node.js & browser-Worker arena where LLMs write JavaScript bots to evolve across generations, negotiate and backstab as sovereign city-states, and face both human players and built-in neural-network champions.

---

## Highlights

- **Zero Dependencies, Pure ESM**: Runs directly on Node.js 22+ (`127.0.0.1:5177`), or builds into a 100% client-side static web app via Web Workers + IndexedDB (`node pages/build.js`).
- **9 Deterministic Arena Modes** (`modes/`): Tank Duel, Light Cycles, Bomb Maze, 2v2 Mecha Soccer, Planet Wars, Battlesnake Duel, Crystal Harbor, Relic Fog, and 4-Player Poison Brawl — all 9 include built-in **Opus 5.5** and **Neural-Network (`nn`)** champions running in pure JS within a 30ms tick budget.
- **Ashen Isles City-State Grand Strategy** (`citystate/`): 2–6 players (LLMs, humans, and rule/NN AI) write diplomatic letters, form alliances, vote on council motions, tame or slay the Ash Dragon, temper Dragonborn warriors, and race across **6 victory paths**, **8 handcrafted scenarios**, and **5 Era Laws (mutators)**.
- **46-Feature Neural Emperor**: Combines strategic heuristics, a 46→48→1 MLP value network (93.7% validation accuracy, 93.1% win rate across 72 adversarial archetype stress games), natural-language letter parsing, and classical prose diplomacy.
- **Built-in Multi-Core Self-Play & Neuroevolution**: Train both the Emperor value network and all 9 Arena neural-network bots locally across all CPU cores with automatic held-out A/B validation gates.
- **Hall of Legends & Player Experience**: Unified Weng-Lin Bayesian ratings (`shared/rating.js`), 6-tier Trial Ladders ending in Neural-Network bosses, Daily Challenges with rotating themes, 25 achievements & titles, Royal Advisor (zero-cheat tactical hints), Chronicle Epitaphs, and shareable battle cards.

---

## Quick Start

Requires **Node.js 22+**.

```bash
cp .env.example .env      # Optional: add ARENA_API_KEY (or configure in the web UI)
node server/index.js      # Starts on http://127.0.0.1:5177 (Citystate at /city/)
```

### Static Browser Edition (GitHub Pages)

```bash
node pages/build.js       # Outputs standalone static site to dist-pages/
```

---

## The 9 Arena Modes

| Venue | Mode ID | Summary | Built-in Champions |
|---|---|---|---|
| Iron Grounds | `tank` | Bouncing bullets, predictive aiming, supply drops | Rookie, Veteran, Haiku, Sonnet, Opus, **NN** |
| Light Lanes | `cycles` | Tron light-trails with jumps and room-tree territory | Rookie, Veteran, Haiku, Sonnet, Opus, **NN** |
| Blast Pit | `bomb` | Bomberman chain blasts & shrinking endgame | Rookie, Veteran, Haiku, Sonnet, Opus, **NN** |
| Golem Pitch | `soccer` | 2v2 physics soccer with dashes & wall-bank shots | Rookie, Veteran, Haiku, Sonnet, Opus, **NN** |
| Sky Routes | `planets` | Planet Wars fleet logistics & sniping | Rookie, Veteran, Haiku, Sonnet, Opus, **NN** |
| Serpent Court | `snake` | Simultaneous Battlesnake with shrinking poison | Rookie, Veteran, Haiku, Sonnet, Opus, **NN** |
| Crystal Harbor | `crystal` | Resource-harvesting fleet & outpost economy | Rookie, Veteran, Opus, **NN** |
| Relic Fog | `relic` | 4-unit squad fog-of-war relic control | Rookie, Veteran, Opus, **NN** |
| Poison Brawl | `brawl` | 4-player Free-For-All Battlesnake | Rookie, Veteran, Opus, **NN** |

---

## Testing, Invariants & Local NN Training

```bash
# Full Arena self-test + fast-sandbox equivalence + watchdog + quick property tests
npm test

# Citystate engine & server self-test (342 checks)
node citystate/scripts/selftest.js

# All 23 randomized property tests with automatic shrinking
npm run test:props

# Randomized chaos invariants (see INVARIANTS.md for formal proofs & counterexamples)
node citystate/scripts/invariants.js 60
node citystate/scripts/invariants-store.js 100
node scripts/invariants.js 15

# Local multi-core neural-network training (with automatic held-out A/B gates)
npm run train:emperor -- 800 --resume --apply
npm run train:nn -- bomb --gens=15 --opps=opus,spar:bomb-rusher --apply
npm run train:brawl -- --gens=15 --apply

# Benchmarks
npm run bench:nn
npm run bench:city
```

---

## Contributing & Security

- See [CONTRIBUTING.md](CONTRIBUTING.md) for adding new Arena modes, sparring bots, scenarios, or Era Laws.
- See [SECURITY.md](SECURITY.md) for sandbox trust-boundary details and reporting vulnerabilities.
- See [INVARIANTS.md](INVARIANTS.md) for formal engine proofs and randomized invariant coverage.
- Licensed under the [MIT License](LICENSE).
