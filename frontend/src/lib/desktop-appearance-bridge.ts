import type { LanguageCode } from "@/i18n";
import type { ThemeAppearance, ThemeVariables } from "@/lib/theme";

export interface DesktopAppearancePayload {
  appearance?: ThemeAppearance;
  fontFamily?: string;
  codeFontFamily?: string;
  themeVariables?: ThemeVariables;
  persist?: boolean;
}

export interface SocketDiagnosticPayload {
  event:
    | "connect-start"
    | "connect-error"
    | "reconnect-attempt"
    | "reconnect-failed"
    | "connected"
    | "disconnected"
    | "connection-timeout";
  active?: boolean;
  attempt?: number;
  durationMs?: number;
  message?: string;
  transport?: string;
  url?: string;
}

declare global {
  interface Window {
    openficDesktopHost?: {
      publishAppearance: (payload: DesktopAppearancePayload) => void;
      publishLanguage: (language: LanguageCode) => void;
      publishDocumentTitle: (title: string) => void;
      publishAssistantAvailability: (available: boolean) => void;
      publishSocketDiagnostic: (payload: SocketDiagnosticPayload) => void;
      openFolder: (folderPath: string) => void;
      openOpenAICodexAuthorization: (url: string) => Promise<void>;
    };
  }
}

export function publishDesktopAppearance(payload: DesktopAppearancePayload): void {
  window.openficDesktopHost?.publishAppearance(payload);
}

/**
 * 是否运行在桌面壳里（Electron 的 webview 有 preload 注入的 host 对象）。
 * 浏览器里直接开前端时没有壳层标题栏，需要保留页面内的兜底入口。
 */
export function isDesktopShell(): boolean {
  return typeof window !== "undefined" && Boolean(window.openficDesktopHost);
}

export function publishDesktopLanguage(language: LanguageCode): void {
  window.openficDesktopHost?.publishLanguage(language);
}

/**
 * 把当前打开的小说标题上报给桌面壳的标题栏。
 * 没有打开项目时传空串，标题栏会留空。
 */
export function publishDesktopDocumentTitle(title: string): void {
  window.openficDesktopHost?.publishDocumentTitle?.(title);
}

export function publishSocketDiagnostic(payload: SocketDiagnosticPayload): void {
  window.openficDesktopHost?.publishSocketDiagnostic?.(payload);
}

/**
 * 告诉桌面壳当前页面有没有 AI 对话面板。
 * 项目库 / 仪表盘没有面板，壳层据此隐藏标题栏右侧的 AI 开关。
 */
export function publishDesktopAssistantAvailability(available: boolean): void {
  window.openficDesktopHost?.publishAssistantAvailability?.(available);
}

export function openDesktopFolder(folderPath: string): void {
  window.openficDesktopHost?.openFolder(folderPath);
}
