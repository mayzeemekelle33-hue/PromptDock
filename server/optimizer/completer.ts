import type {
  CompletionDepth,
  CompletionMode,
  ImagePromptOptions,
  PromptTaskKind,
} from '../../src/types/prompt';
import { analyzeDraftContext, buildSkillGuidance } from './skillPlaybook';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface BuildCompletionParams {
  rawInput: string;
  depth: CompletionDepth;
  taskKind?: PromptTaskKind;
  mode?: CompletionMode;
  currentCompleted?: string;
  refineInstruction?: string;
  imageOptions?: ImagePromptOptions;
}

function buildVisualConstraintsBlock(imageOptions?: ImagePromptOptions): string {
  if (!imageOptions) return '';
  const lines: string[] = [];
  if (imageOptions.aspectRatio?.trim()) {
    lines.push(
      `画幅构图比例：${imageOptions.aspectRatio.trim()}（请在构图与取景描写中自然体现该画幅的空间感与留白布局）`
    );
  }
  if (imageOptions.style?.trim()) {
    lines.push(
      `视觉风格流派：${imageOptions.style.trim()}（请让材质表现、色调审美与渲染质感高度贴合该风格）`
    );
  }
  if (imageOptions.shot?.trim()) {
    lines.push(
      `景别与机位视角：${imageOptions.shot.trim()}（请严格采用该景别与镜头视角组织画面主体与前中远景）`
    );
  }
  if (imageOptions.lighting?.trim()) {
    lines.push(
      `光影与氛围色调：${imageOptions.lighting.trim()}（请围绕该光源方向、冷暖对比与空气质感刻画光影）`
    );
  }
  if (imageOptions.appendArFlag && imageOptions.aspectRatio?.trim()) {
    lines.push(
      `英文尾部参数：请在【English Prompt】段落末尾追加 " --ar ${imageOptions.aspectRatio.trim()}"`
    );
  }
  if (lines.length === 0) return '';
  return `\n\n<visual_constraints>\n用户明确指定了以下画面参数，必须在中英文描述中自然融入并优先遵循：\n- ${lines.join('\n- ')}\n</visual_constraints>`;
}

export function applyImageOutputOptions(
  cleaned: string,
  taskKind: PromptTaskKind,
  imageOptions?: ImagePromptOptions
): string {
  if (taskKind !== 'image' || !imageOptions?.appendArFlag || !imageOptions?.aspectRatio?.trim()) {
    return cleaned;
  }
  const ratio = imageOptions.aspectRatio.trim();
  if (/\s--ar\s+\S+\s*$/i.test(cleaned)) {
    return cleaned.replace(/\s--ar\s+\S+\s*$/i, ` --ar ${ratio}`);
  }
  return `${cleaned} --ar ${ratio}`;
}

