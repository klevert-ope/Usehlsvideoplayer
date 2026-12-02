import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { act as legacyAct } from "react-dom/test-utils";
import { renderToString } from "react-dom/server";

const require = createRequire(import.meta.url);
const Hls = require("hls.js");
const {
  Usehlsplayer,
  useHlsVideoPlayer,
  useHlsController,
  useHlsMetrics,
  useHlsPlayer,
  usePlaybackState,
} = require("usehlsvideoplayer");
const { createElement, StrictMode } = React;
const act = React.act ?? legacyAct;

async function mount(t) {
  const dom = new JSDOM('<div id="root"></div>', {
    url: "https://example.test/",
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.self = dom.window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.querySelector("#root");
  const root = createRoot(container);
  let mounted = true;
  const unmount = async () => {
    if (mounted) {
      mounted = false;
      await act(() => root.unmount());
    }
  };
  t.after(async () => {
    await unmount();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.self;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  function Player({ source, options, id, show = true }) {
    const { videoRef } = useHlsVideoPlayer(source, options);
    return show ? createElement("video", { key: id, ref: videoRef }) : null;
  }

  return {
    renderNode: (node) =>
      act(async () => root.render(createElement(StrictMode, null, node))),
    get video() {
      return container.querySelector("video");
    },
    render: (props) =>
      act(() =>
        root.render(
          createElement(StrictMode, null, createElement(Player, props)),
        ),
      ),
    unmount,
  };
}

test("both package entries expose the old and new hook names and support SSR", async () => {
  const esm = await import("usehlsvideoplayer");
  assert.equal(Usehlsplayer, useHlsVideoPlayer);
  assert.equal(esm.Usehlsplayer, esm.useHlsVideoPlayer);
  function Player() {
    const { videoRef } = esm.useHlsVideoPlayer("/stream.m3u8");
    assert.equal(videoRef.current, null);
    return createElement("video", { ref: videoRef });
  }
  assert.equal(renderToString(createElement(Player)), "<video></video>");
});

test("Strict Mode and stream changes dispose each HLS session once", async (t) => {
  const player = await mount(t);
  const loaded = [];
  const destroyed = [];
  const errors = [];
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", function (source) {
    loaded.push({ hls: this, source, config: this.userConfig });
  });
  t.mock.method(Hls.prototype, "attachMedia", function (video) {
    assert.equal(video, player.video);
  });
  const destroy = Hls.prototype.destroy;
  t.mock.method(Hls.prototype, "destroy", function () {
    destroyed.push(this);
    destroy.call(this);
  });

  await player.render({ source: "/first.m3u8" });
  assert.equal(loaded.length, 2);
  assert.deepEqual(destroyed, [loaded[0].hls]);
  await player.render({
    source: "/first.m3u8",
    options: { onError: errors.push.bind(errors) },
  });
  assert.equal(loaded.length, 2);
  const error = { fatal: true };
  const listener = loaded[1].hls.listeners(Hls.Events.ERROR).at(-1);
  listener(Hls.Events.ERROR, { fatal: false });
  listener(Hls.Events.ERROR, error);
  await act(async () => {});
  assert.equal(errors[0].kind, "hls");
  assert.equal(errors[0].error.code, "unknown");

  await player.render({ source: "/next.m3u8", options: { startLevel: 1 } });
  await player.render({ source: "/next.m3u8", options: { startLevel: 1 } });
  assert.equal(loaded.length, 3);
  assert.equal(loaded[2].source, "https://example.test/next.m3u8");
  assert.deepEqual(loaded[2].config, { startLevel: 1, debug: false });
  await player.render({ source: "/next.m3u8", options: { startLevel: 2 } });
  await player.render({
    source: "/next.m3u8",
    options: { startLevel: 2 },
    id: "replacement",
  });
  await player.render({ source: null });
  assert.equal(loaded.length, 5);
  await player.unmount();
  assert.deepEqual(
    destroyed,
    loaded.map(({ hls }) => hls),
  );
});

test("React allowlist revocation replaces the old protected session even with a reused array", async (t) => {
  const player = await mount(t);
  const allowedOrigins = ["https://example.test", "https://old-cdn.test"];
  const request = { allowedOrigins, credentials: "omit" };
  const configs = [];
  // The adapter must select the Fetch loader before it calls loadSource.
  Object.assign(window, { fetch, AbortController, ReadableStream, Request });
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", function () {
    configs.push(this.config.fetchSetup);
  });
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  function Player() {
    const { videoRef } = useHlsController({ src: "/manifest", request });
    return createElement("video", { ref: videoRef });
  }
  await player.renderNode(createElement(Player));
  const count = configs.length;
  assert.ok(count > 0);
  await configs.at(-1)({ url: "https://old-cdn.test/segment" }, {});
  allowedOrigins.pop();
  await player.renderNode(createElement(Player));
  assert.equal(configs.length, count + 1);
  await assert.rejects(
    configs.at(-1)({ url: "https://old-cdn.test/segment" }, {}),
  );
});

