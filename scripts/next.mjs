// Launcher for `next dev|build|start`.
//
// Windows Smart App Control (and similar Application Control policies) can
// block the unsigned native SWC compiler in node_modules. When that happens we
// switch to Next's official WebAssembly build of SWC and the webpack bundler,
// which need no native binaries. Otherwise Next runs normally (Turbopack).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };

function nativeSwcLoads() {
  const pkg = `@next/swc-${process.platform}-${process.arch}${process.platform === "win32" ? "-msvc" : process.platform === "linux" ? "-gnu" : ""}`;
  try {
    require(pkg);
    return true;
  } catch (e) {
    console.warn(`[signbridge] Native SWC unavailable (${String(e?.message ?? e).split("\n")[0]})`);
    return false;
  }
}

if (process.env.SIGNBRIDGE_FORCE_WASM === "1" || !nativeSwcLoads()) {
  env.NEXT_TEST_WASM_DIR = dirname(require.resolve("@next/swc-wasm-nodejs/package.json"));
  if (args[0] !== "start" && !args.includes("--webpack")) args.push("--webpack");
  console.warn("[signbridge] Using WebAssembly SWC + webpack (slower, but needs no native binaries).");
}

const nextBin = join(dirname(require.resolve("next/package.json")), "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, ...args], { stdio: "inherit", env });
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
