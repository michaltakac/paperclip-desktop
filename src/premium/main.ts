// ---------------------------------------------------------------------------
// Paperclip Premium — custom dashboard shell (experimental).
//
// This is a PARALLEL Electron entry point. It reuses the existing remote
// connection logic (`src/connection/*`) but, instead of loading Paperclip's
// own web UI, it loads a custom React dashboard and proxies every Paperclip
// API call through the main process using a per-origin partitioned session.
//
// Why proxy through main?
//   The custom renderer is served from the Vite dev server / file:// in
//   production, which is a different origin than the remote Paperclip server.
//   A browser fetch would be blocked by CORS and would not carry the auth
//   cookie. Running the request from the main process via
//   `session.fromPartition(...).fetch(...)` is not subject to browser CORS and
//   automatically includes the Better Auth cookie stored in that partition.
//
// The upstream server is never modified, so the official UI at the remote
// origin keeps working exactly as before.
// ---------------------------------------------------------------------------

import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
  type MenuItemConstructorOptions,
} from "electron";
import path from "node:path";
import { createHash } from "node:crypto";
import { normalizeRemoteUrl } from "../connection/validate";
import { preflightRemoteConnection } from "../connection/preflight";
import type { RemotePreflightResult } from "../connection/types";
import { envFlags, loadEnv } from "./env";
import * as onboarding from "./onboarding/client";
import { applyPackage, type ApiCall, type CompanyPackage } from "./onboarding/apply";
import { speak, transcribe } from "./onboarding/voice";

const VITE_DEV_URL = process.env.PREMIUM_VITE_URL ?? null;

interface RemoteContext {
  origin: string;
  normalizedUrl: string;
  insecureTransport: boolean;
  partition: string;
  ses: Electron.Session;
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let trayWindow: BrowserWindow | null = null;
let remote: RemoteContext | null = null;

const TRAY_WIDTH = 384;
const TRAY_HEIGHT = 560;

app.setName("Paperclip Premium");

// ---------------------------------------------------------------------------
// Remote context + proxy
// ---------------------------------------------------------------------------

function partitionForOrigin(origin: string): string {
  const hash = createHash("sha256").update(origin).digest("hex").slice(0, 12);
  return `persist:premium-${hash}`;
}

function setRemote(input: {
  origin: string;
  normalizedUrl: string;
  insecureTransport: boolean;
}): RemoteContext {
  const partition = partitionForOrigin(input.origin);
  const ses = session.fromPartition(partition);
  remote = {
    origin: input.origin,
    normalizedUrl: input.normalizedUrl,
    insecureTransport: input.insecureTransport,
    partition,
    ses,
  };
  return remote;
}

/**
 * Perform a request against the connected remote using the partition session.
 * Sets Origin/Referer to the remote origin so Better Auth's trustedOrigins
 * CSRF check passes for POST requests (sign-in/sign-out).
 */
async function remoteFetch(
  pathOrUrl: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!remote) {
    throw new Error("Not connected to a Paperclip remote.");
  }

  const url = new URL(pathOrUrl, remote.origin).toString();
  const headers = new Headers(init.headers ?? {});
  headers.set("Origin", remote.origin);
  headers.set("Referer", remote.normalizedUrl);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  return remote.ses.fetch(url, { ...init, headers });
}

interface ProxyResponse {
  ok: boolean;
  status: number;
  data: unknown;
  error?: string;
}

async function readResponse(res: Response): Promise<ProxyResponse> {
  const contentType = res.headers.get("content-type") ?? "";
  let data: unknown = null;
  if (contentType.toLowerCase().includes("application/json")) {
    data = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => "");
    data = text;
  }

  const error = !res.ok
    ? (typeof data === "object" && data && "error" in (data as Record<string, unknown>)
        ? String((data as Record<string, unknown>).error)
        : `Request failed (${res.status})`)
    : undefined;

  return { ok: res.ok, status: res.status, data, error };
}

interface ApiRequest {
  path: string;
  method?: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
}