test("React replaces a session when a reused hlsConfig changes", async (t) => {
  const player = await mount(t);
  const config = { startLevel: 0 };
  const loaded = [];
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", function () {
    loaded.push(this.config.startLevel);
  });
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  function Player({ hlsConfig }) {
    const { videoRef } = useHlsController({ src: "/manifest", hlsConfig });
    return createElement("video", { ref: videoRef });
  }
  await player.renderNode(createElement(Player, { hlsConfig: config }));
  assert.ok(loaded.length > 0);
  const initial = [...loaded];
  assert.ok(initial.every((level) => level === 0));
  config.startLevel = 2;
  await player.renderNode(createElement(Player, { hlsConfig: config }));
  await player.renderNode(createElement(Player, { hlsConfig: { ...config } }));
  assert.deepEqual(loaded, [...initial, 2]);
});

test("inline nested HLS policies stay attached until a policy field changes", async (t) => {
  const player = await mount(t);
  const loaded = [];
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  t.mock.method(Hls.prototype, "loadSource", function () {
    loaded.push(this.config.manifestLoadPolicy.default.maxLoadTimeMs);
  });
  const policy = {
    maxTimeToFirstByteMs: 1000,
    maxLoadTimeMs: 5000,
    timeoutRetry: null,
    errorRetry: null,
  };
  let renders = 0;
  function Player({ inline }) {
    const { videoRef } = useHlsPlayer({
      src: ++renders < 15 ? "/stream" : null,
      hlsConfig: {
        manifestLoadPolicy: { default: inline ? { ...policy } : policy },
      },
    });
    return createElement("video", { ref: videoRef });
  }
  await player.renderNode(createElement(Player, { inline: true }));
  const initial = loaded.length;
  assert.ok(initial > 0 && renders < 15);
  await player.renderNode(createElement(Player, { inline: false }));
  assert.equal(loaded.length, initial);
  policy.maxLoadTimeMs = 6000;
  await player.renderNode(createElement(Player, { inline: false }));
  assert.deepEqual(loaded.slice(initial), [6000]);
});

test("legacy object refs follow child-only video replacement", async (t) => {
  const player = await mount(t);
  t.mock.method(globalThis.window.HTMLMediaElement.prototype, "load", () => {});
  t.mock.method(
    globalThis.window.HTMLMediaElement.prototype,
    "canPlayType",
    () => "maybe",
  );
  t.mock.method(Hls, "isSupported", () => false);
  let select;
  function Video({ videoRef }) {
    const [key, setKey] = React.useState(1);
    select = setKey;
    return key ? createElement("video", { key, ref: videoRef }) : null;
  }
  function Owner() {
    const { videoRef } = Usehlsplayer("/stream");
    return createElement(Video, { videoRef });
  }
  await player.renderNode(createElement(Owner));
  const original = player.video;
  assert.equal(original.getAttribute("src"), "https://example.test/stream");
  await act(() => select(0));
  assert.equal(original.getAttribute("src"), null);
  await act(() => select(2));
  assert.notEqual(player.video, original);
  assert.equal(player.video.getAttribute("src"), "https://example.test/stream");
});

