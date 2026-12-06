import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const { APPLE_TARGET: target, GITHUB_SHA: revision } = process.env;
assert.ok(["macos", "ios"].includes(target) && revision);
const directory = "test-results/apple-playback";
mkdirSync(directory, { recursive: true });
const report = { target, revision, checks: [] };
const ios = target === "ios";
const port = ios ? 4723 : 4444;

async function driver(path, method = "GET", body) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(120_000),
  });
  const { value } = await response.json();
  if (!response.ok || value?.error)
    throw new Error(`${method} ${path}: ${value?.message ?? response.status}`);
  return value;
}

async function poll(label, read, timeout = 25_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await read();
    if (result) return result;
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

let session;
let latest;
let mode;
const call = (path, method, body) =>
  driver(`/session/${session}${path}`, method, body);
const evaluate = (script) =>
  call("/execute/sync", "POST", { script, args: [] });
async function click(selector) {
  const element = await call("/element", "POST", {
    using: "css selector",
    value: selector,
  });
  await call(
    `/element/${element["element-6066-11e4-a52e-4f735466cecf"]}/click`,
    "POST",
    {},
  );
}
async function screenshot(name) {
  const image = await call("/screenshot");
  writeFileSync(`${directory}/${name}.png`, Buffer.from(image, "base64"));
}

try {
  await poll("fixture server", () =>
    fetch("http://127.0.0.1:4175/fixture-revision", {
      signal: AbortSignal.timeout(2000),
    })
      .then(async (response) => (await response.text()) === revision)
      .catch(() => false),
  );
  const capabilities = ios
    ? {
        browserName: "Safari",
        platformName: "iOS",
        "appium:automationName": "XCUITest",
        "appium:udid": process.env.SIMULATOR_UDID,
        "appium:safariInitialUrl": "",
      }
    : { browserName: "safari" };
  if (ios) assert.ok(capabilities["appium:udid"], "Missing simulator UDID");
  const launched = await driver("/session", "POST", {
    capabilities: { alwaysMatch: capabilities },
  });
  session = launched.sessionId;
  assert.ok(session, "WebDriver did not return a Safari session");
  const { browserName, browserVersion, platformName } = launched.capabilities;
  assert.match(browserName, /safari/i);
  report.browser = { browserName, browserVersion, platformName };

  for (mode of ["native", "auto"]) {
    latest = null;
    await call("/url", "POST", {
      url: `http://127.0.0.1:4175/apple-playback.html?engine=${mode}`,
    });
    await poll("fixture page", () =>
      evaluate(
        "return Boolean(window.applePlayback && !document.querySelector('#play').disabled)",
      ),
    );
    const play = async (rendition, width) =>
      poll(`${mode} ${rendition} video frames`, async () => {
        latest = await evaluate("return window.applePlayback.sample()");
        assert.equal(latest.revision, revision);
        assert.equal(latest.mode, mode);
        assert.ok(
          latest.frameCallback,
          "Safari cannot report presented frames",
        );
        assert.notEqual(latest.status, "error", JSON.stringify(latest.error));
        if (mode === "native") assert.equal(latest.engine, "native");
        return latest.status === "playing" &&
          latest.rendition === rendition &&
          latest.frameWidth === width &&
          latest.frames > 3 &&
          latest.frameTime > 0.5 &&
          latest.currentTime > 0.5
          ? latest
          : null;
      });
    await click("#play");
    const first = await play("low", 320);
    await click("#switch");
    const second = await play("high", 640);
    await screenshot(mode);
    assert.equal(await evaluate("return window.applePlayback.destroy()"), true);
    report.checks.push({ mode, first, second, teardown: "passed" });
  }
} catch (error) {
  report.error = error.message;
  report.failedMode = mode;
  report.lastSample = latest;
  if (session) await screenshot("failure").catch(() => {});
  throw error;
} finally {
  writeFileSync(`${directory}/${target}.json`, JSON.stringify(report, null, 2));
  if (session) await call("", "DELETE").catch(console.error);
}
