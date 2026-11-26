#!/usr/bin/env node
// Renders every catalog preset's preview.webp (src/catalog/presets/*) with the same framing.
//
//   npm run catalog:previews                  all presets
//   npm run catalog:previews -- overcast      only the named presets
//
// Needs the dev server running (SKYBOX_URL, default http://skybox.localhost). Rendering uses WebGPU,
// so the capture page opens in your default browser rather than a headless one; leave the tab in
// the foreground until the script finishes.

import { spawn } from "node:child_process";

const BASE_URL = (process.env.SKYBOX_URL ?? "http://skybox.localhost").replace(/\/$/, "");
const POLL_MS = 500;
/** Longest the whole run may take before the script gives up. */
const RUN_TIMEOUT_MS = 10 * 60_000;
/** Longest to wait for the browser to load the page and start. */
const START_TIMEOUT_MS = 60_000;

async function api(path, init) {
  let response;

  try {
    response = await fetch(`${BASE_URL}/__catalog${path}`, init);
  } catch {
    throw new Error(`Can't reach the dev server at ${BASE_URL}. Start it, or set SKYBOX_URL.`);
  }

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body.error ?? `${init?.method ?? "GET"} ${path} failed (${response.status}).`);
  }

  return body;
}

function openInBrowser(url) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];

  spawn(command, args, { detached: true, stdio: "ignore" }).unref();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const only = process.argv.slice(2);
  const run = await api("/runs", {
    body: JSON.stringify({ only }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });

  if (run.presets.length === 0) {
    console.log("The catalog has no presets.");
    return;
  }

  const url = `${BASE_URL}/catalog-capture.html?run=${run.id}`;

  console.log(`Capturing ${run.presets.length} preset preview(s) in your browser: ${url}`);
  openInBrowser(url);

  const started = Date.now();
  let reported = 0;
  let state = run;

  while (state.state !== "done" && state.state !== "failed") {
    const elapsed = Date.now() - started;

    if (state.state === "waiting" && elapsed > START_TIMEOUT_MS) {
      throw new Error(`The capture page didn't start. Open ${url} in a browser with WebGPU.`);
    }

    if (elapsed > RUN_TIMEOUT_MS) {
      throw new Error("The capture run timed out.");
    }

    await sleep(POLL_MS);
    state = await api(`/runs/${run.id}`);

    for (const result of state.results.slice(reported)) {
      console.log(result.ok ? `  ✓ ${result.id}` : `  ✗ ${result.id}: ${result.error}`);
    }

    reported = state.results.length;
  }

  if (state.state === "failed") {
    throw new Error(state.error ?? "Some previews could not be captured.");
  }

  console.log(`Wrote ${reported} preview(s) to src/catalog/presets/.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
