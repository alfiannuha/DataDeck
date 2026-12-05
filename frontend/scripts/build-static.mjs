#!/usr/bin/env node
// Cross-platform static build: the previous npm script used Unix-only inline
// env syntax (`VAR=value next build`), which fails on Windows cmd/PowerShell.
// This sets the same environment variables and runs `next build` identically on
// every platform.
import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  DATADECK_STATIC_EXPORT: "true",
  // Same-origin requests in the static bundle (empty API base URL).
  NEXT_PUBLIC_API_URL: "",
};

const result = spawnSync("next", ["build"], {
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});

process.exit(result.status ?? 1);
