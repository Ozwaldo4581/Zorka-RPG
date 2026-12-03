# Open World Integration acceptance

Development branch `codex/open-world-topology`. Reviewed against the pre-integration `main` at `3076bb4` and original Zorka at `b51cfe2`. The original checkout served as the read-only geography and encounter reference. The [implementation PR #69](https://github.com/Ozwaldo4581/Zorka-RPG/pull/69) merged into `main` at `9b8e698`.

## Final project-owner acceptance

The project owner accepted the Open World Integration milestone. Single-player Adventure worked satisfactorily in owner playtesting. The production itch.io build connected through an account-free Cloudflare Quick Tunnel, four browser clients joined the same room simultaneously, and all gameplay checks exercised in the initial owner multiplayer playtest passed.

Testing with independent remote computers and internet connections remains outstanding. Maximum-density multiplayer pacing is below target in the measured runs and remains open. Heavy-load BBG restoration timing and physical-device coverage also remain open. Single-player and multiplayer performance optimization will be handled in future development. [Working Quick Tunnel setup](COOP_PLAYTEST.md#account-free-cloudflare-quick-tunnel)

## Implementation slices

| Slice | Delivered |
| --- | --- |
| 1. Shared topology | One nine-sector definition, connected world geometry, and unrestricted normal entrances |
| 2. Live-world cutover | Adventure starts and respawns in Sector 1, retains both asteroid fields, and uses the upper-left consolidated shop |
| 3. Regional populations | Shared NPC counts and levels, sector-aware snapshots, world timing, and personal death without a world reset |
| 4. Player-specific shortcuts | Original Blue, Green, and Magenta routes with per-pilot collision, presentation and progression |
| 5. BBG encounter | One seven-defender formation, original scaling and artwork, normal RPG rewards, and five-minute world cooldown |
| 6. Integration verification | Full branch review, solo and co-op verification, sustained network measurements, and dense snapshot correction |

## Acceptance checklist

Verified means the cited behavior was exercised through a test, a production browser, or a direct reference comparison. The physical-device and internet-tunnel checks have their own rows.

| Requirement | Status | Evidence |
| --- | --- | --- |
| Original nine 9,600 × 5,400 sectors, positions, eight normal and three shortcut hallways, 22 entrances, cover, obstacles and spawn exclusions | Verified | Direct comparison of the two world factories matched 20 areas, 264 wall segments, 140 interior segments, 25 exclusions and all doorway geometry |
| Seamless travel in both directions with level-zero pilots, including movement, swept collision, membership, wall indexes and minimap | Verified | Topology regressions cover every normal doorway, collision categories and map projection. Production-browser flight provides end-to-end coverage |
| Sector 1 has zero ordinary hostiles, both original asteroid fields, and the central starting and respawn locations | Verified | Adventure runtime, regional population and personal respawn tests |
| Asteroid orbits, fragmentation, replacement and Scrap generation or collection | Verified | Adventure runtime and RPG Scrap/orbit regressions cover both fields, valid orbit geometry, fragmentation, replacement, drops, pickup and Scrap Magnet |
| Both 33% Spraak triggers and sector-owned levels, including level one in Sector 1 | Verified | Regional and starter tests exercise spawn and destruction triggers, chance and level boundaries. Spraak tests cover roaming, chase, hook, charge, dash, contact damage, HP and XP |
| Upper-left Adventure shop with Weapons, Utilities and Ship Modifications | Verified | Production browser exercises the shared overlay. Shop tests cover tabs, original prices, eligibility, equipment selection and authoritative transactions |
| Shop momentum, hazard damage, continued simulation and range or eligibility close | Verified | Production browser and shop state regressions cover opening in flight, combat or hazards during shopping, and closing when ineligible |
| Keyboard, controller and touch shop workflows | Verified | Chromium uses keyboard events, a simulated controller, and injected touch events. Physical-device coverage is listed separately |
| Removed Sector 0 terminals, Space Bar, combat gates and Buy a Round escalation | Verified | No active Sector 0 or escalation route in runtime, shop DOM or protocol. Legacy encounter values round-trip as profile data |
| Exact ordinary NPC counts and levels, totaling 63 across Sectors 2–8 with population independent of pilots and levels | Verified | Regional tests assert counts, levels, active-world sharing, legacy save independence and zero ordinary Sector 9 NPCs |
| One ordinary replacement after 30 seconds, no overspawn, and continued deadlines in inactive sectors or an empty host | Verified | Controlled-clock regional tests, real transport tests with zero connected pilots, and repeated replacement during the sustained run |
| Spraaks and Specters excluded from ordinary populations | Verified | Regional tests construct both special enemy types and verify canonical removal and deadline isolation |
| Solo and co-op world continuity through death, including existing NPC and BBG timers, Scrap loss, progression and recovery Specter | Verified | Solo and co-op lifecycle tests and browser runs cover preserved enemies, asteroid state, purchases, recovery, Sector 1 respawn and protection |
| Disconnection, reserved-seat resume, expiration and fresh admission preserve the host world | Verified | Real WebSocket regressions exercise seat takeover and expiry, entity retention, ordinary respawn while empty and BBG restoration after expiry |
| Original Blue, Green and Magenta geography, color, opposite-side proximity trigger and bidirectional travel | Verified | Direct reference comparison, topology regressions and production-browser shortcut checks |
| Personal access, per-pilot collision and rendering, high-speed and Phase Shifter restriction, and authoritative co-op operation | Verified | All three phased shortcuts tested at speed. Tests cover a locked follower and forged ownership or position. Browser and presentation checks compare separate pilots |
| Solo slot persistence and compatibility, co-op session persistence through death and resume, and fresh locked pilots | Verified | Legacy profile normalization, independent slot tests, browser reload, and real WebSocket resume |
| Sector 9 seven original anchors, cover and artwork, level 20, aggression 1 and budget 29 | Verified | Reference geometry and artwork comparison, BBG tests, and production browser artwork and attacks |
| BBG partial and final defeat, standard credit and rewards, no individual replacement, all seven restored together | Verified | Solo and co-op BBG tests cover simultaneous kills, canonical removal, shared health, block-and-retry at anchors, inactive sectors and no duplicate rewards or restoration |
| BBG world continuity, including other sectors, individual death, reconnect, and no global victory or forced transition | Verified | BBG and co-op lifecycle tests plus production Chromium. Controlled-clock and sustained results are in the playtest record |
| Shared multiplayer world, selective area simulation and sector-scoped sync with multiple pilots | Verified | Recipient snapshots, real transport, full-route flight and sustained test. Stable IDs, stale entries, aim locks, shot owner references, effects and resynchronization are covered |
| Existing co-op framework, host authority, 128 KiB cap and backpressure | Verified | Protocol 7 still uses the private WebSocket host and Game. Dense transport regression, event-ack tests and sustained maximum-density samples cover the correction |
| Smooth delivery at the 30 snapshots/sec target under sustained maximum density | Incomplete | Default-density loopback held about 30 snapshots/sec. The final maximum-density repeat ranged from about 5.8–22.3 snapshots/sec across delay profiles and combat placements. Maximum-density performance remains open for future optimization |
| Physical gamepads, touch hardware and broader browser/device matrix | Implemented but not fully verified | Chromium simulated a controller and injected touch input. Playtesting on physical devices remains open |
| Production itch.io connectivity through an account-free Quick Tunnel, with four simultaneous browser clients | Verified | Project-owner playtesting confirmed that four browsers joined one room and all exercised gameplay checks passed |
| Co-op between independent remote computers and internet connections, including sustained load and real WAN performance | Implemented but not fully verified | Owner testing confirmed tunnel connectivity and four browser clients in one room. Independent-network testing remains outstanding |
| Optional separate New Game Plus world and BBG completion rewards | Intentionally deferred | Outside the milestone |
| Persistent online accounts, cross-session co-op progression, database infrastructure, public deployment, backend migration, MMO infrastructure and equipment loot | Intentionally deferred | Outside the milestone |

## Automated and browser results

- All changed JavaScript passed syntax checks. The focused run passed 114 tests. The full run passed 294 tests. The untouched `origin/main` baseline passed 267 tests and the original Zorka geometry, wall, minimap and encounter suite passed 79. The production build passed with and without a local co-op endpoint.
- Production Chromium flew each 4,000-unit hallway end to end in solo and co-op, once in each direction between Sectors 1 and 9. All three shortcut hallways were also flown end to end in both directions after their far-side unlock. The harness placed pilots at the approach to each hallway, then let the simulation fly and transition rooms. Solo used a level-zero profile and co-op verified the touring pilot was still level zero. The second co-op pilot remained locked at each shortcut. The co-op browser also decoded a dense Sector 8 frame during the test.
- Keyboard, simulated Xbox-style controller and touch opened the shop in both modes. Browser checks covered the three tabs, purchases and primary selection, coasting and damage during shopping, a second pilot fighting elsewhere, and automatic closure on leaving range.
- A 15m 01s transport run and 4m repeat on the final simulation revision measured maximum-density four-pilot scenarios. Separate one-, two- and four-pilot probes covered 60–75 seconds each. The real-time empty host restored BBG at 300.019 seconds. The largest observed frame was 108.7 KiB, with zero rejected frames and zero unexpected disconnects after the transport correction. [Full network measurements](COOP_PLAYTEST.md#slice-6-milestone-verification)

## Corrections and branch review

- A sustained Sector 8 fight at maximum density disconnected four clients on protocol 6 after an outbound frame exceeded 128 KiB. An accelerated reproduction captured a 133,061-byte snapshot with 87 ship records, 229 asteroid records, 182 hazards and a 96-event history. Protocol 7 packs large frames by sharing common record fields and repeated strings. The captured snapshot packs to 74,681 bytes before event-history reduction. Recipient ACKs also stop previously consumed events from being serialized. Neither change prunes current gameplay entities or increases the cap.
- Spraak overlap damage still checked inactive sectors after the world expanded. It now checks only active sectors and uses their existing ship indexes. Roaming finds the same nearest eligible asteroid in one pass, retaining the first equal-distance candidate. Regression tests exercise inactive versus active contact and tie behavior.
- The backpressure test inherited a fixed wait from `main`. During parallel verification it occasionally asserted before the third snapshot arrived. It now waits for actual saturation, then verifies the healthy recipient continues before the paused recipient acknowledges. The assertion on the four-frame window is preserved.
- The branch review covered the world factory, Adventure startup and shops, profile compatibility, shared combat lifecycle, co-op transport and presentation. Profile storage keys and the private backend remain in use. Dormant legacy victory and New Game Plus scaffolding has no active Adventure route. The old mode IDs and asset paths are compatibility surfaces. Protocol 7 requires matching host and browser builds.
- The production preview still reports a missing `/favicon.ico`, also seen before this slice. Browsers continue to fetch the original Sector 9 artwork using its existing asset path.

## Repeatable playtest

Use the [private playtest instructions](COOP_PLAYTEST.md) for localhost setup and reconnect. Start with one fresh pilot and complete a normal 1 → 9 → 1 route. In co-op, have one of two pilots unlock the three shortcuts from their far sectors and meet the other at their Sector 1 entrances. Shop with one pilot while another continues fighting. Clear the BBG, leave the host running, and return after five minutes. Run the private internet check only with an already authorized endpoint and remote participants.
