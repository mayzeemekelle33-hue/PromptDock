import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  BUILTIN_LOCAL_MODELS,
  type LocalModelPreset,
  type LocalModelRuntimeStatus,
  type LocalModelSettings,
} from '../../src/types/prompt';

const LLAMA_VULKAN_ZIP_URL =
  'https://github.com/ggml-org/llama.cpp/releases/download/b12887/llama-b12887-bin-win-vulkan-x64.zip';

export function getDefaultModelsDir(): string {
  return path.join(os.homedir(), '.promptdock', 'models');
}

export function getDefaultRuntimeDir(): string {
  return path.join(os.homedir(), '.promptdock', 'runtime', 'llama');
}

function findExeRecursive(dir: string, targetName: string): string {
  if (!fs.existsSync(dir)) return '';
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
    if (entry.isDirectory()) {
      const nested = findExeRecursive(full, targetName);
      if (nested) return nested;
    }
  }
  return '';
}

async function isValidGgufFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size < 50 * 1024 * 1024) return false;
    const handle = await fsp.open(filePath, 'r');
    try {
      const buf = Buffer.alloc(4);
      await handle.read(buf, 0, 4, 0);
      return buf.toString('ascii') === 'GGUF';
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

export class LocalModelManager {
  private readonly projectRoot: string;
  private child: ChildProcess | null = null;
  private state: LocalModelRuntimeStatus['state'] = 'stopped';
  private runningModelId: string | null = null;
  private runningPort = 3722;
  private lastActiveAt: number | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private lastError = '';
  private startPromise: Promise<{ baseUrl: string; preset: LocalModelPreset }> | null = null;

  private downloadAbort: AbortController | null = null;
  private downloadProgress: LocalModelRuntimeStatus['download'] = null;
  private idleUnloadMinutes = 10;

  constructor(projectRoot?: string) {
    this.projectRoot = projectRoot ?? process.cwd();
  }

  getEnginePath(): string {
    const exeName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
    const candidates = [
      path.join(this.projectRoot, 'runtime', 'llama'),
      getDefaultRuntimeDir(),
    ];
    for (const dir of candidates) {
      const found = findExeRecursive(dir, exeName);
      if (found) return found;
    }
    return '';
  }

  async scanInstalledModels(modelsDir: string): Promise<string[]> {
    const installed: string[] = [];
    for (const preset of BUILTIN_LOCAL_MODELS) {
      const filePath = path.join(modelsDir, preset.filename);
      if (await isValidGgufFile(filePath)) {
        installed.push(preset.id);
      }
    }
    return installed;
  }

  async getStatus(localSettings: LocalModelSettings): Promise<LocalModelRuntimeStatus> {
    const enginePath = this.getEnginePath();
    const modelsDir = localSettings.modelsDir || getDefaultModelsDir();
    const installedModelIds = await this.scanInstalledModels(modelsDir);

    if (this.state === 'running' && (!this.child || this.child.exitCode !== null)) {
      this.state = 'stopped';
      this.runningModelId = null;
    }

    return {
      engineInstalled: Boolean(enginePath),
      enginePath,
      modelsDir,
      activeModelId: localSettings.activeModelId,
      installedModelIds,
      state: this.downloadProgress ? 'downloading' : this.state,
      runningModelId: this.runningModelId,
      port: this.runningPort || localSettings.port || 3722,
      pid: this.child?.pid ?? null,
      idleUnloadMinutes: localSettings.idleUnloadMinutes ?? 10,
      lastActiveAt: this.lastActiveAt,
      error: this.lastError || undefined,
      download: this.downloadProgress,
    };
  }

  async installEngine(): Promise<{ ok: boolean; enginePath: string }> {
    const existing = this.getEnginePath();
    if (existing) return { ok: true, enginePath: existing };

    const useUserHome =
      process.env.PROMPTDOCK_PACKAGED === '1' || this.projectRoot.includes('app.asar');
    const baseRuntimeParent = useUserHome
      ? path.join(os.homedir(), '.promptdock', 'runtime')
      : path.join(this.projectRoot, 'runtime');
    const runtimeDir = path.join(baseRuntimeParent, 'llama');
    await fsp.mkdir(runtimeDir, { recursive: true });
    const zipPath = path.join(baseRuntimeParent, 'llama-vulkan.zip');

    const resp = await fetch(LLAMA_VULKAN_ZIP_URL, { redirect: 'follow' });
    if (!resp.ok || !resp.body) {
      throw new Error(`下载 llama.cpp 引擎失败 (${resp.status})`);
    }
    const writer = fs.createWriteStream(zipPath);
    const reader = resp.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        writer.write(Buffer.from(value));
      }
    } finally {
      await new Promise<void>((resolve) => writer.end(() => resolve()));
    }

    await new Promise<void>((resolve, reject) => {
      const tarProc = spawn('tar.exe', ['-xf', zipPath, '-C', runtimeDir], { windowsHide: true });
      tarProc.on('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`解压引擎失败 (exit ${code})`));
      });
      tarProc.on('error', reject);
    });
    await fsp.rm(zipPath, { force: true });

    const finalPath = this.getEnginePath();
    if (!finalPath) {
      throw new Error('引擎解压完成但未找到 llama-server.exe');
    }
    return { ok: true, enginePath: finalPath };
  }

  startDownload(modelId: string, modelsDirInput?: string): void {
    if (this.downloadProgress) {
      throw new Error('当前已有模型正在下载中，请稍候或先取消。');
    }
    const preset = BUILTIN_LOCAL_MODELS.find((m) => m.id === modelId);
    if (!preset) {
      throw new Error(`未知内置模型 ID: ${modelId}`);
    }
    const modelsDir = modelsDirInput || getDefaultModelsDir();
    void this.runDownloadTask(preset, modelsDir);
  }

  cancelDownload(): void {
    this.downloadAbort?.abort();
    this.downloadAbort = null;
    this.downloadProgress = null;
  }

  private async runDownloadTask(preset: LocalModelPreset, modelsDir: string): Promise<void> {
    await fsp.mkdir(modelsDir, { recursive: true });
    const targetPath = path.join(modelsDir, preset.filename);
    const partPath = `${targetPath}.part`;

    if (await isValidGgufFile(targetPath)) {
      this.downloadProgress = null;
      return;
    }

    const controller = new AbortController();
    this.downloadAbort = controller;
    this.lastError = '';

    for (const url of preset.urls) {
      if (controller.signal.aborted) break;
      try {
        let existingBytes = 0;
        try {
          const st = await fsp.stat(partPath);
          existingBytes = st.size;
        } catch {
          existingBytes = 0;
        }

        const headers: Record<string, string> = {};
        if (existingBytes > 0) {
          headers.Range = `bytes=${existingBytes}-`;
        }

        const resp = await fetch(url, {
          headers,
          redirect: 'follow',
          signal: controller.signal,
        });

        if (!resp.ok || !resp.body) {
          throw new Error(`HTTP ${resp.status}`);
        }

        const appendMode = resp.status === 206 && existingBytes > 0;
        const baseBytes = appendMode ? existingBytes : 0;
        const contentLen = Number(resp.headers.get('content-length') || 0);
        const totalBytes = contentLen > 0 ? baseBytes + contentLen : preset.sizeBytes;

        this.downloadProgress = {
          modelId: preset.id,
          downloadedBytes: baseBytes,
          totalBytes,
          percent: Math.min(99, Math.round((baseBytes / totalBytes) * 100)),
          speedMBps: 0,
        };

        const writer = fs.createWriteStream(partPath, { flags: appendMode ? 'a' : 'w' });
        const reader = resp.body.getReader();
        let downloaded = baseBytes;
        let lastTickTime = Date.now();
        let lastTickBytes = downloaded;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const buf = Buffer.from(value);
            if (!writer.write(buf)) {
              await new Promise<void>((r) => writer.once('drain', r));
            }
            downloaded += buf.length;
            const now = Date.now();
            const dt = (now - lastTickTime) / 1000;
            if (dt >= 0.4) {
              const speedMBps = Number((((downloaded - lastTickBytes) / (1024 * 1024)) / dt).toFixed(1));
              lastTickTime = now;
              lastTickBytes = downloaded;
              this.downloadProgress = {
                modelId: preset.id,
                downloadedBytes: downloaded,
                totalBytes,
                percent: Math.min(99, Math.round((downloaded / totalBytes) * 100)),
                speedMBps,
              };
            }
          }
        } finally {
          await new Promise<void>((resolve) => writer.end(() => resolve()));
        }

        if (await isValidGgufFile(partPath)) {
          await fsp.rename(partPath, targetPath);
          this.downloadProgress = null;
          this.downloadAbort = null;
          return;
        }
        throw new Error('下载文件头校验失败（非有效 GGUF 文件）');
      } catch (err) {
        if ((err as Error).name === 'AbortError' || controller.signal.aborted) {
          this.downloadProgress = null;
          this.downloadAbort = null;
          return;
        }
        this.lastError = `模型下载失败 (${err instanceof Error ? err.message : String(err)})`;
      }
    }

    this.downloadProgress = null;
    this.downloadAbort = null;
  }

  private scheduleIdleUnload(minutes: number): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.idleUnloadMinutes = minutes;
    if (minutes > 0 && this.state === 'running') {
      this.idleTimer = setTimeout(() => {
        void this.stop();
      }, minutes * 60_000);
      this.idleTimer.unref?.();
    }
  }

  touchActivity(idleMinutes?: number): void {
    this.lastActiveAt = Date.now();
    this.scheduleIdleUnload(idleMinutes ?? this.idleUnloadMinutes);
  }

  async ensureRunning(localSettings: LocalModelSettings): Promise<{ baseUrl: string; preset: LocalModelPreset }> {
    const preset =
      BUILTIN_LOCAL_MODELS.find((m) => m.id === localSettings.activeModelId) ??
      BUILTIN_LOCAL_MODELS[0];
    const modelsDir = localSettings.modelsDir || getDefaultModelsDir();
    const modelPath = path.join(modelsDir, preset.filename);
    const port = localSettings.port || 3722;

    if (!(await isValidGgufFile(modelPath))) {
      throw new Error(`LOCAL_MODEL_NOT_INSTALLED:本地模型「${preset.name}」尚未下载安装，请在设置中一键下载。`);
    }

    let enginePath = this.getEnginePath();
    if (!enginePath) {
      const installed = await this.installEngine();
      enginePath = installed.enginePath;
    }

    // 已经运行同一模型且健康检查通过
    if (
      this.state === 'running' &&
      this.runningModelId === preset.id &&
      this.child &&
      this.child.exitCode === null
    ) {
      const ok = await this.pingHealth(port);
      if (ok) {
        this.touchActivity(localSettings.idleUnloadMinutes);
        return { baseUrl: `http://127.0.0.1:${port}/v1`, preset };
      }
    }

    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = (async () => {
      await this.stop();
      this.state = 'starting';
      this.lastError = '';
      this.runningPort = port;

      const args = [
        '-m',
        modelPath,
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '-ngl',
        localSettings.gpuLayers >= 99 ? 'all' : String(localSettings.gpuLayers),
        '-c',
        '8192',
        '--no-webui',
      ];

      if (preset.disableThinking) {
        args.push('--reasoning-budget', '0', '--chat-template-kwargs', '{"enable_thinking":false}');
      }

      const stderrChunks: string[] = [];
      const proc = spawn(enginePath, args, {
        cwd: path.dirname(enginePath),
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      this.child = proc;

      proc.stderr?.on('data', (d: Buffer) => {
        if (stderrChunks.length < 30) {
          stderrChunks.push(d.toString('utf8'));
        }
      });

      proc.on('exit', () => {
        if (this.child === proc) {
          this.child = null;
          if (this.state !== 'error') {
            this.state = 'stopped';
          }
          this.runningModelId = null;
        }
      });

      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        if (proc.exitCode !== null) {
          const detail = stderrChunks.join('').slice(-300);
          this.state = 'error';
          this.lastError = `本地模型进程意外退出 (${proc.exitCode})：${detail}`;
          throw new Error(this.lastError);
        }
        if (await this.pingHealth(port)) {
          this.state = 'running';
          this.runningModelId = preset.id;
          this.touchActivity(localSettings.idleUnloadMinutes);
          return { baseUrl: `http://127.0.0.1:${port}/v1`, preset };
        }
        await new Promise((r) => setTimeout(r, 250));
      }

      await this.stop();
      this.state = 'error';
      this.lastError = '唤醒本地模型超时（60 秒内未就绪）';
      throw new Error(this.lastError);
    })();

    try {
      return await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  private async pingHealth(port: number): Promise<boolean> {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(1000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async stop(): Promise<void> {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    const proc = this.child;
    this.child = null;
    this.runningModelId = null;
    this.state = 'stopped';

    if (!proc || proc.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 2500);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        proc.kill('SIGTERM');
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}
