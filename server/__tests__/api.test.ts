import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';

describe('PromptDock Simplified Local API', () => {
  let tempDir = '';
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'promptdock-v2-test-'));
    const app = createApp({ dataDir: tempDir });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('seeds 4 clean prompts without persona bloat or template variables', async () => {
    const res = await fetch(`${baseUrl}/api/prompts`);
    expect(res.status).toBe(200);
    const { prompts } = (await res.json()) as {
      prompts: Array<{ id: string; title: string; content: string }>;
    };
    expect(prompts).toHaveLength(4);
    for (const p of prompts) {
      expect(p.content).not.toContain('{{');
      expect(p.content).not.toContain('资深');
    }
  });

  it('supports saved prompt CRUD, pinning, and raw text fetch', async () => {
    const createRes = await fetch(`${baseUrl}/api/prompts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '周报整理',
        content: '帮我把下面零散的工作记录整理成条理清晰的周报：\n\n',
        pinned: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const { prompt: created } = (await createRes.json()) as { prompt: { id: string } };

    const rawRes = await fetch(`${baseUrl}/api/prompts/${created.id}/raw`);
    expect(rawRes.status).toBe(200);
    expect(await rawRes.text()).toContain('整理成条理清晰的周报');

    const delRes = await fetch(`${baseUrl}/api/prompts/${created.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
  });

  it('returns explicit MISSING_API_KEY event when provider has no key', async () => {
    const sseRes = await fetch(`${baseUrl}/api/complete/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawInput: '登录接口偶发 502',
        depth: 'concise',
      }),
    });
    expect(sseRes.status).toBe(200);
    const body = await sseRes.text();
    expect(body).toContain('event: error');
    expect(body).toContain('MISSING_API_KEY');
  });

  it('streams delayed upstream SSE chunks without premature req close abort', async () => {
    // 模拟延迟分片输出的 OpenAI 兼容上游服务
    const mockUpstream = http.createServer((_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      setTimeout(() => {
        res.write('data: {"choices":[{"delta":{"content":"帮我排查"}}]}\n\n');
      }, 40);
      setTimeout(() => {
        res.write('data: {"choices":[{"delta":{"content":"登录 502 问题。"}}]}\n\n');
        res.write('data: [DONE]\n\n');
        res.end();
      }, 80);
    });

    await new Promise<void>((resolve) => mockUpstream.listen(0, '127.0.0.1', resolve));
    const upAddr = mockUpstream.address();
    const upPort = typeof upAddr === 'object' && upAddr ? upAddr.port : 0;

    try {
      const settingsRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providers: [
            {
              id: 'mock-up',
              name: 'Mock Upstream',
              kind: 'openai-compatible',
              baseUrl: `http://127.0.0.1:${upPort}/v1`,
              apiKey: 'test-key',
              model: 'mock-model',
            },
          ],
          activeProviderId: 'mock-up',
        }),
      });
      expect(settingsRes.status).toBe(200);

      const sseRes = await fetch(`${baseUrl}/api/complete/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawInput: '登录 502',
          depth: 'concise',
          providerId: 'mock-up',
        }),
      });
      expect(sseRes.status).toBe(200);
      const sseBody = await sseRes.text();
      expect(sseBody).toContain('event: chunk');
      expect(sseBody).toContain('帮我排查');
      expect(sseBody).toContain('event: done');
      expect(sseBody).toContain('帮我排查登录 502 问题。');
    } finally {
      await new Promise<void>((resolve) => mockUpstream.close(() => resolve()));
    }
  });

  it('reports local model status and handles uninstalled local model cleanly', async () => {
    const emptyModelsDir = path.join(tempDir, 'empty-models');
    await fs.mkdir(emptyModelsDir, { recursive: true });

    await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localModel: {
          activeModelId: 'spark-x2.6-4b-q4',
          modelsDir: emptyModelsDir,
          idleUnloadMinutes: 10,
          gpuLayers: 99,
          port: 3722,
        },
      }),
    });

    const statusRes = await fetch(`${baseUrl}/api/local-model/status`);
    expect(statusRes.status).toBe(200);
    const statusData = (await statusRes.json()) as {
      status: { installedModelIds: string[]; state: string };
      presets: Array<{ id: string }>;
    };
    expect(statusData.status.installedModelIds).toEqual([]);
    expect(statusData.status.state).toBe('stopped');
    expect(statusData.presets.some((p) => p.id === 'spark-x2.6-4b-q4')).toBe(true);

    const sseRes = await fetch(`${baseUrl}/api/complete/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawInput: '帮我查下 502',
        depth: 'concise',
        inferenceTarget: 'local',
      }),
    });
    const sseText = await sseRes.text();
    expect(sseText).toContain('LOCAL_MODEL_NOT_INSTALLED');

    const skillsRes = await fetch(`${baseUrl}/api/skills`);
    expect(skillsRes.status).toBe(200);
    const skillsData = (await skillsRes.json()) as { skills: Array<{ name: string }> };
    expect(skillsData.skills.some((s) => s.name === 'prompt-optimizer')).toBe(true);
  });

  it('auto-records completion history, supports history CRUD, and handles categorized template import', async () => {
    const histRes = await fetch(`${baseUrl}/api/history`);
    expect(histRes.status).toBe(200);
    const histData = (await histRes.json()) as {
      history: Array<{ id: string; rawInput: string; completedText: string }>;
    };
    expect(histData.history.some((h) => h.completedText.includes('帮我排查登录 502 问题。'))).toBe(
      true
    );

    const firstId = histData.history[0]?.id;
    expect(firstId).toBeTruthy();

    const delOne = await fetch(`${baseUrl}/api/history/${firstId}`, { method: 'DELETE' });
    expect(delOne.status).toBe(200);

    const clearAll = await fetch(`${baseUrl}/api/history`, { method: 'DELETE' });
    expect(clearAll.status).toBe(200);
    const afterClear = (await (await fetch(`${baseUrl}/api/history`)).json()) as {
      history: unknown[];
    };
    expect(afterClear.history).toEqual([]);

    const importRes = await fetch(`${baseUrl}/api/prompts/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompts: [
          {
            title: '国风人像模板',
            content: '雨夜古巷中的国风少女：{{input}}',
            category: 'image',
            tags: ['国风', '人像'],
          },
          {
            title: '国风人像模板',
            content: '雨夜古巷中的国风少女：{{input}}',
            category: 'image',
          },
        ],
      }),
    });
    expect(importRes.status).toBe(200);
    const importData = (await importRes.json()) as {
      importedCount: number;
      prompts: Array<{ title: string; category?: string; tags?: string[] }>;
    };
    expect(importData.importedCount).toBe(1);

    const imgPromptsRes = await fetch(`${baseUrl}/api/prompts?category=image`);
    expect(imgPromptsRes.status).toBe(200);
    const imgPrompts = (await imgPromptsRes.json()) as {
      prompts: Array<{ title: string; tags?: string[] }>;
    };
    expect(imgPrompts.prompts.some((p) => p.title === '国风人像模板')).toBe(true);
  });
});