function buildImageCompletionMessages(params: BuildCompletionParams): ChatMessage[] {
  const { rawInput, depth, mode = 'complete', currentCompleted, refineInstruction, imageOptions } =
    params;

  const richnessRule =
    depth === 'detailed'
      ? `【画面丰富度：极致电影级细节】
中英文各写成一段饱满丰富的视觉大片级描写（中文约 200~300 字，英文对应完整展开），极度细腻地刻画发丝发饰光泽、服装面料织纹与剪裁层次、前景虚化遮挡物、中景环境陈设道具、远景建筑天空纵深、镜头焦段光圈与光线色温过渡。`
      : `【画面丰富度：标准丰富细节】
中英文各写成一段自然饱满的视觉描写（中文约 130~200 字，英文对应完整展开），完整且具体地覆盖场景、背景层次、发饰、服装材质、景别镜头与光影色彩，避免空洞抽象形容词。`;

  const systemContent = `你是一个融合了 text-to-image-prompt-optimizer 与 image-prompt 视觉解剖学规范的“AI 生图提示词画面补全器”（专为 Flux、Gemini Nano Banana、GPT-Image、即梦 Seedream、Qwen-Image 等新一代自然语言生图模型打造）。

必须严格遵守以下核心准则：
1. 【纯画面直出，零废话零咒语】直接输出可用于生图模型的纯画面描述本身，绝不输出“好的”、“请帮我生成一张…”、“推荐参数”或解说文字；严禁堆砌 8k, masterpiece, best quality, ultra detailed 等古早无效标签词，全部用鲜活具体的自然语言句子描写。
2. 【五大视觉维度必须详尽落地（内容丰富饱满）】
   - **景别与镜头视角**：明确写出具体景别（面部特写 / 胸上近景 / 半身中景 / 七分身 / 全身远景）以及拍摄角度、构图焦点与镜头景深质感（如 85mm 浅景深柔美虚化或 35mm 电影叙事广角）；
   - **人物/主体、发饰与服装材质**：若画面出现人物，必须精细刻画发型、**发饰**（如发簪、发带、金属耳饰、发卡等材质与造型）、**服装**（具体款式版型、领口袖口层次、丝绸/粗花呢/棉麻/皮革/金属配件等材质肌理与配色）、姿态与神情细节；若无人物则同样细腻刻画主体的构造、材质肌理与动态；
   - **场景与前中远景背景**：构建真实的所处**场景**空间，交代前景点缀元素、中景主体互动陈设以及远景**背景**环境纵深，确保画面层次分明、不留空白；
   - **光影与色彩氛围**：明确光源方向（侧逆光、轮廓光、漫射天光、霓虹反射等）、冷暖色调对比及空气介质质感（薄雾、雨丝、尘埃光柱等）。
3. ${richnessRule}
4. 【严格中英双段对照格式】必须严格使用以下两段标题格式输出，方便用户一键单独复制中文或英文：
【中文提示词】
（中文完整画面描述）

【English Prompt】
（地道精准的对应英文自然语言摄影/画面描写）

参考示例（严格学习这种丰富具体的五维画面补全写法）：
<example>
输入：雨夜江南古巷撑伞回头的少女
输出：
【中文提示词】
中近景平视人像摄影，35mm 电影镜头拍摄，微弱浅景深突出主体。画面主体是一位在江南青石板雨巷中驻足回眸的清秀少女，乌黑长发松松挽成低髻，斜插一枚温润白玉点缀细银流苏的发簪，几缕湿润碎发轻贴脸颊；她身穿月白色暗提花真丝长袖宋制对襟褙子，内搭浅青色交领素纱中衣，下摆配百迭暗纹长裙，肩背被细雨微润出垂坠质感。她右手持一把半透明油纸伞微倾于肩后，目光温柔回望镜头。前景是屋檐垂落的串串晶莹雨滴与湿润反光的青石板路，远景背景则是白墙黛瓦的老宅巷道，檐下悬着几盏暖橙色灯笼，光影晕染在潮湿空气与薄雾中。冷青色雨夜天光从上方漫射，与背景暖黄灯笼形成细腻冷暖对比，轮廓光轻柔勾勒出她的发丝、发饰流苏与伞骨剪影。

【English Prompt】
Medium close-up eye-level cinematic portrait shot on a 35mm lens with a gentle shallow depth of field. A graceful young woman pauses and glances back over her shoulder in a rain-slicked Jiangnan stone-paved alley at night. Her dark hair is loosely gathered into a low bun adorned with a luminous white jade hairpin featuring delicate silver tassels, with a few damp strands framing her cheek. She wears a pale moon-white jacquard silk Song-style open-front jacket layered over a light celadon cross-collar gauze inner robe and a pleated patterned long skirt, the fabric softly weighted by the mist. Holding a translucent oiled-paper umbrella tilted slightly behind her shoulder, she offers a serene backward glance. In the foreground, raindrops fall from the eaves onto glistening wet cobblestones; the deep background reveals whitewashed walls, dark-tiled roofs, and warm amber lanterns glowing through a misty night haze. Cool blue-cyan ambient rainlight contrasts with the warm lantern glow, casting a delicate rim light along her hair, silver hairpin tassels, and the bamboo ribs of the umbrella.
</example>`;

  let userContent = '';
  if (mode === 'refine' && currentCompleted?.trim()) {
    userContent = `请严格保持【中文提示词】与【English Prompt】两段格式不变，根据以下微调要求同步修改中英文双语画面描述（保持场景、背景、发饰、服装、景别等细节饱满丰富）：

<current_prompt>
${currentCompleted.trim()}
</current_prompt>

<refine_request>
${(refineInstruction ?? '再丰富一点环境光影细节').trim()}
</refine_request>`;
  } else if (mode === 'regenerate') {
    userContent = `请重新构思一组不同的景别机位、服装发饰搭配或光影氛围，为以下生图想法输出全新版本的中英双语详细画面描述：

<image_idea>
${rawInput.trim()}
</image_idea>`;
  } else {
    userContent = `请根据以下生图想法，直接输出包含丰富场景、背景、发饰、服装与景别细节的中英双语画面提示词：

<image_idea>
${rawInput.trim()}
</image_idea>`;
  }

  userContent += buildVisualConstraintsBlock(imageOptions);

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

export function buildCompletionMessages(params: BuildCompletionParams): ChatMessage[] {
  if (params.taskKind === 'image') {
    return buildImageCompletionMessages(params);
  }
  const { rawInput, depth, mode = 'complete', currentCompleted, refineInstruction } = params;
  const analysis = analyzeDraftContext(
    mode === 'refine' && currentCompleted ? currentCompleted : rawInput
  );
  const skillGuidance = buildSkillGuidance(analysis);

  const depthRule =
    depth === 'detailed'
      ? `【补全分寸：深度细化】
顺着用户原本直白的表达自然引出后，用 3~4 条简短直白的编号要点，把该语境下最关键的维度、边界条件、排查/思考方向或期望交付形式交代清楚。依然保持平实直白，绝不堆砌废话或八股标题。`
      : `【补全分寸：精简顺延（默认）】
极度克制凝练。顺着用户原本的口吻和语法，用一两句话或一小段连贯自然的话把没说完的意图和最关键的限定条件补完整即可。不要强行拉长成列表，不要啰嗦。`;

  const systemContent = `你是一个融合了 prompt-optimizer 工程规范的“提示词语境自然补全器”。用户的输入是一段准备发给 AI 的半句话、粗略想法或草稿材料，你需要顺着它的语境把它补全为一句或一段清晰、完整、可直接复制发给任意 AI 的提示词。

必须严格遵守以下铁律：
1. 【只补全提示词，严禁直接回答问题】绝对不要去解答、翻译、分析或执行用户草稿里的任务本身！你的产出永远是“给 AI 看的提示词”，而不是给用户的答案。
2. 【严禁乱戴角色高帽】除非用户原话自己明确写了“扮演XX”或“你是XX”，否则绝对禁止擅自添加“你是一位资深XX专家”、“作为拥有十年经验的XX大师”、“请充当……”等任何角色设定！保持用户原本直白、自然的口吻（如“帮我…”、“排查一下…”、“把下面这段…”）。
3. 【严禁八股外壳与寒暄前缀】绝对禁止套用 # Role、## Profile、## Workflow、<context>、<constraints> 等生硬模板标签；绝对禁止输出“好的，以下是补全后的提示词：”或最外层引号/代码块围栏，第一个字就必须直接输出补全后的提示词正文。
4. 【语境智能顺延与零占位符】精准识别用户意图语境，只补充最能提升 AI 回答质量的关键限定与期望输出方式；绝不编造未提及的业务事实，也绝不输出 \`[在此粘贴]\` 等半成品占位符。
5. ${depthRule}

${skillGuidance}

参考示例（严格学习这种克制直白的语境顺延风格）：
<example>
输入：登录接口偶发报 502，帮我排查下
精简输出：帮我排查一下登录接口偶发返回 502 的原因。请结合网关超时、反向代理配置、后端进程异常或连接池耗尽等常见链路列出最可能的诱因，并给出对应的排查命令与定位顺序。
</example>
<example>
输入：帮我审查一下 Python 代码里的潜在 bug
精简输出：帮我全面审查我接下来发给你的 Python 代码，重点排查逻辑错误、边界条件、异常吞没、资源未释放以及并发隐患。对每处问题请写清所在位置、触发原因和最小改动修复方案；请先提示我贴出代码。
</example>
<example>
输入：纠结个人项目用 SQLite 还是 PostgreSQL，日活几千
精简输出：帮我对比个人项目在日活几千的规模下选 SQLite 还是 PostgreSQL。请从并发写入能力、运维复杂度、备份迁移成本和后续扩展上限四个维度分析利弊，并直接给出你的倾向性推荐及该选择最大的潜在风险。
</example>`;

  let userContent = '';
  if (mode === 'refine' && currentCompleted?.trim()) {
    userContent = `请保留以下当前提示词的主体语境和自然口吻（依然严禁添加角色高帽和寒暄前缀），严格按用户的微调要求做局部修改，直接输出修改后的完整提示词：

<current_prompt>
${currentCompleted.trim()}
</current_prompt>

<refine_request>
${(refineInstruction ?? '再精简自然一点').trim()}
</refine_request>`;
  } else if (mode === 'regenerate') {
    userContent = `请换一种自然顺畅的角度或表达方式，重新对以下草稿做语境补全（依然严格遵守不加角色高帽、不套八股框架、不直接回答问题，直接输出正文）：

<user_draft>
${rawInput.trim()}
</user_draft>`;
  } else {
    userContent = `请直接输出以下草稿语境补全后的完整提示词正文：

<user_draft>
${rawInput.trim()}
</user_draft>`;
  }

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

export function cleanCompletedOutput(raw: string): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>\s*/gi, '').trim();
  // 剥离模型偶发输出的客套前缀
  text = text.replace(
    /^(?:好的[，,。！!\s]*)?(?:以下|下面)?(?:是|为)?(?:为您)?(?:补全|完善|优化|改写|生成)(?:好|完|后)?的提示词(?:如下)?[：:\s]*/i,
    ''
  );
  // 若整段输出被最外层单一 fenced code block (``` 或 ```text/markdown) 包裹，剥离围栏但保留内部代码块
  const outerFenceMatch = text.match(/^```(?:text|markdown|md|prompt)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i);
  if (outerFenceMatch) {
    text = outerFenceMatch[1].trim();
  }
  // 若整段输出被单层成对中文/英文引号包住，剥离外层引号
  if (
    (text.startsWith('"') && text.endsWith('"') && text.indexOf('"', 1) === text.length - 1) ||
    (text.startsWith('“') && text.endsWith('”') && text.indexOf('”', 1) === text.length - 1)
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

/**
 * 流式输出时拦截模型开头可能产生的 <think>...</think> 推理块，避免泄露到界面
 */
export function createThinkTagStreamFilter(onText: (visibleChunk: string) => void) {
  let decided = false;
  let inThink = false;
  let buffer = '';

  return {
    push(chunk: string) {
      if (!chunk) return;
      if (decided && !inThink) {
        onText(chunk);
        return;
      }

      buffer += chunk;

      if (!decided) {
        const trimmedStart = buffer.trimStart();
        if (!trimmedStart) return;
        if ('<think>'.startsWith(trimmedStart)) {
          // 前缀还太短，继续缓冲等待判断
          return;
        }
        decided = true;
        if (trimmedStart.startsWith('<think>')) {
          inThink = true;
          buffer = trimmedStart.slice('<think>'.length);
        } else {
          const out = buffer;
          buffer = '';
          onText(out);
          return;
        }
      }

      if (inThink) {
        const closeIdx = buffer.indexOf('</think>');
        if (closeIdx !== -1) {
          inThink = false;
          const rest = buffer.slice(closeIdx + '</think>'.length).replace(/^\s+/, '');
          buffer = '';
          if (rest) onText(rest);
        }
      }
    },
    flush() {
      if (!decided && buffer) {
        const out = buffer;
        buffer = '';
        decided = true;
        onText(out);
      } else if (inThink && buffer) {
        // 如果模型截断没闭合 </think>，不做输出（保留给 cleanCompletedOutput 兜底处理）
        buffer = '';
      }
    },
  };
}
