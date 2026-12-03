import type http from 'node:http';
import { exec } from 'node:child_process';
import { createApp, type CreateAppOptions } from './app';

export interface StartServerOptions extends CreateAppOptions {
  port?: number;
  host?: string;
  openBrowser?: boolean;
}

export function startServer(options: StartServerOptions = {}): Promise<{
  server: http.Server;
  port: number;
  url: string;
  stopLocalModel: () => Promise<void>;
}> {
  const port = options.port ?? Number(process.env.PROMPTDOCK_PORT ?? 3721);
  const host = options.host ?? '127.0.0.1';
  const app = createApp(options);
  const stopLocalModel = () => app.stopLocalModel?.() ?? Promise.resolve();

  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const url = `http://${host}:${actualPort}`;
      if (options.openBrowser) {
        if (process.platform === 'win32') {
          exec(`start "" "${url}"`);
        } else if (process.platform === 'darwin') {
          exec(`open "${url}"`);
        } else {
          exec(`xdg-open "${url}"`);
        }
      }
      resolve({ server, port: actualPort, url, stopLocalModel });
    });
    server.on('close', () => {
      void stopLocalModel();
    });
    server.on('error', reject);
  });
}

// 仅当作为主进程入口直接运行时自动启动监听（避免被 test/require 意外绑定端口）
const isDirectCliRun =
  typeof require !== 'undefined'
    ? require.main === module
    : Boolean(process.argv[1] && /(?:entry\.(?:ts|js)|server\.cjs)$/i.test(process.argv[1]));

if (isDirectCliRun) {
  const shouldOpen = process.argv.includes('--open');
  startServer({ openBrowser: shouldOpen })
    .then(({ url, stopLocalModel }) => {
      console.log(`[PromptDock Server] 已启动: ${url}`);
      const shutdown = () => {
        void stopLocalModel().finally(() => process.exit(0));
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[PromptDock Server] 启动失败:', err);
      process.exit(1);
    });
}
