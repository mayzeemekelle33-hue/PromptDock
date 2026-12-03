import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppSettings, CompletionHistoryItem, SavedPromptItem } from '../src/types/prompt';
import { getDefaultModelsDir } from './localModel/localModelManager';
import { SEED_PROMPTS } from './seedPrompts';

export function getDefaultSettings(): AppSettings {
  return {
    providers: [
      {
        id: 'provider-deepseek',
        name: 'DeepSeek (OpenAI 兼容)',
        kind: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        model: 'deepseek-chat',
        temperature: 0.4,
      },
      {
        id: 'provider-openai',
        name: 'OpenAI GPT',
        kind: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: '',
        model: 'gpt-4o-mini',
        temperature: 0.4,
      },
      {
        id: 'provider-siliconflow',
        name: '硅基流动 SiliconFlow',
        kind: 'openai-compatible',
        baseUrl: 'https://api.siliconflow.cn/v1',
        apiKey: '',
        model: 'Qwen/Qwen2.5-72B-Instruct',
        temperature: 0.4,
      },
      {
        id: 'provider-ollama',
        name: '本地 Ollama',
        kind: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: 'ollama',
        model: 'qwen2.5:7b',
        temperature: 0.4,
      },
      {
        id: 'provider-gemini',
        name: 'Google Gemini API',
        kind: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: '',
        model: 'gemini-2.5-flash',
        temperature: 0.4,
      },
    ],
    activeProviderId: 'provider-deepseek',
    inferenceTarget: 'cloud',
    localModel: {
      activeModelId: 'spark-x2.6-4b-q4',
      modelsDir: getDefaultModelsDir(),
      idleUnloadMinutes: 10,
      gpuLayers: 99,
      port: 3722,
    },
    globalShortcut: 'Alt+Space',
    activeShortcut: 'Alt+Space',
    autoPaste: true,
    windowPinned: false,
    autoReadClipboardOnSummon: false,
  };
}

function isLegacySeedArray(items: unknown[]): boolean {
  return items.some((item) => {
    if (!item || typeof item !== 'object') return false;
    const rec = item as Record<string, unknown>;
    return typeof rec.slug === 'string' || Array.isArray(rec.versions);
  });
}

export class LocalJsonStorage {
  readonly dataDir: string;
  readonly promptsFile: string;
  readonly settingsFile: string;
  readonly historyFile: string;

  constructor(dataDir?: string) {
    this.dataDir = dataDir ?? process.env.PROMPTDOCK_DATA_DIR ?? path.resolve(process.cwd(), 'data');
    this.promptsFile = path.join(this.dataDir, 'prompts.json');
    this.settingsFile = path.join(this.dataDir, 'settings.json');
    this.historyFile = path.join(this.dataDir, 'history.json');
  }

  private async ensureDir(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
  }

  private async atomicWriteJson(targetPath: string, payload: unknown): Promise<void> {
    await this.ensureDir();
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    await fs.rename(tmpPath, targetPath);
  }

  async readPrompts(): Promise<SavedPromptItem[]> {
    await this.ensureDir();
    try {
      const raw = await fs.readFile(this.promptsFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && !isLegacySeedArray(parsed)) {
        return (parsed as SavedPromptItem[]).map((item) => ({
          ...item,
          category: item.category === 'image' ? 'image' : 'text',
          tags: Array.isArray(item.tags) ? item.tags : [],
        }));
      }
    } catch {
      // 首次启动或旧版结构迁移
    }
    const seeded = structuredClone(SEED_PROMPTS);
    await this.atomicWriteJson(this.promptsFile, seeded);
    return seeded;
  }

  async writePrompts(prompts: SavedPromptItem[]): Promise<void> {
    await this.atomicWriteJson(this.promptsFile, prompts);
  }

  async readHistory(): Promise<CompletionHistoryItem[]> {
    await this.ensureDir();
    try {
      const raw = await fs.readFile(this.historyFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as CompletionHistoryItem[];
      }
    } catch {
      // 尚无历史记录文件
    }
    return [];
  }

  async appendHistory(
    entry: Omit<CompletionHistoryItem, 'id' | 'createdAt'>
  ): Promise<CompletionHistoryItem> {
    const history = await this.readHistory();
    const now = new Date().toISOString();
    const first = history[0];
    if (
      first &&
      first.rawInput.trim() === entry.rawInput.trim() &&
      first.completedText.trim() === entry.completedText.trim() &&
      first.taskKind === entry.taskKind
    ) {
      const refreshed: CompletionHistoryItem = { ...first, ...entry, createdAt: now };
      history[0] = refreshed;
      await this.atomicWriteJson(this.historyFile, history.slice(0, 100));
      return refreshed;
    }

    const item: CompletionHistoryItem = {
      ...entry,
      id: `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
    };
    const next = [item, ...history].slice(0, 100);
    await this.atomicWriteJson(this.historyFile, next);
    return item;
  }

  async deleteHistoryItem(id: string): Promise<boolean> {
    const history = await this.readHistory();
    const next = history.filter((h) => h.id !== id);
    if (next.length === history.length) return false;
    await this.atomicWriteJson(this.historyFile, next);
    return true;
  }

  async clearHistory(): Promise<void> {
    await this.atomicWriteJson(this.historyFile, []);
  }

  async readSettings(): Promise<AppSettings> {
    await this.ensureDir();
    const defaults = getDefaultSettings();
    try {
      const raw = await fs.readFile(this.settingsFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        providers:
          Array.isArray(parsed.providers) && parsed.providers.length > 0
            ? parsed.providers
            : defaults.providers,
        activeProviderId: parsed.activeProviderId || defaults.activeProviderId,
        inferenceTarget: parsed.inferenceTarget === 'local' ? 'local' : 'cloud',
        localModel: {
          ...defaults.localModel,
          ...(parsed.localModel ?? {}),
          modelsDir: parsed.localModel?.modelsDir || defaults.localModel.modelsDir,
        },
        globalShortcut: parsed.globalShortcut || defaults.globalShortcut,
        activeShortcut: parsed.activeShortcut || parsed.globalShortcut || defaults.globalShortcut,
        autoPaste: parsed.autoPaste ?? defaults.autoPaste,
        windowPinned: Boolean(parsed.windowPinned),
        autoReadClipboardOnSummon: Boolean(parsed.autoReadClipboardOnSummon),
      };
    } catch {
      await this.atomicWriteJson(this.settingsFile, defaults);
      return defaults;
    }
  }

  async writeSettings(settings: AppSettings): Promise<AppSettings> {
    const defaults = getDefaultSettings();
    const clean: AppSettings = {
      providers: settings.providers,
      activeProviderId: settings.activeProviderId,
      inferenceTarget: settings.inferenceTarget === 'local' ? 'local' : 'cloud',
      localModel: {
        ...defaults.localModel,
        ...(settings.localModel ?? {}),
        modelsDir: settings.localModel?.modelsDir || defaults.localModel.modelsDir,
      },
      globalShortcut: settings.globalShortcut,
      activeShortcut: settings.activeShortcut,
      autoPaste: settings.autoPaste,
      windowPinned: Boolean(settings.windowPinned),
      autoReadClipboardOnSummon: Boolean(settings.autoReadClipboardOnSummon),
    };
    await this.atomicWriteJson(this.settingsFile, clean);
    return clean;
  }
}
