import type {
  AppSettings,
  CompletionDepth,
  CompletionHistoryItem,
  CompletionMode,
  ImagePromptOptions,
  InferenceTarget,
  LlmProviderProfile,
  LocalModelPreset,
  LocalModelRuntimeStatus,
  PromptTaskKind,
  SavedPromptItem,
} from '../types/prompt';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!resp.ok) {
    let msg = `请求失败 (${resp.status})`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  health: () =>
    requestJson<{
      ok: boolean;
      promptCount: number;
      globalShortcut: string;
      activeShortcut: string;
      hasConfiguredProvider: boolean;
      activeSkills?: string[];
    }>('/api/health'),

  listPrompts: (q?: string, category?: PromptTaskKind) => {
    const params = new URLSearchParams();
    if (q?.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return requestJson<{ prompts: SavedPromptItem[] }>(`/api/prompts${qs}`);
  },

  createPrompt: (payload: {
    title: string;
    content: string;
    category?: PromptTaskKind;
    tags?: string[];
    pinned?: boolean;
  }) =>
    requestJson<{ prompt: SavedPromptItem }>('/api/prompts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importPrompts: (prompts: Array<Partial<SavedPromptItem>>) =>
    requestJson<{
      ok: boolean;
      importedCount: number;
      totalCount: number;
      prompts: SavedPromptItem[];
    }>('/api/prompts/import', {
      method: 'POST',
      body: JSON.stringify({ prompts }),
    }),

  listHistory: (q?: string, taskKind?: PromptTaskKind) => {
    const params = new URLSearchParams();
    if (q?.trim()) params.set('q', q.trim());
    if (taskKind) params.set('taskKind', taskKind);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return requestJson<{ history: CompletionHistoryItem[] }>(`/api/history${qs}`);
  },

  deleteHistory: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/history/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  clearHistory: () =>
    requestJson<{ ok: boolean }>('/api/history', {
      method: 'DELETE',
    }),

  updatePrompt: (id: string, payload: Partial<SavedPromptItem>) =>
    requestJson<{ prompt: SavedPromptItem }>(`/api/prompts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deletePrompt: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/prompts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  recordUse: (id: string) =>
    requestJson<{ prompt: SavedPromptItem }>(`/api/prompts/${encodeURIComponent(id)}/use`, {
      method: 'POST',
    }),

  getSettings: () => requestJson<{ settings: AppSettings }>('/api/settings'),

  updateSettings: (settings: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  testProvider: (profile: LlmProviderProfile) =>
    requestJson<{ ok: boolean; latencyMs: number; message: string }>('/api/settings/test-provider', {
      method: 'POST',
      body: JSON.stringify({ profile }),
    }),

  getLocalModelStatus: () =>
    requestJson<{ status: LocalModelRuntimeStatus; presets: LocalModelPreset[] }>(
      '/api/local-model/status'
    ),

  installLocalEngine: () =>
    requestJson<{ ok: boolean; enginePath: string }>('/api/local-model/install-engine', {
      method: 'POST',
    }),

  downloadLocalModel: (modelId: string, modelsDir?: string) =>
    requestJson<{ ok: boolean; modelId: string }>('/api/local-model/download', {
      method: 'POST',
      body: JSON.stringify({ modelId, modelsDir }),
    }),

  cancelLocalDownload: () =>
    requestJson<{ ok: boolean }>('/api/local-model/cancel-download', {
      method: 'POST',
    }),

  startLocalModel: () =>
    requestJson<{ ok: boolean; baseUrl: string; status: LocalModelRuntimeStatus }>(
      '/api/local-model/start',
      { method: 'POST' }
    ),

  stopLocalModel: () =>
    requestJson<{ ok: boolean; status: LocalModelRuntimeStatus }>('/api/local-model/stop', {
      method: 'POST',
    }),
};

export interface StreamHandlers {
  onStatus?: (message: string) => void;
  onMeta?: (meta: Record<string, unknown>) => void;
  onChunk?: (text: string) => void;
  onDone?: (payload: Record<string, unknown>) => void;
  onError?: (payload: { code?: string; message: string }) => void;
}

export async function streamCompletion(
  payload: {
    rawInput: string;
    depth: CompletionDepth;
    taskKind?: PromptTaskKind;
    mode?: CompletionMode;
    currentCompleted?: string;
    refineInstruction?: string;
    imageOptions?: ImagePromptOptions;
    providerId?: string;
    inferenceTarget?: InferenceTarget;
  },
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const resp = await fetch('/api/complete/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!resp.ok || !resp.body) {
    let errText = `请求失败 (${resp.status})`;
    try {
      const json = (await resp.json()) as { error?: string };
      if (json.error) errText = json.error;
    } catch {
      // ignore
    }
    throw new Error(errText);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent = 'message';

  const dispatchLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, '');
    if (!line) {
      currentEvent = 'message';
      return;
    }
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
      return;
    }
    if (line.startsWith('data:')) {
      const dataStr = line.slice(5).trim();
      if (!dataStr) return;
      try {
        const parsed = JSON.parse(dataStr) as Record<string, unknown>;
        if (currentEvent === 'status') handlers.onStatus?.(String(parsed.message ?? ''));
        else if (currentEvent === 'meta') handlers.onMeta?.(parsed);
        else if (currentEvent === 'chunk') handlers.onChunk?.(String(parsed.text ?? ''));
        else if (currentEvent === 'done') handlers.onDone?.(parsed);
        else if (currentEvent === 'error') {
          handlers.onError?.({
            code: parsed.code ? String(parsed.code) : undefined,
            message: String(parsed.message ?? '未知错误'),
          });
        }
      } catch {
        // ignore malformed partial data
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl = buffer.indexOf('\n');
    while (nl !== -1) {
      dispatchLine(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      nl = buffer.indexOf('\n');
    }
  }
  if (buffer.trim()) {
    dispatchLine(buffer);
  }
}

export async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  return ok;
}

export async function readClipboardSafe(): Promise<string> {
  try {
    if (window.promptDockDesktop?.getClipboardText) {
      return (await window.promptDockDesktop.getClipboardText()) || '';
    }
    if (navigator.clipboard?.readText) {
      return (await navigator.clipboard.readText()) || '';
    }
  } catch {
    // ignore permission denied
  }
  return '';
}
