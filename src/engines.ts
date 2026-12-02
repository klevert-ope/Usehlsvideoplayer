import Hls from "hls.js";
import { abortable } from "./async.js";
import { hasQualityCaps, qualitySelection } from "./quality.js";
import { selectEngine } from "./engine-selection.js";
import { classifyHlsError, failure, sourceUrl } from "./errors.js";
import type {
  EngineKind,
  PlaybackError,
  PlayerOptions,
  QualityPreferences,
  QualityState,
  RequestOptions,
  TrackState,
} from "./types.js";

export interface EngineFeatures {
  /** The manifest is parsed, even when media loading is explicitly deferred. */
  readonly manifestReady?: boolean;
  readonly bandwidthEstimate?: number | null;
  readonly quality?: QualityState;
  readonly audio?: TrackState;
  readonly subtitles?: TrackState;
  readonly live?: {
    readonly isLive: boolean;
    readonly edge: number;
    readonly syncPosition: number | null;
  };
}

export interface EngineContext {
  readonly video: HTMLVideoElement;
  readonly url: URL;
  readonly options: PlayerOptions;
  readonly changed: () => void;
  readonly failed: (error: PlaybackError) => void;
}

export interface PlaybackEngine {
  readonly kind: EngineKind;
  attach(): void;
  destroy(): void;
  features(): EngineFeatures;
  selectQuality?(level: number | "auto"): void;
  selectAudio?(id: number): void;
  selectSubtitle?(id: number | "off"): void;
  startLoading?(): void;
  /** Return false when recovery is unavailable; the controller reconstructs. */
  recover?(action: "restart-loading" | "recover-media"): boolean;
}

export type EngineFactory = (context: EngineContext) => PlaybackEngine | null;

export interface SessionEngine extends PlaybackEngine {
  updateQuality?(quality?: QualityPreferences): void;
}

function sameRows<T extends object>(
  a: readonly T[] | undefined,
  b: readonly T[],
) {
  return (
    a?.length === b.length &&
    b.every((row, index) =>
      Object.entries(row).every(
        ([key, value]) => a[index]?.[key as keyof T] === value,
      ),
    )
  );
}

function trackSnapshot(
  previous: TrackState | undefined,
  next: TrackState,
): TrackState {
  if (!previous || !sameRows(previous.tracks, next.tracks)) return next;
  return previous.selected === next.selected
    ? previous
    : { ...next, tracks: previous.tracks };
}

const policyMarker = "HLS_REQUEST_POLICY";

function requestPolicy(
  policy: RequestOptions,
  source: URL,
  lifetime: AbortSignal,
) {
  const allowed = new Set(policy.allowedOrigins);
  if (
    !allowed.has(source.origin) ||
    [...allowed].some((origin) => {
      const parsed = sourceUrl(origin, source.href);
      return (
        parsed?.origin !== origin ||
        (parsed.protocol !== "https:" &&
          !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))
      );
    })
  )
    return null;

  return async (
    { url }: { url: string },
    init: RequestInit,
  ): Promise<Request> => {
    const target = sourceUrl(url, source.href);
    if (!target || !allowed.has(target.origin)) throw new Error(policyMarker);
    const pending = new AbortController();
    const abort = () => pending.abort();
    const signals = [lifetime, init.signal].filter(
      (signal): signal is AbortSignal => Boolean(signal),
    );
    for (const signal of signals) {
      if (signal.aborted) pending.abort();
      else signal.addEventListener("abort", abort, { once: true });
    }
    try {
      if (pending.signal.aborted) throw new Error(policyMarker);
      const headers = new Headers(init.headers);
      const supplied = await abortable(
        policy.headers?.(new URL(target.href), { signal: pending.signal }),
        pending.signal,
      );
      if (pending.signal.aborted || !allowed.has(target.origin))
        throw new Error(policyMarker);
      new Headers(supplied).forEach((value, name) => headers.set(name, value));
      return new Request(target.href, {
        ...init,
        headers,
        mode: "cors",
        redirect: "error",
        referrerPolicy: "no-referrer",
        credentials: policy.credentials ?? "same-origin",
      });
    } catch {
      throw new Error(policyMarker);
    } finally {
      for (const signal of signals) signal.removeEventListener("abort", abort);
    }
  };
}

