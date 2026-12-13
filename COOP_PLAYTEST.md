# Private Adventure co-op playtest

The host needs Node.js and the same checkout as the browser build. Install dependencies from the repository root with `npm ci`. For a local developer run, start `npm run host:coop` and use `npm run dev` in a separate terminal. Open the Vite page, choose **Join Co-op**, enter the printed room code and private host claim, and share the room code after you join.

Run the same revision on the host and browsers with protocol v10. Start in the center of Sector 1. Check that Emergency Brake appears in the HUD and press **Q** or Xbox **LB** to slow down on the first flight. Fly south through the normal hallway to Sector 2, or northwest to the cyan shop marker. Brake in the ring and press **Space**, controller **A**, or **Open Shop**. Check that the Utilities tab omits Emergency Brake. A pilot in the shop can switch tabs and purchase while the guest keeps flying. Check that Scrap and the purchased upgrade change only for the buyer.

## Mixed input and target-lock playtest

1. Leave a controller connected and idle. Fly with WASD, aim and fire with the mouse, then fly with the left stick while aiming with the mouse. Hold WASD while moving the left stick and verify that WASD takes priority until released, including when two held keys cancel.
2. Fly with WASD while moving the right stick to aim. Keep the stick still and move the mouse to take over. Move the stick again to reclaim aim. Hold left mouse and RT together, release each in turn, and verify firing continues until both are released at the usual weapon cadence.
3. With two pilots in the same sector, hold right mouse away from targets. Each ship should show a faint sight from its nose in both views. Sweep each pointer onto a different eligible target and check that each sight disappears when its own ship locks on. Move each pointer away and check that both ships keep facing their respective targets. Repeat with right mouse already over a target for immediate acquisition, and release right mouse during an empty search to check that it stops. Strafe and fire while locked using both **Movement Axes** settings.
4. Request a different lock with LT while right mouse remains held. Check that a miss preserves the mouse lock and that pointing the right stick at a valid target later transfers ownership to LT. Release right mouse and check that the LT lock persists. Try the reverse takeover with a fresh right-mouse press and release LT while the mouse lock persists. Start both searches over empty space, acquire with one input, then release that input. The other search requires its own release before it can resume.
5. Destroy a target while its lock button is held and aim at empty space to see the sight return. Sweep onto another eligible target and check that the lock engages without releasing the button. Repeat across several targets and with both RMB and LT. Release during a resumed sweep and check that it ends. Release an acquired lock before the other pilot destroys the target and check that the sweep stays inactive.
6. Disconnect the controller while it owns a lock and check that the same pilot can still fly, aim and fire with keyboard and mouse. The other pilot keeps their own inputs and lock. Reconnect the controller with LT held and check that it must be released before a fresh search starts.
7. With Beam Hook purchased, hold **1** or **Y** before acquiring a target and check for a sight. Hold right mouse or LT at the same time and check that the sweep and Beam Hook share one sight. Acquire a target in range and confirm the sight persists while attached and goes out on Beam Hook release. Check the other pilot’s sight independently. Use a controlled host fixture to verify distinct ship colors.
8. Open and close the shop or move focus away while searching or holding Beam Hook. Check that the sight clears and a fresh press works on return. Rejoin from the same tab to check lock cleanup, sight cleanup and seat recovery after a connection loss.

The host owns lock acquisition, facing and firing. A host-confirmed lock controls the displayed facing while locked. The co-op touch controls support movement and firing. Touch hold-to-lock is available in solo Adventure.

## Navigation maps playtest