test("changing autoplay and quality retains the HLS session", async (t) => {
  const player = await mount(t);
  const instances = [];
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", function () {
    instances.push(this);
  });
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  const levels = [
    { bitrate: 100000, height: 180, width: 320 },
    { bitrate: 300000, height: 360, width: 640 },
  ];
  t.mock.getter(Hls.prototype, "levels", () => levels);
  const media = globalThis.window.HTMLMediaElement.prototype;
  const play = t.mock.method(media, "play", () => Promise.resolve());
  function Player(props) {
    const { videoRef } = useHlsPlayer({ src: "/stream", ...props });
    return createElement("video", { ref: videoRef });
  }
  await player.renderNode(createElement(Player));
  const count = instances.length;
  const hls = instances.at(-1);
  await act(async () => {
    hls.listeners(Hls.Events.MANIFEST_PARSED).at(-2)();
  });
  await player.renderNode(
    createElement(Player, { autoPlay: true, quality: { maxHeight: 180 } }),
  );
  assert.equal(play.mock.callCount(), 0);
  assert.equal(hls.autoLevelCapping, 0);
  await act(async () => {
    Object.defineProperty(player.video, "readyState", { value: 4 });
    player.video.dispatchEvent(new window.Event("canplay"));
  });
  assert.equal(play.mock.callCount(), 1);
  await player.renderNode(createElement(Player, { autoPlay: false }));
  assert.equal(instances.length, count);
  assert.equal(hls.autoLevelCapping, -1);
});

test("native autoplay policy denial remains visible after readiness", async (t) => {
  const player = await mount(t);
  const media = globalThis.window.HTMLMediaElement.prototype;
  t.mock.method(media, "load", () => {});
  t.mock.method(media, "canPlayType", () => "maybe");
  const play = t.mock.method(media, "play", () =>
    Promise.reject(new window.DOMException("Denied", "NotAllowedError")),
  );
  let store;
  function Player() {
    const player = useHlsPlayer({
      src: "/stream",
      engine: "native",
      autoPlay: true,
    });
    store = player.store;
    return createElement("video", { ref: player.videoRef, preload: "none" });
  }
  await player.renderNode(createElement(Player));
  const count = play.mock.callCount();
  assert.ok(count > 0);
  assert.equal(store.getState().error.code, "playback-blocked");
  await act(async () => {
    Object.defineProperty(player.video, "readyState", { value: 4 });
    player.video.dispatchEvent(new window.Event("canplay"));
  });
  assert.equal(play.mock.callCount(), count);
  assert.equal(store.getState().error.code, "playback-blocked");
});

test("state and metrics hooks preserve a class store receiver", async (t) => {
  const player = await mount(t);
  class Store {
    state = { status: "ready" };
    metrics = { startupMs: 15 };
    subscriptions = 0;
    getState() {
      return this.state;
    }
    getMetrics() {
      return this.metrics;
    }
    subscribe() {
      this.subscriptions++;
      return () => this.subscriptions--;
    }
    subscribeMetrics() {
      return this.subscribe();
    }
  }
  const store = new Store();
  function Player() {
    const state = usePlaybackState(store);
    const metrics = useHlsMetrics(store);
    return createElement("video", {
      "data-value": state.status + metrics.startupMs,
    });
  }
  await player.renderNode(createElement(Player));
  assert.equal(player.video.dataset.value, "ready15");
  assert.equal(store.subscriptions, 2);
  await player.unmount();
  assert.equal(store.subscriptions, 0);
});

