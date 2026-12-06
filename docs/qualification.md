# Playback qualification and release

Install the lockfile with `npm ci --ignore-scripts`. CI runs on pushes to `master`, on pull requests and on manual dispatch. It checks package compatibility on Node 22, 24 and 26, including React 18.2 and the locked React version. TypeScript 7 builds the library. ESLint and the telemetry recipe test use the TypeScript 6 compiler API.

## Checks for each change

- Run `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test`. The tests exercise source ownership, native adapter attachment and cleanup, recovery deadlines, stale callbacks, React Strict Mode and selective subscriptions.
- Run `npm run check:package` to install and exercise the packed library in isolated consumers. Set `CHECK_NEXT=1` to include Next.js prerendering and request-time SSR. CI also audits the lockfile and checks registry signatures.
- With FFmpeg on PATH, run `npm run fixtures`, `npx playwright install chromium firefox` and `npm run test:browser`. CI runs Chrome, Edge and Firefox against one fixture set. CI caches the fixtures by generator version. The Firefox job installs the system H.264 decoder separately. Set `PLAYWRIGHT_CHANNEL=chrome` or `msedge` to use an installed Chromium browser locally.
- The browser suite uses local media for rendition changes, alternate tracks, recovery and protected requests. The lifecycle regression reuses one video element across live CMAF and AES-128 sessions. It checks presented frames, distinct key requests, MediaSource URL revocation, media reset, interval cleanup and request completion or cancellation after each teardown.

The CI audit blocks moderate or higher findings and checks registry signatures on Node 24. `npm run audit:ci` reports the temporary exception for `picomatch` 4.0.7 and accepts only the named advisory on development-only lockfile entries. The runtime audit has no exceptions. Remove the exception when the lockfile can use a patched version. [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)

The desktop browser suite does not cover Safari, multi-hour memory growth, or native decoder resource use. The separate Safari workflow and physical iPhone smoke test cover basic VOD playback. See the [compatibility guide](compatibility.md).

## Low-Latency HLS

The local browser suite checks partial segments, blocking reloads and live seeking. The two-rendition fixture also checks consecutive delta updates, a full reload when skipped history is missing, and a manual switch to 360p using a rendition report. The browser tests check playlist requests and presented frames. [Recorded browser results](verification-report.md#ll-hls-delta-and-rendition-report-checks)

After generating the fixtures and installing the browsers, run the three delta and rendition-report tests with the following command.

```sh
node node_modules/@playwright/test/cli.js test --grep "LL-HLS (merges|requests a full|uses a rendition)"
```

For a separate origin smoke test, set `PUBLIC_LL_HLS` to a public LL-HLS manifest. The test checks partial segments, successful blocking reloads and presented frames. Use a public, unsigned URL and keep private URLs out of traces and artefacts. Deployment qualification needs the intended encoder, CDN, codecs and network conditions. [Browser compatibility](compatibility.md)

## VOD playlist and telemetry checks

Generate the fixtures and install the browsers as described above. Run the playlist browser checks and the telemetry recipe test.

```sh
node node_modules/@playwright/test/cli.js test test/browser/playlist.spec.mjs
node --test test/telemetry-recipe.test.mjs
```

The playlist checks use presented video frames, keyboard focus, caption cues and the restored playback time. They also check playback when browser storage is denied. The telemetry test checks that repeat snapshots produce one measurement per source, that only the selected fields reach the meter and that teardown removes both subscriptions. [Local verification results](verification-report.md#optional-integration-checks)

## Check Safari playback

1. In GitHub Actions, open **Apple HLS playback** and select **Run workflow**. The desktop job runs Safari with forced native HLS and automatic engine selection.
2. Open the job artifact. Check that the two H.264 and AAC clips presented frames at the expected sizes, that playback advanced, and that teardown passed.
3. For an experimental iPhone simulator attempt, select **Run the experimental iPhone simulator check** when you dispatch the workflow. Record the result separately. Hosted simulator timeouts do not qualify playback.

For a physical iPhone check, open the test page in Safari from a trusted local preview. Select **Play fixture**, then **Switch and play**. Repeat in automatic mode. Record the device, iOS version, tested revision, and any visible or audible interruption. See the [desktop and physical iPhone results](verification-report.md#apple-playback-and-authenticated-react-rerender-checks).

## AirPlay device check

Run the AirPlay recipe in Safari with a physical receiver available. Play a public HTTPS HLS VOD and use the AirPlay control to select the receiver. Confirm picture and sound on the receiver. Disconnect in Safari and confirm that playback stops on the receiver and can continue locally. Record the tested revision, Safari and OS versions, receiver model and stream format. Physical receiver verification is pending. [AirPlay recipe](usage.md#use-airplay-from-safari)

## Physical Android runner

Register the `hls-device-android` runner with a physical Android device, Chrome, FFmpeg and Appium UiAutomator2. Restrict its runner group to the qualification workflow on protected `master`. Set `DEVICE_DRIVER` to the WebDriver endpoint, `DEVICE_CAPABILITIES` to the Android Chrome capability object with its physical UDID, and `DEVICE_FIXTURE_ORIGIN` to the runner's private LAN origin on port 4175 as reachable by the device. The probe checks the fixture revision, presented frames, engine and teardown.

Dispatch **Android playback qualification** on `master`. Record the run and the revision in its `device-android` artefact alongside the desktop results. Record the check as unrun when a physical device or its runner is unavailable.

## Build a release candidate

1. Run `gh workflow run ci.yml --ref <release-branch>`. Replace `<release-branch>` with the branch that contains the version bump and changelog.
2. Wait for the package and browser jobs to pass. Download the tarball and runtime software bill of materials from the `npm-candidate` artifact.
3. Match the run's commit to the commit you plan to tag. Record any device checks that did not run.
4. After the merge, create a GitHub release for the matching tag. Attach the verified tarball and record its integrity from `npm pack --json` or the file's SHA-512 digest. Do not repack between verification and publication.

## Publish from a maintainer's machine

1. Download the verified tarball from the GitHub release. Confirm that its version matches the release tag.
2. Run `npm whoami` to check the active account. If the session expired, run `npm login --auth-type=web`.
3. Run `npm publish ./usehlsvideoplayer-X.Y.Z.tgz --ignore-scripts --access public --tag latest`. Replace `X.Y.Z` with the release version. Complete npm's browser approval if prompted.
4. Run `npm view usehlsvideoplayer@X.Y.Z dist.integrity` and compare the value to the tarball's integrity. Run `npm dist-tag ls usehlsvideoplayer` and confirm that `latest` points to the release version.
