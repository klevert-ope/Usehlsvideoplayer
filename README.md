# usehlsvideoplayer

Play an HLS playlist in an HTML video element. Use the React hook to connect playback state to your UI, or use the TypeScript controller without React. You supply the video element and choose the browser's controls or your own.

## Play a stream in React

The React entry supports React 18.2 and React 19.

1. Install the package.

   ```sh
   npm install usehlsvideoplayer
   ```

2. Create `StreamPlayer.tsx`.

   ```tsx
   "use client";

   import { useHlsPlayer } from "usehlsvideoplayer";

   export function StreamPlayer({ src }: { src: string }) {
     const { videoRef, state, error } = useHlsPlayer({ src });

     return (
       <>
         <video ref={videoRef} controls playsInline />
         <p role="status">{state.status}</p>
         {state.status === "error" && error && (
           <p role="alert">{error.message}</p>
         )}
       </>
     );
   }
   ```

3. Render `<StreamPlayer src="/streams/master.m3u8" />` with a reachable playlist URL. Leave the video's `src` attribute and `<source>` children unset.
4. When the status shows `ready`, select **Play**. The status changes to `playing` when playback starts.

If hls.js loads a stream from a different origin, the media server must allow requests from your app's origin. In Next.js App Router, keep `"use client"` at the top of the player module.

## Choose a playback path

- **Without React.** Import `createPlaybackController` from `usehlsvideoplayer/core`. See [play a stream without React](docs/usage.md#play-a-stream-without-react).
- **On Safari.** Use the default `engine: "auto"` unless you need native playback. Set `engine: "native"` to force native HLS. See [which controls each engine supports](docs/compatibility.md).
- **With an authenticated stream.** Keep the request callbacks stable across React renders. See [the credential renewal example](docs/usage.md#renew-application-owned-credentials). Native HLS uses signed URLs or browser-managed cookies instead of custom request headers.

## Find the right guide

- [Playback recipes](docs/usage.md) for live streams, quality, recovery, and VOD resume.
- [Playback API reference](docs/api.md) for options, state, controls, and metrics.
- [Troubleshoot playback](docs/troubleshooting.md) for loading, support, and playback failures.
- [Migrate from 1.x](docs/migration.md) if you use `Usehlsplayer` or `useHlsVideoPlayer`.
- [Verification report](docs/verification-report.md) for tested devices and known gaps.
- [Security policy](SECURITY.md) for request policy limits and vulnerability reporting.

## Run the playground

Use Node 24 or 26 and FFmpeg with libx264.

```sh
npm ci --ignore-scripts
npm run fixtures
npm run dev
```

Open the URL printed by Vite. Select **VOD playlist example** to switch videos, try captions, or save a position in the current tab. For test and release commands, see the [qualification runbook](docs/qualification.md).

## License

[ISC](LICENSE)
