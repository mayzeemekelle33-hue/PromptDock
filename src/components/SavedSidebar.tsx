import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Star,
  Copy,
  Send,
  Pencil,
  Trash2,
  Bookmark,
  History,
  Upload,
  Download,
  ArrowDownToLine,
  CornerRightUp,
} from 'lucide-react';
import type {
  CompletionHistoryItem,
  PromptTaskKind,
  SavedPromptItem,
} from '../types/prompt';
import { SavePromptModal, type SavePromptDraft } from './SavePromptModal';

interface SavedSidebarProps {
  prompts: SavedPromptItem[];
  history: CompletionHistoryItem[];
  isDesktop: boolean;
  onApplyToInput: (item: SavedPromptItem) => void;
  onLoadToResult: (item: SavedPromptItem) => void;
  onQuickUse: (item: SavedPromptItem) => void;
  onCreate: (payload: {
    title: string;
    content: string;
    category: PromptTaskKind;
    tags: string[];
  }) => Promise<void>;
  onUpdate: (id: string, payload: Partial<SavedPromptItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onImportPrompts: (items: Array<Partial<SavedPromptItem>>) => Promise<void>;
  onRestoreHistory: (item: CompletionHistoryItem) => void;
  onQuickUseHistory: (item: CompletionHistoryItem) => void;
  onDeleteHistory: (id: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

function formatHistoryTime(iso: string): string {
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const month = d.getMonth() + 1;
    const day = d.getDate();
    return `${month}/${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export const SavedSidebar: React.FC<SavedSidebarProps> = ({
  prompts,
  history,
  isDesktop,
  onApplyToInput,
  onLoadToResult,
  onQuickUse,
  onCreate,
  onUpdate,
  onDelete,
  onImportPrompts,
  onRestoreHistory,
  onQuickUseHistory,
  onDeleteHistory,
  onClearHistory,
}) => {
  const [activeTab, setActiveTab] = useState<'templates' | 'history'>('templates');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | PromptTaskKind>('all');
  const [editingDraft, setEditingDraft] = useState<SavePromptDraft | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredPrompts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return prompts.filter((p) => {
      if (categoryFilter !== 'all' && (p.category ?? 'text') !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [prompts, query, categoryFilter]);

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((h) => {
      if (categoryFilter !== 'all' && h.taskKind !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        h.rawInput.toLowerCase().includes(q) ||
        h.completedText.toLowerCase().includes(q)
      );
    });
  }, [history, query, categoryFilter]);

  const handleExport = () => {
    const payload = JSON.stringify(prompts, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `promptdock-templates-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === 'object' &&
            Array.isArray((parsed as { prompts?: unknown[] }).prompts)
          ? (parsed as { prompts: unknown[] }).prompts
          : null;
      if (!items) return;
      await onImportPrompts(items as Array<Partial<SavedPromptItem>>);
    } catch {
      // ignore invalid JSON file
    }
  };

  return (
    <>
      <aside className="w-72 shrink-0 border-r border-zinc-800/80 bg-zinc-900/35 flex flex-col h-full">
        {/* 顶部双标签切换 */}
        <div className="p-2.5 border-b border-zinc-800/80 space-y-2">
          <div className="grid grid-cols-2 rounded-xl bg-zinc-950 p-0.5 border border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setActiveTab('templates');
                setConfirmClearHistory(false);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                activeTab === 'templates'
                  ? 'bg-zinc-800 text-zinc-100 shadow-xs'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Bookmark className="w-3 h-3 text-indigo-400" />
              常用模板 ({prompts.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('history');
                setConfirmClearHistory(false);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                activeTab === 'history'
                  ? 'bg-zinc-800 text-zinc-100 shadow-xs'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <History className="w-3 h-3 text-emerald-400" />
              历史记录 ({history.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeTab === 'templates' ? '搜索模板标题、标签或内容...' : '搜索输入草稿或历史结果...'
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950/90 pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* 分类筛选 + 工具动作 */}
          <div className="flex items-center justify-between gap-1">
            <div className="inline-flex rounded-lg bg-zinc-950/80 p-0.5 border border-zinc-800/80">
              {(['all', 'text', 'image'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                    categoryFilter === cat
                      ? cat === 'image'
                        ? 'bg-violet-600 text-white'
                        : 'bg-zinc-700 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {cat === 'all' ? '全部' : cat === 'text' ? '文本' : '生图'}
                </button>
              ))}
            </div>

            {activeTab === 'templates' ? (
              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={handleImportFile}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                  title="导入 JSON 模板"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={prompts.length === 0}
                  className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-40"
                  title="导出模板 JSON 备份"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditingDraft({
                      title: '',
                      content: '',
                      category: categoryFilter === 'image' ? 'image' : 'text',
                      tagsText: '',
                    })
                  }
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700/80"
                >
                  <Plus className="w-3 h-3" />
                  新增
                </button>
              </div>
            ) : (
              history.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmClearHistory) {
                      setConfirmClearHistory(true);
                      setTimeout(() => setConfirmClearHistory(false), 3000);
                    } else {
                      setConfirmClearHistory(false);
                      void onClearHistory();
                    }
                  }}
                  className={`px-2 py-0.5 rounded-md text-[10px] border transition-colors ${
                    confirmClearHistory
                      ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                      : 'border-zinc-800 text-zinc-400 hover:text-rose-300 hover:border-zinc-700'
                  }`}
                >
                  {confirmClearHistory ? '再次点击确认清空' : '清空历史'}
                </button>
              )
            )}
          </div>
        </div>