test("unchanged live playlists preserve rendition and track snapshots", async (t) => {
  const player = await mount(t);
  let hls, store;
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", function () {
    hls = this;
  });
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  function Player() {
    const player = useHlsController({ src: "/stream" });
    store = player.store;
    return createElement("video", { ref: player.videoRef });
  }
  await player.renderNode(createElement(Player));
  const update = hls.listeners(Hls.Events.LEVEL_UPDATED).at(-1);
  const details = { live: true, edge: 50 };
  update(Hls.Events.LEVEL_UPDATED, { details });
  await Promise.resolve();
  const previous = store.getState();
  let updates = 0;
  const unsubscribe = store.subscribe(() => updates++);
  update(Hls.Events.LEVEL_UPDATED, { details });
  update(Hls.Events.LEVEL_UPDATED, { details: { ...details, edge: 51 } });
  await Promise.resolve();
  unsubscribe();
  const current = store.getState();
  assert.equal(updates, 1);
  assert.equal(current.live.edge, 51);
  for (const key of ["quality", "audio", "subtitles"])
    assert.equal(current[key], previous[key]);
});

test("native HLS handles a late video ref, playback errors and cleanup", async (t) => {
  const player = await mount(t);
  const errors = [];
  t.mock.method(Hls, "isSupported", () => false);
  t.mock.method(
    window.HTMLMediaElement.prototype,
    "canPlayType",
    () => "maybe",
  );
  const load = t.mock.method(
    window.HTMLMediaElement.prototype,
    "load",
    () => {},
  );

  await player.render({ source: "/first.m3u8", show: false });
  assert.equal(player.video, null);
  await player.render({
    source: "/first.m3u8",
    options: { onError: errors.push.bind(errors) },
  });
  const video = player.video;
  assert.equal(video.getAttribute("src"), "https://example.test/first.m3u8");
  Object.defineProperty(video, "error", {
    configurable: true,
    value: { code: 4, message: "secret" },
  });
  video.dispatchEvent(new window.Event("error"));
  await act(async () => {});
  assert.equal(errors[0].kind, "native");
  assert.equal(errors[0].error.code, "unsupported");
  assert.doesNotMatch(JSON.stringify(errors), /secret/);

  await player.render({ source: "/second.m3u8" });
  assert.equal(video.getAttribute("src"), "https://example.test/second.m3u8");
  await player.unmount();
  assert.equal(video.getAttribute("src"), null);
  assert.equal(load.mock.callCount(), 2);
});

test("unsupported browsers report once per session and never assign a source", async (t) => {
  const player = await mount(t);
  const errors = [];
  t.mock.method(Hls, "isSupported", () => false);
  await player.render({ source: "/stream.m3u8", show: false });
  await player.render({
    source: "/stream.m3u8",
    options: { onError: errors.push.bind(errors) },
  });
  await player.render({
    source: "/stream.m3u8",
    options: { onError: errors.push.bind(errors) },
  });
  assert.deepEqual(errors, [{ kind: "unsupported" }]);
  assert.equal(player.video.hasAttribute("src"), false);
});

test("a failed HLS setup disposes its instance and a new source can attach", async (t) => {
  const player = await mount(t);
  const errors = [];
  const cause = new Error("setup failed");
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", (source) => {
    if (source.endsWith("/bad.m3u8")) throw cause;
  });
  const attach = t.mock.method(Hls.prototype, "attachMedia", () => {});
  const destroy = Hls.prototype.destroy;
  const cleanup = t.mock.method(Hls.prototype, "destroy", function () {
    destroy.call(this);
  });

  await player.render({ source: null });
  await player.render({
    source: "/bad.m3u8",
    options: { onError: errors.push.bind(errors) },
  });
  assert.equal(errors[0].kind, "setup");
  assert.equal(errors[0].cause.code, "setup");
  assert.doesNotMatch(JSON.stringify(errors), /setup failed/);
  assert.equal(cleanup.mock.callCount(), 1);
  await player.render({ source: "/good.m3u8" });
  assert.equal(attach.mock.callCount(), 1);
  await player.unmount();
  assert.equal(cleanup.mock.callCount(), 2);
});

