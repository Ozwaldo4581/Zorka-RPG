# Private Adventure co-op playtest

The host needs Node.js and the same checkout as the browser build. Install dependencies from the repository root with `npm ci`. For a local developer run, start `npm run host:coop` and use `npm run dev` in a separate terminal. Open the Vite page, choose **Join Co-op**, enter the printed room code and private host claim, and share the room code after you join.

Run the same revision on the host and both browsers with protocol v6. Start in the center of Sector 1. Fly south through the normal hallway to Sector 2, or northwest to the cyan shop marker. Brake in the ring and press **Space**, controller **A**, or **Open Shop**. A pilot in the shop can switch tabs and purchase while the guest keeps flying. Check that Scrap and the purchased upgrade change only for the buyer.

## Sector 9 BBG playtest

1. Fly south from Sector 8 into Sector 9. Look for the original artwork and seven stationary defender ships around it.
2. Destroy one defender. Have the other pilot enter the sector and check that they find the six survivors with their current shields and hull. Leave and return to check that the same damage and defeats persist.
3. Destroy the last defender. Check the local “BBG defeated” message, then keep flying or have the other pilot shop in Sector 1. After five minutes, look for the full seven-ship formation at its original anchors.
4. For a host continuity check, close every browser connection after the last defender falls and leave the host process running. Rejoin after five minutes and return to Sector 9. Co-op seats expire after 30 seconds, so a later admission starts with fresh pilot progression in the same host world.

### Slice 5 snapshot measurements

Loopback runs sampled about 4.8 seconds per case using real WebSocket clients and cumulative acknowledgements. Combat used live defender AI and pilot weapons. The defeat case also applied authoritative damage to the remaining formation in one burst, capturing the debris and effects in the snapshots.

| Pilots’ sectors | Activity | Peak JSON frame | Snapshots/sec per pilot |
| --- | --- | ---: | ---: |
| 9 / 9 / 9 / 9 | Idle | 8.7 KiB | 30.0 |
| 9 | Combat | 51.7 KiB | 29.8 |
| 9 / 9 / 9 / 9 | Combat | 57.6 KiB | 30.0 |
| 9 / 9 / 9 / 9 | Defeat burst | 65.7 KiB | 30.0 |
| 9 / 9 / 8 / 8, maximum asteroid density | Combat | 86.0 KiB | 28.9 |

The mixed case peaked at 37.9 KiB for Sector 9 recipients and 86.0 KiB for Sector 8 recipients. Every sample fit within the 128 KiB limit. Sampled outbound queues were empty. The 95th percentile gap between frames was at most 51.1 ms across all cases. Sustained combat and internet pacing remain open for Slice 6.

## Shortcut playtest

1. Start two fresh pilots in Sector 1. Approach the blue entrance halfway up its west wall. Both should see the blue barrier and the message “Door opens from other side.”
2. Send one pilot through the normal route via Sectors 2 and 3. In Sector 4, approach the east-wall entrance until “Shortcut to Sector 1 opened.” appears. Return through the blue hallway.
3. Line both pilots up at the blue entrance in Sector 1 and fly into it. The pilot with access sees an open entrance in the world and minimap and can enter. The other pilot should still see the blue barrier and stop at the entrance.
4. Defeat the pilot with access, then rejoin with that pilot's browser within the existing 30-second resume window. Check that the blue entrance is still open for that pilot and locked for the other. A fresh pilot starts with all three locked.
5. Repeat with green at the south wall of Sector 6 and magenta at the west wall of Sector 8. In solo Adventure, save and reopen the same profile, then open a separate profile to check slot isolation.

## Slice 4 snapshot measurements

An isolated loopback run sampled each case for 2.6 seconds with real WebSocket clients and cumulative acknowledgements. Pilots had different shortcut ownership. Idle cases held the simulation fixed and combat cases ran live physics, NPCs and pilot fire.

| Pilots’ areas | Activity | Peak JSON frame | Snapshots/sec per pilot | p95 simulation step |
| --- | --- | ---: | ---: | ---: |
| Blue hallway / Sector 1 approach | Idle | 9.9 KiB | 30.4 | — |
| 8 / 8 / 8 / 8 | Idle | 19.7 KiB | 30.4 | — |
| 8 / 8 / 8 / 8 | Combat | 51.4 KiB | 30.0 | 6.3 ms |
| 2 / 4 / 6 / 8 | Combat | 42.3 KiB | 30.0 | 11.4 ms |
| 8 / 8 / 8 / 8, maximum asteroid density | Combat | 84.1 KiB | 29.9 | 14.0 ms |