async function apiRequest(req: ApiRequest): Promise<ProxyResponse> {
  try {
    let path = req.path.startsWith("/") ? req.path : `/${req.path}`;
    if (!path.startsWith("/api/")) {
      path = `/api${path}`;
    }

    if (req.query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(req.query)) {
        if (value !== undefined && value !== null && value !== "") {
          params.set(key, String(value));
        }
      }
      const qs = params.toString();
      if (qs) path += (path.includes("?") ? "&" : "?") + qs;
    }

    const method = (req.method ?? "GET").toUpperCase();
    const init: RequestInit = { method };
    if (req.body !== undefined && method !== "GET" && method !== "HEAD") {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(req.body);
    }

    const res = await remoteFetch(path, init);
    return await readResponse(res);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// ---------------------------------------------------------------------------
// IPC: connection + auth + API
// ---------------------------------------------------------------------------

function registerIpc(): void {
  // Verify a remote URL and remember it as the active connection target.
  ipcMain.handle("pcapi:connect", async (_event, remoteUrl: string) => {
    let normalized;
    try {
      normalized = normalizeRemoteUrl(remoteUrl);
    } catch (error) {
      return {
        ok: false,
        reason: "invalid_url",
        detail: error instanceof Error ? error.message : "Enter a valid remote URL.",
      };
    }

    const ctx = setRemote({
      origin: normalized.origin,
      normalizedUrl: normalized.normalizedUrl,
      insecureTransport: normalized.insecureTransport,
    });

    const partitionFetch: typeof fetch = (input, reqInit) =>
      ctx.ses.fetch(
        input instanceof URL ? input.toString() : (input as string),
        reqInit,
      ) as Promise<Response>;

    const result: RemotePreflightResult = await preflightRemoteConnection({
      remoteUrl: normalized.normalizedUrl,
      fetchImpl: partitionFetch,
    });

    return {
      ok: result.ok,
      result,
      origin: ctx.origin,
      url: ctx.normalizedUrl,
    };
  });

  ipcMain.handle("pcapi:current", () => {
    if (!remote) return null;
    return { origin: remote.origin, url: remote.normalizedUrl };
  });

  ipcMain.handle("pcapi:session", async () => {
    if (!remote) return { connected: false, session: null };
    try {
      const res = await remoteFetch("/api/auth/get-session");
      if (res.status === 401) {
        return { connected: true, session: null };
      }
      const parsed = await readResponse(res);
      return { connected: true, session: parsed.ok ? parsed.data : null };
    } catch (error) {
      return {
        connected: true,
        session: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(
    "pcapi:sign-in",
    async (_event, credentials: { email: string; password: string }) => {
      try {
        const res = await remoteFetch("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: credentials.email,
            password: credentials.password,
          }),
        });
        return await readResponse(res);
      } catch (error) {
        return {
          ok: false,
          status: 0,
          data: null,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  );

  ipcMain.handle("pcapi:sign-out", async () => {
    try {
      const res = await remoteFetch("/api/auth/sign-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      return await readResponse(res);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  // Generic read-mostly API proxy. For this experiment, only GET is used by the
  // dashboard, but the proxy supports other verbs for future write features.
  ipcMain.handle("pcapi:request", (_event, req: ApiRequest) => apiRequest(req));

  ipcMain.handle("pcapi:open-external", (_event, url: string) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
  });

  // Bring the full dashboard window forward (used from the tray popover).
  ipcMain.handle("app:focus-main", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createWindow();
    } else {
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
    if (app.dock) void app.dock.show();
    trayWindow?.hide();
  });

  ipcMain.handle("tray:hide", () => {
    trayWindow?.hide();
  });

  registerOnboardingIpc();
}

// ---------------------------------------------------------------------------
// IPC: conversational setup
//
// The renderer never learns the service URL or any API key. It sends turns and
// receives UI events; main owns the LangGraph client, ElevenLabs and Paperclip.
// ---------------------------------------------------------------------------

/** Package most recently emitted by the graph, per interview thread. */
const pendingPackages = new Map<string, CompanyPackage>();

function registerOnboardingIpc(): void {
  ipcMain.handle("onboard:status", async () => ({
    ...envFlags(),
    service: await onboarding.health(),
  }));

  ipcMain.handle("onboard:start", async () => {
    try {
      const started = await onboarding.startThread();
      return { ok: true, ...started };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle(
    "onboard:reply",
    async (event, req: { threadId: string; text?: string; forceCompile?: boolean }) => {
      const sender = event.sender;
      try {
        await onboarding.sendTurn(
          req.threadId,
          { text: req.text, forceCompile: req.forceCompile },
          (payload) => {
            if (payload.type === "preview") {
              pendingPackages.set(req.threadId, {
                plan: payload.plan as CompanyPackage["plan"],
                files: payload.files as CompanyPackage["files"],
                skills: payload.skills as CompanyPackage["skills"],
              });
            }
            if (!sender.isDestroyed()) {
              sender.send("onboard:event", { threadId: req.threadId, event: payload });
            }
          },
        );
        return { ok: true };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
  );

  ipcMain.handle("onboard:speak", async (_event, text: string) => speak(text));
  ipcMain.handle(
    "onboard:transcribe",
    async (_event, input: { mimeType: string; data: string }) => transcribe(input),
  );

  ipcMain.handle(
    "onboard:apply",
    async (_event, req: { threadId: string; companyName?: string }) => {
      const pkg = pendingPackages.get(req.threadId);
      if (!pkg) return { ok: false, agentIds: [], warnings: [], error: "No package to apply yet." };

      if (req.companyName?.trim()) {
        pkg.plan.companyName = req.companyName.trim();
      }

      const call = ((request) => apiRequest(request)) as ApiCall;
      const result = await applyPackage(call, pkg);

      // The interview is over either way: nothing about the setup runtime is
      // allowed to outlive the company it produced.
      pendingPackages.delete(req.threadId);
      void onboarding.disposeThread(req.threadId);

      return result;
    },
  );

  ipcMain.handle("onboard:abort", async (_event, threadId: string) => {
    pendingPackages.delete(threadId);
    await onboarding.disposeThread(threadId);
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1040,
    minHeight: 680,
    title: "Paperclip Premium",
    backgroundColor: "#07070b",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : undefined,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  win.once("ready-to-show", () => win.show());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (VITE_DEV_URL) {
    void win.loadURL(VITE_DEV_URL);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    void win.loadFile(path.join(__dirname, "..", "..", "app", "dist", "index.html"));
  }

  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  return win;
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "Paperclip Premium",
      submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------------------
// Menu-bar tray + popover
// ---------------------------------------------------------------------------

function createTrayWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: TRAY_WIDTH,
    height: TRAY_HEIGHT,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: true,
    vibrancy: "under-window",
    visualEffectState: "active",
    roundedCorners: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  if (VITE_DEV_URL) {
    void win.loadURL(`${VITE_DEV_URL}#tray`);
  } else {
    void win.loadFile(path.join(__dirname, "..", "..", "app", "dist", "index.html"), {
      hash: "tray",
    });
  }

  win.on("blur", () => {
    if (!win.webContents.isDevToolsOpened()) win.hide();
  });

  win.on("closed", () => {
    if (trayWindow === win) trayWindow = null;
  });

  return win;
}

function positionTrayWindow(trayBounds?: Electron.Rectangle): void {
  if (!trayWindow) return;
  const winBounds = trayWindow.getBounds();
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const work = display.workArea;

  let x: number;
  let y: number;
  if (trayBounds && trayBounds.width > 0) {
    x = Math.round(trayBounds.x + trayBounds.width / 2 - winBounds.width / 2);
    y = Math.round(trayBounds.y + trayBounds.height + 6);
  } else {
    x = Math.round(cursor.x - winBounds.width / 2);
    y = work.y + 6;
  }

  // Clamp horizontally to the active display work area.
  x = Math.max(work.x + 8, Math.min(x, work.x + work.width - winBounds.width - 8));
  y = Math.max(work.y + 6, y);
  trayWindow.setPosition(x, y, false);
}

function toggleTrayWindow(trayBounds?: Electron.Rectangle): void {
  if (!trayWindow || trayWindow.isDestroyed()) {
    trayWindow = createTrayWindow();
  }
  if (trayWindow.isVisible()) {
    trayWindow.hide();
    return;
  }
  positionTrayWindow(trayBounds);
  trayWindow.show();
  trayWindow.focus();
}

// A crisp template image is bundled in production; in dev we fall back to a
// menu-bar title glyph so the status item is always visible.
function trayIconImage(): Electron.NativeImage {
  const candidates = [
    path.join(__dirname, "..", "..", "build", "trayTemplate.png"),
    path.join(process.resourcesPath ?? "", "trayTemplate.png"),
  ];
  for (const candidate of candidates) {
    try {
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) {
        img.setTemplateImage(true);
        return img;
      }
    } catch {
      // ignore
    }
  }
  return nativeImage.createEmpty();
}

function setupTray(): void {
  const icon = trayIconImage();
  tray = new Tray(icon);
  if (icon.isEmpty()) {
    tray.setTitle("📎");
  }
  tray.setToolTip("Paperclip — company glances");

  tray.on("click", (_event, bounds) => toggleTrayWindow(bounds));
  tray.on("right-click", (_event, bounds) => {
    const menu = Menu.buildFromTemplate([
      {
        label: "Open Dashboard",
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow();
          else {
            if (!mainWindow.isVisible()) mainWindow.show();
            mainWindow.focus();
          }
          if (app.dock) void app.dock.show();
        },
      },
      {
        label: "Quick Glances",
        click: () => toggleTrayWindow(bounds),
      },
      { type: "separator" },
      { role: "quit" },
    ]);
    tray?.popUpContextMenu(menu);
  });
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

function grantLocalMicrophone(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media");
  });
  session.defaultSession.setPermissionCheckHandler(() => true);
}

void app.whenReady().then(() => {
  loadEnv();
  grantLocalMicrophone();
  registerIpc();
  buildMenu();
  setupTray();
  mainWindow = createWindow();

  app.on("activate", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createWindow();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
