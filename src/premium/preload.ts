import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

export interface PcApiProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
  error?: string;
}

export interface PcApiRequest {
  path: string;
  method?: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
}

contextBridge.exposeInMainWorld("pcapi", {
  /** Verify + select a remote Paperclip origin. Returns the preflight result. */
  connect: (remoteUrl: string) => ipcRenderer.invoke("pcapi:connect", remoteUrl),
  /** The currently selected remote, or null. */
  current: () => ipcRenderer.invoke("pcapi:current"),
  /** Current Better Auth session (or null if signed out). */
  session: () => ipcRenderer.invoke("pcapi:session"),
  /** Sign in with email + password via Better Auth. */
  signIn: (credentials: { email: string; password: string }) =>
    ipcRenderer.invoke("pcapi:sign-in", credentials),
  /** Sign out of the remote. */
  signOut: () => ipcRenderer.invoke("pcapi:sign-out"),
  /** Proxied Paperclip API request (cookies + CORS handled in main). */
  request: <T = unknown>(req: PcApiRequest): Promise<PcApiProxyResponse<T>> =>
    ipcRenderer.invoke("pcapi:request", req),
  /** Open a URL in the system browser. */
  openExternal: (url: string) => ipcRenderer.invoke("pcapi:open-external", url),
  /** Bring the full dashboard window forward (from the tray popover). */
  focusMain: () => ipcRenderer.invoke("app:focus-main"),
  /** Hide the tray popover window. */
  hideTray: () => ipcRenderer.invoke("tray:hide"),
});

// Conversational setup. Keys and the setup service URL stay in main; the
// renderer only ever sees interview turns and the resulting org preview.
contextBridge.exposeInMainWorld("pconboard", {
  /** Whether the setup service and the optional voice key are available. */
  status: () => ipcRenderer.invoke("onboard:status"),
  /** Begin an interview; resolves with the opening question. */
  start: () => ipcRenderer.invoke("onboard:start"),
  /** Send an operator turn. Progress arrives through `onEvent`. */
  reply: (req: { threadId: string; text?: string; forceCompile?: boolean }) =>
    ipcRenderer.invoke("onboard:reply", req),
  /** Synthesize an agent turn to speech, returned as a data URL. */
  speak: (text: string) => ipcRenderer.invoke("onboard:speak", text),
  /** Transcribe a recorded operator reply. Audio stays in main; the key never leaves. */
  transcribe: (input: { mimeType: string; data: string }) =>
    ipcRenderer.invoke("onboard:transcribe", input),
  /** Create the previewed company in Paperclip and wipe the interview thread. */
  apply: (req: { threadId: string; companyName?: string }) =>
    ipcRenderer.invoke("onboard:apply", req),
  /** Discard the interview and its thread. */
  abort: (threadId: string) => ipcRenderer.invoke("onboard:abort", threadId),
  /** Subscribe to interview events. Returns an unsubscribe function. */
  onEvent: (
    listener: (payload: { threadId: string; event: Record<string, unknown> }) => void,
  ) => {
    const handler = (
      _event: IpcRendererEvent,
      payload: { threadId: string; event: Record<string, unknown> },
    ) => listener(payload);
    ipcRenderer.on("onboard:event", handler);
    return () => ipcRenderer.removeListener("onboard:event", handler);
  },
});
