import type { SavedPromptItem } from '../src/types/prompt';

const NOW = '2026-12-01T00:00:00.000Z';

export const SEED_PROMPTS: SavedPromptItem[] = [
  {
    id: 'saved-debug',
    title: '排查报错根因',
    category: 'text',
    tags: ['代码', '排查'],
    content:
      '帮我分析下面这段报错的直接原因和根本成因，按可能性从高到低给出具体的排查步骤与修复方案，不要泛泛而谈：\n\n',
    pinned: true,
    usageCount: 5,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'saved-polish',
    title: '自然口吻润色',
    category: 'text',
    tags: ['写作', '润色'],
    content:
      '把下面这段话改写得更自然流畅、逻辑清晰，保留原本的核心意思和语气，删掉生硬空洞的套话，直接给出修改后的正文：\n\n',
    pinned: true,
    usageCount: 4,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'saved-translate',
    title: '地道中英互译',
    category: 'text',
    tags: ['翻译'],
    content:
      '将下面的内容翻译成地道自然的目标语言（中文译英文，外文译简体中文），保持专业术语准确，贴合母语者的真实表达习惯，直接输出译文：\n\n',
    pinned: false,
    usageCount: 3,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    id: 'saved-summary',
    title: '提炼核心要点',
    category: 'text',
    tags: ['总结'],
    content:
      '帮我提炼下面这段内容的核心结论、关键数据和需要跟进的待办事项，用简明扼要的分点列出，不要遗漏重要细节：\n\n',
    pinned: false,
    usageCount: 2,
    createdAt: NOW,
    updatedAt: NOW,
  },
];
