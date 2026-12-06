import { defineConfig } from "vite";
import { llFixture, llLadderFixture } from "./scripts/ll-fixture.mjs";
import { encryptedFixture } from "./scripts/encrypted-fixture.mjs";
import { readFileSync } from "node:fs";

const boot = Date.now();
export default defineConfig({
  plugins: [
    {
      name: "local-live-fixture",
      configureServer(server) {
        if (process.env.APPLE_TARGET === "ios") {
          const reports = new Map();
          server.middlewares.use(
            "/apple-sim-report",
            async (request, response) => {
              const id = new URL(
                request.url,
                "http://localhost",
              ).searchParams.get("id");
              if (!id || !/^[a-f0-9-]{36}$/.test(id))
                return response.writeHead(400).end();
              if (request.method === "GET") {
                const report = reports.get(id);
                if (!report) return response.writeHead(404).end();
                return response
                  .writeHead(200, {
                    "Content-Type": "application/json",
                    "Cache-Control": "no-store",
                  })
                  .end(report);
              }
              if (request.method !== "POST" || reports.size >= 8)
                return response.writeHead(405).end();
              let body = "";
              try {
                for await (const chunk of request) {
                  body += chunk;
                  if (body.length > 16_384) {
                    response.writeHead(413).end();
                    return;
                  }
                }
                JSON.parse(body);
                reports.set(id, body);
                response.writeHead(204).end();
              } catch {
                response.writeHead(400).end();
              }
            },
          );
        }
        server.middlewares.use(
          "/auth-fixture/manifest.m3u8",
          (request, response) => {
            if (request.headers["x-fixture-token"] !== "renewed-demo") {
              response.writeHead(401).end();
              return;
            }
            response
              .writeHead(200, {
                "Content-Type": "application/vnd.apple.mpegurl",
                "Cache-Control": "no-store",
              })
              .end(
                readFileSync("public/fixtures/low/index.m3u8", "utf8").replace(
                  /seg\d+\.ts/g,
                  (name) => `/fixtures/low/${name}`,
                ),
              );
          },
        );
        server.middlewares.use("/encrypted", encryptedFixture(boot));
        server.middlewares.use("/fixture-revision", (_request, response) => {
          response.end(process.env.GITHUB_SHA ?? "local");
        });
        server.middlewares.use("/live/ll.m3u8", llFixture(boot));
        server.middlewares.use("/live/ll-ladder", llLadderFixture(boot));
        server.middlewares.use("/live/stream.m3u8", (_req, res) => {
          const sequence = Math.floor((Date.now() - boot) / 1000);
          const segments = Array.from({ length: 6 }, (_, offset) => {
            const segment = (sequence + offset) % 30;
            const discontinuity =
              offset > 0 && segment === 0 ? "#EXT-X-DISCONTINUITY\n" : "";
            return `${discontinuity}#EXTINF:1.0,\n/fixtures/low/seg${String(segment).padStart(3, "0")}.ts`;
          }).join("\n");
          res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
          res.setHeader("Cache-Control", "no-store");
          res.end(
            `#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-TARGETDURATION:1\n#EXT-X-MEDIA-SEQUENCE:${sequence}\n#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor(sequence / 30)}\n#EXT-X-INDEPENDENT-SEGMENTS\n${segments}\n`,
          );
        });
      },
    },
  ],
});
