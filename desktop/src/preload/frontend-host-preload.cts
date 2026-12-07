const { contextBridge, ipcRenderer, webFrame } = require("electron") as typeof import("electron");

const MIN_ZOOM_FACTOR = 0.7;
const MAX_ZOOM_FACTOR = 2.0;
const ZOOM_STEP = 0.1;

function clampZoomFactor(zoomFactor: number): number {
  return Math.round(Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, zoomFactor)) * 10) / 10;
}

function getMenuShortcut(event: KeyboardEvent): string | null {
  if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.code === "KeyW") return "menu-window";
    if (event.code === "KeyI") return "menu-instance";
  }
  if (event.key === "F11" && !event.ctrlKey && !event.altKey && !event.metaKey) return "toggle-full-screen";
  if (event.key === "F12" && !event.ctrlKey && !event.altKey && !event.metaKey) return "toggle-dev-tools";
  if (!event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.shiftKey) {
    if (event.code === "KeyM") return "toggle-maximize";
    return null;
  }
  if (event.code === "KeyM") return "minimize-window";
  if (event.code === "Equal" || event.code === "NumpadAdd") return "zoom-in";
  if (event.code === "Minus" || event.code === "NumpadSubtract") return "zoom-out";
  if (event.code === "Digit0" || event.code === "Numpad0") return "reset-zoom";
  if (event.code === "KeyQ") return "close-window";
  return null;
}

ipcRenderer.on("openfic:zoom-factor", (_event, zoomFactor: unknown) => {
  if (typeof zoomFactor !== "number" || !Number.isFinite(zoomFactor)) return;
  webFrame.setZoomFactor(clampZoomFactor(zoomFactor));
});

/**
 * 壳层标题栏位于 webview 之外，无法直接调用前端路由或侧边栏状态。
 * 这里把壳层的两个操作转发成页面内事件，由前端各自的 hook 接管。
 */
const SHELL_COMMANDS = [
  "openfic:navigate",
  "openfic:toggle-sidebar",
  "openfic:toggle-assistant",
] as const;

for (const channel of SHELL_COMMANDS) {
  ipcRenderer.on(channel, (_event, detail: unknown) => {
    window.dispatchEvent(new CustomEvent(channel, { detail }));
  });
}

window.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey || event.deltaY === 0) return;
    event.preventDefault();
    const zoomFactor = clampZoomFactor(webFrame.getZoomFactor() + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
    webFrame.setZoomFactor(zoomFactor);
    ipcRenderer.sendToHost("openfic:zoom-factor", zoomFactor);
  },
  { capture: true, passive: false },
);

window.addEventListener(
  "keydown",
  (event) => {
    const shortcut = getMenuShortcut(event);
    if (!shortcut) return;
    event.preventDefault();
    ipcRenderer.sendToHost("openfic:menu-shortcut", shortcut);
  },
  { capture: true },
);

contextBridge.exposeInMainWorld("openficDesktopHost", {
  openOpenAICodexAuthorization: (url: string): Promise<void> => {
    return ipcRenderer.invoke("auth:open-openai-codex-authorization", url);
  },
  publishAppearance: (payload: unknown): void => {
    ipcRenderer.sendToHost("openfic:appearance", payload);
  },
  publishLanguage: (language: unknown): void => {
    ipcRenderer.sendToHost("openfic:language", language);
  },
  publishDocumentTitle: (title: unknown): void => {
    ipcRenderer.sendToHost("openfic:document-title", title);
  },
  /**
   * 当前页面是否挂了 AI 对话面板。项目库、仪表盘这类页面没有面板，
   * 标题栏据此隐藏右侧的 AI 开关，避免按钮点了没反应。
   */
  publishAssistantAvailability: (available: unknown): void => {
    ipcRenderer.sendToHost("openfic:assistant-availability", available);
  },
  publishSocketDiagnostic: (payload: unknown): void => {
    ipcRenderer.sendToHost("openfic:socket-diagnostic", payload);
  },
  openFolder: (folderPath: unknown): void => {
    ipcRenderer.sendToHost("openfic:open-folder", folderPath);
  },
});
