export interface SummonPayload {
  clipboardText?: string;
}

export interface PromptDockDesktopBridge {
  isDesktop: boolean;
  getClipboardText: () => Promise<string>;
  pasteToActiveWindow: (text: string) => Promise<{ ok: boolean; pasted: boolean; pinned?: boolean }>;
  copyAndHide: (text: string) => Promise<{ ok: boolean }>;
  hideWindow: () => Promise<void>;
  getPinned: () => Promise<{ pinned: boolean }>;
  setPinned: (pinned: boolean) => Promise<{ ok: boolean; pinned: boolean }>;
  updateShortcut: (shortcut: string) => Promise<{ ok: boolean; activeShortcut: string; message?: string }>;
  onSummoned: (callback: (payload?: SummonPayload) => void) => () => void;
  onPinChanged?: (callback: (payload: { pinned: boolean }) => void) => () => void;
}

declare global {
  interface Window {
    promptDockDesktop?: PromptDockDesktopBridge;
  }
}