The shortcut field adds 25–72 JSON bytes per frame, depending on how many routes the receiving pilot owns. A second maximum-density sample reached 84.3 KiB and 26.9 snapshots/sec. All measured frames stayed under the 128 KiB limit, and sampled outbound queues were empty. Sustained combat and internet latency remain unmeasured for this slice.

## Slice 3 snapshot measurements

The loopback probe ran each case for 2.6 seconds with real WebSocket clients and cumulative acknowledgements. Idle cases held a populated world fixed to measure snapshot delivery. Combat cases used live NPC AI, physics, and pilot fire. Packet sizes below are maximum JSON frame sizes rounded to 0.1 KiB. Rates are snapshots per second for each recipient.

| Pilots' sectors | Idle max | Combat max | Combat snapshot rate | Combat p95 simulation step |
| --- | ---: | ---: | ---: | ---: |
| 8 | 15.4 KiB | 46.3 KiB | 30.0 | 4.1 ms |
| 8 / 8 | 16.7 KiB | 45.7 KiB | 30.0 | 3.7 ms |
| 2 / 8 | 15.5 KiB | 47.1 KiB | 30.0 | 5.6 ms |
| 8 / 8 / 8 / 8 | 19.3 KiB | 50.8 KiB | 30.0 | 3.4 ms |
| 2 / 4 / 6 / 8 | 15.5 KiB | 42.2 KiB | 30.0 | 10.8 ms |
| 8 / 8 / 8 / 8, maximum asteroid density | — | 85.6 KiB | 29.2 | 12.1 ms |

All measured frames stayed below 128 KiB. No frame was rejected, and sampled outbound queues were empty. These are short loopback measurements. Sustained fights, higher latency, and internet-tunnel pacing remain unmeasured for Slice 3.

The Slice 2 suite count fell from 274 to 270 because 12 checks for the old terminals, Space Bar, global difficulty, or world reset were retired and eight checks for the live world, starter zone, shop, and save compatibility were added. Current tests still cover entrance geometry, traversal, collision categories, minimap projection, and purchase eligibility. Slice 3 adds regional population, lifecycle, and recipient snapshot coverage.

## One-time internet setup

On the host computer, create a named Cloudflare Tunnel in the Cloudflare dashboard for a domain you manage. Add a published application route from a stable hostname such as `coop.example.com` to `http://127.0.0.1:8787`. In an elevated PowerShell window on that computer, use the dashboard's Windows install command to register the connector as a service.

```powershell
cloudflared.exe service install <tunnel-token-from-dashboard>
```

Confirm that the connector status is Healthy and that the public hostname accepts WebSocket upgrades. Set up the test itch.io page, open its embedded game and read `location.origin` in the game's own frame. Use that exact HTTPS origin in the host configuration.

Run this from PowerShell with the tunnel connector running. Replace the example embed origin with the measured value.

```powershell
$env:ZORKA_COOP_ORIGINS = 'https://example-embed-origin.invalid'
npm run host:coop
```

The terminal displays the local address, a freshly generated room code and a separate private host claim. Share the room code only. The origin allowlist supports comma-separated origins. Ctrl+C ends the session.

## Production ZIP

Use the tunnel hostname in the browser build and package the files inside `dist`.

```powershell
$env:VITE_COOP_ENDPOINT = 'wss://coop.example.com'
npm run build
Compress-Archive -Path dist\* -DestinationPath zorka-coop-itch.zip -Force
```

Verify that `index.html` and `assets/` are at the archive root, then use an authorized itch.io HTML5 test upload. Keep the tunnel connector credentials on the host.

## Reconnect and session timing

Connections have 30 seconds to reclaim a reserved seat after loss. Enter the same code from the same tab to present its private resume credential. A successful resume takes over the pilot and disconnects the previous socket. A pilot who joins after expiry starts fresh. A disconnected ship remains in the fight until its seat expires, with held input cleared. Its existing recovery Specter and late projectiles remain in the world. When everyone disconnects, the host pauses flight, AI, and physics. Seat reservations and ordinary NPC respawn deadlines keep running. Respawns keep advancing when the connected pilots are dead.

## Baseline and release checks

