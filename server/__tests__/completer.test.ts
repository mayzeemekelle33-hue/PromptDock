import { describe, expect, it } from 'vitest';
import {
  applyImageOutputOptions,
  buildCompletionMessages,
  cleanCompletedOutput,
  createThinkTagStreamFilter,
} from '../optimizer/completer';
import { buildGeminiEndpoint, buildOpenAiEndpoint } from '../optimizer/llmClient';
import { analyzeDraftContext, discoverInstalledPromptSkills } from '../optimizer/skillPlaybook';
import {
  composeBilingualImagePrompt,
  parseStreamingBilingualPrompt,
  splitBilingualImagePrompt,
} from '../../src/lib/bilingualSplit';

describe('context completer', () => {
  it('enforces zero persona bloat and concise/detailed rules in system prompt', () => {
    const conciseMsgs = buildCompletionMessages({
      rawInput: '登录接口偶发报 502，帮我排查下',
      depth: 'concise',
    });
    expect(conciseMsgs[0].content).toContain('严禁乱戴角色高帽');
    expect(conciseMsgs[0].content).toContain('严禁直接回答问题');
    expect(conciseMsgs[0].content).toContain('精简顺延');
    expect(conciseMsgs[1].content).toContain('登录接口偶发报 502');

    const detailedMsgs = buildCompletionMessages({
      rawInput: '登录接口偶发报 502，帮我排查下',
      depth: 'detailed',
    });
    expect(detailedMsgs[0].content).toContain('深度细化');
  });

  it('supports refine mode with existing completed prompt and instruction', () => {
    const msgs = buildCompletionMessages({
      rawInput: '解释 Raft',
      depth: 'concise',
      mode: 'refine',
      currentCompleted: '用通俗语言解释 Raft 算法的核心机制。',
      refineInstruction: '再补充一个生活类比',
    });
    expect(msgs[1].content).toContain('用通俗语言解释 Raft 算法的核心机制。');
    expect(msgs[1].content).toContain('再补充一个生活类比');
  });

  it('strips conversational prefixes and outer quotes from output', () => {
    expect(cleanCompletedOutput('好的，以下是补全后的提示词：\n“帮我排查下登录 502 的原因。”')).toBe(
      '帮我排查下登录 502 的原因。'
    );
    expect(cleanCompletedOutput('请帮我看下这段代码的问题：\n```ts\nconst a = 1;\n```')).toBe(
      '请帮我看下这段代码的问题：\n```ts\nconst a = 1;\n```'
    );
    expect(cleanCompletedOutput('<think>\n内部思考...\n</think>\n帮我检查一下接口超时的原因。')).toBe(
      '帮我检查一下接口超时的原因。'
    );
  });

  it('filters <think> blocks during streaming without leaking tags', () => {
    const out: string[] = [];
    const filter = createThinkTagStreamFilter((c) => out.push(c));
    for (const chunk of ['<thi', 'nk>\n思考过程', '</think>\n\n帮我', '优化这段SQL']) {
      filter.push(chunk);
    }
    filter.flush();
    expect(out.join('')).toBe('帮我优化这段SQL');

    const normalOut: string[] = [];
    const normalFilter = createThinkTagStreamFilter((c) => normalOut.push(c));
    for (const chunk of ['帮我排查', '登录接口', '502 错误']) {
      normalFilter.push(chunk);
    }
    normalFilter.flush();
    expect(normalOut.join('')).toBe('帮我排查登录接口502 错误');
  });

  it('strips outer markdown fences while preserving inner code blocks', () => {
    const wrapped = '```markdown\n帮我检查下面代码：\n```python\nprint(1)\n```\n```';
    expect(cleanCompletedOutput(wrapped)).toBe('帮我检查下面代码：\n```python\nprint(1)\n```');
  });

  it('discovers installed prompt skills and classifies Case A vs Case B contexts', () => {
    const skills = discoverInstalledPromptSkills();
    expect(skills.some((s) => s.name === 'prompt-optimizer')).toBe(true);
    expect(skills.some((s) => s.name === 'sentry-prompt-optimizer')).toBe(true);
    expect(skills.some((s) => s.name === 'text-to-image-prompt-optimizer')).toBe(true);
    expect(skills.some((s) => s.name === 'image-prompt')).toBe(true);

    const caseB = analyzeDraftContext('帮我审查 Python 代码里的隐藏 bug');
    expect(caseB.needsFollowupInput).toBe(true);
    expect(caseB.domain).toBe('code-debug');

    const caseA = analyzeDraftContext('帮我看下这段代码有什么问题：\n```py\nfor i in range(10): pass\n```');
    expect(caseA.hasEmbeddedPayload).toBe(true);
    expect(caseA.needsFollowupInput).toBe(false);

    const decision = analyzeDraftContext('纠结个人项目用 SQLite 还是 PostgreSQL');
    expect(decision.domain).toBe('decision-analysis');
  });

  it('builds valid OpenAI-compatible and native Gemini endpoints without duplicate paths', () => {
    expect(buildOpenAiEndpoint('https://generativelanguage.googleapis.com/v1beta/openai/')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    );
    expect(buildOpenAiEndpoint('https://generativelanguage.googleapis.com/v1beta')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    );
    expect(buildOpenAiEndpoint('https://api.deepseek.com/v1')).toBe(
      'https://api.deepseek.com/v1/chat/completions'
    );
    expect(buildOpenAiEndpoint('https://api.openai.com')).toBe(
      'https://api.openai.com/v1/chat/completions'
    );
    expect(
      buildGeminiEndpoint('https://generativelanguage.googleapis.com/v1beta/openai/', 'gemini-4-hydrogen')
    ).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse'
    );
  });

  it('builds bilingual high-detail image prompt instructions and splits output', () => {
    const msgs = buildCompletionMessages({
      rawInput: '雨夜江南古巷撑伞回头的少女',
      depth: 'detailed',
      taskKind: 'image',
    });
    expect(msgs[0].content).toContain('发饰');
    expect(msgs[0].content).toContain('服装');
    expect(msgs[0].content).toContain('景别');
    expect(msgs[0].content).toContain('【中文提示词】');
    expect(msgs[0].content).toContain('【English Prompt】');

    const parts = splitBilingualImagePrompt(
      '【中文提示词】\n中近景平视人像，少女戴玉簪穿月白真丝褙子。\n\n【English Prompt】\nMedium close-up portrait of a young woman wearing a jade hairpin and pale silk jacket.'
    );
    expect(parts).toEqual({
      zh: '中近景平视人像，少女戴玉簪穿月白真丝褙子。',
      en: 'Medium close-up portrait of a young woman wearing a jade hairpin and pale silk jacket.',
    });
  });

  it('injects imageOptions constraints, appends --ar flag cleanly, and parses streaming bilingual chunks', () => {
    const msgs = buildCompletionMessages({
      rawInput: '森林里的机械鹿',
      depth: 'concise',
      taskKind: 'image',
      imageOptions: {
        aspectRatio: '16:9',
        style: '电影胶片',
        shot: '广角大远景',
        lighting: '丁达尔体积光',
        appendArFlag: true,
      },
    });
    expect(msgs[1].content).toContain('<visual_constraints>');
    expect(msgs[1].content).toContain('16:9');
    expect(msgs[1].content).toContain('电影胶片');
    expect(msgs[1].content).toContain('广角大远景');
    expect(msgs[1].content).toContain('丁达尔体积光');
    expect(msgs[1].content).toContain('--ar 16:9');

    expect(
      applyImageOutputOptions(
        '【中文提示词】\n画面。\n\n【English Prompt】\nA mechanical deer in a forest.',
        'image',
        { aspectRatio: '16:9', appendArFlag: true }
      )
    ).toBe('【中文提示词】\n画面。\n\n【English Prompt】\nA mechanical deer in a forest. --ar 16:9');

    expect(
      applyImageOutputOptions(
        '【中文提示词】\n画面。\n\n【English Prompt】\nA mechanical deer. --ar 4:3',
        'image',
        { aspectRatio: '9:16', appendArFlag: true }
      )
    ).toBe('【中文提示词】\n画面。\n\n【English Prompt】\nA mechanical deer. --ar 9:16');

    const partial = parseStreamingBilingualPrompt('【中文提示词】\n幽静森林里的发光机械鹿 ');
    expect(partial.hasZhHeader).toBe(true);
    expect(partial.hasEnHeader).toBe(false);
    expect(partial.zh).toBe('幽静森林里的发光机械鹿 ');
    expect(partial.en).toBe('');

    const combined = composeBilingualImagePrompt('中文一行\n中文二行 ', 'English line ');
    const roundTrip = parseStreamingBilingualPrompt(combined);
    expect(roundTrip.zh).toBe('中文一行\n中文二行 ');
    expect(roundTrip.en).toBe('English line ');
  });
});
