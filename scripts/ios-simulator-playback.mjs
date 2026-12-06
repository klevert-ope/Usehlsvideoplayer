import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const { SIMULATOR_UDID: udid, GITHUB_SHA: revision } = process.env;
assert.ok(udid && revision, "Missing simulator or revision");
const base = "http://127.0.0.1:4175";
const dir = "test-results/apple-playback";
mkdirSync(dir, { recursive: true });
const report = { target: "ios", revision, checks: [] };

try {
  for (const mode of ["native", "auto"]) {
    const id = randomUUID();
    const resultUrl = `${base}/apple-sim-report?id=${id}`;
    execFileSync(
      "xcrun",
      [
        "simctl",
        "openurl",
        udid,
        `${base}/apple-playback.html?engine=${mode}&simRun=${id}`,
      ],
      { timeout: 20_000, stdio: "inherit" },
    );
    let result;
    const expires = Date.now() + 45_000;
    while (Date.now() < expires) {
      const response = await fetch(resultUrl, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        result = await response.json();
        break;
      }
      assert.equal(response.status, 404);
      await delay(350);
    }
    try {
      execFileSync(
        "xcrun",
        ["simctl", "io", udid, "screenshot", `${dir}/${mode}.png`],
        {
          timeout: 15_000,
          stdio: "inherit",
        },
      );
    } catch (error) {
      console.warn("Simulator screenshot unavailable:", error.message);
    }
    assert.ok(result, `iOS Safari did not report ${mode} playback`);
    report.checks.push(result);
    assert.equal(result.revision, revision);
    assert.equal(result.mode, mode);
    assert.match(result.agent, /iPhone/i);
    assert.ok(!result.error, result.error);
    for (const [sample, width] of [
      [result.first, 320],
      [result.second, 640],
    ]) {
      assert.equal(sample.status, "playing");
      assert.equal(sample.frameWidth, width);
      assert.ok(
        sample.frames > 3 && sample.frameTime > 0.5 && sample.currentTime > 0.5,
      );
      if (mode === "native") assert.equal(sample.engine, "native");
    }
    assert.equal(result.teardown, true);
  }
} catch (error) {
  report.error = error.message;
  throw error;
} finally {
  writeFileSync(`${dir}/ios.json`, JSON.stringify(report, null, 2));
}