Initial checkout was clean on branch `work` at `c5ac2c8a9c0bd7dd482f458bb626049c17df689a`. The four focused Adventure suites passed 34 tests. The full baseline passed 258 tests and Vite produced the production build.

The remote acceptance check requires the authorized itch.io test upload, the actual embed origin, a configured stable tunnel, and a browser outside the host network. Join from both browsers, regain focus in the embed, fly, fire, and confirm the same damage and kill. Interrupt the tunnel to exercise reconnection. Try a mismatched protocol version and verify the incompatible-build state.

The local host regressions compare one controlled solo and co-op encounter through a shot, shield damage, NPC destruction, XP and Scrap, human death and respawn. They cover simultaneous deaths, a repeat recovery Specter, allied aim and damage eligibility, concurrent admission, resume takeover, a fifth join, delayed snapshot acknowledgement, and projectile attribution after seat expiry. Co-op uses Adventure’s world renderer, camera and HUD, plus the existing audio engine. The original playtest used separate shop controls under protocol v3.

A three-second loopback stress probe used four WebSocket clients with held thrust and fire, one level-1 enemy and a burst of 100 debris. One receiver withheld acknowledgements while continuing to submit inputs. The other receivers processed 22, 21 and 18 updates, and the stalled receiver processed one. Sampled WebSocket backlog was zero bytes. Input to first shot-bearing snapshot took about 39–102 ms for the three responding clients. Host update time was 173 ms at p95 and 219 ms at maximum across 93 updates, exceeding the 16.7 ms tick budget during this shared Cloud run. These are loopback transport measurements. The four-browser performance acceptance check remains open.

Chromium joined the production preview from two browser pages and completed a controlled fight. The firing pilot received 100 XP and the guest's XP stayed at zero. Four browser pages joined and received flight snapshots during firing and a 100-piece debris burst. For that run, 256 measured host updates had a 43 ms p95 and 603 ms maximum, with 0 bytes observed in the outbound queue. The host shutdown returned the first browser to its join screen. These figures reflect a shared Cloud machine running both the host and Chromium.

The full Node suite passed 262 tests after the medium-asteroid fixture was made deterministic. The fixture advances past collision grace with a stationary asteroid so random velocity cannot move it out of overlap before the check. The production build and ZIP integrity check passed. The local ZIP uses `ws://127.0.0.1:8787`; build a separate ZIP with the named tunnel's WSS endpoint for itch.io.

### Adventure presentation check

The same instrumented production build launched solo Adventure and joined the private room through the menu in two Chromium pages. Sector 1 screenshots used zoom 0.6 in both modes. A controlled host encounter exercised browser firing, shield and hull impacts, enemy destruction, Scrap pickup, and local death and respawn. Each browser dispatched one shot sound for a single isolated shot, and only the deceased pilot got the local death sound. Controlled host positioning exercised the Sector 0 doorway and the return to Sector 1. Both browsers skipped gameplay updates, and leaving the room restored the menu music request. Audio buffers and playback calls were checked in Chromium. Audible output through speakers remains unverified.

### Protocol v3 snapshot pacing

The host targets 30 updates per second with up to four unacknowledged snapshots and 256 KiB outstanding per client. A saturated client receives current state when capacity returns. Other ships blend between received poses. Local keyboard-and-mouse pilots see an immediate aim preview, while the host still determines position, shots, damage, and rewards.

In two-pilot Chromium combat on the shared Codex machine, adding 50 ms and 100 ms of simulated round-trip game-message delay yielded 29.4 and 28.3 snapshots per second. The previous single-frame window measured 14.2 and 8.7 in those scenarios. During continuous teammate movement, the rendered pose changed on about 95% of frames with smoothing, up from 45–49% with the new transport alone. With three sampled turns per run, local mouse aim preview reached the first draw in 7 and 6 ms median. Host-confirmed control measurements varied by action and run. This check used a controlled local encounter and did not cover itch.io or an internet tunnel.

### Co-op camera presentation check

The camera and local ship now use the same blended position for the draw pass. Room changes and the host's presentation markers for respawns and teleports reset the blend. In a local Chromium run past a stationary asteroid and stationary debris, both landmarks held on 0 of 86 draw transitions with one pilot and 0 of 83 with two pilots. Their p95 moving jumps were 3.2 and 5.0 canvas design pixels at zoom 0.6. The rendered local ship was centered on all 171 measured frames. The first draw of the new host state also centered on the correct position after a doorway crossing, respawn, and Jacob's Ladder teleport.
