export type CompletionDepth = 'concise' | 'detailed';

export type CompletionMode = 'complete' | 'regenerate' | 'refine';

export type PromptTaskKind = 'text' | 'image';

export type InferenceTarget = 'local' | 'cloud';

export interface ImagePromptOptions {
  aspectRatio?: string;
  style?: string;
  shot?: string;
  lighting?: string;
  appendArFlag?: boolean;
}

export interface LocalModelPreset {
  id: string;
  name: string;
  filename: string;
  sizeBytes: number;
  vramHint: string;
  description: string;
  urls: string[];
  disableThinking?: boolean;
  recommended?: boolean;
}

export const BUILTIN_LOCAL_MODELS: LocalModelPreset[] = [
  {
    id: 'spark-x2.6-4b-q4',
    name: 'Spark-X2.6-4B (Q4_K_M)',
    filename: 'Spark-X2.6-4B-Q4_K_M.gguf',
    sizeBytes: 3543441312,
    vramHint: '约 3.6 GB 显存',
    description: '4B 新一代端侧模型，中文语境理解与指令遵循极强（默认关闭长思考，秒出响应）',
    urls: [
      'https://www.modelscope.cn/api/v1/models/XHToken/Spark-X2.6-4B-GGUF/repo?Revision=master&FilePath=Spark-X2.6-4B-Q4_K_M.gguf',
      'https://huggingface.co/XHToken/Spark-X2.6-4B-GGUF/resolve/main/Spark-X2.6-4B-Q4_K_M.gguf',
    ],
    disableThinking: true,
    recommended: true,
  },
  {
    id: 'qwen2.5-3b-q4',
    name: 'Qwen2.5-3B-Instruct (Q4_K_M)',
    filename: 'qwen2.5-3b-instruct-q4_k_m.gguf',
    sizeBytes: 2104932768,
    vramHint: '约 2.3 GB 显存',
    description: '体积更小、中文自然语言补全稳健轻快',
    urls: [
      'https://www.modelscope.cn/api/v1/models/Qwen/Qwen2.5-3B-Instruct-GGUF/repo?Revision=master&FilePath=qwen2.5-3b-instruct-q4_k_m.gguf',
      'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    ],
    disableThinking: false,
  },
  {
    id: 'qwen2.5-1.5b-q4',
    name: 'Qwen2.5-1.5B-Instruct (Q4_K_M)',
    filename: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sizeBytes: 1117320736,
    vramHint: '约 1.3 GB 显存',
    description: '极致迷你 1GB 级轻量版，低显存设备也能流畅运行',
    urls: [
      'https://www.modelscope.cn/api/v1/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/repo?Revision=master&FilePath=qwen2.5-1.5b-instruct-q4_k_m.gguf',
      'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    ],
    disableThinking: false,
  },
];

export interface LocalModelSettings {
  activeModelId: string;
  modelsDir: string;
  idleUnloadMinutes: number;
  gpuLayers: number;
  port: number;
}

export interface LocalModelRuntimeStatus {
  engineInstalled: boolean;
  enginePath: string;
  modelsDir: string;
  activeModelId: string;
  installedModelIds: string[];
  state: 'stopped' | 'starting' | 'running' | 'downloading' | 'error';
  runningModelId: string | null;
  port: number;
  pid: number | null;
  idleUnloadMinutes: number;
  lastActiveAt: number | null;
  error?: string;
  download?: {
    modelId: string;
    downloadedBytes: number;
    totalBytes: number;
    percent: number;
    speedMBps: number;
  } | null;
}

export interface SavedPromptItem {
  id: string;
  title: string;
  content: string;
  category?: PromptTaskKind;
  tags?: string[];
  pinned: boolean;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CompletionHistoryItem {
  id: string;
  rawInput: string;
  completedText: string;
  taskKind: PromptTaskKind;
  depth: CompletionDepth;
  mode: CompletionMode;
  imageOptions?: ImagePromptOptions;
  inferenceTarget: InferenceTarget;
  modelName?: string;
  createdAt: string;
}

export interface RevisionSnapshot {
  id: string;
  text: string;
  label: string;
  timestamp: number;
}

export interface LlmProviderProfile {
  id: string;
  name: string;
  kind: 'openai-compatible' | 'gemini';
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
}

export interface AppSettings {
  providers: LlmProviderProfile[];
  activeProviderId: string;
  inferenceTarget: InferenceTarget;
  localModel: LocalModelSettings;
  globalShortcut: string;
  activeShortcut?: string;
  autoPaste: boolean;
  windowPinned?: boolean;
  autoReadClipboardOnSummon?: boolean;
}
