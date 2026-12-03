import React, { useMemo } from 'react';
import { Copy, Send } from 'lucide-react';
import {
  composeBilingualImagePrompt,
  parseStreamingBilingualPrompt,
} from '../lib/bilingualSplit';

interface BilingualResultViewProps {
  completedText: string;
  isStreaming: boolean;
  isDesktop: boolean;
  hasConfiguredKey: boolean;
  onChangeText: (nextCombined: string) => void;
  onCopySegment: (text: string, label: string) => void;
  onPasteSegment: (text: string, label: string) => void;
}

export const BilingualResultView: React.FC<BilingualResultViewProps> = ({
  completedText,
  isStreaming,
  isDesktop,
  hasConfiguredKey,
  onChangeText,
  onCopySegment,
  onPasteSegment,
}) => {
  const parsed = useMemo(() => parseStreamingBilingualPrompt(completedText), [completedText]);
  const enWordCount = useMemo(() => {
    const trimmed = parsed.en.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [parsed.en]);

  const handleSegmentKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    text: string,
    label: string
  ) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      if (text.trim() && !isStreaming) {
        e.preventDefault();
        e.stopPropagation();
        if (isDesktop) {
          onPasteSegment(text.trim(), label);
        } else {
          onCopySegment(text.trim(), label);
        }
      }
    }
  };

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 gap-3 p-3 overflow-hidden">
      {/* 左卡：中文提示词 */}
      <div className="flex flex-col min-h-0 rounded-xl border border-violet-500/25 bg-zinc-950/75 overflow-hidden focus-within:border-violet-500/60 transition-colors">
        <div className="px-3 py-2 border-b border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-violet-400 shrink-0" />
            <span className="text-xs font-semibold text-violet-200 truncate">中文画面提示词</span>
            <span className="text-[10px] text-zinc-500 shrink-0">
              {parsed.zh.trim().length} 字
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={!parsed.zh.trim() || isStreaming}
              onClick={() => onCopySegment(parsed.zh.trim(), '中文')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-violet-500/35 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 disabled:opacity-35"
              title="仅复制中文描述（适合即梦 / Qwen-Image）"
            >
              <Copy className="w-3 h-3" />
              复制中文
            </button>
            {isDesktop && (
              <button
                type="button"
                disabled={!parsed.zh.trim() || isStreaming}
                onClick={() => onPasteSegment(parsed.zh.trim(), '中文')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-35"
                title="复制中文描述并粘贴回原窗口 (Ctrl+Enter)"
              >
                <Send className="w-3 h-3" />
                粘贴
              </button>
            )}
          </div>
        </div>

        <textarea
          value={parsed.zh}
          onChange={(e) => onChangeText(composeBilingualImagePrompt(e.target.value, parsed.en))}
          onKeyDown={(e) => handleSegmentKeyDown(e, parsed.zh, '中文')}
          placeholder={
            hasConfiguredKey
              ? '中文画面提示词会流式出现在这里（支持直接改字，Enter 正常换行）...'
              : '请先在右上角切换「本地模型」或配置云端 API Key...'
          }
          className="flex-1 min-h-0 w-full bg-transparent px-3.5 py-2.5 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-none leading-relaxed"
        />
      </div>

      {/* 右卡：English Prompt */}
      <div className="flex flex-col min-h-0 rounded-xl border border-indigo-500/25 bg-zinc-950/75 overflow-hidden focus-within:border-indigo-500/60 transition-colors">
        <div className="px-3 py-2 border-b border-zinc-800/80 bg-zinc-900/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-indigo-400 shrink-0" />
            <span className="text-xs font-semibold text-indigo-200 truncate">English Prompt</span>
            <span className="text-[10px] text-zinc-500 shrink-0">{enWordCount} words</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={!parsed.en.trim() || isStreaming}
              onClick={() => onCopySegment(parsed.en.trim(), 'English')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border border-indigo-500/35 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 disabled:opacity-35"
              title="仅复制英文描述（适合 Flux / Gemini / Midjourney）"
            >
              <Copy className="w-3 h-3" />
              复制英文
            </button>
            {isDesktop && (
              <button
                type="button"
                disabled={!parsed.en.trim() || isStreaming}
                onClick={() => onPasteSegment(parsed.en.trim(), 'English')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-35"
                title="复制英文描述并粘贴回原窗口 (Ctrl+Enter)"
              >
                <Send className="w-3 h-3" />
                粘贴
              </button>
            )}
          </div>
        </div>

        <textarea
          value={parsed.en}
          onChange={(e) => onChangeText(composeBilingualImagePrompt(parsed.zh, e.target.value))}
          onKeyDown={(e) => handleSegmentKeyDown(e, parsed.en, 'English')}
          placeholder={
            isStreaming && !parsed.hasEnHeader
              ? '正在流式生成中文画面，随后自动接力输出 English Prompt...'
              : '地道英文生图提示词会在这里同步展开，可随时手动微调单词或尾部参数...'
          }
          className="flex-1 min-h-0 w-full bg-transparent px-3.5 py-2.5 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-none leading-relaxed font-sans"
        />
      </div>
    </div>
  );
};