function hlsEngine({
  video,
  url,
  options,
  changed,
  failed,
}: EngineContext): SessionEngine {
  type LoadingPhase =
    | "waiting-manifest"
    | "manifest-ready"
    | "loading"
    | "destroyed";
  const loadingTransitions: Readonly<
    Record<LoadingPhase, readonly LoadingPhase[]>
  > = {
    "waiting-manifest": ["manifest-ready", "destroyed"],
    "manifest-ready": ["loading", "destroyed"],
    loading: ["loading", "destroyed"],
    destroyed: [],
  };
  const policy = options.request;
  const lifetime = new AbortController();
  const fetchSetup = policy && requestPolicy(policy, url, lifetime.signal);
  let loadRequested = options.hlsConfig?.autoStartLoad !== false;
  const validPreference = (value: number | undefined) =>
    value !== undefined && Number.isFinite(value) && value > 0;
  const effectiveQuality = (quality?: QualityPreferences) =>
    hasQualityCaps(quality) || validPreference(quality?.startBitrate)
      ? quality
      : undefined;
  let quality = effectiveQuality(options.quality);
  const kind = "hls.js";
  const rejectPolicy = policy && !fetchSetup;
  const defaultLoader = Hls.DefaultConfig.loader;
  const hls = rejectPolicy
    ? null
    : new Hls({
        ...options.hlsConfig,
        ...(quality ? { autoStartLoad: false, minAutoBitrate: 0 } : {}),
        ...(hasQualityCaps(quality)
          ? {
              capLevelToPlayerSize: false,
              capLevelOnFPSDrop: false,
            }
          : {}),
        ...(options.lowLatency === undefined
          ? {}
          : { lowLatencyMode: options.lowLatency }),
        ...(fetchSetup
          ? {
              loader: defaultLoader,
              fLoader: undefined,
              pLoader: undefined,
              progressive: true,
              fetchSetup,
              xhrSetup: undefined,
              emeEnabled: false,
              enableInterstitialPlayback: false,
            }
          : {}),
        debug: false,
      });
  let phase: LoadingPhase = "waiting-manifest";
  let refreshQueued = false;
  let live: EngineFeatures["live"];
  let metadata: EngineFeatures = {};

  function isDestroyed() {
    return phase === "destroyed";
  }

  function moveLoading(next: LoadingPhase): boolean {
    if (phase === next) return true;
    if (!loadingTransitions[phase].includes(next)) return false;
    phase = next;
    return true;
  }

  function applyQuality(startup = false) {
    if (phase === "destroyed" || !hls || !quality || !hls.levels.length)
      return;
    const { cap, start } = qualitySelection(hls.levels, quality);
    if (cap >= 0) hls.autoLevelCapping = cap;
    if (startup) {
      if (start !== undefined) hls.startLevel = start;
      else if (cap >= 0 && hls.startLevel > cap) hls.startLevel = cap;
    }
  }

  function refresh() {
    if (phase === "destroyed" || !hls) return;
    const tracks = (
      list: typeof hls.audioTracks,
      index: number,
    ): TrackState => ({
      tracks: list.map(({ name, lang }, id) => ({
        id,
        label: name,
        language: lang || null,
      })),
      selected: index < 0 ? null : index,
    });
    const levels = hls.levels.map(({ bitrate, width, height }, id) => ({
      id,
      bitrate,
      width,
      height,
    }));
    const previousQuality = metadata.quality;
    const nextQuality: QualityState = {
      levels:
        previousQuality && sameRows(previousQuality.levels, levels)
          ? previousQuality.levels
          : levels,
      mode: hls.levels.length
        ? hls.autoLevelEnabled
          ? "auto"
          : "manual"
        : "unavailable",
      selected: hls.manualLevel < 0 ? null : hls.manualLevel,
      current: hls.currentLevel < 0 ? null : hls.currentLevel,
    };
    metadata = {
      manifestReady: phase !== "waiting-manifest",
      bandwidthEstimate: Number.isFinite(hls.bandwidthEstimate)
        ? hls.bandwidthEstimate
        : null,
      quality:
        previousQuality &&
        previousQuality.levels === nextQuality.levels &&
        previousQuality.mode === nextQuality.mode &&
        previousQuality.current === nextQuality.current &&
        previousQuality.selected === nextQuality.selected
          ? previousQuality
          : nextQuality,
      audio: trackSnapshot(
        metadata.audio,
        tracks(hls.audioTracks, hls.audioTrack),
      ),
      subtitles: trackSnapshot(
        metadata.subtitles,
        tracks(
          hls.subtitleTracks,
          hls.subtitleDisplay ? hls.subtitleTrack : -1,
        ),
      ),
      live: live && { ...live, syncPosition: hls.liveSyncPosition },
    };
    changed();
  }

  function scheduleRefresh() {
    if (phase === "destroyed" || refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      refresh();
    });
  }

  function startLoading() {
    if (phase === "destroyed" || !hls) return;
    if (phase === "waiting-manifest") {
      loadRequested = true;
      return;
    }
    if (phase !== "loading") applyQuality(true);
    const position = phase === "loading" ? -1 : hls.config.startPosition;
    hls.startLoad(position);
    moveLoading("loading");
  }

  return {
    kind,
    attach() {
      if (phase === "destroyed") return;
      if (
        !hls ||
        (policy &&
          (!hls.config.progressive || hls.config.loader === defaultLoader))
      ) {
        failed(failure("request-policy", kind));
        return;
      }
      const events = Hls.Events;
      hls.on(events.MANIFEST_PARSED, () => {
        if (phase !== "waiting-manifest") return;
        moveLoading("manifest-ready");
        if (hls.config.autoStartLoad) {
          applyQuality(true);
          moveLoading("loading");
        } else if (loadRequested) startLoading();
        else applyQuality();
      });
      hls.on(events.LEVELS_UPDATED, () => applyQuality());
      for (const event of [
        events.MANIFEST_PARSED,
        events.LEVELS_UPDATED,
        events.LEVEL_SWITCHED,
        events.AUDIO_TRACKS_UPDATED,
        events.AUDIO_TRACK_SWITCHED,
        events.AUDIO_TRACK_SWITCHING,
        events.SUBTITLE_TRACKS_UPDATED,
        events.SUBTITLE_TRACK_SWITCH,
      ] as const)
        hls.on(event, scheduleRefresh);
      hls.on(events.LEVEL_UPDATED, (_event, { details }) => {
        live = { isLive: details.live, edge: details.edge, syncPosition: null };
        scheduleRefresh();
      });
      hls.on(events.ERROR, (_event, data) => {
        if (phase === "destroyed") return;
        const error =
          policy &&
          data.response?.code === 0 &&
          data.response.text === policyMarker
            ? failure("request-policy", kind)
            : classifyHlsError(data, video.error?.code);
        // A denied request must stop before upstream can keep trying other renditions.
        failed(
          policy && error.code === "authentication"
            ? { ...error, fatal: true }
            : error,
        );
      });
      hls.loadSource(url.href);
      if (!isDestroyed()) hls.attachMedia(video);
    },
    destroy() {
      if (phase === "destroyed") return;
      moveLoading("destroyed");
      lifetime.abort();
      hls?.destroy();
    },
    features: () =>
      options.metrics && hls
        ? {
            ...metadata,
            bandwidthEstimate: Number.isFinite(hls.bandwidthEstimate)
              ? hls.bandwidthEstimate
              : null,
          }
        : metadata,
    selectQuality(level) {
      if (phase === "destroyed" || !hls) return;
      hls.nextLevel = level === "auto" ? -1 : level;
      if (level === "auto") applyQuality();
      refresh();
    },
    selectAudio(id) {
      if (phase === "destroyed" || !hls) return;
      hls.audioTrack = id;
      refresh();
    },
    selectSubtitle(id) {
      if (phase === "destroyed" || !hls) return;
      hls.subtitleTrack = id === "off" ? -1 : id;
      hls.subtitleDisplay = id !== "off";
      refresh();
    },
    startLoading,
    updateQuality(next) {
      if (phase === "destroyed" || !hls) return;
      const hadCap = hasQualityCaps(quality);
      quality = effectiveQuality(next);
      const capped = hasQualityCaps(quality);
      if (phase !== "loading" || hadCap || capped) {
        hls.config.minAutoBitrate =
          capped || (phase !== "loading" && quality)
            ? 0
            : (options.hlsConfig?.minAutoBitrate ??
              Hls.DefaultConfig.minAutoBitrate);
      }
      if (phase === "waiting-manifest") {
        hls.config.autoStartLoad =
          !quality && options.hlsConfig?.autoStartLoad !== false;
      } else if (capped) {
        applyQuality();
      } else if (hadCap) {
        hls.autoLevelCapping = -1;
      }
      scheduleRefresh();
    },
    recover(action) {
      if (phase === "destroyed" || !hls || !hls.levels.length) return false;
      if (action === "recover-media") {
        if (video.error?.code !== 3) return false;
        hls.recoverMediaError();
      } else {
        hls.stopLoad();
        hls.startLoad(video.currentTime);
        moveLoading("loading");
      }
      return true;
    },
  };
}