1. Connect a controller and join with two fresh pilots. Steer apart in Sector 1 and check that both HUD minimaps show both pilots, nearby asteroids, and any live hazards in the room. Focus the game and open the world map on one browser with **M**. Only that pilot's ship marker should appear on the world map. Confirm the other browser stays closed. Hold **M** to check that it toggles once, then close and reopen with **D-pad Down**. Confirm D-pad Down still navigates the existing menus.
2. Fly one pilot south through the normal hallway into Sector 2 with the world map closed. Leave the other pilot in Sector 1. Check that each HUD minimap shows indicators only for its current room or hallway. After the crossing, Sector 2's eligible ships should appear only for the traveling pilot. Open both world maps and compare discovery. Only the traveling pilot should see Sector 2, and each world map should show a single ship marker that follows its own pilot.
3. While the world map is open, keep moving, aiming and firing. Toggle it during an active target lock and while holding a utility. Check that both continue through the toggle.
4. Return the traveler to Sector 1 and check that Sector 2 stays revealed. Repeat after the traveler dies and respawns. Disconnect and resume the same seat within 30 seconds to check that the area history follows that pilot. Check a fresh seat starts with Sector 1 revealed.

## Enemy behavior and faction playtest

1. In Sector 1, watch Spraaks near large asteroids. Look for defensive Spraaks steering toward cover and naturally aggressive ones starting a Beam Hook attack. Damage a defensive Spraak, then break contact and return to check that it stays aggressive. Both pilots should see the same pursuit and evasion.
2. In Sectors 2–8, watch ordinary ships approach, orbit, strafe, and break away before re-engaging. Compare the same NPC's orientation and shots across clients. Converge from separate sectors to exercise lock cleanup and relevant-area updates.
3. Find a matching-color ordinary NPC or set up a controlled host fixture. Check that a matching pilot cannot lock onto or damage it and takes no damage from its shots. The NPC can still fight a differently colored pilot and damage that pilot. A distinct-color check requires a controlled fixture because standard co-op admission uses the existing default color.
4. Put two differently colored ordinary NPCs hostile to every pilot in the same sector. Verify that they ignore each other and still attack eligible pilots. Add an NPC matching one pilot’s color and check that it can exchange fire with both hostile NPCs. Use a fixture with different pilot colors to check that an NPC pair can fight when exactly one NPC matches a participating pilot.
5. Move the matching pilot to another sector, respawn them, or disconnect them and resume within the 30-second reservation. Check that the NPC pair’s relationship persists and each client sees the same combat outcomes. Let the seat expire and check that the ships drop each other as targets if no retained pilot’s color still permits the fight. Use the Sector 9 steps below to exercise the fixed defenders and encounter restoration.

Local Chromium verification for the original faction rollout used the development build, a production preview, and the stock co-op host. Solo checks covered cover-seeking, physical asteroid contact, shield and hull provocation, faction eligibility, and tactical aim. Two production browsers exercised play through a controlled private host, including pair-specific faction damage and locks, all four ordinary attack patterns, temporary lock facing and expiry, shared Spraak movement and retaliation through reconnect, and the BBG roster, firing, defeat and restoration. Fixtures positioned ships in the target sectors and advanced the BBG deadline on a controlled host clock. The full Node suite passed 329 tests, and the production build passed.

### Enemy behavior performance check

The development baseline was `f1c75d6`, which includes the nine-sector integration and the Player-owned lock-facing correction. The paired loopback runs used the same seeded layouts and four WebSocket pilots on one shared machine, with about 6.5 seconds of live combat per sector. Each fixed-step run recorded 180 measured steps after warm-up. Sector 8 began with 172 asteroids, 15 ordinary ships and 57 Spraaks.

| Scenario | Fixed-step p95 (ms) | Live host step p95 (ms) | Peak wire frame (KiB) | Snapshots/sec per pilot |
| --- | ---: | ---: | ---: | ---: |
| Sector 1 Spraaks | 2.03 → 2.24 | 2.01 → 3.05 | 18.65 → 19.13 | 30.00 → 29.84 |
| Sector 3 ordinary combat | 1.97 → 1.84 | 2.25 → 3.63 | 26.51 → 26.56 | 30.15 → 30.00 |
| Sector 8 maximum density | 8.41 → 9.88 | 7.92 → 9.80 | 40.37 → 40.34 | 29.68 → 28.77 |

