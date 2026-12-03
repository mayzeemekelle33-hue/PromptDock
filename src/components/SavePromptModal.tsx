import React, { useState } from 'react';
import { Check, Image as ImageIcon, MessageSquareText, X } from 'lucide-react';
import type { PromptTaskKind } from '../types/prompt';

export interface SavePromptDraft {
  id?: string;
  title: string;
  content: string;
  category: PromptTaskKind;
  tagsText: string;
}

interface SavePromptModalProps {
  initial: SavePromptDraft;
  modalTitle?: string;
  onClose: () => void;
  onSubmit: (payload: {
    id?: string;
    title: string;
    content: string;
    category: PromptTaskKind;
    tags: string[];
  }) => Promise<void>;
}

const SUGGESTED_TAGS = ['代码', '排查', '写作', '翻译', '总结', '人像', '海报', '国风'];

export const SavePromptModal: React.FC<SavePromptModalProps> = ({
  initial,
  modalTitle,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content);
  const [category, setCategory] = useState<PromptTaskKind>(initial.category);
  const [tagsText, setTagsText] = useState(initial.tagsText);
  const [saving, setSaving] = useState(false);

  const parsedTags = tagsText
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const toggleSuggestedTag = (tag: string) => {
    if (parsedTags.includes(tag)) {
      setTagsText(parsedTags.filter((t) => t !== tag).join(', '));
    } else {
      setTagsText([...parsedTags, tag].join(', '));
    }
  };

  const handleSave = async () => {
    if (!content.trim()) return;
    setSaving(true);
    try {
      await onSubmit({
        id: initial.id,
        title: title.trim() || content.trim().slice(0, 16),
        content,
        category,
        tags: parsedTags,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <h3 className="text-xs font-semibold text-zinc-100">
            {modalTitle ?? (initial.id ? '编辑常用模板' : '保存为常用模板')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] text-zinc-400 mb-1">模板名称</label>
              <input
                type="text"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：排查报错根因"
                className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-400 mb-1">分类</label>
              <div className="grid grid-cols-2 rounded-xl border border-zinc-700 bg-zinc-900 p-0.5 h-[34px]">
                <button
                  type="button"
                  onClick={() => setCategory('text')}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium ${
                    category === 'text' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <MessageSquareText className="w-3 h-3" />
                  文本
                </button>
                <button
                  type="button"
                  onClick={() => setCategory('image')}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium ${
                    category === 'image' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ImageIcon className="w-3 h-3" />
                  生图
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">标签（逗号或空格分隔）</label>
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="例如：代码, 排查"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none"
            />
            <div className="mt-1.5 flex items-center gap-1 flex-wrap">
              {SUGGESTED_TAGS.map((tag) => {
                const active = parsedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleSuggestedTag(tag)}
                    className={`px-2 py-0.5 rounded text-[10px] border transition-colors ${
                      active
                        ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-zinc-400">模板正文</label>
              <span className="text-[10px] text-zinc-500">
                支持用 {'{{input}}'} 占位，填入时自动包裹当前输入素材
              </span>
            </div>
            <textarea
              rows={6}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="输入常用提示词或模板正文..."
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 leading-relaxed focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-zinc-800 bg-zinc-900/50">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || !content.trim()}
            onClick={handleSave}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
          >
            <Check className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存模板'}
          </button>
        </div>
      </div>
    </div>
  );
};
