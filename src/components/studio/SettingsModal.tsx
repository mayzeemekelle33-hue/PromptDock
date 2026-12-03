import React, { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Keyboard,
  Cpu,
  Terminal,
  Copy,
  Check,
  Zap,
  Download,
  Play,
  Square,
  HardDrive,
} from 'lucide-react';
import type {
  AppSettings,
  LlmProviderProfile,
  LocalModelPreset,
  LocalModelRuntimeStatus,
} from '../../types/prompt';
import { api, copyToClipboardSafe } from '../../lib/api';

interface SettingsModalProps {
  settings: AppSettings;
  initialTab?: 'local' | 'providers' | 'shortcut';
  onClose: () => void;
  onSaved: (next: AppSettings) => void;
}

function formatBytesGB(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  initialTab = 'local',
  onClose,
  onSaved,
}) => {
  const [tab, setTab] = useState<'local' | 'providers' | 'shortcut'>(initialTab);
  const [draft, setDraft] = useState<AppSettings>(() => structuredClone(settings));
  const [saving, setSaving] = useState(false);
  const [testResults, setTestResults] = useState<
    Record<string, { testing: boolean; ok?: boolean; message?: string }>
  >({});
  const [copiedCode, setCopiedCode] = useState(false);
  const [shortcutFeedback, setShortcutFeedback] = useState('');

  // 本地模型状态
  const [localStatus, setLocalStatus] = useState<LocalModelRuntimeStatus | null>(null);
  const [localPresets, setLocalPresets] = useState<LocalModelPreset[]>([]);
  const [localActionBusy, setLocalActionBusy] = useState(false);
  const [localMsg, setLocalMsg] = useState('');

  const refreshLocalStatus = async () => {
    try {
      const res = await api.getLocalModelStatus();
      setLocalStatus(res.status);
      setLocalPresets(res.presets);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshLocalStatus();
    const timer = setInterval(() => {
      void refreshLocalStatus();
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleUpdateProvider = (id: string, patch: Partial<LlmProviderProfile>) => {
    setDraft((prev) => ({
      ...prev,
      providers: prev.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const handleAddProvider = () => {
    const newId = `provider-${Date.now().toString(36)}`;
    setDraft((prev) => ({
      ...prev,
      providers: [
        ...prev.providers,
        {
          id: newId,
          name: '自定义 OpenAI 兼容接口',
          kind: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: '',
          model: 'gpt-4o-mini',
          temperature: 0.4,
        },
      ],
      activeProviderId: newId,
    }));
  };

  const handleAddGooglePreset = () => {
    const newId = `provider-google-${Date.now().toString(36)}`;
    setDraft((prev) => ({
      ...prev,
      providers: [
        ...prev.providers,
        {
          id: newId,
          name: 'Google AI Studio',
          kind: 'openai-compatible',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
          apiKey: '',
          model: 'gemini-2.5-flash',
          temperature: 0.4,
        },
      ],
      activeProviderId: newId,
    }));
  };

  const handleDeleteProvider = (id: string) => {
    setDraft((prev) => {
      const remaining = prev.providers.filter((p) => p.id !== id);
      return {
        ...prev,
        providers: remaining,
        activeProviderId:
          prev.activeProviderId === id ? remaining[0]?.id ?? '' : prev.activeProviderId,
      };
    });
  };

  const handleTest = async (profile: LlmProviderProfile) => {
    setTestResults((prev) => ({ ...prev, [profile.id]: { testing: true } }));
    try {
      const res = await api.testProvider(profile);
      setTestResults((prev) => ({
        ...prev,
        [profile.id]: { testing: false, ok: res.ok, message: res.message },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [profile.id]: {
          testing: false,
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setShortcutFeedback('');
    try {
      const { settings: saved } = await api.updateSettings(draft);
      if (window.promptDockDesktop) {
        const res = await window.promptDockDesktop.updateShortcut(saved.globalShortcut);
        if (!res.ok && res.message) {
          setShortcutFeedback(res.message);
        }
        saved.activeShortcut = res.activeShortcut;
      }
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const curlExample = `curl -X POST "http://127.0.0.1:3721/api/complete?format=text" -H "Content-Type: application/json" -d "{\\"text\\":\\"登录接口偶发报502，帮我排查\\",\\"depth\\":\\"concise\\"}"`;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[86vh] rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-900/70">
          <h2 className="text-sm font-semibold text-zinc-100">模型接口与快捷键设置</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 px-5 pt-2.5 border-b border-zinc-800 bg-zinc-900/40">
          <button
            type="button"
            onClick={() => setTab('local')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'local'
                ? 'border-emerald-500 text-emerald-300'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            内置本地模型
          </button>
          <button
            type="button"
            onClick={() => setTab('providers')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'providers'
                ? 'border-indigo-500 text-indigo-300'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            云端 API 配置
          </button>
          <button
            type="button"
            onClick={() => setTab('shortcut')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === 'shortcut'
                ? 'border-indigo-500 text-indigo-300'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            快捷键与本地调用
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {tab === 'local' && (
            <div className="space-y-4">
              {/* 引擎与显存状态卡 */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
                      <Zap className="w-4 h-4 text-emerald-400" />
                      内置独立 GGUF GPU 引擎 (llama.cpp Vulkan)
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] ${
                          localStatus?.engineInstalled
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        }`}
                      >
                        {localStatus?.engineInstalled ? '引擎已内置就绪' : '引擎待安装 (~38MB)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      完全脱离 Ollama 独立运行，用时自动秒级唤醒，闲置自动释放显存。
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {!localStatus?.engineInstalled && (
                      <button
                        type="button"
                        disabled={localActionBusy}
                        onClick={async () => {
                          setLocalActionBusy(true);
                          setLocalMsg('');
                          try {
                            await api.installLocalEngine();
                            await refreshLocalStatus();
                            setLocalMsg('Vulkan GPU 推理引擎安装成功');
                          } catch (err) {
                            setLocalMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setLocalActionBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                        一键装引擎
                      </button>
                    )}

                    {localStatus?.state === 'running' ? (
                      <button
                        type="button"
                        disabled={localActionBusy}
                        onClick={async () => {
                          setLocalActionBusy(true);
                          try {
                            await api.stopLocalModel();
                            await refreshLocalStatus();
                            setLocalMsg('已停止推理进程并释放显存');
                          } finally {
                            setLocalActionBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-600/80 hover:bg-rose-500 text-white"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        立即释放显存
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          localActionBusy ||
                          !localStatus?.installedModelIds.includes(draft.localModel.activeModelId)
                        }
                        onClick={async () => {
                          setLocalActionBusy(true);
                          setLocalMsg('正在加载模型到 GPU 显存...');
                          try {
                            await api.updateSettings(draft);
                            await api.startLocalModel();
                            await refreshLocalStatus();
                            setLocalMsg('模型已在显存中预热就绪');
                          } catch (err) {
                            setLocalMsg(err instanceof Error ? err.message : String(err));
                          } finally {
                            setLocalActionBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        预热加载
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  <div className="md:col-span-2">
                    <label className="block text-[10px] text-zinc-400 mb-1">
                      模型权重存放目录（默认在空间充裕的 C 盘用户目录）
                    </label>
                    <input
                      type="text"
                      value={draft.localModel.modelsDir}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          localModel: { ...prev.localModel, modelsDir: e.target.value },
                        }))
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-1">
                      闲置自动释放显存
                    </label>
                    <select
                      value={draft.localModel.idleUnloadMinutes}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          localModel: {
                            ...prev.localModel,
                            idleUnloadMinutes: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200"
                    >
                      <option value={5}>闲置 5 分钟自动释放</option>
                      <option value={10}>闲置 10 分钟自动释放 (推荐)</option>
                      <option value={30}>闲置 30 分钟自动释放</option>
                      <option value={0}>常驻显存不自动释放</option>
                    </select>
                  </div>
                </div>

                {localMsg && <p className="text-[11px] text-indigo-300">{localMsg}</p>}
                {localStatus?.error && (
                  <p className="text-[11px] text-rose-400">{localStatus.error}</p>
                )}
              </div>

              {/* 模型选择与下载清单 */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs text-zinc-300 font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-zinc-400" />
                    内置小体积 GGUF 模型列表
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    状态：{localStatus?.state === 'running' ? `运行中 (PID ${localStatus.pid})` : '待命 (0 显存占用)'}
                  </span>
                </div>

                {localPresets.map((m) => {
                  const isSelected = draft.localModel.activeModelId === m.id;
                  const isInstalled = localStatus?.installedModelIds.includes(m.id);
                  const dl = localStatus?.download?.modelId === m.id ? localStatus.download : null;
                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        isSelected
                          ? 'border-emerald-500/60 bg-emerald-950/15'
                          : 'border-zinc-800 bg-zinc-900/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="activeLocalModel"
                            checked={isSelected}
                            onChange={() =>
                              setDraft((prev) => ({
                                ...prev,
                                inferenceTarget: 'local',
                                localModel: { ...prev.localModel, activeModelId: m.id },
                              }))
                            }
                          />
                          <span className="text-xs font-semibold text-zinc-100">{m.name}</span>
                          {m.recommended && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300">
                              推荐
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-zinc-800 text-zinc-300">
                            {formatBytesGB(m.sizeBytes)} · {m.vramHint}
                          </span>
                        </label>

                        <div>
                          {isInstalled ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              已安装就绪
                            </span>
                          ) : dl ? (
                            <button
                              type="button"
                              onClick={() => api.cancelLocalDownload()}
                              className="px-2.5 py-1 rounded-lg text-[11px] bg-zinc-800 hover:bg-zinc-700 text-rose-300"
                            >
                              取消 ({dl.percent}%)
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(localStatus?.download)}
                              onClick={async () => {
                                setLocalMsg('');
                                try {
                                  await api.downloadLocalModel(m.id, draft.localModel.modelsDir);
                                  await refreshLocalStatus();
                                } catch (err) {
                                  setLocalMsg(err instanceof Error ? err.message : String(err));
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                            >
                              <Download className="w-3 h-3" />
                              一键下载
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-[11px] text-zinc-400 pl-5">{m.description}</p>

                      {dl && (
                        <div className="pl-5 space-y-1">
                          <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full bg-indigo-500 transition-all"
                              style={{ width: `${dl.percent}%` }}
                            />
                          </div>
                          <div className="flex justify-between text-[10px] text-zinc-400">
                            <span>
                              已下载 {formatBytesGB(dl.downloadedBytes)} / {formatBytesGB(dl.totalBytes)}
                            </span>
                            <span>{dl.speedMBps} MB/s</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'providers' && (
            <>
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-400">
                  支持 OpenAI 兼容接口（DeepSeek / 硅基流动 / OpenAI / 中转）、Google Gemini 与本地 Ollama，密钥仅存在本机。
                </p>
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  <button
                    type="button"
                    onClick={handleAddGooglePreset}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                    title="添加 Google AI Studio (OpenAI 兼容接口) 预设"
                  >
                    <Plus className="w-3.5 h-3.5 text-indigo-400" />
                    Google AI Studio
                  </button>
                  <button
                    type="button"
                    onClick={handleAddProvider}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新增配置
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {draft.providers.map((p) => {
                  const isActive = draft.activeProviderId === p.id;
                  const test = testResults[p.id];
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 ${
                        isActive
                          ? 'border-indigo-500/60 bg-indigo-950/15'
                          : 'border-zinc-800 bg-zinc-900/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="activeProvider"
                            checked={isActive}
                            onChange={() =>
                              setDraft((prev) => ({ ...prev, activeProviderId: p.id }))
                            }
                          />
                          <input
                            type="text"
                            value={p.name}
                            onChange={(e) => handleUpdateProvider(p.id, { name: e.target.value })}
                            className="bg-transparent text-xs font-semibold text-zinc-100 border-b border-transparent focus:border-indigo-500 focus:outline-none"
                          />
                          {isActive && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-indigo-500/20 text-indigo-300">
                              当前启用
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleTest(p)}
                            disabled={test?.testing}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                          >
                            {test?.testing && <Loader2 className="w-3 h-3 animate-spin" />}
                            测试连通性
                          </button>
                          {draft.providers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteProvider(p.id)}
                              className="p-1 rounded text-zinc-500 hover:text-rose-400"
                              title="删除配置"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">协议</label>
                          <select
                            value={p.kind}
                            onChange={(e) => {
                              const nextKind = e.target.value as LlmProviderProfile['kind'];
                              const patch: Partial<LlmProviderProfile> = { kind: nextKind };
                              if (/generativelanguage\.googleapis\.com/i.test(p.baseUrl)) {
                                patch.baseUrl =
                                  nextKind === 'gemini'
                                    ? 'https://generativelanguage.googleapis.com/v1beta'
                                    : 'https://generativelanguage.googleapis.com/v1beta/openai/';
                              }
                              handleUpdateProvider(p.id, patch);
                            }}
                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200"
                          >
                            <option value="openai-compatible">OpenAI 兼容</option>
                            <option value="gemini">Google Gemini</option>
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-[10px] text-zinc-400 mb-1">Base URL</label>
                          <input
                            type="text"
                            value={p.baseUrl}
                            onChange={(e) =>
                              handleUpdateProvider(p.id, { baseUrl: e.target.value })
                            }
                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">模型名</label>
                          <input
                            type="text"
                            value={p.model}
                            onChange={(e) => handleUpdateProvider(p.id, { model: e.target.value })}
                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 font-mono"
                          />
                        </div>

                        <div className="md:col-span-4">
                          <label className="block text-[10px] text-zinc-400 mb-1">API Key</label>
                          <input
                            type="password"
                            value={p.apiKey}
                            onChange={(e) => handleUpdateProvider(p.id, { apiKey: e.target.value })}
                            placeholder="填入 API Key（本地 Ollama 可保留默认）"
                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 font-mono"
                          />
                        </div>
                      </div>

                      {test && !test.testing && test.message && (
                        <div
                          className={`flex items-center gap-1.5 text-[11px] ${
                            test.ok ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {test.ok ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{test.message}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'shortcut' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
                <h3 className="text-xs font-semibold text-zinc-200">桌面呼出快捷键与自动粘贴</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">
                      全局呼出快捷键
                    </label>
                    <input
                      type="text"
                      value={draft.globalShortcut}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, globalShortcut: e.target.value }))
                      }
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 font-mono"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {['Alt+Space', 'CommandOrControl+Shift+Space', 'Alt+P'].map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => setDraft((prev) => ({ ...prev, globalShortcut: sc }))}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300 font-mono"
                        >
                          {sc}
                        </button>
                      ))}
                    </div>
                    {settings.activeShortcut && (
                      <p className="mt-1.5 text-[11px] text-emerald-400">
                        当前生效快捷键：{settings.activeShortcut}
                      </p>
                    )}
                    {shortcutFeedback && (
                      <p className="mt-1 text-[11px] text-amber-400">{shortcutFeedback}</p>
                    )}
                  </div>

                  <div className="space-y-2.5 pt-4">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.autoPaste}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, autoPaste: e.target.checked }))
                        }
                        className="rounded border-zinc-700 bg-zinc-950 text-indigo-500"
                      />
                      <span>点击「复制并粘贴」或按 Ctrl+Enter 时自动向原窗口触发 Ctrl+V 粘贴</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.autoReadClipboardOnSummon)}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            autoReadClipboardOnSummon: e.target.checked,
                          }))
                        }
                        className="rounded border-zinc-700 bg-zinc-950 text-indigo-500"
                      />
                      <span>快捷键呼出且输入框为空时，自动带入剪贴板文本</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                    <Terminal className="w-3.5 h-3.5 text-indigo-400" />
                    外部脚本直调接口 (HTTP POST)
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await copyToClipboardSafe(curlExample);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200"
                  >
                    {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    复制命令
                  </button>
                </div>
                <pre className="rounded-lg bg-zinc-950 border border-zinc-800 p-2.5 text-[11px] text-emerald-300 font-mono overflow-x-auto">
                  {curlExample}
                </pre>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-zinc-800 bg-zinc-900/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
};
