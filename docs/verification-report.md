# Engineering upgrade verification

This report records the optional integration and LL-HLS checks, verification for versions 2.1.1 and 2.1.0, and the original upgrade evidence. The qualification runbook defines the current release checks. [Qualification runbook](qualification.md)

## Apple playback and authenticated React rerender checks

On December 6, 2026, the `qa/apple-playback` candidate at `b95b3e2` was tested with two local H.264/AAC VOD fixtures. The results below are specific to those fixtures and are not general device, codec, or live-stream qualification.

| Target                                     | Result                     | What was verified                                                                                                                                                                                                                          |
| ------------------------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| macOS Safari, GitHub Actions               | Passed                     | Forced native HLS and automatic engine selection each presented frames from both sources on the same video element, advanced playback and passed teardown. Automatic mode selected hls.js.                                                 |
| Physical iPhone Safari, manual LAN preview | Passed (maintainer report) | Both test videos played in the requested Native and Auto smoke flow. The iPhone model and iOS version were not recorded.                                                                                                                   |
| iPhone simulator, GitHub Actions           | Not qualified              | The simulator booted, but the job timed out before receiving playback evidence. Earlier Appium and SafariDriver attempts also timed out starting a mobile Safari session. This is not a confirmed playback failure on the physical iPhone. |
| Authenticated React rerenders, Windows     | Passed                     | Chrome and Firefox kept the authenticated stream attached and advancing through five unrelated input changes without requesting the manifest again.                                                                                        |

