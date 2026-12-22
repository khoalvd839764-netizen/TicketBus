// Gói test TypeScript bằng esbuild (đi kèm Vite) rồi chạy node --test.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const out = fs.mkdtempSync(path.join(os.tmpdir(), "tb-web-test-"));
try {
  const bundle = path.join(out, "behavior.test.mjs");
  await build({
    entryPoints: [path.join(here, "behavior.test.ts")],
    outfile: bundle,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "warning",
  });
  const res = spawnSync(process.execPath, ["--test", bundle, path.join(here, "static.test.mjs")], {
    stdio: "inherit",
  });
  process.exitCode = res.status ?? 1;
} finally {
  fs.rmSync(out, { recursive: true, force: true });
}