test("modern hooks render an idle SSR snapshot and preserve stable methods", async (t) => {
  function Server() {
    const { videoRef, state, metrics } = useHlsPlayer({
      src: "/signed.m3u8?secret",
      metrics: true,
    });
    return createElement("video", {
      ref: videoRef,
      "data-status": state.status,
      "data-metrics": String(metrics),
    });
  }
  assert.equal(
    renderToString(createElement(Server)),
    '<video data-status="idle" data-metrics="null"></video>',
  );

  const player = await mount(t);
  t.mock.method(Hls, "isSupported", () => false);
  t.mock.method(
    window.HTMLMediaElement.prototype,
    "canPlayType",
    () => "maybe",
  );
  t.mock.method(window.HTMLMediaElement.prototype, "load", () => {});
  let latest;
  function Player({ src, id }) {
    latest = useHlsPlayer({ src });
    return createElement("video", { key: id, ref: latest.videoRef });
  }
  await player.renderNode(createElement(Player, { src: "/one.m3u8" }));
  const { controls, videoRef } = latest;
  const previous = player.video;
  assert.equal(latest.state.status, "loading");
  await player.renderNode(
    createElement(Player, { src: "/two.m3u8", id: "new" }),
  );
  assert.equal(latest.controls, controls);
  assert.equal(latest.videoRef, videoRef);
  assert.equal(previous.getAttribute("src"), null);
  assert.match(player.video.src, /two\.m3u8$/);
  const current = player.video;
  await player.unmount();
  assert.equal(current.getAttribute("src"), null);
  assert.equal(await controls.play(), false);
});

test("a selector subscriber skips updates from media time samples", async (t) => {
  const player = await mount(t);
  t.mock.method(Hls, "isSupported", () => false);
  t.mock.method(
    window.HTMLMediaElement.prototype,
    "canPlayType",
    () => "maybe",
  );
  t.mock.method(window.HTMLMediaElement.prototype, "load", () => {});
  let renders = 0;
  let fullRenders = 0;
  let store;
  function Status({ playback }) {
    renders++;
    const { status } = usePlaybackState(
      playback,
      (value) => ({ status: value.status }),
      (a, b) => a.status === b.status,
    );
    return createElement("p", null, status);
  }
  function Position({ playback }) {
    fullRenders++;
    return createElement("p", null, usePlaybackState(playback).currentTime);
  }
  function Player() {
    const attachment = useHlsController({ src: "/stream.m3u8" });
    store = attachment.store;
    return createElement(
      React.Fragment,
      null,
      createElement("video", { ref: attachment.videoRef }),
      createElement(Status, { playback: store }),
      createElement(Position, { playback: store }),
    );
  }
  await player.renderNode(createElement(Player));
  const baseline = renders;
  const fullBaseline = fullRenders;
  await act(async () => {
    player.video.currentTime = 5;
    player.video.dispatchEvent(new window.Event("timeupdate"));
  });
  assert.equal(store.getState().currentTime, 5);
  for (let i = 1; i <= 10; i++) {
    await act(async () => {
      player.video.currentTime = 5 + i / 4;
      player.video.dispatchEvent(new window.Event("progress"));
    });
  }
  assert.equal(renders, baseline);
  assert.ok(fullRenders - fullBaseline >= 11);
  t.diagnostic(
    `11 media updates: ${renders - baseline} selected renders, ${fullRenders - fullBaseline} full snapshot renders in Strict Mode`,
  );
  await act(async () => {
    Object.defineProperty(player.video, "readyState", { value: 4 });
    player.video.dispatchEvent(new window.Event("canplay"));
  });
  assert.equal(store.getState().status, "ready");
  assert.ok(renders > baseline);
});

test("authenticated mode fails closed when hls.js cannot activate FetchLoader", async (t) => {
  const player = await mount(t);
  t.mock.method(Hls, "isSupported", () => true);
  const load = t.mock.method(Hls.prototype, "loadSource", () => {});
  let store;
  function Player() {
    const attachment = useHlsController({
      src: "/signed.m3u8",
      request: { allowedOrigins: ["https://example.test"] },
    });
    store = attachment.store;
    return createElement("video", { ref: attachment.videoRef });
  }
  await player.renderNode(createElement(Player));
  assert.equal(store.getState().error.code, "request-policy");
  assert.equal(load.mock.callCount(), 0);
});