Dense fixed-step median rose from 5.81 to 6.91 ms. An intermediate build before the defensive Spraak contact pass measured 6.07 ms. A separate sample timed the contact pass at 0.09 ms median and 0.29 ms p95 per dense step. The final dense test exercised all four attack patterns, two concurrent tactical locks and 43 defensive Spraaks. All sampled frames fit within the 128 KiB frame limit. Transport rejections totaled zero. These short local samples describe the tested workload. Sustained pacing on independent computers and internet connections still needs measurement.

In two separate 11-second maximum-density Sector 8 simulations, defensive Spraak crossings through large asteroid centers fell from three in total before the contact correction to zero after it. Overlapping rock clearances still squeezed one Spraak in place for about three seconds, with individual overlap episodes lasting at most five frames in those trials.

## Slice 6 milestone verification

The [acceptance checklist](OPEN_WORLD_ACCEPTANCE.md) records the release evidence. Production Chromium tested the full world route in both directions in solo and co-op, with seeded doorway approaches followed by live flight through every hallway. The host and test clients used loopback. The transport probes queued ordered game messages and ACKs in both directions with one-way delays of 10 ± 3 ms, 45 ± 12 ms and 110 ± 30 ms. Those represent nominal round trips of 20, 90 and 220 ms. The simulation left TCP and WebSocket heartbeats on loopback and injected delay and jitter into gameplay messages.

The project owner subsequently confirmed that the production itch.io build connected through a free Cloudflare Quick Tunnel, four browser clients joined one room simultaneously, and all gameplay checks exercised in the initial multiplayer playtest passed. Testing with independent remote computers and internet connections remains outstanding. Maximum-density performance remains open, and single-player and multiplayer optimization will be handled separately.

In a separate real-clock run, the full BBG formation returned **300.019 seconds** after confirmed defeat. The host spent 300.016 seconds without a connection, the reserved seat expired, and a fresh pilot received seven defenders on entering Sector 9.

### Smaller lobbies and default density

Application payloads exclude WebSocket and network framing. Rates use elapsed wall time. These probes ran on the shared verification machine while other work was in progress.

| Pilots | Density and nominal RTT | Duration | Typical frame by recipient | Peak frame by recipient | Snapshots/sec per pilot | Mean downlink per pilot |
| --- | --- | ---: | --- | --- | --- | --- |
| 1 | Maximum, 20 ms | 60 s | 47.0 KiB | 64.5 KiB | 12.2 | 595 KiB/s |
| 2 | Maximum, 90 ms | 75 s | 46.8 / 46.2 KiB | 69.9 / 65.3 KiB | 6.9 / 7.1 | 344 / 334 KiB/s |
| 4 | Default, 20 ms | 75 s | 49.1–54.3 KiB | 63.9 KiB | 30.0 | 1,259–1,508 KiB/s |

The one- and two-pilot probes fought at maximum density in Sector 8 and split into Sectors 7 and 8 in the second probe. The default-density run started split between Sectors 8 and 9, then converged in Sector 8. All three runs stayed connected. Their simulation-step p95 was 54.4, 87.3 and 9.6 ms respectively. The dense CPU profile before the Spraak correction put collision and Spraak roaming among the largest costs. A separate accelerated sample measured 57.6 ms p95 for simulation and 2.0 ms p95 per packed recipient frame. CPU contention and maximum-density world simulation both matter when comparing these rates with an independent host.

### Sustained four-pilot runs

The protocol-7 transport ran for **15m 01s** at maximum gameplay density. One pilot started, the second joined at 12 seconds, and seats three and four joined at 24 seconds. One planned disconnect resumed the same pilot. The run covered same-sector and split-sector combat, four normal entrance crossings, a shared Blue shortcut approach with different access, shopping alongside Sector 8 activity, three ordinary replacement cycles, personal respawn, and the BBG fight and restored roster. It confirmed seven BBG defenders again by 356.3 seconds after the run began. That checkpoint missed its one-second timing tolerance. The separate empty-host run above measured the five-minute boundary directly.

