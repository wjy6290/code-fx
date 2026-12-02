// Zero-dependency Chrome launcher/discovery for the WebGL2 verification runner.
// Node >= 20: global fetch + WebSocket are used elsewhere; here we only need ChildProcess.

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const IS_WINDOWS = process.platform === "win32";

/** Candidate Chrome/Chromium executable locations, most likely first. */
export function chromeCandidates() {
  const list = [];
  if (process.env.CHROME_PATH) list.push(process.env.CHROME_PATH);
  if (process.env.CHROME_BIN) list.push(process.env.CHROME_BIN);
  if (IS_WINDOWS) {
    const programFiles = process.env["ProgramFiles"] ?? "C:\\Program Files";
    const programFilesX86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
    const localAppData = process.env["LOCALAPPDATA"] ?? path.join(os.homedir(), "AppData", "Local");
    list.push(
      path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe")
    );
  } else if (process.platform === "darwin") {
    list.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    );
  } else {
    list.push("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser");
  }
  // PATH lookup for plain command names.
  for (const name of IS_WINDOWS ? ["chrome.exe", "chrome", "msedge.exe"] : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = whichFirst(name);
    if (found) list.push(found);
  }
  return [...new Set(list)];
}

function whichFirst(exeName) {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, exeName);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      /* keep looking */
    }
  }
  return null;
}

/**
 * Resolve a usable Chrome executable.
 * @param {string|undefined} explicit `--chrome` value
 * @param {(m: string) => void} [log]
 */
export function findChrome(explicit, log = () => {}) {
  if (explicit) {
    const abs = path.resolve(explicit);
    if (fs.existsSync(abs)) return abs;
    log(`[chrome] --chrome 指定的路径不存在: ${abs}`);
  }
  for (const candidate of chromeCandidates()) {
    try {
      if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return path.resolve(candidate);
    } catch {
      /* keep looking */
    }
  }
  return null;
}

/** TCP port availability probe. */
export async function isPortFree(port, host = "127.0.0.1") {
  return await new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, host);
  });
}

/** Find a free port starting at `preferred` (increments, up to `maxTries`). */
export async function pickFreePort(preferred, maxTries = 25) {
  for (let i = 0; i < maxTries; i++) {
    const port = preferred + i;
    if (port > 65535) break;
    if (await isPortFree(port)) return port;
  }
  throw new Error(`no free TCP port near ${preferred} (tried ${maxTries})`);
}

export const HARDWARE_GPU_ARGS = [
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  // Explicit hardware ANGLE backend on Windows (D3D11). Harmless elsewhere; Chrome falls back.
  "--use-angle=d3d11",
  // NOTE: do *not* pass --disable-gpu-driver-bug-workarounds. On Chrome 158 / Windows / ANGLE D3D11 we
  // measured that it makes EXT_disjoint_timer_query_webgl2 disappear (GPU timer data becomes unmeasurable).
];

export const SWIFTSHADER_GPU_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
];

/**
 * Launch a headless Chrome with remote debugging enabled and wait until /json/version answers.
 * @param {{
 *   exe: string,
 *   port: number,
 *   profileDir: string,
 *   gpuArgs?: string[],
 *   headless?: boolean,
 *   extraArgs?: string[],
 *   timeoutMs?: number,
 *   log?: (m: string) => void,
 * }} opts
 * @returns {Promise<{pid: number|null, port: number, version: any, wsUrl: string, child: import("node:child_process").ChildProcess, stderrTail: () => string[], baseArgs: string[], profileDir: string, launchedAt: number}>}
 */
export async function launchChrome(opts) {
  const {
    exe,
    port,
    profileDir,
    gpuArgs = HARDWARE_GPU_ARGS,
    headless = true,
    extraArgs = [],
    timeoutMs = 30000,
    log = () => {},
  } = opts;

  if (!exe) throw new Error("launchChrome: Chrome executable path is required");
  fs.mkdirSync(profileDir, { recursive: true });

  const baseArgs = [
    ...(headless ? ["--headless=new"] : []),
    `--remote-debugging-port=${port}`,
    // DevTools connects with a WebSocket from Node, which sends an Origin header.
    "--remote-allow-origins=*",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--disable-extensions",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-background-networking",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints,CalculateNativeWinOcclusion",
    "--disable-search-engine-choice-screen",
    "--mute-audio",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    "--window-size=1200,800",
    "--enable-unsafe-swiftshader",
    ...gpuArgs,
    ...(IS_WINDOWS ? [] : ["--disable-dev-shm-usage"]),
    ...extraArgs,
    "about:blank",
  ];

  log(`[chrome] ${exe}`);
  log(`[chrome] args: ${baseArgs.join(" ")}`);

  const child = spawn(exe, baseArgs, {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: false,
  });

  const stdoutChunks = [];
  const stderrChunks = [];
  child.stdout?.on("data", (d) => {
    stdoutChunks.push(String(d));
    if (stdoutChunks.length > 200) stdoutChunks.shift();
  });
  child.stderr?.on("data", (d) => {
    stderrChunks.push(String(d));
    if (stderrChunks.length > 200) stderrChunks.shift();
  });

  let exitInfo = null;
  child.once("exit", (code, signal) => {
    exitInfo = { code, signal };
  });

  const stderrTail = () => stderrChunks.join("").split(/\r?\n/).filter(Boolean).slice(-40);
  const deadline = Date.now() + timeoutMs;
  let version = null;
  let lastError = null;
  while (Date.now() < deadline) {
    if (exitInfo) {
      throw new Error(
        `Chrome 启动后立即退出 (code=${exitInfo.code}, signal=${exitInfo.signal})。\n` +
          `命令: ${exe}\n参数: ${baseArgs.join(" ")}\nstderr 尾部:\n${stderrTail().join("\n")}`
      );
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        version = await res.json();
        break;
      }
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = e?.message ?? String(e);
    }
    await sleep(120);
  }
  if (!version) {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    throw new Error(
      `Chrome 在 ${timeoutMs}ms 内未开放 DevTools 端口 ${port}（最后错误: ${lastError}）。\n` +
        `stderr 尾部:\n${stderrTail().join("\n")}`
    );
  }
  return {
    pid: child.pid ?? null,
    port,
    version,
    wsUrl: version.webSocketDebuggerUrl,
    child,
    stderrTail,
    baseArgs,
    profileDir,
    launchedAt: Date.now(),
  };
}

/** Wait for the child process to exit, up to `timeoutMs`. */
async function waitExit(child, timeoutMs) {
  if (child.exitCode !== null) return true;
  return await new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    child.once("exit", () => finish(true));
    setTimeout(() => finish(false), timeoutMs).unref?.();
  });
}

/**
 * Terminate a Chrome instance (graceful first, then tree-kill fallback).
 * @param {Awaited<ReturnType<typeof launchChrome>>|null} handle
 * @param {(m: string)=>void} [log]
 */
export async function closeChrome(handle, log = () => {}) {
  if (!handle?.child) return;
  const child = handle.child;
  if (child.exitCode !== null) return;
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  if (await waitExit(child, 2500)) return;
  if (IS_WINDOWS && handle.pid) {
    log(`[chrome] 强制结束进程树 pid=${handle.pid}`);
    try {
      const killer = spawn("taskkill", ["/PID", String(handle.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      await new Promise((resolve) => killer.once("exit", resolve));
    } catch {
      /* ignore */
    }
  } else {
    try {
      child.kill("SIGKILL");
    } catch {
      /* ignore */
    }
  }
  await waitExit(child, 3000);
}