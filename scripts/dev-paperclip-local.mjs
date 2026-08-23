// Disposable Paperclip instance for testing the Premium dashboard end to end.
//
// The desktop app refuses `local_trusted` remotes, so the bundled server is
// started in upstream `authenticated` mode on its own port with its own
// PAPERCLIP_HOME. Nothing here touches the real `pnpm dev` instance, and the
// whole thing can be thrown away with `--reset`.
//
//   node scripts/dev-paperclip-local.mjs [--port 3200] [--reset]
//
// Company deletion is enabled so test companies created by the setup interview
// can be removed again, which the default authenticated config forbids.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const portArg = args.indexOf("--port");
const PORT = Number(portArg >= 0 ? args[portArg + 1] : (process.env.PORT ?? 3200));
const RESET = args.includes("--reset");

const HOME_DIR = process.env.PAPERCLIP_LOCAL_HOME ?? path.join(root, ".local-paperclip");
const SECRET_FILE = path.join(HOME_DIR, "auth-secret");

/**
 * npm tarballs cannot carry symlinks, so the embedded Postgres build arrives
 * with only its fully-versioned dylibs. The loader asks for the shortened and
 * unversioned aliases, and initdb aborts without them.
 */
function repairEmbeddedPostgresLibs() {
  const pnpmDir = path.join(root, "node_modules", ".pnpm");
  if (!fs.existsSync(pnpmDir)) return 0;

  const pkg = fs
    .readdirSync(pnpmDir)
    .find((entry) => entry.startsWith("@embedded-postgres+"));
  if (!pkg) return 0;

  const scope = pkg.slice("@embedded-postgres+".length).split("@")[0];
  const libDir = path.join(pnpmDir, pkg, "node_modules", "@embedded-postgres", scope, "native", "lib");
  if (!fs.existsSync(libDir)) return 0;

  let created = 0;
  for (const file of fs.readdirSync(libDir)) {
    if (!file.endsWith(".dylib")) continue;
    if (fs.lstatSync(path.join(libDir, file)).isSymbolicLink()) continue;

    // libicudata.77.1.dylib -> libicudata.77.dylib and libicudata.dylib
    const aliases = new Set([
      file.replace(/\.(\d+)\.[\d.]+\.dylib$/, ".$1.dylib"),
      file.replace(/\.[\d.]+\.dylib$/, ".dylib"),
    ]);

    for (const alias of aliases) {
      if (alias === file) continue;
      const target = path.join(libDir, alias);
      if (fs.existsSync(target)) continue;
      fs.symlinkSync(file, target);
      created += 1;
    }
  }
  return created;
}

function assertSqliteBuilt() {
  const pnpmDir = path.join(root, "node_modules", ".pnpm");
  const pkg = fs.existsSync(pnpmDir)
    ? fs.readdirSync(pnpmDir).find((entry) => entry.startsWith("sqlite3@"))
    : null;
  if (!pkg) return;

  const binding = path.join(
    pnpmDir,
    pkg,
    "node_modules",
    "sqlite3",
    "build",
    "Release",
    "node_sqlite3.node",
  );
  if (fs.existsSync(binding)) return;

  throw new Error(
    "sqlite3 has no native binding. pnpm blocks its build script by default — run `pnpm rebuild sqlite3` (package.json already allows it via pnpm.onlyBuiltDependencies).",
  );
}

/**
 * The server entry only boots when argv[1] matches its own module URL, which
 * fails through pnpm's symlinked node_modules path.
 */
function resolveServerEntry() {
  const entry = path.join(root, "node_modules", "@paperclipai", "server", "dist", "index.js");
  if (!fs.existsSync(entry)) {
    throw new Error("@paperclipai/server is not installed. Run `pnpm install` first.");
  }
  return fs.realpathSync(entry);
}

function authSecret() {
  if (fs.existsSync(SECRET_FILE)) return fs.readFileSync(SECRET_FILE, "utf8").trim();
  const secret = randomBytes(32).toString("hex");
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

function main() {
  if (RESET && fs.existsSync(HOME_DIR)) {
    console.log(`[paperclip:local] Removing ${HOME_DIR}`);
    fs.rmSync(HOME_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(HOME_DIR, { recursive: true });

  const linked = repairEmbeddedPostgresLibs();
  if (linked > 0) {
    console.log(`[paperclip:local] Restored ${linked} embedded Postgres library symlinks.`);
  }
  assertSqliteBuilt();

  const entry = resolveServerEntry();
  const origin = `http://127.0.0.1:${PORT}`;

  console.log(`[paperclip:local] Starting authenticated Paperclip on ${origin}`);
  console.log(`[paperclip:local] Data directory: ${HOME_DIR}`);

  const child = spawn(process.execPath, [entry], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(PORT),
      PAPERCLIP_HOME: HOME_DIR,
      PAPERCLIP_DEPLOYMENT_MODE: "authenticated",
      PAPERCLIP_AUTH_PUBLIC_BASE_URL: origin,
      PAPERCLIP_ALLOWED_HOSTNAMES: "127.0.0.1,localhost",
      PAPERCLIP_MIGRATION_AUTO_APPLY: "true",
      PAPERCLIP_ENABLE_COMPANY_DELETION: "true",
      BETTER_AUTH_SECRET: authSecret(),
    },
  });

  const stop = () => child.kill("SIGTERM");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  child.on("exit", (code) => process.exit(code ?? 0));
}

try {
  main();
} catch (error) {
  console.error(`[paperclip:local] ${error.message}`);
  process.exit(1);
}
