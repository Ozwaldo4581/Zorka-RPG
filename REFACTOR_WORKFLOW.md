# Zorka-RPG — Refactor Workflow

This evidence-gated process supplements [AGENTS.md](AGENTS.md). Use it for structural changes, legacy cleanup and performance work. Do not turn a small ordinary feature or bug fix into a comprehensive refactor. Historical Arcade/multimode scenarios are not current RPG acceptance requirements.

## 1. Reconcile the current contract

Compare the affected implementation, active UI, tests, build configuration, live architecture/design documentation and relevant Git history. Classify disagreements as implementation bugs, stale tests, stale documentation, dormant/legacy behavior or unresolved product decisions. Resolve the smallest relevant ambiguity before changing structure; ask the developer about a material design choice rather than choosing a new mechanic unilaterally.

Current scope: Adventure is the sole gameplay route and Options is the supported configuration route. The bounded world has nine sectors with the active starter population in Sector 1. Preserve shared entity contracts, persistent progression, Game-owned encounters and canonical collections, derived indexes, and presentation/authority separation. Retained legacy mode code or tests do not imply those modes should be enabled. See [ARCHITECTURE_OVERVIEW.md](ARCHITECTURE_OVERVIEW.md) for the current technical reference.

## 2. Establish correctness and a build baseline

Record the exact branch/commit, relevant local changes, dependency installation status and results of the existing focused/broad suite and production build. For a clean environment use `npm ci`; use `node --test` for the full Node test suite and `npm run build` for Vite. Do not rely on historical test counts. Note browser/registry/environment limitations explicitly.

For each relevant failure:

1. Identify the asserted behavior and actual outcome.
2. Compare implementation, current design and commit history.
3. Decide whether the test or implementation is stale or incorrect.
4. Make the smallest justified correction, preserving intentional mechanics.
5. Run the focused test and broader suite affected by the seam.
6. Verify affected browser behavior in development and production as appropriate.

Do not weaken a regression assertion merely to obtain a pass. Proceed with structural work only when the affected behavior is understood, remaining unrelated failures are documented, and relevant execution/build behavior is trustworthy.

At the documentation review snapshot `2fd424c`, the previously reported 227/229 result included two stale tests (Specter pre-death Scrap recovery and Scrap Magnet range) and a Rosebud production packaging warning. Recheck the current branch: these are baseline findings, not permanent expected failures. See the technical overview for the evidence and intended behavior.

## 3. Establish performance evidence if performance is a goal

Do not choose an optimization from static inspection alone. Reproduce relevant Adventure browser scenarios using comparable hardware, browser settings, viewport, sector, camera state and gameplay conditions. Examples:

| Scenario | What to observe |
| --- | --- |
| Fresh Sector 1 combat | Ordinary control, movement responsiveness and baseline frame time |
| Populated combat sector | NPC targeting, population reconciliation, entity counts |
| Projectile/missile-heavy combat | Collision queries, projectile lifetime, detonation ordering |
| Dense asteroid/satellite/Scrap scene | Spatial queries, destruction/replacement, collection and GC |
| Sector hallway and shop approach | Area transition/collision, modal input, camera/minimap and return to combat |
| Death and world rebuild | Cleanup, stale callbacks, profile continuity and recovery Specter handoff |
| Touch/controller where relevant | Input response, HUD intent priority and held-state release |

Record approximate entity counts, average/worst frame time, visible hitching, allocation/GC behavior where practical and the hottest profiled functions. Repeat the same relevant scenario before/after. Use existing browser tools before building custom benchmark infrastructure. If reproducible profiling is unavailable, describe the limitation and avoid claiming a performance improvement.

## 4. Maintain and re-rank a candidate backlog

For each candidate record the problem and concrete evidence; category (correctness, architecture, performance, readability or maintainability); separate 0–5 performance/readability/modularity benefit estimates; 0–5 risk; effort (XS/S/M/L/XL); confidence (measured/strongly evidenced/plausible/speculative); dependencies; and stop condition.

At the start of each cycle, re-rank by correctness risk, measured performance impact, benefit-to-risk, coupling reduction, cognitive-load reduction and effort, in that order. Prefer work that enables better evidence. A prior ranking is not an approved roadmap. Defer candidates without sufficient benefit.

## 5. Plan only the next one to three related slices

For each slice specify:

- Goal: the actual problem and evidence.
- Ownership seam: canonical owner, dependencies, derived state and consumers.
- Invariants: behavior, ordering, saved data, controls and presentation that must remain unchanged.
- Success criteria: observable improvement.
- Verification: syntax/import checks, focused and broader tests, build and specific browser scenarios; profiler comparisons when relevant.
- Stop/rollback condition: evidence requiring revision or abandonment.

Ask before a broad refactor. Preserve single destruction, single reward, same-frame removal, missile detonation ordering, aim-lock cleanup, area-index synchronization, canonical collection authority and stale-session guards. For persistence, preserve supported schema/slots and distinguish persistent from transient state.

## 6. Implement and verify one slice

Make the smallest complete edit at the authoritative ownership seam. Do not introduce unrelated cleanup or duplicate canonical state. Keep `Game` as the match coordinator unless a justified extraction is explicitly approved; entities own entity state, physics stays stateless and presentation consumes gameplay truth.

For legacy cleanup, audit all references (including HTML, dynamic imports, assets, tests, browser globals, persisted fields and production bundle). Preserve behavior before deleting files. For input or browser-default handling, test right-click gameplay, drag suppression, editable/intentional-selection exceptions, menu actions, touch and startup initialization in development and production. Check for missing-file requests and new console errors.

Run applicable checks:

```sh
node --check path/to/changed.js
node --test test/relevant-file.test.js
node --test
npm run build
```

Use `npm run dev` and `npm run preview` separately to exercise relevant browser behavior. Record what actually ran and what could not be verified. Stop if correctness is uncertain; do not stack further refactors on an unverified slice.

## 7. Evaluate changes

For performance work, rerun the same baseline and compare frame time, allocation/GC, hot-function time and relevant throughput.

- Clear improvement: retain if complexity and correctness are acceptable.
- Neutral: retain only for independently sufficient readability or modularity benefit.
- Regression: revise or revert.
- Inconclusive: collect better evidence; do not stack additional optimizations.

For non-performance refactors, evaluate the stated ownership/readability benefit and verify unchanged behavior. Avoid implying that architectural cleanup automatically makes the game faster.

## 8. Reassess and document

After each accepted slice, re-rank the backlog. Check whether the suspected hotspot or ownership problem still exists, whether new coupling appeared and whether proposed abstractions remain justified. Update only affected live documents: ownership, dependencies, behavior and removed legacy paths. Keep historical migration evidence explicitly historical. Report the diff, actual verification, remaining risks and next smallest useful slice. It is valid to leave candidates unimplemented.
