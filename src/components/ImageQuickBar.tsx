import React from 'react';
import { RotateCcw } from 'lucide-react';
import type { ImagePromptOptions } from '../types/prompt';

interface ImageQuickBarProps {
  value: ImagePromptOptions;
  onChange: (next: ImagePromptOptions) => void;
  disabled?: boolean;
}

const ASPECT_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9', '21:9'];
const STYLES = [
  '写实摄影',
  '电影胶片',
  '二次元动漫',
  '国风东方美学',
  '3D渲染',
  '商业产品海报',
  '水彩厚涂',
];
const SHOTS = ['面部特写', '半身中近景', '全身镜头', '广角大远景', '俯拍视角', '低角度仰拍'];
const LIGHTINGS = [
  '柔和自然光',
  '黄金时刻逆光',
  '电影冷暖对比',
  '赛博霓虹夜景',
  '柔棚拍商业光',
  '丁达尔体积光',
];

export const ImageQuickBar: React.FC<ImageQuickBarProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const hasAny = Boolean(
    value.aspectRatio || value.style || value.shot || value.lighting || value.appendArFlag
  );

  const toggleField = (key: 'aspectRatio' | 'style' | 'shot' | 'lighting', option: string) => {
    if (disabled) return;
    const current = value[key];
    onChange({
      ...value,
      [key]: current === option ? undefined : option,
    });
  };

  const renderGroup = (
    label: string,
    key: 'aspectRatio' | 'style' | 'shot' | 'lighting',
    options: string[],
    extra?: React.ReactNode
  ) => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[10px] font-medium text-zinc-400 w-7 shrink-0">{label}</span>
      {options.map((opt) => {
        const active = value[key] === opt;
        return (
          <button
            key={opt}
            type="button"
            disabled={disabled}
            onClick={() => toggleField(key, opt)}
            className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors disabled:opacity-45 ${
              active
                ? 'border-violet-500/70 bg-violet-500/20 text-violet-200 font-medium'
                : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
            }`}
          >
            {opt}
          </button>
        );
      })}
      {extra}
    </div>
  );

  return (
    <div className="px-4 py-2 border-t border-zinc-800/60 bg-zinc-950/50 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-violet-300/90">
          生图快捷参数（可选，点选后自动融入中英文画面描述）
        </span>
        {hasAny && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange({})}
            className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            重置参数
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-1.5">
        {renderGroup(
          '比例',
          'aspectRatio',
          ASPECT_RATIOS,
          <button
            type="button"
            disabled={disabled || !value.aspectRatio}
            onClick={() => onChange({ ...value, appendArFlag: !value.appendArFlag })}
            className={`px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors disabled:opacity-40 ${
              value.appendArFlag && value.aspectRatio
                ? 'border-indigo-500/70 bg-indigo-500/20 text-indigo-200'
                : 'border-zinc-800 bg-zinc-900/60 text-zinc-500 hover:text-zinc-300'
            }`}
            title="选定比例后，自动在英文提示词末尾追加 --ar 比例"
          >
            --ar 尾缀
          </button>
        )}
        {renderGroup('景别', 'shot', SHOTS)}
        {renderGroup('风格', 'style', STYLES)}
        {renderGroup('光影', 'lighting', LIGHTINGS)}
      </div>
    </div>
  );
};