test("restricted providers reject origin confusion before requesting credentials", async (t) => {
  const player = await mount(t);
  Object.assign(window, { fetch, AbortController, ReadableStream, Request });
  t.mock.method(Hls, "isSupported", () => true);
  let setup;
  let calls = 0;
  t.mock.method(Hls.prototype, "loadSource", function () {
    setup = this.config.fetchSetup;
  });
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  function Player() {
    const { videoRef } = useHlsController({
      src: "/manifest",
      request: {
        allowedOrigins: ["https://example.test"],
        headers: async (url) => {
          calls++;
          url.hostname = "evil.test";
          return { Authorization: "synthetic-private" };
        },
      },
    });
    return createElement("video", { ref: videoRef });
  }
  await player.renderNode(createElement(Player));
  for (const url of [
    "https://example.test.evil/a",
    "https://example.test@evil.test/a",
    "https://example.test:444/a",
    "javascript:alert(1)",
    "data:text/plain,a",
    "https://user:pass@example.test/a",
    "//evil.test/a",
    "/\\evil.test/a",
  ]) {
    await assert.rejects(setup({ url }, {}));
  }
  assert.equal(calls, 0);
  const request = await setup(
    { url: "https://example.test/segment?signature=synthetic" },
    {},
  );
  assert.equal(calls, 1);
  assert.equal(new URL(request.url).origin, "https://example.test");
  assert.equal(request.redirect, "error");
  assert.equal(request.mode, "cors");
  assert.equal(request.referrerPolicy, "no-referrer");
  assert.equal(request.headers.get("authorization"), "synthetic-private");
});

test("retrying the first deferred load preserves its configured position", async (t) => {
  const player = await mount(t);
  const { browserEngineFactory } = require("../dist/cjs/engines.js");
  let hls;
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", function () {
    hls = this;
  });
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  const positions = [];
  t.mock.method(Hls.prototype, "startLoad", (position) => {
    positions.push(position);
    if (positions.length === 1) throw new Error("Loader setup failed");
  });
  await player.render({ source: null });
  const engine = browserEngineFactory({
    video: player.video,
    url: new URL("https://example.test/stream"),
    options: { hlsConfig: { autoStartLoad: false, startPosition: 12 } },
    changed() {},
    failed() {},
  });
  t.after(() => engine.destroy());
  engine.attach();
  hls.listeners(Hls.Events.MANIFEST_PARSED).at(-2)();
  assert.throws(() => engine.startLoading(), /Loader setup failed/);
  engine.startLoading();
  engine.startLoading();
  assert.deepEqual(positions, [12, 12, -1]);
});

test("the hls adapter limits decoder recovery to an actual decoder error", async (t) => {
  const player = await mount(t);
  const { browserEngineFactory } = require("../dist/cjs/engines.js");
  t.mock.method(Hls, "isSupported", () => true);
  t.mock.method(Hls.prototype, "loadSource", () => {});
  t.mock.method(Hls.prototype, "attachMedia", () => {});
  t.mock.getter(Hls.prototype, "levels", () => [
    { bitrate: 100, width: 320, height: 180 },
  ]);
  const recover = t.mock.method(Hls.prototype, "recoverMediaError", () => {});
  const start = t.mock.method(Hls.prototype, "startLoad", () => {});
  const stop = t.mock.method(Hls.prototype, "stopLoad", () => {});
  await player.render({ source: null });
  const video = player.video;
  const engine = browserEngineFactory({
    video,
    url: new URL("https://example.test/stream"),
    options: {},
    changed() {},
    failed() {},
  });
  assert.equal(engine.recover("recover-media"), false);
  Object.defineProperty(video, "error", {
    configurable: true,
    value: { code: 3 },
  });
  assert.equal(engine.recover("recover-media"), true);
  assert.equal(recover.mock.callCount(), 1);
  assert.equal(engine.recover("restart-loading"), true);
  assert.equal(start.mock.callCount(), 1);
  assert.equal(stop.mock.callCount(), 1);
  engine.destroy();
  assert.equal(engine.recover("recover-media"), false);
});
