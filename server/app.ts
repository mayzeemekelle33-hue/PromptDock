import fs from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import cors from 'cors';
import {
  BUILTIN_LOCAL_MODELS,
  type AppSettings,
  type CompletionDepth,
  type CompletionMode,
  type ImagePromptOptions,
  type InferenceTarget,
  type LlmProviderProfile,
  type PromptTaskKind,
  type SavedPromptItem,
} from '../src/types/prompt';
import { LocalJsonStorage } from './storage';
import { LocalModelManager } from './localModel/localModelManager';
import {
  applyImageOutputOptions,
  buildCompletionMessages,
  cleanCompletedOutput,
  createThinkTagStreamFilter,
} from './optimizer/completer';
import { isProviderReady, streamChatCompletion, testProviderConnection } from './optimizer/llmClient';
import { discoverInstalledPromptSkills } from './optimizer/skillPlaybook';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function initSse(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
}

function sendSseEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export interface CreateAppOptions {
  dataDir?: string;
  distDir?: string;
  projectRoot?: string;
  getShortcutStatus?: () => { configured: string; active: string };
  onSettingsUpdated?: (settings: AppSettings) => void;
}

export function createApp(options: CreateAppOptions = {}) {
  const storage = new LocalJsonStorage(options.dataDir);
  const localManager = new LocalModelManager(options.projectRoot);
  const app = express() as express.Express & { stopLocalModel?: () => Promise<void> };
  app.stopLocalModel = () => localManager.stop();

  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (_req, res) => {
    const prompts = await storage.readPrompts();
    const settings = await storage.readSettings();
    const activeProvider =
      settings.providers.find((p) => p.id === settings.activeProviderId) ?? settings.providers[0];
    const shortcutInfo = options.getShortcutStatus?.();
    const skills = discoverInstalledPromptSkills(options.projectRoot);
    res.json({
      ok: true,
      promptCount: prompts.length,
      globalShortcut: shortcutInfo?.configured ?? settings.globalShortcut,
      activeShortcut: shortcutInfo?.active ?? settings.activeShortcut ?? settings.globalShortcut,
      hasConfiguredProvider: isProviderReady(activeProvider),
      activeSkills: skills.map((s) => s.name),
    });
  });

  app.get('/api/skills', (_req, res) => {
    const skills = discoverInstalledPromptSkills(options.projectRoot);
    res.json({ skills });
  });

  // 常用提示词收藏列表
  app.get('/api/prompts', async (req, res) => {
    const prompts = await storage.readPrompts();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const category = String(req.query.category ?? '').trim();

    const filtered = prompts.filter((p) => {
      if (category === 'text' || category === 'image') {
        if ((p.category ?? 'text') !== category) return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        (p.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.usageCount !== b.usageCount) return b.usageCount - a.usageCount;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    res.json({ prompts: sorted });
  });

  // 外部脚本按 ID 读取常用提示词纯文本
  app.get('/api/prompts/:id/raw', async (req, res) => {
    const prompts = await storage.readPrompts();
    const item = prompts.find((p) => p.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: '未找到指定提示词' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(item.content);
  });

  app.post('/api/prompts', async (req, res) => {
    const prompts = await storage.readPrompts();
    const body = req.body as Partial<SavedPromptItem>;
    const content = (body.content ?? '').trim();
    if (!content) {
      res.status(400).json({ error: '提示词内容不能为空' });
      return;
    }
    const title = (body.title ?? '').trim() || content.slice(0, 16);
    const now = new Date().toISOString();
    const item: SavedPromptItem = {
      id: makeId('p'),
      title,
      content: body.content ?? content,
      category: body.category === 'image' ? 'image' : 'text',
      tags: Array.isArray(body.tags)
        ? body.tags.map((t) => String(t).trim()).filter(Boolean)
        : [],
      pinned: Boolean(body.pinned),
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    prompts.unshift(item);
    await storage.writePrompts(prompts);
    res.status(201).json({ prompt: item });
  });

  app.post('/api/prompts/import', async (req, res) => {
    const body = req.body as { prompts?: Array<Partial<SavedPromptItem>> };
    if (!Array.isArray(body?.prompts)) {
      res.status(400).json({ error: '导入格式无效：缺少 prompts 数组' });
      return;
    }

    const existing = await storage.readPrompts();
    const existingKeys = new Set(
      existing.map((p) => `${p.title.trim()}::${p.content.trim()}`)
    );
    const now = new Date().toISOString();
    const toInsert: SavedPromptItem[] = [];

    for (const raw of body.prompts) {
      if (!raw || typeof raw !== 'object') continue;
      const rawContent = String(raw.content ?? '');
      if (!rawContent.trim()) continue;
      const title = String(raw.title ?? '').trim() || rawContent.trim().slice(0, 16);
      const key = `${title}::${rawContent.trim()}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      toInsert.push({
        id: makeId('p'),
        title,
        content: rawContent,
        category: raw.category === 'image' ? 'image' : 'text',
        tags: Array.isArray(raw.tags)
          ? raw.tags.map((t) => String(t).trim()).filter(Boolean)
          : [],
        pinned: Boolean(raw.pinned),
        usageCount: 0,
        createdAt: now,
        updatedAt: now,
      });
    }

    const merged = [...toInsert, ...existing];
    await storage.writePrompts(merged);
    res.json({ ok: true, importedCount: toInsert.length, totalCount: merged.length, prompts: merged });
  });

  app.put('/api/prompts/:id', async (req, res) => {
    const prompts = await storage.readPrompts();
    const idx = prompts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: '未找到指定提示词' });
      return;
    }
    const current = prompts[idx];
    const body = req.body as Partial<SavedPromptItem>;
    const updated: SavedPromptItem = {
      ...current,
      title: body.title !== undefined ? body.title.trim() || current.title : current.title,
      content: body.content !== undefined ? body.content : current.content,
      category:
        body.category !== undefined
          ? body.category === 'image'
            ? 'image'
            : 'text'
          : (current.category ?? 'text'),
      tags:
        body.tags !== undefined
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : (current.tags ?? []),
      pinned: body.pinned !== undefined ? Boolean(body.pinned) : current.pinned,
      updatedAt: new Date().toISOString(),
    };
    prompts[idx] = updated;
    await storage.writePrompts(prompts);
    res.json({ prompt: updated });
  });

  app.delete('/api/prompts/:id', async (req, res) => {
    const prompts = await storage.readPrompts();
    const next = prompts.filter((p) => p.id !== req.params.id);
    if (next.length === prompts.length) {
      res.status(404).json({ error: '未找到指定提示词' });
      return;
    }
    await storage.writePrompts(next);
    res.json({ ok: true });
  });

  app.post('/api/prompts/:id/use', async (req, res) => {
    const prompts = await storage.readPrompts();
    const idx = prompts.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: '未找到指定提示词' });
      return;
    }
    prompts[idx] = {
      ...prompts[idx],
      usageCount: (prompts[idx].usageCount ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    await storage.writePrompts(prompts);
    res.json({ prompt: prompts[idx] });
  });

  // 自动补全历史记录接口
  app.get('/api/history', async (req, res) => {
    const history = await storage.readHistory();
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const taskKind = String(req.query.taskKind ?? '').trim();

    const filtered = history.filter((item) => {
      if (taskKind === 'text' || taskKind === 'image') {
        if (item.taskKind !== taskKind) return false;
      }
      if (!q) return true;
      return (
        item.rawInput.toLowerCase().includes(q) ||
        item.completedText.toLowerCase().includes(q)
      );
    });

    res.json({ history: filtered });
  });

  app.delete('/api/history/:id', async (req, res) => {
    const removed = await storage.deleteHistoryItem(req.params.id);
    if (!removed) {
      res.status(404).json({ error: '未找到历史记录' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/history', async (_req, res) => {
    await storage.clearHistory();
    res.json({ ok: true });
  });

  // 核心：SSE 流式语境自动补全
  app.post('/api/complete/stream', async (req, res) => {
    const body = req.body as {
      rawInput?: string;
      depth?: CompletionDepth;
      taskKind?: PromptTaskKind;
      mode?: CompletionMode;
      currentCompleted?: string;
      refineInstruction?: string;
      imageOptions?: ImagePromptOptions;
      providerId?: string;
      inferenceTarget?: InferenceTarget;
    };

    const rawInput = body.rawInput ?? '';
    const mode: CompletionMode = body.mode ?? 'complete';
    const taskKind: PromptTaskKind = body.taskKind === 'image' ? 'image' : 'text';
    if (mode === 'refine' ? !body.currentCompleted?.trim() : !rawInput.trim()) {
      res.status(400).json({ error: '请先输入内容' });
      return;
    }

    initSse(res);
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      const settings = await storage.readSettings();
      const target: InferenceTarget = body.inferenceTarget ?? settings.inferenceTarget ?? 'cloud';
      const effectiveDepth: CompletionDepth = body.depth === 'detailed' ? 'detailed' : 'concise';
      const messages = buildCompletionMessages({
        rawInput,
        depth: effectiveDepth,
        taskKind,
        mode,
        currentCompleted: body.currentCompleted,
        refineInstruction: body.refineInstruction,
        imageOptions: taskKind === 'image' ? body.imageOptions : undefined,
      });

      let profile: LlmProviderProfile | undefined;
      let extraBody: Record<string, unknown> | undefined;

      if (target === 'local') {
        const currentStatus = await localManager.getStatus(settings.localModel);
        if (currentStatus.state !== 'running' || currentStatus.runningModelId !== settings.localModel.activeModelId) {
          sendSseEvent(res, 'status', { message: '正在唤醒内置本地模型至显存，请稍候...' });
        }
        const { baseUrl, preset } = await localManager.ensureRunning(settings.localModel);
        profile = {
          id: `local-${preset.id}`,
          name: preset.name,
          kind: 'openai-compatible',
          baseUrl,
          apiKey: 'local',
          model: preset.filename,
          temperature: 0.4,
        };
        if (preset.disableThinking) {
          extraBody = { chat_template_kwargs: { enable_thinking: false } };
        }
      } else {
        profile =
          settings.providers.find((p) => p.id === (body.providerId ?? settings.activeProviderId)) ??
          settings.providers[0];

        if (!profile || !isProviderReady(profile)) {
          sendSseEvent(res, 'error', {
            code: 'MISSING_API_KEY',
            message: `尚未配置「${profile?.name ?? '模型'}」的 API Key，请点击右上角「API 设置」填写后再试。`,
          });
          res.end();
          return;
        }
      }

      sendSseEvent(res, 'meta', { model: profile.model, providerName: profile.name, target });
      const streamFilter = createThinkTagStreamFilter((visibleChunk) => {
        sendSseEvent(res, 'chunk', { text: visibleChunk });
      });

      const rawFull = await streamChatCompletion({
        profile,
        messages,
        temperatureOverride: mode === 'regenerate' ? 0.72 : undefined,
        extraBody,
        signal: controller.signal,
        onToken: (chunk) => streamFilter.push(chunk),
      });
      streamFilter.flush();

      if (target === 'local') {
        localManager.touchActivity(settings.localModel.idleUnloadMinutes);
      }

      const cleaned = cleanCompletedOutput(rawFull);
      const finalOutput = applyImageOutputOptions(
        cleaned,
        taskKind,
        taskKind === 'image' ? body.imageOptions : undefined
      );
      if (!finalOutput) {
        sendSseEvent(res, 'error', {
          code: 'EMPTY_OUTPUT',
          message: '模型返回了空内容，请重试或检查模型名称是否正确。',
        });
        res.end();
        return;
      }

      const historyItem = await storage.appendHistory({
        rawInput: rawInput || body.currentCompleted || '',
        completedText: finalOutput,
        taskKind,
        depth: effectiveDepth,
        mode,
        imageOptions: taskKind === 'image' ? body.imageOptions : undefined,
        inferenceTarget: target,
        modelName: profile.model,
      });

      sendSseEvent(res, 'done', { fullText: finalOutput, historyItem });
      res.end();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isMissing = rawMsg.startsWith('MISSING_API_KEY:');
      const isLocalNotInstalled = rawMsg.startsWith('LOCAL_MODEL_NOT_INSTALLED:');
      if (!controller.signal.aborted) {
        sendSseEvent(res, 'error', {
          code: isMissing
            ? 'MISSING_API_KEY'
            : isLocalNotInstalled
              ? 'LOCAL_MODEL_NOT_INSTALLED'
              : 'LLM_ERROR',
          message: rawMsg
            .replace(/^MISSING_API_KEY:/, '')
            .replace(/^LOCAL_MODEL_NOT_INSTALLED:/, ''),
        });
      }
      res.end();
    }
  });

  // 外部脚本通用直调同步补全接口: POST /api/complete
  app.post('/api/complete', async (req, res) => {
    const body = req.body as {
      text?: string;
      depth?: CompletionDepth;
      taskKind?: PromptTaskKind;
      imageOptions?: ImagePromptOptions;
      providerId?: string;
      inferenceTarget?: InferenceTarget;
      format?: string;
    };
    const rawInput = (body.text ?? '').trim();
    if (!rawInput) {
      res.status(400).json({ error: '缺少 text 字段' });
      return;
    }

    const settings = await storage.readSettings();
    const target: InferenceTarget = body.inferenceTarget ?? settings.inferenceTarget ?? 'cloud';

    try {
      let profile: LlmProviderProfile | undefined;
      let extraBody: Record<string, unknown> | undefined;

      if (target === 'local') {
        const { baseUrl, preset } = await localManager.ensureRunning(settings.localModel);
        profile = {
          id: `local-${preset.id}`,
          name: preset.name,
          kind: 'openai-compatible',
          baseUrl,
          apiKey: 'local',
          model: preset.filename,
          temperature: 0.4,
        };
        if (preset.disableThinking) {
          extraBody = { chat_template_kwargs: { enable_thinking: false } };
        }
      } else {
        profile =
          settings.providers.find((p) => p.id === (body.providerId ?? settings.activeProviderId)) ??
          settings.providers[0];
        if (!profile || !isProviderReady(profile)) {
          res.status(400).json({
            error: `尚未配置「${profile?.name ?? '模型'}」的 API Key，请先在网页或桌面端「API 设置」中配置。`,
          });
          return;
        }
      }

      const effectiveDepth: CompletionDepth = body.depth === 'detailed' ? 'detailed' : 'concise';
      const taskKind: PromptTaskKind = body.taskKind === 'image' ? 'image' : 'text';
      const messages = buildCompletionMessages({
        rawInput,
        depth: effectiveDepth,
        taskKind,
        mode: 'complete',
        imageOptions: taskKind === 'image' ? body.imageOptions : undefined,
      });
      const rawFull = await streamChatCompletion({
        profile,
        messages,
        extraBody,
        onToken: () => {},
      });
      if (target === 'local') {
        localManager.touchActivity(settings.localModel.idleUnloadMinutes);
      }
      const completed = applyImageOutputOptions(
        cleanCompletedOutput(rawFull),
        taskKind,
        taskKind === 'image' ? body.imageOptions : undefined
      );
      if (completed) {
        await storage.appendHistory({
          rawInput,
          completedText: completed,
          taskKind,
          depth: effectiveDepth,
          mode: 'complete',
          imageOptions: taskKind === 'image' ? body.imageOptions : undefined,
          inferenceTarget: target,
          modelName: profile.model,
        });
      }
      if (req.query.format === 'text' || body.format === 'text') {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.send(completed);
        return;
      }
      res.json({ completed, model: profile.model, target });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({
        error: msg.replace(/^MISSING_API_KEY:/, '').replace(/^LOCAL_MODEL_NOT_INSTALLED:/, ''),
      });
    }
  });

  // 内置本地模型管理接口
  app.get('/api/local-model/status', async (_req, res) => {
    const settings = await storage.readSettings();
    const status = await localManager.getStatus(settings.localModel);
    res.json({ status, presets: BUILTIN_LOCAL_MODELS });
  });

  app.post('/api/local-model/install-engine', async (_req, res) => {
    try {
      const result = await localManager.installEngine();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/local-model/download', async (req, res) => {
    const { modelId, modelsDir } = req.body as { modelId?: string; modelsDir?: string };
    const settings = await storage.readSettings();
    const targetId = modelId || settings.localModel.activeModelId;
    const dir = modelsDir || settings.localModel.modelsDir;
    try {
      localManager.startDownload(targetId, dir);
      res.json({ ok: true, modelId: targetId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/local-model/cancel-download', (_req, res) => {
    localManager.cancelDownload();
    res.json({ ok: true });
  });

  app.post('/api/local-model/start', async (_req, res) => {
    const settings = await storage.readSettings();
    try {
      const info = await localManager.ensureRunning(settings.localModel);
      const status = await localManager.getStatus(settings.localModel);
      res.json({ ok: true, baseUrl: info.baseUrl, status });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: msg.replace(/^LOCAL_MODEL_NOT_INSTALLED:/, '') });
    }
  });

  app.post('/api/local-model/stop', async (_req, res) => {
    await localManager.stop();
    const settings = await storage.readSettings();
    const status = await localManager.getStatus(settings.localModel);
    res.json({ ok: true, status });
  });

  // 设置读写与模型测试
  app.get('/api/settings', async (_req, res) => {
    const settings = await storage.readSettings();
    const shortcutInfo = options.getShortcutStatus?.();
    res.json({
      settings: {
        ...settings,
        globalShortcut: shortcutInfo?.configured ?? settings.globalShortcut,
        activeShortcut: shortcutInfo?.active ?? settings.activeShortcut ?? settings.globalShortcut,
      },
    });
  });

  app.put('/api/settings', async (req, res) => {
    const current = await storage.readSettings();
    const incoming = req.body as Partial<AppSettings>;
    const updated = await storage.writeSettings({
      ...current,
      ...incoming,
      providers: Array.isArray(incoming.providers) ? incoming.providers : current.providers,
    });
    options.onSettingsUpdated?.(updated);
    res.json({ settings: updated });
  });

  app.post('/api/settings/test-provider', async (req, res) => {
    const { profile } = req.body as { profile: AppSettings['providers'][number] };
    if (!profile) {
      res.status(400).json({ error: '缺少模型配置参数' });
      return;
    }
    const result = await testProviderConnection(profile);
    res.json(result);
  });

  // 静态资源托管
  const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(indexHtml);
    });
  }

  return app;
}
