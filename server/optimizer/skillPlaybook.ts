import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface InstalledPromptSkill {
  name: string;
  description: string;
  filePath: string;
}

export type PromptDomain =
  | 'code-debug'
  | 'frontend-ui'
  | 'decision-analysis'
  | 'writing-polish'
  | 'long-context'
  | 'general';

export interface DraftContextAnalysis {
  domain: PromptDomain;
  hasEmbeddedPayload: boolean;
  needsFollowupInput: boolean;
  isSimpleShortAsk: boolean;
}

function parseFrontmatter(raw: string): { name?: string; description?: string } {
  const match = raw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const yaml = match[1];
  const nameMatch = yaml.match(/^name:\s*["']?([^\r\n"']+)["']?\s*$/m);
  const descMatch = yaml.match(/^description:\s*["']?([^\r\n"']+)["']?\s*$/m);
  return {
    name: nameMatch?.[1]?.trim(),
    description: descMatch?.[1]?.trim(),
  };
}

export function discoverInstalledPromptSkills(projectRoot?: string): InstalledPromptSkill[] {
  const root = projectRoot ?? process.cwd();
  const candidates = [
    path.join(root, '.agents', 'skills'),
    path.join(root, 'skills'),
    path.join(os.homedir(), '.gemini', 'config', 'skills'),
    path.join(os.homedir(), '.agents', 'skills'),
  ];

  const found = new Map<string, InstalledPromptSkill>();
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!/(prompt|optimize|image)/i.test(entry.name)) continue;
      const skillFile = path.join(dir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      try {
        const raw = fs.readFileSync(skillFile, 'utf8');
        const meta = parseFrontmatter(raw);
        const name = meta.name || entry.name;
        if (!found.has(name)) {
          found.set(name, {
            name,
            description: meta.description || '',
            filePath: skillFile,
          });
        }
      } catch {
        // ignore unreadable skill
      }
    }
  }
  return Array.from(found.values());
}

/**
 * 借鉴 github/awesome-copilot/skills/prompt-optimizer 与 getsentry/skills/prompt-optimizer：
 * 自动判别输入属于 Case A（已附带材料）还是 Case B（仅描述了一类任务），并识别垂类语境
 */