function nativeEngine({ video, url, changed }: EngineContext): PlaybackEngine {
  const list = video.textTracks;
  const tracks = () =>
    Array.from(list).filter(
      (track) => track.kind === "subtitles" || track.kind === "captions",
    );
  let subtitles: TrackState | undefined;
  function refresh() {
    const current = tracks();
    const selected = current.findIndex(({ mode }) => mode === "showing");
    subtitles = trackSnapshot(subtitles, {
      tracks: current.map(({ label, language }, id) => ({
        id,
        label,
        language: language || null,
      })),
      selected: selected < 0 ? null : selected,
    });
    changed();
  }
  return {
    kind: "native",
    attach() {
      list.addEventListener?.("addtrack", refresh);
      list.addEventListener?.("removetrack", refresh);
      list.addEventListener?.("change", refresh);
      video.src = url.href;
      refresh();
    },
    destroy() {
      list.removeEventListener?.("addtrack", refresh);
      list.removeEventListener?.("removetrack", refresh);
      list.removeEventListener?.("change", refresh);
      if (video.getAttribute("src") === url.href) {
        video.removeAttribute("src");
        video.load();
      }
    },
    features: () => ({ subtitles }),
    selectSubtitle(id) {
      tracks().forEach((track, index) => {
        track.mode = index === id ? "showing" : "disabled";
      });
      refresh();
    },
  };
}

export const browserEngineFactory = (
  context: EngineContext,
): SessionEngine | null => {
  const { video, options } = context;
  const mode = options.engine ?? "auto";
  const kind = selectEngine(
    mode,
    mode !== "native" && Hls.isSupported(),
    mode !== "hls.js" &&
      Boolean(
        video.canPlayType("application/vnd.apple.mpegurl") ||
        video.canPlayType("application/x-mpegURL"),
      ),
    Boolean(options.request),
  );
  if (kind === "hls.js") return hlsEngine(context);
  if (kind === "native") return nativeEngine(context);
  return null;
};
