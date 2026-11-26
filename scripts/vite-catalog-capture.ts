import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

// Dev-server side of `npm run catalog:previews` (scripts/capture-catalog-previews.mjs). The script
// starts a run here and opens catalog-capture.html in the browser; that page renders each preset
// and writes its preview through these endpoints, reporting progress the script polls.
//
//   GET  /__catalog/presets              preset folder names
//   GET  /__catalog/presets/:id/document the preset's document.skybox.json
//   PUT  /__catalog/presets/:id/preview  WebP body → the preset's preview.webp
//   POST /__catalog/runs                 { only?: string[] } → a new run
//   GET  /__catalog/runs/:run            the run's state
//   POST /__catalog/runs/:run/events     progress from the capture page
//
// The page reads presets from here rather than importing the catalog module: writing a preview into
// src/ would otherwise hot-reload the page in the middle of a run.

const PRESETS_DIR = fileURLToPath(new URL("../src/catalog/presets", import.meta.url));
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

type PresetResult = { error?: string; id: string; ok: boolean };

type CaptureRun = {
  error?: string;
  id: string;
  presets: string[];
  results: PresetResult[];
  state: "waiting" | "running" | "done" | "failed";
};

type CaptureEvent =
  | { type: "start" }
  | ({ type: "result" } & PresetResult)
  | { error?: string; type: "finish" };

function presetIds(): string[] {
  if (!existsSync(PRESETS_DIR)) {
    return [];
  }

  return readdirSync(PRESETS_DIR, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        ID_PATTERN.test(entry.name) &&
        existsSync(join(PRESETS_DIR, entry.name, "document.skybox.json"))
    )
    .map((entry) => entry.name)
    .sort();
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks);
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(body));
}

function isWebp(bytes: Buffer): boolean {
  return (
    bytes.length > 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  );
}

export function catalogCapturePlugin(): Plugin {
  const runs = new Map<string, CaptureRun>();

  return {
    name: "catalog-capture",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__catalog", async (request, response, next) => {
        const [path = ""] = (request.url ?? "").split("?");
        const parts = path.split("/").filter(Boolean);
        const method = request.method ?? "GET";

        try {
          if (parts[0] === "presets") {
            const [, id, resource] = parts;

            if (!id && method === "GET") {
              return send(response, 200, presetIds());
            }

            if (!id || !presetIds().includes(id)) {
              return send(response, 404, { error: `No preset "${id ?? ""}".` });
            }

            if (resource === "document" && method === "GET") {
              response.setHeader("Content-Type", "application/json");
              response.setHeader("Cache-Control", "no-store");
              return response.end(readFileSync(join(PRESETS_DIR, id, "document.skybox.json")));
            }

            if (resource === "preview" && method === "PUT") {
              const body = await readBody(request);

              if (!isWebp(body)) {
                return send(response, 400, { error: "The preview must be a WebP image." });
              }

              writeFileSync(join(PRESETS_DIR, id, "preview.webp"), body);
              return send(response, 200, { bytes: body.length, id });
            }
          }

          if (parts[0] === "runs") {
            const [, runId, resource] = parts;

            if (!runId && method === "POST") {
              const { only } = JSON.parse((await readBody(request)).toString() || "{}") as {
                only?: string[];
              };
              const available = presetIds();
              const unknown = (only ?? []).filter((id) => !available.includes(id));

              if (unknown.length > 0) {
                return send(response, 404, { error: `No preset ${unknown.map((id) => `"${id}"`).join(", ")}.` });
              }

              const run: CaptureRun = {
                id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
                presets: only?.length ? only : available,
                results: [],
                state: "waiting",
              };

              runs.set(run.id, run);
              return send(response, 201, run);
            }

            const run = runId ? runs.get(runId) : undefined;

            if (!run) {
              return send(response, 404, { error: `No run "${runId ?? ""}".` });
            }

            if (!resource && method === "GET") {
              return send(response, 200, run);
            }

            if (resource === "events" && method === "POST") {
              const event = JSON.parse((await readBody(request)).toString()) as CaptureEvent;

              if (event.type === "start") {
                run.state = "running";
              } else if (event.type === "result") {
                run.results.push({ error: event.error, id: event.id, ok: event.ok });
              } else if (event.type === "finish") {
                run.error = event.error;
                run.state = event.error || run.results.some((result) => !result.ok) ? "failed" : "done";
              }

              return send(response, 200, run);
            }
          }

          next();
        } catch (error) {
          send(response, 500, { error: error instanceof Error ? error.message : String(error) });
        }
      });
    },
  };
}