The final active-sector Spraak correction then ran for **4m 00s** with four connected pilots at maximum density. Pilots started together in Sector 8, split between Sectors 8 and 9, then regrouped in Sector 8. Three losses in inactive Sector 4 were replaced once each. A per-sector invariant sampled the actual ordinary roster and found no target excess. The debug total in the earlier run counted recovery Specters through their shared NPC teardown flag and cannot establish the ordinary population ceiling.

Values within a cell are for pilots 1–4. Each table uses wall-clock durations, adjusted for initial joins and the planned reconnect. Payloads are uncompressed WebSocket message bytes after any in-protocol packing.

| Run and nominal RTT | Phase duration | Median frame KiB | Peak frame KiB | Snapshots/sec | Mean downlink KiB/s |
| --- | ---: | --- | --- | --- | --- |
| 15-minute transport run, 20 ms | 300 s | 58.0 / 59.3 / 45.5 / 43.6 | 101.5 / 101.5 / 101.6 / 84.3 | 5.73 / 4.77 / 3.81 / 4.37 | 347.1 / 309.2 / 209.1 / 211.5 |
| 15-minute transport run, 90 ms | 300 s | 93.3 / 93.2 / 43.9 / 86.0 | 102.2 / 102.2 / 102.7 / 102.4 | 1.22 / 1.22 / 2.23 / 1.46 | 112.1 / 112.4 / 100.2 / 109.2 |
| 15-minute transport run, 220 ms | 301 s | 40.2 / 43.9 / 36.3 / 37.3 | 104.0 / 108.7 / 63.9 / 98.8 | 3.35 / 3.29 / 4.10 / 4.08 | 170.6 / 174.3 / 142.7 / 152.7 |
| Final correction, 20 ms | 60 s | 52.8 / 52.8 / 52.8 / 52.8 | 61.2 / 61.2 / 61.2 / 61.2 | 22.26 / 22.26 / 22.26 / 22.26 | 1148.1 / 1148.2 / 1148.3 / 1148.4 |
| Final correction, 90 ms | 96 s | 60.9 / 61.4 / 25.8 / 25.7 | 74.4 / 75.6 / 55.7 / 55.7 | 7.47 / 7.45 / 7.93 / 7.91 | 443.2 / 453.2 / 207.3 / 206.2 |
| Final correction, 220 ms | 85 s | 73.3 / 73.3 / 73.3 / 73.1 | 85.0 / 84.7 / 85.6 / 85.2 | 5.86 / 5.83 / 5.81 / 5.87 | 424.3 / 422.6 / 420.2 / 424.3 |

Both runs had zero rejected frames and zero unexpected disconnects. Sampled socket send queues stayed at zero bytes. The probe checked that recipient areas and projectile owner references stayed resolvable as pilots moved. Clients received ship removals and updated rosters after transitions. Visible removals include both confirmed deaths and ships that left a recipient's relevant areas.

The 15-minute phases delivered about 7,053–8,643 fewer frames per pilot than an uninterrupted 30 Hz schedule. The final repeat missed about 464, 2,111–2,157 and 2,039–2,044 opportunities per pilot across the three phases. These are estimates based on elapsed time. They include simulation stalls, the in-flight window and the consequences of latency, which were not counted separately. Mean application uplink after the simulation correction was about 4.0, 1.4 and 1.8 KiB/s per pilot across the three phases.

On the shared two-CPU verification environment, the host-plus-probe process averaged 81–99% of one core in the long run and 66–80% in the final repeat. Sampled RSS peaked at 244 and 261 MiB. The long run's simulation-step p95 was 72.5 / 195.9 / 138.1 ms. The final repeat measured 36.1 / 59.2 / 46.7 ms. The load changed across phases, so the figures describe those scenarios. Maximum-density pacing remains below the target on this host. The observed peak across both runs was 108.7 KiB, under the unchanged 128 KiB cap.

## Sector 9 BBG playtest

1. Fly south from Sector 8 into Sector 9. Look for the original artwork and seven stationary level-40 defenders. Check that they engage pilots of any color, hold their anchors, and can briefly lock on between normal weapon cooldowns and reloads.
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