        {/* 列表区域 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
          {activeTab === 'templates' ? (
            <>
              {filteredPrompts.map((item) => {
                const cat = item.category ?? 'text';
                return (
                  <div
                    key={item.id}
                    onClick={() => onApplyToInput(item)}
                    className="group cursor-pointer rounded-xl px-2.5 py-2 border border-transparent hover:border-zinc-800 hover:bg-zinc-900/75 transition-colors"
                    title="点击将模板填入输入框并保留/拼接现有素材"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`px-1 py-0.5 rounded text-[9px] font-medium shrink-0 ${
                            cat === 'image'
                              ? 'bg-violet-500/20 text-violet-300'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {cat === 'image' ? '生图' : '文本'}
                        </span>
                        <span className="text-xs font-medium text-zinc-100 truncate">
                          {item.title}
                        </span>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onLoadToResult(item)}
                          className="p-1 rounded text-zinc-400 hover:text-emerald-300 hover:bg-zinc-800 opacity-0 group-hover:opacity-100 transition-opacity"
                          title="直接载入下方结果框（可微调）"
                        >
                          <ArrowDownToLine className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickUse(item)}
                          className="p-1 rounded text-zinc-400 hover:text-indigo-300 hover:bg-zinc-800 opacity-0 group-hover:opacity-100 transition-opacity"
                          title={isDesktop ? '直接复制并粘贴上屏' : '一键复制'}
                        >
                          {isDesktop ? <Send className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdate(item.id, { pinned: !item.pinned })}
                          className={`p-1 rounded transition-opacity ${
                            item.pinned
                              ? 'text-amber-400'
                              : 'text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-zinc-200'
                          }`}
                          title={item.pinned ? '取消置顶' : '置顶'}
                        >
                          <Star className={`w-3 h-3 ${item.pinned ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingDraft({
                              id: item.id,
                              title: item.title,
                              content: item.content,
                              category: cat,
                              tagsText: (item.tags ?? []).join(', '),
                            })
                          }
                          className="p-1 rounded text-zinc-500 hover:text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity"
                          title="编辑模板"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(item.id)}
                          className="p-1 rounded text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                          title="删除"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-1 text-[11px] text-zinc-400 line-clamp-2 leading-snug">
                      {item.content.trim()}
                    </p>

                    {item.tags && item.tags.length > 0 && (
                      <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.2 rounded bg-zinc-800/80 text-[9px] text-zinc-400"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {filteredPrompts.length === 0 && (
                <div className="text-center py-10 text-xs text-zinc-500">
                  {query || categoryFilter !== 'all' ? '没有匹配的模板' : '暂无常用模板'}
                </div>
              )}
            </>
          ) : (
            <>
              {filteredHistory.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onRestoreHistory(item)}
                  className="group cursor-pointer rounded-xl px-2.5 py-2 border border-transparent hover:border-zinc-800 hover:bg-zinc-900/75 transition-colors"
                  title="点击还原这次的输入与生成结果"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1 py-0.5 rounded text-[9px] font-medium shrink-0 ${
                          item.taskKind === 'image'
                            ? 'bg-violet-500/20 text-violet-300'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {item.taskKind === 'image' ? '生图' : '文本'}
                      </span>
                      <span className="text-[10px] text-zinc-500 truncate">
                        {formatHistoryTime(item.createdAt)} ·{' '}
                        {item.inferenceTarget === 'local' ? '本地' : '云端'}
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onQuickUseHistory(item)}
                        className="p-1 rounded text-zinc-400 hover:text-indigo-300 hover:bg-zinc-800 opacity-0 group-hover:opacity-100 transition-opacity"
                        title={isDesktop ? '直接复制并粘贴上屏' : '复制结果'}
                      >
                        {isDesktop ? <Send className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingDraft({
                            title: item.rawInput.trim().slice(0, 18) || '历史转存模板',
                            content: item.completedText,
                            category: item.taskKind,
                            tagsText: item.taskKind === 'image' ? '生图' : '',
                          })
                        }
                        className="p-1 rounded text-zinc-400 hover:text-amber-300 hover:bg-zinc-800 opacity-0 group-hover:opacity-100 transition-opacity"
                        title="转存为常用模板"
                      >
                        <CornerRightUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteHistory(item.id)}
                        className="p-1 rounded text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                        title="删除此条记录"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-1 text-xs font-medium text-zinc-200 truncate">
                    {item.rawInput.trim() || '（微调版本）'}
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400 line-clamp-2 leading-snug">
                    {item.completedText.trim()}
                  </p>
                </div>
              ))}

              {filteredHistory.length === 0 && (
                <div className="text-center py-10 text-xs text-zinc-500 px-3 leading-relaxed">
                  {query || categoryFilter !== 'all'
                    ? '没有匹配的历史记录'
                    : '每次成功补全后会自动留档在这里，方便随时回溯找回'}
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {editingDraft && (
        <SavePromptModal
          initial={editingDraft}
          onClose={() => setEditingDraft(null)}
          onSubmit={async ({ id, title, content, category, tags }) => {
            if (id) {
              await onUpdate(id, { title, content, category, tags });
            } else {
              await onCreate({ title, content, category, tags });
            }
          }}
        />
      )}
    </>
  );
};