[GitHub Actions run and artifacts](https://github.com/klevert-ope/Usehlsvideoplayer/actions/runs/47624188182) · [Authentication example](usage.md#renew-application-owned-credentials). The manual smoke test did not qualify AirPlay, long-running playback, or native decoder resource use.

## Optional integration checks

Local checks ran on Windows and Node 26.12.1 using a working tree based on `6127b76`. All 48 Node tests passed, including the OpenTelemetry recipe test. Type checking, lint, formatting and the packed package checks passed. The AirPlay recipe, telemetry recipe and playlist example also type-checked in an isolated consumer of the tarball with React 19.3.1 and OpenTelemetry API 1.10.0.

| Browser | Passed scenarios | Coverage                                                                                   |
| ------- | ---------------- | ------------------------------------------------------------------------------------------ |
| Chrome  | 24               | Full suite and a focused rerun of the playlist checks.                                     |
| Edge    | 24               | Full suite.                                                                                |
| Firefox | 23               | 22 passed in the full run and the remaining playlist scenario passed in the focused rerun. |

The first Firefox focus assertion failed after the test moved focus programmatically. The updated test uses Tab navigation and passed in all three browsers. The playlist checks observed presented frames after source changes, caption selection, per-video position restore and playback with storage denied. Physical AirPlay receiver verification is pending. [Device check](qualification.md#airplay-device-check)

## LL-HLS delta and rendition report checks

Chrome, Edge and Firefox passed all 65 browser tests across the three runs. The new checks used aligned 180p and 360p CMAF media. They observed consecutive delta responses that omit older segments, a full reload that preserves the requested segment and part when history is missing, and a rendition-report switch that presents 360p frames. The full runs also covered delayed media requests, blocking reloads and DVR seeking. The results cover desktop hls.js playback against the local fixture. [HLS draft delivery directives](https://datatracker.ietf.org/doc/html/draft-pantos-hls-rfc8216bis-22#section-6.2.5)

| Browser              | Playwright project | `PLAYWRIGHT_CHANNEL` | `PLAYWRIGHT_PORT` | Full suite |
| -------------------- | ------------------ | -------------------- | ----------------- | ---------- |
| Chrome 157.0.8103.81 | `chromium`         | `chrome`             | `4183`            | 22 passed  |
| Edge 157.0.4341.60   | `chromium`         | `msedge`             | `4184`            | 22 passed  |
| Firefox 159.0        | `firefox`          | unset                | `4185`            | 21 passed  |

Each browser ran `node node_modules/@playwright/test/cli.js test --project=<project>` after `npm run fixtures`. `npm test` passed all 47 tests. Type checking, lint and formatting also passed.

The runs used Windows 11 and Node 26.12.1 with a working tree based on `b171cfc54d7b5e5c0cd7316ccebb7e8fb35964f2`. The SHA-256 of `git diff --binary HEAD -- scripts/fixtures.mjs scripts/ll-fixture.mjs test/browser/streaming.spec.mjs vite.config.mjs` was `a9d1bee0e53924578f797ed088eb5aa36ae6aa06bac43ef91f75458cce81b116`. [Outstanding qualification](engineering-roadmap.md#outstanding-qualification)

## Version 2.1.1 checks

The playback patch passed 47 Node tests and 56 local Playwright tests on Windows across Chrome, Edge and Firefox. The deferred-loading regression confirmed that the player recovered the manifest, waited beyond the recovery deadline before requesting any media segments, and presented frames after an explicit start. Packed consumers passed on React 18.2 and React 19.3, with Next.js static prerendering and production SSR. Physical Android qualification was not run.

## Version 2.1.0 checks

The release candidate at `4f6be01` passed all 38 unit tests. Chrome, Edge and Firefox passed in GitHub Actions. The local tarball passed the React 18.2 and 19.3 package checks and the Next.js production SSR check. The runtime dependency audit found zero vulnerabilities.

The full CI audit failed on `picomatch`, a transitive dependency of the development tools. Physical Android qualification did not run because the repository had no registered runner. The 2.1.0 release uses the local maintainer procedure. [CI run](https://github.com/klevert-ope/Usehlsvideoplayer/actions/runs/44255597395) · [npm advisory](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)

## Documentation and branch reconciliation

The documentation sync incorporated remote `master` through `19582b7`, retaining the 2.0.1 version and release notes at the time. The [2.1.0 changelog](../CHANGELOG.md#210) now lists the new playback APIs.

The results below belong to the earlier working-tree candidate and its recorded fingerprint. Package metadata changed during reconciliation, so those results do not qualify the final commit. The local evidence directories are ignored and are not included in the repository or npm package. Historical audit and roadmap documents now link here to distinguish their earlier assessments from this upgrade.

During the documentation sync, `npm test` passed all 37 fast tests before metadata reconciliation. After reconciliation, `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run check:package` passed. The package check installed the reconciled lockfile in isolation and passed all 36 packaged lifecycle tests with React 19.3.1, ESM and CommonJS exports, strict declarations, SSR, React-free core, and tree shaking. All 12 runtime source files still match the recorded per-file hashes after LF line-ending normalisation. A local link check resolved 62 repository links and heading anchors across 14 Markdown files, excluding historical test-result links.

Browser, Next.js, React 18, audit, and endurance checks were not rerun during this documentation sync. Their earlier outcomes remain recorded below. No tag, npm publication, GitHub release, or deployment is part of this sync.

## Candidate and environment

- Date: 17 November 2026.
- Base commit: `685c5c8d1f7439daf9e2969c1a57439596c3f450` on local `master`, with substantial pre-existing uncommitted candidate work. That work was preserved. This report covers the resulting dirty working tree, not the base commit alone.
- At the time of these measurements, the candidate was uncommitted and unpublished. This section records that measurement state rather than the repository's later delivery status.
- Runtime/dependency SHA-256 fingerprint: `2ea0e19633d440d20c50e2a14fc6ae7e338561abd023d238132f5321f9204e94`. Per-file hashes and environment are in local `test-results/upgrade-evidence/candidate.json`. The hash covers sorted `src/*.ts`, `package.json` and `package-lock.json`; it excludes documentation and test artefacts.
- Windows 11 Enterprise 10.0.22621 x64; Intel i5-5300U; approximately 8 GiB RAM; Node 26.12.1; npm 12.2.1. No container engine was needed.
- Chrome 157.0.8103.79; Playwright 1.65.1 and its installed Firefox runtime. Native Windows WebKit does not establish Safari compatibility.
- hls.js 1.7.4 remains the only direct runtime dependency. Updated development lockfile versions include ESLint 10.15.0, jsdom 31.0.1, Prettier 3.10.1, typescript-eslint 8.73.0 and Vite 8.3.8. The compiler/lint TypeScript split remains necessary for the current lint peer range.

## Implemented changes

The pre-existing controller, adapters, React hooks, security policy and packaging were extended rather than replaced.

- Failure-specific upstream loading/decoder recovery, bounded reconstruction fallback, progress-based completion, optional startup/stall deadlines, source cancellation and live-edge/DVR restoration.
- Abortable asynchronous header providers and one application-owned authentication refresh in flight per source. Renewed signed URLs cannot widen the allowlist; denied, failed, timed-out and stale refreshes are handled explicitly. Renewal consumes the existing source-wide budget.
- Optional automatic quality preferences, conservative ladder caps, lowest-rendition fallback, manual override and explicit precedence over conflicting upstream settings.
- Optional session/recovery/failure/quality/bandwidth/first-frame measurements, without new event discriminants, telemetry transport or runtime dependencies.
- Playground renewal/quality demonstrations, API/security/usage documentation, packed consumer lifecycle/declaration checks and an encrypted rotating-key soak workload.

All additions preserve legacy hook names, object-ref compatibility, existing root/core exports, module formats, synchronous header providers and adapters without recovery methods. New diagnostic fields remain optional in public declarations.

## Executed checks

Commands below ran in PowerShell. Environment variables are scoped to their command process. Local evidence directories are ignored build/test artefacts, not published evidence.

| Result  | Command / check                                                                                                                                                                                                                                             | Evidence and limits                                                                                                                                                                                                                       |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PASSED  | `npm test`                                                                                                                                                                                                                                                  | 37 fast tests, including 250 generated lifecycle traces, Strict Mode, SSR, ownership, recovery budgets, renewal races, origin confusion, decoder-operation guards and metric arithmetic.                                                  |
| PASSED  | `npm run typecheck`                                                                                                                                                                                                                                         | Runtime and playground strict types.                                                                                                                                                                                                      |
| PASSED  | `npm run lint`                                                                                                                                                                                                                                              | ESLint.                                                                                                                                                                                                                                   |
| PASSED  | `npm run format:check`                                                                                                                                                                                                                                      | Repository formatting, including the originally failing troubleshooting document.                                                                                                                                                         |
| PASSED  | `$env:CHECK_REACT='18.2.0'; npm run check:package`                                                                                                                                                                                                          | Isolated lockfile installation; actual tarball; all four exports; React-free core; strict declarations; SSR; 36 packaged lifecycle/security tests; tree shaking.                                                                          |
| PASSED  | `$env:CHECK_NEXT='1'; npm run check:package`                                                                                                                                                                                                                | React 19.3.1 consumers and Next.js 16.4.6 production build, static prerender and request-time SSR passed. A subsequent plain `npm run check:package` also passed all 36 expanded consumer tests.                                          |
| PASSED  | Chrome: `node node_modules/@playwright/test/cli.js test --project=chromium --output=test-results/upgrade-release-candidate-chrome` with `PLAYWRIGHT_CHANNEL=chrome`, `PLAYWRIGHT_PORT=4187`, `PUBLIC_HLS=1`, `PUBLIC_LL_HLS` set to the upstream Mux sample | 20 scenarios, including public VOD and real-origin LL-HLS, MPEG-TS/CMAF decode, ABR, tracks, live/DVR, request isolation, renewal, quality precedence and starvation. Desktop playground screenshot inspected in the earlier focused run. |
| PASSED  | Firefox: same CLI with `--project=firefox --output=test-results/upgrade-final-firefox-confirmed`, `PLAYWRIGHT_PORT=4188`                                                                                                                                    | 16 scenarios; actual decoding, tracks, synthetic LL-HLS, security, new policies and playground. No Chromium-only network shaping or heap assertions.                                                                                      |
| PASSED  | `npm audit --json`                                                                                                                                                                                                                                          | Zero known vulnerabilities in the current lockfile; this is not proof of absence of vulnerabilities.                                                                                                                                      |
| PASSED  | `npm audit signatures`                                                                                                                                                                                                                                      | 150 registry signatures and 60 attestations verified.                                                                                                                                                                                     |
| PASSED  | `npm run bench:controller`                                                                                                                                                                                                                                  | Five 100,000-event samples; unchanged-snapshot median 9.299 µs, changing-snapshot median 12.125 µs. Background activity prevents a controlled speed comparison.                                                                           |
| PASSED  | `$env:SOAK_MINUTES='1'; $env:SOAK_ENCRYPTED='1'; $env:PLAYWRIGHT_CHANNEL='chrome'; $env:SOAK_PORT='4189'; $env:SOAK_OUTPUT='test-results/upgrade-encrypted-smoke'; npm run test:soak`                                                                       | Synthetic AES-128 media with unique key URLs decoded and repeated teardown passed. One minute does not establish long-run encrypted-key retention.                                                                                        |
| PASSED  | Same soak command with `SOAK_MINUTES=30`, encrypted mode unset, `SOAK_PORT=4189`, output `test-results/upgrade-final-soak-30`                                                                                                                               | 30 minutes, seven create/play/destroy cycles, 33 active samples; all assertions passed.                                                                                                                                                   |
| PASSED  | Same soak command with `SOAK_MINUTES=30`, `SOAK_ENCRYPTED=1`, `SOAK_PORT=4191`, output `test-results/upgrade-final-encrypted-30`                                                                                                                            | 30 minutes, seven create/play/destroy cycles, 33 active samples; all assertions passed.                                                                                                                                                   |
| PASSED  | `git diff --check`                                                                                                                                                                                                                                          | No whitespace errors; existing Windows LF/CRLF warnings are not test failures.                                                                                                                                                            |
| NOT_RUN | Physical Safari macOS/iOS and Android qualification                                                                                                                                                                                                         | No local device driver configured. Hosted WebKit or simulated native adapters are not substitutes.                                                                                                                                        |
| NOT_RUN | `node node_modules/@playwright/test/cli.js test --project=native --output=test-results/upgrade-native-capability`, `PLAYWRIGHT_PORT=4190`                                                                                                                   | One test skipped: Windows WebKit advertises no native HLS support. Required-native lanes still fail when the capability is absent.                                                                                                        |
| NOT_RUN | Six-hour and 24-hour qualification; long encrypted-key profile                                                                                                                                                                                              | Required before release under the retained gate.                                                                                                                                                                                          |
| NOT_RUN | Hosted exact-commit qualification / release workflow                                                                                                                                                                                                        | Not part of the recorded local upgrade checks. A later push does not satisfy the six-job extended qualification gate.                                                                                                                     |

The external LL-HLS sample was selected from the [upstream hls.js test streams](https://github.com/video-dev/hls.js/blob/master/tests/test-streams.js). This is a short smoke against one real origin, not certification of production encoders, CDN failover, delta updates, rendition reports or glass-to-glass latency.

## Failures found and resolved during execution

- Four focused tests failed before controller implementation: in-place recovery, no-progress watchdogs, coalesced cancellation and renewal failure handling. They pass after implementation. These establish previously missing policies, not previously claimed Safari defects.
- The initial formatting check failed on `docs/troubleshooting.md`; it was corrected.
- Updating Playwright left its expected Chromium headless revision absent. That launch-only run failed without exercising playback. Subsequent tests used installed Chrome; the failed launch directory was retained.
- Adding a second quality-related label made an existing browser locator ambiguous. The full run exposed it; the preference label was made distinct and a playground regression added. The final Chrome run passed all 20 cases.
- An actual browser regression demonstrated an upstream minimum-bitrate floor defeating a startup-only preference: the first segment came from the high rendition. Resetting that floor when valid preferences are supplied makes the first segment come from the intended low rendition. Before/after evidence is in `test-results/upgrade-startup-floor-before` and `test-results/upgrade-startup-floor-after`; cap/manual/fallback tests also include conflicting upstream settings.
- The earlier standard soak was interrupted to apply that correction. It is not counted as an endurance pass; both final 30-minute workloads started after the runtime correction.
- Windows WebKit timed out navigating the playground in two attempts. A separate blank-page probe returned no native HLS capability. The native test now probes before navigation and explicitly skips unsupported engines; this does not establish physical Safari compatibility or resolve the Windows navigation issue.
- The last formatting sweep found the newly written report and a package-check line unformatted. They were formatted before final verification.

## Performance and resource evidence

The final measured runtime emits 63,904 bytes of ESM JavaScript, 13,474 bytes gzipped, excluding dependencies. The planning baseline was 46,229 / 10,263 bytes. A minified browser core including hls.js is 759,687 / 206,740 bytes versus 751,336 / 204,629 bytes at baseline: about 2.1 KB additional gzip. Selection-only bundling remains 255 bytes, without React or hls.js. These are implementation costs, not startup benchmarks.

The final Chrome loopback sample measured 1.400 s attachment-to-playing VOD startup, 0.328 s live startup and 0.365–0.535 s readiness across five source replacements. Both short samples had zero measured rebuffering. Post-GC heap changed by +1,136,564 bytes across the workload. The baseline used another browser build and host load; no performance improvement or leak-free claim follows from that comparison. See local benchmark JSON under `test-results/upgrade-release-candidate-chrome`.

Both final endurance workloads used the runtime fingerprint above. The standard run completed at 12:02:58 UTC and the encrypted run at 12:05:51 UTC on 17 November. Their Playwright result files report passed. Local `test-results/upgrade-evidence/soak-summary.json` records the aggregate evidence.

| 30-minute workload               | Post-GC heap trend | DOM/listener trend | Maximum buffer | Rebuffer ratio / terminal errors |
| -------------------------------- | ------------------ | ------------------ | -------------- | -------------------------------- |
| CMAF LL-HLS                      | +122,860 bytes     | 0 / 0              | 33.50 s        | 0 / 0                            |
| AES-128 rotating unique key URLs | +27,520 bytes      | 0 / 0              | 36.04 s        | 0 / 0                            |

Each workload completed seven cycles with 33 active samples. The final teardown of each had zero pending requests, timers, event listeners, detached roots and owned MediaSource URLs, with 12 baseline DOM nodes. The standard workload's request-failure counter rose four times, each first observed immediately after destruction; this is consistent with cancellation of pending requests, not a measured terminal playback failure. The encrypted workload recorded no failed requests. Heap trends compare post-warm-up teardown medians, not native-process RSS or continuous-session growth. Individual sessions lasted at most about 4.5 minutes; the encrypted run does not establish six-hour or 24-hour key retention behaviour.

Soak measurements cover renderer JavaScript heap, DOM/listeners, detached roots, timers, pending requests, MediaSource URLs, buffer lengths and frames. They exclude native decoder/worker memory and physical-device power. The application and upstream own their own allocations; a small heap delta alone cannot prove cleanup.

## Remaining risks and release recommendation

These findings and the release recommendation describe the original upgrade before 2.1.0. Exact-candidate device and long-session evidence was outstanding at the time. [Current roadmap](engineering-roadmap.md) · [Release procedure](qualification.md)

- Native HLS cannot enforce injected headers, per-request origins or reliable HTTP-status renewal. Its decoder recovery and stall behaviour still need real devices.
- Proactive credential rotation, server authorisation, cross-player refresh coordination, CORS/cookies and CDN trust remain application responsibilities. Reactive retries remain finite.
- The documented upstream shared-loader logger and unique-key retention concerns remain; this upgrade does not monkey-patch private upstream internals. Keep debug disabled and qualify long encrypted deployments separately.
- Quality caps are preferences, not security or transfer limits. They can conservatively exclude later acceptable renditions because upstream ladders are not strictly bitrate ordered.
- Offline VOD, DRM adapters, specialised subtitle rendering, persistence/source management, packaged UI and casting remain deferred or application-owned as recorded in the roadmap. OpenTelemetry remains an application bridge.
- No runtime dependency was added. A future minor release is appropriate for the additive API, after qualification and explicit release authorisation.