## Account-free Cloudflare Quick Tunnel

The owner playtest used Cloudflare's free Quick Tunnel. Install `cloudflared` on the host computer and run the following from the repository root in separate terminals.

1. Start the co-op host with the exact HTTPS origin of the embedded game. In the owner test, the iframe's `location.origin` was `https://html-classic.itch.zone`. Check `location.origin` inside the game iframe again if the embed changes.

   ```powershell
   $env:ZORKA_COOP_ORIGINS = 'https://html-classic.itch.zone'
   npm run host:coop
   ```

   In Bash, use `ZORKA_COOP_ORIGINS=https://html-classic.itch.zone npm run host:coop`.

2. Start the Quick Tunnel and keep the process running during play.

   ```sh
   cloudflared tunnel --url http://localhost:8787
   ```

   Copy the temporary `*.trycloudflare.com` hostname printed by `cloudflared`. The printed URL uses HTTPS. Use the same hostname with `wss://` for the game build.

3. Set `VITE_COOP_ENDPOINT` before building. When prompted, enter only the hostname printed by the running tunnel.

   ```powershell
   $tunnelHost = Read-Host 'Temporary Quick Tunnel hostname'
   $env:VITE_COOP_ENDPOINT = "wss://$tunnelHost"
   npm run build
   Compress-Archive -Path dist\* -DestinationPath zorka-coop-itch.zip -Force
   ```

   In Bash, use `read -r -p 'Temporary Quick Tunnel hostname: ' tunnel_host` followed by `VITE_COOP_ENDPOINT="wss://$tunnel_host" npm run build`. ZIP the contents of `dist/` so `index.html` and `assets/` are at the archive root.

4. Upload the production ZIP as an HTML5 build to the authorized itch.io project. Open the embed, choose **Join Co-op**, and use the room code and private host claim printed by the host. Share only the room code with guests.

The build contains the WSS address passed to Vite. Whenever the temporary hostname changes, set the new WSS address, rebuild, create a fresh ZIP, and upload it to itch.io again. Keep the temporary hostname, room code, and private host claim out of tracked files.

## Optional named Cloudflare Tunnel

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

Use the same Git revision for the host and browser build. Run `npm ci` on the host and build machines, then start `npm run host:coop` with the exact itch.io embed origin in the host allowlist. Use the authorized tunnel hostname in the browser build and package the files inside `dist`.

```powershell
$env:VITE_COOP_ENDPOINT = 'wss://coop.example.com'
npm run build
Compress-Archive -Path dist\* -DestinationPath zorka-coop-itch.zip -Force
```

Verify that `index.html` and `assets/` are at the archive root, then use an authorized itch.io HTML5 test upload. Keep the tunnel connector credentials on the host.

## Reconnect and session timing

Connections have 30 seconds to reclaim a reserved seat after loss. Enter the same code from the same tab to present its private resume credential. A successful resume takes over the pilot and disconnects the previous socket. A pilot who joins after expiry starts fresh. A disconnected ship remains in the fight until its seat expires, with held input cleared. Its existing recovery Specter and late projectiles remain in the world. When everyone disconnects, the host pauses flight, AI, and physics. Seat reservations, ordinary NPC respawns, and the BBG cooldown keep running. Respawns keep advancing when the connected pilots are dead.

## Historical private co-op baseline

Initial checkout was clean on branch `work` at `c5ac2c8a9c0bd7dd482f458bb626049c17df689a`. The four focused Adventure suites passed 34 tests. The full baseline passed 258 tests and Vite produced the production build.

For the remaining independent-network check, use an authorized itch.io test upload, its actual embed origin, and a working Quick Tunnel or named tunnel. Join from a separate computer on another internet connection, regain focus in the embed, fly and fire, and confirm both pilots see the same damage and kill. Interrupt the tunnel to exercise reconnection. Try a mismatched protocol version and verify the incompatible-build state.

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