export function analyzeDraftContext(rawInput: string): DraftContextAnalysis {
  const text = rawInput.trim();
  const lineCount = text.split(/\r?\n/).filter((l) => l.trim()).length;

  const hasCodeOrLog =
    /```|(?:\bError:|Exception|Traceback|at\s+\S+\(|SELECT\s+.+FROM|function\s+\w+|const\s+\w+\s*=|def\s+\w+|import\s+\w+)/i.test(
      text
    );
  const hasInlineQuotedMaterial =
    /[：:]\s*[\r\n]?.{18,}/.test(text) || /下面这段|以下内容|这段话|这段代码|报错如下|日志如下/.test(text) && text.length > 65;

  const hasEmbeddedPayload = hasCodeOrLog || hasInlineQuotedMaterial || lineCount >= 3 || text.length >= 160;

  const asksForTargetOperationWithoutContent =
    !hasEmbeddedPayload &&
    /(审查|检查|review|重构|润色|改写|翻译|总结|提炼|分析|生成|写一封|写个|整理|排查).*(代码|bug|邮件|文章|会议|纪要|周报|日志|文本|sql|内容|方案)/i.test(
      text
    ) &&
    text.length < 90;

  // 若用户在提具体报错现象如 "登录接口偶发报 502，帮我排查下"，其实已给出具体问题对象，不算缺原文
  const hasConcreteSymptom = /\b\d{3}\b|偶发|超时|卡顿|内存|怎么实现|如何选|区别|原理|握手|架构/.test(text);
  const needsFollowupInput = asksForTargetOperationWithoutContent && !hasConcreteSymptom;

  let domain: PromptDomain = 'general';
  if (/(对比|选哪个|还是|优缺点|权衡|选型|值不值得|划算|纠结|offer|决策|评估)/i.test(text)) {
    domain = 'decision-analysis';
  } else if (/(前端|页面|界面|\bui\b|\bux\b|组件|\bcss\b|tailwind|\breact\b|\bvue\b|样式|排版|交互|动画|按钮)/i.test(text)) {
    domain = 'frontend-ui';
  } else if (/(\bbug\b|报错|异常|崩溃|\b502\b|\b500\b|\b404\b|排查|审查|\breview\b|重构|\bsql\b|\bpython\b|\bts\b|\bjs\b|代码|接口|并发|性能|内存)/i.test(text)) {
    domain = 'code-debug';
  } else if (/(润色|改写|委婉|邮件|回复|周报|文案|通知|道歉|沟通|语气|公文)/i.test(text)) {
    domain = 'writing-polish';
  } else if (text.length > 350) {
    domain = 'long-context';
  }

  const isSimpleShortAsk = text.length <= 36 && lineCount === 1 && !needsFollowupInput && domain === 'general';

  return {
    domain,
    hasEmbeddedPayload,
    needsFollowupInput,
    isSimpleShortAsk,
  };
}

export function buildSkillGuidance(analysis: DraftContextAnalysis): string {
  const rules: string[] = [];

  // 1. Case A vs Case B（源自 awesome-copilot prompt-optimizer 零占位符硬规则）
  if (analysis.needsFollowupInput) {
    rules.push(
      `【零占位符铁律 (Case B)】用户尚未贴入具体代码或待处理文本。绝对禁止输出 \`[在此粘贴...]\`、\`{内容}\`、\`<your_input>\` 等任何填空占位符！请将提示词写成可直接发给 AI 的完整指令，并在末尾自然收尾（例如：“我接下来会把具体内容发给你，收到后请按以上要求直接开始分析”或“开始前先向我确认需要补充的 2 项关键信息”）。`
    );
  } else if (analysis.hasEmbeddedPayload) {
    rules.push(
      `【材料烘焙与事实锚定 (Case A)】用户已提供具体材料/代码/数据，必须 100% 原样保留在补全后的提示词中（长材料尽量置于指令前段以防遗忘），并明确要求回答严格基于所提供的材料内容，不脱离事实臆造。`
    );
  }

  // 2. 垂类高阶法则（融合两款 Skill 的 Domain-Specific Moves & Causal Framing）
  switch (analysis.domain) {
    case 'code-debug':
      rules.push(
        `【代码/排错语境增强】若是代码审查或排错，要求全面覆盖逻辑隐患、边界条件、异常/资源处理与并发风险（不要过早过滤掉低概率隐患），每条问题指明具体触发原因与最小修改建议；同时用正向祈使句说明交付结构。`
      );
      break;
    case 'frontend-ui':
      rules.push(
        `【前端与界面语境增强】避免“简洁美观”等空泛词，顺着需求自然明确页面信息层级、交互状态（加载/空态/悬停反馈）和视觉克制感，要求一步到位给出可运行实现。`
      );
      break;
    case 'decision-analysis':
      rules.push(
        `【决策对比语境增强】明确列出衡量维度的优先级与不同情景下的利弊权衡，并明确要求“直接给出倾向性建议以及该建议最大的潜在风险”，不要用“看你个人偏好”和稀泥。`
      );
      break;
    case 'writing-polish':
      rules.push(
        `【写作沟通语境增强】用正向描述明确目标语气、读者对象与信息重点（写清“要什么样”而非仅说“不要什么”），贴合真实人际沟通分寸，保持自然克制。`
      );
      break;
    case 'long-context':
      rules.push(
        `【长文本处理语境增强】将长材料完整置前、核心指令置后，并引导 AI 先提取关键事实依据再作归纳或判断，防止长上下文遗漏。`
      );
      break;
    default:
      if (analysis.isSimpleShortAsk) {
        rules.push(
          `【简单意图克制原则】这是一个轻量直白的问题，保持一两句话的自然顺延即可，切忌小题大做强行拆分长列表。`
        );
      } else {
        rules.push(
          `【正向因果清晰原则】使用明确祈使动词直接说明目标与交付形式；给关键限制附上简短原因会比生硬禁止更有效。`
        );
      }
      break;
  }

  return rules.join('\n');
}
