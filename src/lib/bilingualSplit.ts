export interface BilingualPromptParts {
  zh: string;
  en: string;
}

export interface StreamingBilingualState {
  zh: string;
  en: string;
  hasZhHeader: boolean;
  hasEnHeader: boolean;
  isStructured: boolean;
}

const ZH_HEADER_REGEX =
  /(?:【\s*(?:中文提示词|中文版|中文画面)\s*】|^\s*\*\*(?:中文提示词|中文版)\*\*[：:]?|^\s*#{1,3}\s*(?:中文提示词|中文版)\s*$)/im;
const EN_HEADER_REGEX =
  /(?:【\s*(?:English(?:\s+Prompt)?|英文提示词|英文版)\s*】|^\s*\*\*(?:English(?:\s+Prompt)?|英文提示词)\*\*[：:]?|^\s*#{1,3}\s*(?:English(?:\s+Prompt)?|英文提示词)\s*$)/im;

function stripSingleHeaderLead(chunk: string): string {
  return chunk.replace(/^[：:]?[ \t]*\r?\n?/, '');
}

export function composeBilingualImagePrompt(zh: string, en: string): string {
  return `【中文提示词】\n${zh}\n\n【English Prompt】\n${en}`;
}

/**
 * 流式与实时编辑友好的双语解析器（不破坏末尾空格与换行，支持中文先出、英文后到）
 */
export function parseStreamingBilingualPrompt(text: string): StreamingBilingualState {
  if (!text) {
    return { zh: '', en: '', hasZhHeader: false, hasEnHeader: false, isStructured: false };
  }

  const zhMatch = ZH_HEADER_REGEX.exec(text);
  const enMatch = EN_HEADER_REGEX.exec(text);

  if (!zhMatch && !enMatch) {
    return { zh: text, en: '', hasZhHeader: false, hasEnHeader: false, isStructured: false };
  }

  if (zhMatch && enMatch) {
    if (zhMatch.index < enMatch.index) {
      const zh = stripSingleHeaderLead(
        text.slice(zhMatch.index + zhMatch[0].length, enMatch.index)
      ).replace(/\r?\n\r?\n$/, '');
      const en = stripSingleHeaderLead(text.slice(enMatch.index + enMatch[0].length));
      return { zh, en, hasZhHeader: true, hasEnHeader: true, isStructured: true };
    }

    const en = stripSingleHeaderLead(
      text.slice(enMatch.index + enMatch[0].length, zhMatch.index)
    ).replace(/\r?\n\r?\n$/, '');
    const zh = stripSingleHeaderLead(text.slice(zhMatch.index + zhMatch[0].length));
    return { zh, en, hasZhHeader: true, hasEnHeader: true, isStructured: true };
  }

  if (zhMatch) {
    const zh = stripSingleHeaderLead(text.slice(zhMatch.index + zhMatch[0].length));
    return { zh, en: '', hasZhHeader: true, hasEnHeader: false, isStructured: true };
  }

  const en = stripSingleHeaderLead(text.slice((enMatch?.index ?? 0) + (enMatch?.[0].length ?? 0)));
  return { zh: '', en, hasZhHeader: false, hasEnHeader: true, isStructured: true };
}

/**
 * 解析生图模式下输出的【中文提示词】与【English Prompt】双段内容
 */
export function splitBilingualImagePrompt(text: string): BilingualPromptParts | null {
  const normalized = text.trim();
  if (!normalized) return null;

  const zhMatch = ZH_HEADER_REGEX.exec(normalized);
  const enMatch = EN_HEADER_REGEX.exec(normalized);

  if (!zhMatch || !enMatch) return null;

  if (zhMatch.index < enMatch.index) {
    const zh = normalized
      .slice(zhMatch.index + zhMatch[0].length, enMatch.index)
      .replace(/^[\r\n:：\s]+/, '')
      .trim();
    const en = normalized
      .slice(enMatch.index + enMatch[0].length)
      .replace(/^[\r\n:：\s]+/, '')
      .trim();
    return zh && en ? { zh, en } : null;
  }

  const en = normalized
    .slice(enMatch.index + enMatch[0].length, zhMatch.index)
    .replace(/^[\r\n:：\s]+/, '')
    .trim();
  const zh = normalized
    .slice(zhMatch.index + zhMatch[0].length)
    .replace(/^[\r\n:：\s]+/, '')
    .trim();
  return zh && en ? { zh, en } : null;
}
