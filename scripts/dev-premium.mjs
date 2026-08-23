// Dev orchestrator for the custom "Premium" Paperclip dashboard.
//
// 1. Compiles the Electron main/preload TypeScript (tsc -> dist/).
// 2. Starts the local LangGraph setup service on loopback.
// 3. Starts the Vite dev server for the React renderer (app/).
// 4. Boots Electron against dist/premium/main.js, pointed at both.
//
// This is fully independent from the official `pnpm dev` flow: it never starts
// the embedded @paperclipai/server and only talks to a remote Paperclip API.

import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const VITE_PORT = Number(process.env.PREMIUM_VITE_PORT ?? 5173);
const VITE_URL = `http://localhost:${VITE_PORT}`;

// The setup interview service binds loopback only and is never exposed.
const ONBOARDING_PORT = Number(process.env.ONBOARDING_PORT ?? 8788);
const ONBOARDING_URL = `http://127.0.0.1:${ONBOARDING_PORT}`;

const children = [];
let shuttingDown = false;

function run(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });
  children.push(child);
  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    // If any critical child dies, tear everything down.
    if (code !== 0 && code !== null) {
      console.error(`[dev:premium] ${command} exited with code ${code} (${signal ?? "no signal"})`);
    }
    shutdown();
  });
  return child;
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function waitForPort(port, timeoutMs, host = "localhost", label = "Service") {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tryConnect = () => {
      // Vite binds to "localhost", which resolves to ::1 first on macOS, so
      // connect by hostname rather than a hardcoded 127.0.0.1.
      const sock = net.createConnection({ port, host }, () => {
        sock.destroy();
        resolve();
      });
      sock.on("error", () => {
        if (Date.now() > deadline) {
          reject(new Error(`${label} did not start on port ${port} within ${timeoutMs}ms`));
          return;
        }
        setTimeout(tryConnect, 300);
      });
    };
    tryConnect();
  });
}

function exec(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    child.on("exit", (code) => {
      code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} failed (${code})`));
    });
  });
}

async function main() {
  console.log("[dev:premium] Compiling Electron main/preload (tsc)...");
  await exec("npx", ["tsc"]);

  console.log("[dev:premium] Starting setup interview service...");
  run("npx", ["tsx", "services/onboarding/server.ts"], {
    env: { ...process.env, ONBOARDING_PORT: String(ONBOARDING_PORT) },
  });

  console.log("[dev:premium] Starting Vite dev server...");
  run("npx", ["vite", "--config", "app/vite.config.ts", "--port", String(VITE_PORT), "--strictPort"]);

  await Promise.all([
    waitForPort(VITE_PORT, 30_000, "localhost", "Vite"),
    waitForPort(ONBOARDING_PORT, 45_000, "127.0.0.1", "Setup service"),
  ]);
  console.log(`[dev:premium] Vite ready at ${VITE_URL}. Launching Electron...`);

  run("npx", ["electron", "dist/premium/main.js"], {
    env: {
      ...process.env,
      PREMIUM_VITE_URL: VITE_URL,
      ONBOARDING_SERVICE_URL: ONBOARDING_URL,
      ELECTRON_ENABLE_LOGGING: "1",
    },
  });
}

main().catch((error) => {
  console.error("[dev:premium] Failed to start:", error);
  shutdown();
});
