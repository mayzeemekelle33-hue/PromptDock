import type { LlmProviderProfile } from '../../src/types/prompt';
import type { ChatMessage } from './completer';

export interface StreamOptions {
  profile: LlmProviderProfile;
  messages: ChatMessage[];
  temperatureOverride?: number;
  extraBody?: Record<string, unknown>;
  signal?: AbortSignal;
  onToken: (chunk: string) => void;
}

export function buildOpenAiEndpoint(baseUrl: string): string {
  const cleaned = baseUrl.trim().replace(/\/+$/, '');
  if (cleaned.endsWith('/chat/completions')) return cleaned;
  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname === 'generativelanguage.googleapis.com') {
      return `${parsed.origin}/v1beta/openai/chat/completions`;
    }
    if (
      parsed.pathname.endsWith('/openai') ||
      /\/v\d+(?:alpha|beta)?(?:\/|$)/i.test(parsed.pathname)
    ) {
      return `${cleaned}/chat/completions`;
    }
  } catch {
    if (cleaned.endsWith('/openai') || /\/v\d+(?:alpha|beta)?$/i.test(cleaned)) {
      return `${cleaned}/chat/completions`;
    }
  }
  return `${cleaned}/v1/chat/completions`;
}

export function buildGeminiEndpoint(baseUrl: string, model: string): string {
  let cleaned = (baseUrl || 'https://generativelanguage.googleapis.com/v1beta')
    .trim()
    .replace(/\/+$/, '');
  cleaned = cleaned.replace(/\/chat\/completions$/i, '').replace(/\/openai$/i, '');
  if (!/\/v\d+(?:alpha|beta)?$/i.test(cleaned)) {
    cleaned = `${cleaned}/v1beta`;
  }
  const cleanModel = model.trim().replace(/^models\//, '');
  return `${cleaned}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
}

async function parseSseStream(
  body: ReadableStream<Uint8Array>,
  onEventData: (data: string) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let lineEnd = buffer.indexOf('\n');
    while (lineEnd !== -1) {
      const line = buffer.slice(0, lineEnd).replace(/\r$/, '');
      buffer = buffer.slice(lineEnd + 1);
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (payload && payload !== '[DONE]') {
          onEventData(payload);
        }
      }
      lineEnd = buffer.indexOf('\n');
    }
  }

  const tail = buffer.trim();
  if (tail.startsWith('data:')) {
    const payload = tail.slice(5).trim();
    if (payload && payload !== '[DONE]') {
      onEventData(payload);
    }
  }
}

function formatHttpError(status: number, rawBody: string, profile: LlmProviderProfile): string {
  let detail = rawBody.slice(0, 260);
  try {
    const parsed = JSON.parse(rawBody) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message ?? parsed?.message ?? detail;
  } catch {
    // keep raw detail
  }
  if (status === 401 || status === 403) {
    return `模型鉴权失败 (${status})：请检查「${profile.name}」的 API Key 是否有效。详情: ${detail}`;
  }
  if (status === 404) {
    return `接口或模型不存在 (404)：请检查 Base URL (${profile.baseUrl}) 或模型名 (${profile.model})。详情: ${detail}`;
  }
  if (status === 429) {
    return `请求过于频繁或配额已达上限 (429)：请稍后再试或切换模型（如 gemini-2.5-flash）。详情: ${detail}`;
  }
  if (status === 503) {
    return `上游模型当前高负载繁忙 (503)：Google 服务器暂时拥堵，请稍后重试或改用 gemini-2.5-flash。详情: ${detail}`;
  }
  return `上游模型接口返回错误 (${status}): ${detail}`;
}

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
  signal?: AbortSignal
): Promise<Response> {
  const resp = await fetch(url, init);
  if ((resp.status === 503 || resp.status === 429) && !signal?.aborted) {
    await new Promise((r) => setTimeout(r, 1200));
    if (!signal?.aborted) {
      return fetch(url, init);
    }
  }
  return resp;
}

export function isProviderReady(profile?: LlmProviderProfile): boolean {
  if (!profile) return false;
  const isLocalOllama = /127\.0\.0\.1|localhost/i.test(profile.baseUrl);
  return Boolean(profile.apiKey?.trim()) || isLocalOllama;
}

export async function streamChatCompletion({
  profile,
  messages,
  temperatureOverride,
  extraBody,
  signal,
  onToken,
}: StreamOptions): Promise<string> {
  if (!isProviderReady(profile)) {
    throw new Error(`MISSING_API_KEY:尚未配置「${profile.name}」的 API Key，请点击右上角「API 设置」填写后再试。`);
  }

  const temperature = temperatureOverride ?? profile.temperature ?? 0.4;

  if (profile.kind === 'gemini') {
    const url = buildGeminiEndpoint(profile.baseUrl, profile.model);
    const systemMsg = messages.find((m) => m.role === 'system')?.content;
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    let resp: Response;
    try {
      resp = await fetchWithTransientRetry(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': profile.apiKey.trim(),
          },
          signal,
          body: JSON.stringify({
            ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
            contents,
            generationConfig: { temperature },
          }),
        },
        signal
      );
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`无法连接到「${profile.name}」接口，请检查网络或代理设置。详情: ${msg}`);
    }

    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => '');
      throw new Error(formatHttpError(resp.status, errText, profile));
    }

    let fullText = '';
    await parseSseStream(resp.body, (dataStr) => {
      try {
        const json = JSON.parse(dataStr) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        const parts = json?.candidates?.[0]?.content?.parts ?? [];
        for (const p of parts) {
          if (p.thought) continue;
          if (p.text) {
            fullText += p.text;
            onToken(p.text);
          }
        }
      } catch {
        // ignore partial chunk
      }
    });
    return fullText;
  }

  const url = buildOpenAiEndpoint(profile.baseUrl);
  let resp: Response;
  try {
    resp = await fetchWithTransientRetry(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(profile.apiKey?.trim() ? { Authorization: `Bearer ${profile.apiKey.trim()}` } : {}),
        },
        signal,
        body: JSON.stringify({
          model: profile.model.trim(),
          messages,
          temperature,
          stream: true,
          ...(extraBody ?? {}),
        }),
      },
      signal
    );
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`无法连接到「${profile.name}」接口，请检查网络或代理设置。详情: ${msg}`);
  }

  if (!resp.ok || !resp.body) {
    const errText = await resp.text().catch(() => '');
    throw new Error(formatHttpError(resp.status, errText, profile));
  }

  let fullText = '';
  await parseSseStream(resp.body, (dataStr) => {
    try {
      const json = JSON.parse(dataStr) as {
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
      };
      const delta = json?.choices?.[0]?.delta?.content ?? json?.choices?.[0]?.message?.content;
      if (delta) {
        fullText += delta;
        onToken(delta);
      }
    } catch {
      // ignore SSE keepalive
    }
  });
  return fullText;
}

export async function testProviderConnection(
  profile: LlmProviderProfile
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const reply = await streamChatCompletion({
      profile,
      messages: [{ role: 'user', content: '请只回复 OK' }],
      signal: controller.signal,
      onToken: () => {},
    });
    const latencyMs = Date.now() - start;
    return {
      ok: true,
      latencyMs,
      message: `连接成功 (${latencyMs}ms)，模型响应: "${reply.trim().slice(0, 40) || 'OK'}"`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const msg = rawMsg.replace(/^MISSING_API_KEY:/, '');
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message:
        (err as Error).name === 'AbortError' || msg.includes('aborted')
          ? '连接超时（30 秒内未响应）'
          : msg,
    };
  } finally {
    clearTimeout(timer);
  }
}
