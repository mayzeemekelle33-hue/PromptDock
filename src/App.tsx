import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Square,
  RotateCcw,
  Star,
  Copy,
  Send,
  Check,
  Eraser,
  CornerDownLeft,
  KeyRound,
  RefreshCw,
  Zap,
  Cloud,
  Power,
  Image as ImageIcon,
  MessageSquareText,
  Pin,
  PinOff,
  ClipboardPaste,
  Undo2,
  Redo2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CompletionDepth,
  CompletionHistoryItem,
  CompletionMode,
  ImagePromptOptions,
  InferenceTarget,
  LocalModelRuntimeStatus,
  PromptTaskKind,
  RevisionSnapshot,
  SavedPromptItem,
} from './types/prompt';
import {
  api,
  copyToClipboardSafe,
  readClipboardSafe,
  streamCompletion,
} from './lib/api';
import { splitBilingualImagePrompt } from './lib/bilingualSplit';
import { SavedSidebar } from './components/SavedSidebar';
import { SettingsModal } from './components/studio/SettingsModal';
import { ImageQuickBar } from './components/ImageQuickBar';
import { BilingualResultView } from './components/BilingualResultView';
import { SavePromptModal, type SavePromptDraft } from './components/SavePromptModal';

function makeRevId(): string {
  return `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const App: React.FC = () => {
  const isDesktop = Boolean(window.promptDockDesktop);

  const [prompts, setPrompts] = useState<SavedPromptItem[]>([]);
  const [history, setHistory] = useState<CompletionHistoryItem[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [localStatus, setLocalStatus] = useState<LocalModelRuntimeStatus | null>(null);
  const [activeSkills, setActiveSkills] = useState<string[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'local' | 'providers' | 'shortcut'>('local');
  const [saveModalDraft, setSaveModalDraft] = useState<SavePromptDraft | null>(null);

  // 核心交互状态
  const [rawInput, setRawInput] = useState('');
  const [taskKind, setTaskKind] = useState<PromptTaskKind>('text');
  const [depth, setDepth] = useState<CompletionDepth>('concise');
  const [imageOptions, setImageOptions] = useState<ImagePromptOptions>({});
  const [completedText, setCompletedText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatusMsg, setStreamStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [missingKeyError, setMissingKeyError] = useState(false);
  const [missingLocalError, setMissingLocalError] = useState(false);
  const [refineInput, setRefineInput] = useState('');

  // 版本栈「后悔药」
  const [revisions, setRevisions] = useState<RevisionSnapshot[]>([]);
  const [revisionIdx, setRevisionIdx] = useState(-1);

  // 桌面混合常驻 & 剪贴板快速带入
  const [isPinned, setIsPinned] = useState(false);
  const [summonClipText, setSummonClipText] = useState('');

  // 复制与反馈
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [toast, setToast] = useState('');

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const resultRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const settingsRef = useRef<AppSettings | null>(null);
  const rawInputRef = useRef('');
  const revisionsRef = useRef<RevisionSnapshot[]>([]);
  const revisionIdxRef = useRef(-1);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    rawInputRef.current = rawInput;
  }, [rawInput]);

  useEffect(() => {
    revisionsRef.current = revisions;
    revisionIdxRef.current = revisionIdx;
  }, [revisions, revisionIdx]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2200);
  };

  const pushRevisionSnapshot = (text: string, label: string) => {
    const normalized = text.trim();
    if (!normalized) return;

    const currentList = revisionsRef.current;
    const currentIdx = revisionIdxRef.current;
    const base = currentIdx >= 0 ? currentList.slice(0, currentIdx + 1) : [];
    const last = base[base.length - 1];
    if (last && last.text.trim() === normalized) {
      return;
    }

    const nextList = [
      ...base,
      { id: makeRevId(), text, label, timestamp: Date.now() },
    ].slice(-25);
    revisionsRef.current = nextList;
    revisionIdxRef.current = nextList.length - 1;
    setRevisions(nextList);
    setRevisionIdx(nextList.length - 1);
  };

  const syncManualEditBeforeReplace = (currentText: string) => {
    const trimmed = currentText.trim();
    if (!trimmed) return;
    const activeRev = revisionsRef.current[revisionIdxRef.current];
    if (!activeRev || activeRev.text.trim() !== trimmed) {
      pushRevisionSnapshot(currentText, '手动改字');
    }
  };

  const handleUndoRevision = () => {
    if (isStreaming || revisionIdx <= 0) return;
    const nextIdx = revisionIdx - 1;
    const snap = revisions[nextIdx];
    if (!snap) return;
    setRevisionIdx(nextIdx);
    setCompletedText(snap.text);
    showToast(`已撤回到：${snap.label}`);
  };

  const handleRedoRevision = () => {
    if (isStreaming || revisionIdx >= revisions.length - 1) return;
    const nextIdx = revisionIdx + 1;
    const snap = revisions[nextIdx];
    if (!snap) return;
    setRevisionIdx(nextIdx);
    setCompletedText(snap.text);
    showToast(`已前进到：${snap.label}`);
  };

  const activeProvider = useMemo(() => {
    if (!settings) return null;
    return (
      settings.providers.find((p) => p.id === settings.activeProviderId) ??
      settings.providers[0] ??
      null
    );
  }, [settings]);

  const hasConfiguredKey = useMemo(() => {
    if (!activeProvider) return false;
    const isLocal = /127\.0\.0\.1|localhost/i.test(activeProvider.baseUrl);
    return Boolean(activeProvider.apiKey?.trim()) || isLocal;
  }, [activeProvider]);

  const inferenceTarget: InferenceTarget = settings?.inferenceTarget ?? 'cloud';

  const loadData = async () => {
    const [{ prompts: list }, { history: hist }, { settings: cfg }, localRes, healthRes, pinRes] =
      await Promise.all([
        api.listPrompts(),
        api.listHistory().catch(() => ({ history: [] as CompletionHistoryItem[] })),
        api.getSettings(),
        api.getLocalModelStatus().catch(() => null),
        api.health().catch(() => null),
        window.promptDockDesktop?.getPinned
          ? window.promptDockDesktop.getPinned().catch(() => null)
          : Promise.resolve(null),
      ]);
    setPrompts(list);
    setHistory(hist);
    setSettings(cfg);
    if (pinRes) {
      setIsPinned(pinRes.pinned);
    } else if (typeof cfg.windowPinned === 'boolean') {
      setIsPinned(cfg.windowPinned);
    }
    if (localRes) setLocalStatus(localRes.status);
    if (healthRes?.activeSkills) setActiveSkills(healthRes.activeSkills);
  };

  const refreshLocalStatus = async () => {
    try {
      const res = await api.getLocalModelStatus();
      setLocalStatus(res.status);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadData();
    setTimeout(() => inputRef.current?.focus(), 60);

    const statusPoll = setInterval(() => {
      void refreshLocalStatus();
    }, 3000);

    const unsubSummon = window.promptDockDesktop?.onSummoned
      ? window.promptDockDesktop.onSummoned((payload) => {
          void refreshLocalStatus();
          const clip = (payload?.clipboardText ?? '').trim();
          if (clip && clip !== rawInputRef.current.trim()) {
            if (settingsRef.current?.autoReadClipboardOnSummon && !rawInputRef.current.trim()) {
              setRawInput(clip);
              setSummonClipText('');
            } else {
              setSummonClipText(clip);
            }
          }
          setTimeout(() => {
            inputRef.current?.focus();
            inputRef.current?.select();
          }, 40);
        })
      : undefined;

    const unsubPin = window.promptDockDesktop?.onPinChanged
      ? window.promptDockDesktop.onPinChanged((payload) => {
          setIsPinned(Boolean(payload.pinned));
          void api.updateSettings({ windowPinned: Boolean(payload.pinned) }).then(({ settings: next }) => {
            setSettings(next);
          });
        })
      : undefined;

    return () => {
      clearInterval(statusPoll);
      unsubSummon?.();
      unsubPin?.();
    };
  }, []);

  const bilingualParts = useMemo(
    () => (taskKind === 'image' ? splitBilingualImagePrompt(completedText) : null),
    [taskKind, completedText]
  );

  const runCompletion = async (
    targetDepth: CompletionDepth,
    mode: CompletionMode = 'complete',
    refineNote?: string,
    overrideTaskKind?: PromptTaskKind,
    overrideRawInput?: string
  ) => {
    const effectiveRaw = overrideRawInput ?? rawInput;
    const activeKind = overrideTaskKind ?? taskKind;
    if (mode === 'refine' ? !completedText.trim() : !effectiveRaw.trim()) return;

    syncManualEditBeforeReplace(completedText);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsStreaming(true);
    setStreamStatusMsg('');
    setErrorMsg('');
    setMissingKeyError(false);
    setMissingLocalError(false);
    setSummonClipText('');
    const previousText = completedText;
    setCompletedText('');

    const revLabel =
      mode === 'refine'
        ? `微调：${(refineNote ?? '').slice(0, 10) || '细节调整'}`
        : mode === 'regenerate'
          ? '换个说法'
          : activeKind === 'image'
            ? '生图补全'
            : '语境补全';

    let buffer = '';
    try {
      await streamCompletion(
        {
          rawInput: effectiveRaw,
          depth: targetDepth,
          taskKind: activeKind,
          mode,
          currentCompleted: mode === 'refine' ? previousText : undefined,
          refineInstruction: refineNote,
          imageOptions: activeKind === 'image' ? imageOptions : undefined,
          providerId: settings?.activeProviderId,
          inferenceTarget,
        },
        {
          onStatus: (msg) => {
            setStreamStatusMsg(msg);
          },
          onMeta: () => {
            setStreamStatusMsg('');
            if (inferenceTarget === 'local') {
              void refreshLocalStatus();
            }
          },
          onChunk: (chunk) => {
            setStreamStatusMsg('');
            buffer += chunk;
            setCompletedText(buffer);
          },
          onDone: (done) => {
            setStreamStatusMsg('');
            const finalText =
              typeof done.fullText === 'string' && done.fullText.trim()
                ? done.fullText
                : buffer;
            if (finalText.trim()) {
              setCompletedText(finalText);
              pushRevisionSnapshot(finalText, revLabel);
            }
            const histItem = done.historyItem as CompletionHistoryItem | undefined;
            if (histItem && histItem.id) {
              setHistory((prev) => [histItem, ...prev.filter((h) => h.id !== histItem.id)].slice(0, 100));
            }
            setIsStreaming(false);
            if (inferenceTarget === 'local') {
              void refreshLocalStatus();
            }
          },
          onError: ({ code, message }) => {
            setStreamStatusMsg('');
            setIsStreaming(false);
            setErrorMsg(message);
            if (!buffer.trim() && previousText.trim()) {
              setCompletedText(previousText);
            }
            if (code === 'MISSING_API_KEY') {
              setMissingKeyError(true);
            } else if (code === 'LOCAL_MODEL_NOT_INSTALLED') {
              setMissingLocalError(true);
            }
          },
        },
        controller.signal
      );
      setIsStreaming(false);
    } catch (err) {
      setStreamStatusMsg('');
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
      if (!buffer.trim() && previousText.trim()) {
        setCompletedText(previousText);
      }
      setIsStreaming(false);
    }
  };

  const handleTogglePin = async () => {
    const nextPinned = !isPinned;
    setIsPinned(nextPinned);
    if (window.promptDockDesktop?.setPinned) {
      await window.promptDockDesktop.setPinned(nextPinned);
    }
    if (settings) {
      const { settings: saved } = await api.updateSettings({ windowPinned: nextPinned });
      setSettings(saved);
    }
    showToast(
      nextPinned
        ? '已开启「置顶常驻」：复制不关窗，方便对照修改'
        : '已取消置顶：恢复快捷悬浮速用模式'
    );
  };

  const handleSwitchTarget = async (nextTarget: InferenceTarget) => {
    if (!settings || nextTarget === inferenceTarget) return;
    setErrorMsg('');
    setMissingKeyError(false);
    setMissingLocalError(false);
    const { settings: saved } = await api.updateSettings({ inferenceTarget: nextTarget });
    setSettings(saved);
    void refreshLocalStatus();
  };

  const handleReleaseLocalVram = async () => {
    const res = await api.stopLocalModel();
    setLocalStatus(res.status);
    showToast('已释放本地模型显存');
  };

  const handleSwitchTaskKind = (nextKind: PromptTaskKind) => {
    if (nextKind === taskKind) return;
    setTaskKind(nextKind);
    if (rawInput.trim() && completedText.trim() && !isStreaming) {
      void runCompletion(depth, 'complete', undefined, nextKind);
    }
  };

  const handleSwitchDepth = (nextDepth: CompletionDepth) => {
    if (nextDepth === depth) return;
    setDepth(nextDepth);
    if (rawInput.trim() && completedText.trim() && !isStreaming) {
      void runCompletion(nextDepth, 'complete');
    }
  };

  const handleCopyOrPaste = async (textToUse?: string, itemToRecord?: SavedPromptItem) => {
    const finalText = (textToUse ?? (completedText || rawInput)).trim();
    if (!finalText) return;

    if (window.promptDockDesktop) {
      const res = await window.promptDockDesktop.pasteToActiveWindow(finalText);
      if (res.pinned) {
        showToast(res.pasted ? '已粘贴到原窗口（常驻置顶中）' : '已复制（常驻置顶中）');
      }
    } else {
      await copyToClipboardSafe(finalText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      showToast('已复制到剪贴板');
    }

    if (itemToRecord) {
      const { prompt } = await api.recordUse(itemToRecord.id);
      setPrompts((prev) => prev.map((p) => (p.id === prompt.id ? prompt : p)));
    }
  };

  const handleCopySegment = async (text: string, label: string) => {
    if (!text.trim()) return;
    await copyToClipboardSafe(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    showToast(`已复制【${label}】提示词`);
  };

  const handlePasteClipboardToInput = async (autoRun = false) => {
    const clip = (summonClipText || (await readClipboardSafe())).trim();
    if (!clip) {
      showToast('剪贴板暂无可用文本');
      return;
    }
    setSummonClipText('');
    setRawInput(clip);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    if (autoRun && !isStreaming) {
      void runCompletion(depth, 'complete', undefined, taskKind, clip);
    } else {
      showToast('已带入剪贴板内容');
    }
  };

  const handleApplyTemplateToInput = (item: SavedPromptItem) => {
    const existing = rawInput.trim();
    const tpl = item.content;
    let nextInput = '';
    if (tpl.includes('{{input}}')) {
      nextInput = tpl.replace(/\{\{input\}\}/g, existing || '');
    } else if (existing) {
      const sep = tpl.endsWith('\n') || tpl.endsWith('：') || tpl.endsWith(':') ? '' : '\n\n';
      nextInput = `${tpl}${sep}${existing}`;
    } else {
      nextInput = tpl;
    }

    if (item.category && item.category !== taskKind) {
      setTaskKind(item.category);
    }
    setRawInput(nextInput);
    setErrorMsg('');
    setMissingKeyError(false);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    showToast(`已将模板「${item.title}」填入输入框`);
  };

  const handleLoadTemplateToResult = (item: SavedPromptItem) => {
    syncManualEditBeforeReplace(completedText);
    if (item.category && item.category !== taskKind) {
      setTaskKind(item.category);
    }
    setCompletedText(item.content);
    pushRevisionSnapshot(item.content, `模板：${item.title}`);
    setErrorMsg('');
    setMissingKeyError(false);
    resultRef.current?.focus();
  };

  const handleRestoreHistory = (item: CompletionHistoryItem) => {
    syncManualEditBeforeReplace(completedText);
    setTaskKind(item.taskKind);
    setDepth(item.depth);
    setImageOptions(item.imageOptions ?? {});
    setRawInput(item.rawInput);
    setCompletedText(item.completedText);
    pushRevisionSnapshot(item.completedText, '历史还原');
    setErrorMsg('');
    setMissingKeyError(false);
    showToast('已还原历史输入与补全结果');
  };

  const handleCopyOnly = async () => {
    const finalText = (completedText || rawInput).trim();
    if (!finalText) return;
    await copyToClipboardSafe(finalText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    showToast('已复制到剪贴板');
  };

  const openSaveModalForCurrent = () => {
    const finalText = (completedText || rawInput).trim();
    if (!finalText) return;
    setSaveModalDraft({
      title: rawInput.trim().slice(0, 18) || finalText.slice(0, 18) || '常用提示词',
      content: finalText,
      category: taskKind,
      tagsText: taskKind === 'image' ? '生图' : '',
    });
  };

  // 全局键盘支持：Esc 隐藏窗口（非置顶时）；Ctrl+Enter 随时完成复制粘贴
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSettings || saveModalDraft) return;
      if (e.key === 'Escape') {
        if (window.promptDockDesktop && !isPinned) {
          e.preventDefault();
          void window.promptDockDesktop.hideWindow();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        const activeText =
          taskKind === 'image' && bilingualParts?.en
            ? bilingualParts.en
            : completedText;
        if (activeText.trim() && !isStreaming) {
          e.preventDefault();
          void handleCopyOrPaste(activeText);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSettings, saveModalDraft, completedText, isStreaming, rawInput, taskKind, bilingualParts, isPinned]);

  return (
    <div className="h-screen w-screen bg-zinc-950 text-zinc-100 flex overflow-hidden">
      {/* 左侧分类模板库 + 自动历史记录 */}
      {sidebarOpen && (
        <SavedSidebar
          prompts={prompts}
          history={history}
          isDesktop={isDesktop}
          onApplyToInput={handleApplyTemplateToInput}
          onLoadToResult={handleLoadTemplateToResult}
          onQuickUse={(item) => {
            void handleCopyOrPaste(item.content, item);
          }}
          onCreate={async (payload) => {
            const { prompt } = await api.createPrompt(payload);
            setPrompts((prev) => [prompt, ...prev]);
            showToast(`已添加到模板库「${prompt.title}」`);
          }}
          onUpdate={async (id, payload) => {
            const { prompt } = await api.updatePrompt(id, payload);
            setPrompts((prev) => prev.map((p) => (p.id === prompt.id ? prompt : p)));
            showToast('模板已更新');
          }}
          onDelete={async (id) => {
            await api.deletePrompt(id);
            setPrompts((prev) => prev.filter((p) => p.id !== id));
            showToast('已删除模板');
          }}
          onImportPrompts={async (items) => {
            const res = await api.importPrompts(items);
            setPrompts(res.prompts);
            showToast(`成功导入 ${res.importedCount} 条新模板`);
          }}
          onRestoreHistory={handleRestoreHistory}
          onQuickUseHistory={(item) => {
            void handleCopyOrPaste(item.completedText);
          }}
          onDeleteHistory={async (id) => {
            await api.deleteHistory(id);
            setHistory((prev) => prev.filter((h) => h.id !== id));
          }}
          onClearHistory={async () => {
            await api.clearHistory();
            setHistory([]);
            showToast('已清空历史记录');
          }}
        />
      )}

      {/* 右侧主语境补全工作区 */}
      <main className="flex-1 min-w-0 flex flex-col">
        {/* 顶栏 */}
        <header className="px-4 py-2.5 border-b border-zinc-800/80 bg-zinc-900/40 flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
              title={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center">
                <Sparkles className="w-3.5 h-3.5 text-white" />
              </div>
              <span className="text-xs font-bold tracking-tight text-zinc-100">PromptDock</span>
              {isDesktop && settings?.activeShortcut && (
                <span className="hidden sm:inline-block px-1.5 py-0.5 rounded text-[10px] font-mono bg-zinc-800 text-zinc-400">
                  {settings.activeShortcut}
                </span>
              )}
            </div>
          </div>

          {/* 中间：纯手动切换 文本 / 生图 + 精简 / 细化 */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-zinc-900 p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => handleSwitchTaskKind('text')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  taskKind === 'text'
                    ? 'bg-zinc-700 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="普通对话/任务提示词语境补全"
              >
                <MessageSquareText className="w-3 h-3" />
                文本
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTaskKind('image')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  taskKind === 'image'
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="AI 生图提示词补全（中英双语独立双卡 + 快捷参数点选）"
              >
                <ImageIcon className="w-3 h-3" />
                生图
              </button>
            </div>

            <div className="inline-flex rounded-xl bg-zinc-900 p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => handleSwitchDepth('concise')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  depth === 'concise'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={
                  taskKind === 'image'
                    ? '五维细节饱满展开（标准丰富度）'
                    : '顺着原话用一两句话自然补全，克制利落'
                }
              >
                {taskKind === 'image' ? '标准丰富' : '精简顺延'}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchDepth('detailed')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  depth === 'detailed'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={
                  taskKind === 'image'
                    ? '电影级极致材质、光影与环境细节描写'
                    : '顺着原话自然补充关键边界与交付要点'
                }
              >
                {taskKind === 'image' ? '极致细节' : '深度细化'}
              </button>
            </div>
          </div>

          {/* 右侧：本地/云端 + 置顶常驻 + 设置 */}
          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center rounded-xl bg-zinc-900 p-0.5 border border-zinc-800">
              <button
                type="button"
                onClick={() => void handleSwitchTarget('local')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  inferenceTarget === 'local'
                    ? 'bg-emerald-600/90 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="使用内置 Spark-X2.6-4B 本地离线推理（按需唤醒，闲置自动释放显存）"
              >
                <Zap className="w-3 h-3" />
                本地模型
              </button>
              <button
                type="button"
                onClick={() => void handleSwitchTarget('cloud')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  inferenceTarget === 'cloud'
                    ? 'bg-indigo-600/90 text-white shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="使用配置的云端 API（Google AI Studio / DeepSeek 等）"
              >
                <Cloud className="w-3 h-3" />
                云端 API
              </button>
            </div>

            {inferenceTarget === 'local' && localStatus?.state === 'running' && (
              <button
                type="button"
                onClick={() => void handleReleaseLocalVram()}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] border border-emerald-500/30 bg-emerald-500/10 hover:bg-rose-500/15 hover:border-rose-500/40 text-emerald-300 hover:text-rose-300 transition-colors"
                title="本地模型已在显存就绪，点击立即释放显存"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <Power className="w-3 h-3" />
              </button>
            )}

            {isDesktop && (
              <button
                type="button"
                onClick={() => void handleTogglePin()}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs border transition-colors ${
                  isPinned
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
                title={
                  isPinned
                    ? '已开启置顶常驻（复制不关闭窗口，点击可恢复悬浮自动隐藏）'
                    : '点击开启「置顶常驻」（方便对照改词，复制时不关闭窗口）'
                }
              >
                {isPinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
                <span className="hidden xl:inline">{isPinned ? '已置顶' : '常驻'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSettingsInitialTab(inferenceTarget === 'local' ? 'local' : 'providers');
                setShowSettings(true);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                inferenceTarget === 'local'
                  ? localStatus?.installedModelIds.includes(settings?.localModel.activeModelId ?? '')
                    ? 'border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300'
                    : 'border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200'
                  : hasConfiguredKey
                    ? 'border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300'
                    : 'border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200'
              }`}
              title="模型管理与快捷键设置"
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden lg:inline max-w-[120px] truncate">
                {inferenceTarget === 'local'
                  ? localStatus?.installedModelIds.includes(settings?.localModel.activeModelId ?? '')
                    ? localStatus?.state === 'running'
                      ? '显存就绪'
                      : '本地待命'
                    : '下载本地模型'
                  : hasConfiguredKey
                    ? activeProvider?.model ?? '设置'
                    : '配置 API Key'}
              </span>
            </button>
          </div>
        </header>

        {/* 主体上下双区 */}
        <div className="flex-1 min-h-0 flex flex-col p-4 gap-3">
          {/* 呼出检测到新剪贴板时的快速带入提示条 */}
          {summonClipText && (
            <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardPaste className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                <span className="text-indigo-200 truncate">
                  检测到剪贴板新内容：{summonClipText}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePasteClipboardToInput(false)}
                  className="px-2 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px]"
                >
                  填入输入
                </button>
                <button
                  type="button"
                  onClick={() => void handlePasteClipboardToInput(true)}
                  className="px-2 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium"
                >
                  带入并补全
                </button>
                <button
                  type="button"
                  onClick={() => setSummonClipText('')}
                  className="p-1 rounded text-zinc-400 hover:text-zinc-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* 上半区：任意输入 + 生图快捷参数栏 */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 flex flex-col overflow-hidden focus-within:border-indigo-500/70 transition-colors">
            <textarea
              ref={inputRef}
              rows={taskKind === 'image' ? 3 : 4}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (rawInput.trim() && !isStreaming) {
                    void runCompletion(depth, 'complete');
                  }
                }
              }}
              placeholder={
                taskKind === 'image'
                  ? '输入简短画面想法（如：雨夜江南古巷撑伞回头的少女），搭配下方参数点选，按 Enter 生成中英双卡画面提示词...'
                  : '输入任意半句话、粗略想法，或粘贴一段待处理内容（按 Enter 顺着语境自然补全，Shift+Enter 换行）...'
              }
              className="w-full bg-transparent px-4 pt-3 pb-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none leading-relaxed"
            />

            {taskKind === 'image' && (
              <ImageQuickBar
                value={imageOptions}
                onChange={setImageOptions}
                disabled={isStreaming}
              />
            )}

            <div className="px-4 py-2 border-t border-zinc-800/60 bg-zinc-900/30 flex items-center justify-between gap-2">
              <div className="text-[11px] text-zinc-500 flex items-center gap-2 min-w-0">
                <span className="truncate">
                  {taskKind === 'image'
                    ? '五维细节：场景 · 背景 · 发饰 · 服装材质 · 景别光影'
                    : '不加角色高帽 · 原样保留你附带的代码与原文'}
                </span>
                {activeSkills.length > 0 && (
                  <span
                    className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800/80 text-[10px] text-indigo-300/90 shrink-0"
                    title={`已挂载提示词优化技能: ${activeSkills.join(', ')}`}
                  >
                    Skill ({activeSkills.length})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isStreaming && (
                  <button
                    type="button"
                    onClick={() => void handlePasteClipboardToInput(false)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                    title="从系统剪贴板一键填入输入框"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">粘贴剪贴板</span>
                  </button>
                )}

                {rawInput && !isStreaming && (
                  <button
                    type="button"
                    onClick={() => {
                      syncManualEditBeforeReplace(completedText);
                      setRawInput('');
                      setCompletedText('');
                      setErrorMsg('');
                      inputRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    清空
                  </button>
                )}

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={() => {
                      abortRef.current?.abort();
                      setIsStreaming(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    停止
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!rawInput.trim()}
                    onClick={() => runCompletion(depth, 'complete')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 shadow-sm"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    语境补全
                    <CornerDownLeft className="w-3 h-3 opacity-75" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 未配置 Key / 本地未下载 或错误提示 */}
          {errorMsg && (
            <div
              className={`rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
                missingKeyError || missingLocalError
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              }`}
            >
              <span className="flex items-center gap-2">
                {(missingKeyError || missingLocalError) && (
                  <KeyRound className="w-4 h-4 shrink-0 text-amber-400" />
                )}
                {errorMsg}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialTab(missingLocalError ? 'local' : 'providers');
                  setShowSettings(true);
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-500 text-zinc-950 font-semibold hover:bg-amber-400 shrink-0"
              >
                {missingLocalError ? '去下载模型' : '去配置模型'}
              </button>
            </div>
          )}

          {/* 下半区：补全结果（版本后悔药 + 文本自由编辑 / 生图双语双卡） */}
          <div className="flex-1 min-h-0 rounded-2xl border border-zinc-800 bg-zinc-900/30 flex flex-col overflow-hidden">
            <div className="px-4 py-2 border-b border-zinc-800/70 bg-zinc-900/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-xs font-medium text-zinc-300 truncate">
                  {streamStatusMsg
                    ? streamStatusMsg
                    : isStreaming
                      ? '正在顺着语境流式补全...'
                      : taskKind === 'image'
                        ? '双语生图提示词（中英分卡独立编辑 · Enter 正常换行）'
                        : '补全结果（可自由换行改字，Ctrl+Enter 快捷粘贴）'}
                </span>

                {revisions.length > 0 && (
                  <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/80 px-1.5 py-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={isStreaming || revisionIdx <= 0}
                      onClick={handleUndoRevision}
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30"
                      title="撤回到上一版结果"
                    >
                      <Undo2 className="w-3 h-3" />
                      上一版
                    </button>
                    <span className="text-[10px] font-mono text-zinc-500 px-1">
                      {revisionIdx + 1}/{revisions.length}
                    </span>
                    <button
                      type="button"
                      disabled={isStreaming || revisionIdx >= revisions.length - 1}
                      onClick={handleRedoRevision}
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30"
                      title="恢复下一版结果"
                    >
                      下一版
                      <Redo2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {completedText && (
                <span className="text-[11px] text-zinc-500 shrink-0">
                  {completedText.length} 字
                </span>
              )}
            </div>

            {taskKind === 'image' ? (
              <BilingualResultView
                completedText={completedText}
                isStreaming={isStreaming}
                isDesktop={isDesktop}
                hasConfiguredKey={inferenceTarget === 'local' || hasConfiguredKey}
                onChangeText={setCompletedText}
                onCopySegment={handleCopySegment}
                onPasteSegment={(text) => void handleCopyOrPaste(text)}
              />
            ) : (
              <textarea
                ref={resultRef}
                value={completedText}
                onChange={(e) => setCompletedText(e.target.value)}
                placeholder={
                  inferenceTarget === 'local' || hasConfiguredKey
                    ? '补全后的提示词会流式出现在这里（支持自由换行修改；Ctrl+Enter 快捷复制粘贴）...'
                    : '提示：尚未检测到模型 API Key，请点击右上角切换到「本地模型」或「配置 API Key」。'
                }
                className="flex-1 min-h-0 w-full bg-transparent px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-none leading-relaxed"
              />
            )}

            {/* 底部微调与直达操作栏 */}
            <div className="px-3.5 py-2.5 border-t border-zinc-800/80 bg-zinc-900/50 flex flex-wrap items-center justify-between gap-2.5">
              {/* 左：换个说法 + 一句话追改 */}
              <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                <button
                  type="button"
                  disabled={!rawInput.trim() || isStreaming}
                  onClick={() => runCompletion(depth, 'regenerate')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-700/80 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40 shrink-0"
                  title="换一种自然表达重新补全（不满意可随时点「上一版」撤回）"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  换个说法
                </button>

                <div className="flex items-center gap-1.5 flex-1 max-w-xs">
                  <input
                    type="text"
                    value={refineInput}
                    disabled={!completedText.trim() || isStreaming}
                    onChange={(e) => setRefineInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && refineInput.trim() && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        const msg = refineInput.trim();
                        setRefineInput('');
                        void runCompletion(depth, 'refine', msg);
                      }
                    }}
                    placeholder={
                      taskKind === 'image'
                        ? '一句话微调（如：景别换全身 / 发饰换步摇）'
                        : '一句话微调（如：再简短点）'
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-40"
                  />
                  {refineInput.trim() && (
                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={() => {
                        const msg = refineInput.trim();
                        setRefineInput('');
                        void runCompletion(depth, 'refine', msg);
                      }}
                      className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-indigo-300"
                      title="应用微调"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 右：存入常用 + 复制/粘贴 */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!completedText.trim() && !rawInput.trim()}
                  onClick={openSaveModalForCurrent}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-zinc-700/80 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40"
                >
                  <Star className={`w-3.5 h-3.5 ${savedNotice ? 'text-amber-400 fill-current' : ''}`} />
                  {savedNotice ? '已存入' : '存入常用'}
                </button>

                <button
                  type="button"
                  disabled={(!completedText.trim() && !rawInput.trim()) || isStreaming}
                  onClick={handleCopyOnly}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 ${
                    copied
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
                  }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? '已复制' : bilingualParts ? '复制全部' : '复制'}
                </button>

                {isDesktop && (
                  <button
                    type="button"
                    disabled={(!completedText.trim() && !rawInput.trim()) || isStreaming}
                    onClick={() => handleCopyOrPaste()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 shadow-sm"
                    title="写入剪贴板并自动粘贴回呼出前的窗口 (Ctrl+Enter)"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {bilingualParts ? '粘贴全部' : '复制并粘贴'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {saveModalDraft && (
        <SavePromptModal
          initial={saveModalDraft}
          modalTitle="保存为常用模板"
          onClose={() => setSaveModalDraft(null)}
          onSubmit={async ({ title, content, category, tags }) => {
            const { prompt } = await api.createPrompt({
              title,
              content,
              category,
              tags,
            });
            setPrompts((prev) => [prompt, ...prev]);
            setSavedNotice(true);
            setTimeout(() => setSavedNotice(false), 1600);
            showToast(`已存入常用「${prompt.title}」`);
          }}
        />
      )}

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          initialTab={settingsInitialTab}
          onClose={() => setShowSettings(false)}
          onSaved={(next) => {
            setSettings(next);
            setErrorMsg('');
            setMissingKeyError(false);
            setMissingLocalError(false);
            void refreshLocalStatus();
            showToast('设置已保存');
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-4 right-4 z-[60] px-3.5 py-2 rounded-xl bg-zinc-900 border border-indigo-500/40 text-xs text-zinc-100 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
