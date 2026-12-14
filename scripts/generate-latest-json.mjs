#!/usr/bin/env node
/**
 * Generate the static updater manifest (`latest.json`) consumed by
 * tauri-plugin-updater after a `tauri build` with `createUpdaterArtifacts`.
 *
 * The macOS updater bundle that Tauri emits is `<bundle>/macos/DataDeck.app.tar.gz`
 * plus a matching `.sig`. Upload both to the GitHub release (keeping the exact
 * asset name set here), then upload the generated `latest.json`. The app's
 * configured endpoint is:
 *   https://github.com/alfiannuha/DataDeck/releases/latest/download/latest.json
 *
 * Usage (run from repo root):
 *   node scripts/generate-latest-json.mjs \
 *     --version 0.9.3 \
 *     --arch aarch64 \
 *     [--notes "release notes"] \
 *     [--repo alfiannuha/DataDeck] \
 *     [--bundle-dir frontend/src-tauri/target/aarch64-apple-darwin/release/bundle] \
 *     [--asset-name DataDeck.app.tar.gz] \
 *     [--out latest.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const version = arg("version");
if (!version) {
  console.error("error: --version is required (e.g. --version 0.9.3)");
  process.exit(1);
}
const cleanVersion = version.replace(/^v/i, "");
const arch = arg("arch", "aarch64");
const repo = arg("repo", "alfiannuha/DataDeck");
const notes = arg("notes", "");
const bundleDir = arg(
  "bundle-dir",
  `frontend/src-tauri/target/${arch === "aarch64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin"}/release/bundle`,
);
const assetName = arg("asset-name", "DataDeck.app.tar.gz");
const out = arg("out", "latest.json");

const sigPath = join(bundleDir, "macos", `${assetName}.sig`);
let signature;
try {
  signature = readFileSync(sigPath, "utf8").trim();
} catch {
  console.error(`error: signature not found at ${sigPath}`);
  console.error("Build with TAURI_SIGNING_PRIVATE_KEY set, then re-run.");
  process.exit(1);
}

const manifest = {
  version: cleanVersion,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    [`darwin-${arch}`]: {
      signature,
      url: `https://github.com/${repo}/releases/download/v${cleanVersion}/${assetName}`,
    },
  },
};

writeFileSync(out, JSON.stringify(manifest, null, 2) + "\n");
console.log(`wrote ${out} for darwin-${arch} v${cleanVersion}`);
