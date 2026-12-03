import { spawn } from 'node:child_process';
import waitOn from 'wait-on';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const serverProc = spawn(npmCmd, ['run', 'dev:server'], { stdio: 'inherit', shell: isWin });
const viteProc = spawn(npmCmd, ['run', 'dev:vite'], { stdio: 'inherit', shell: isWin });

const cleanup = () => {
  serverProc.kill();
  viteProc.kill();
  process.exit(0);
};
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

await waitOn({
  resources: ['http://127.0.0.1:3721/api/health', 'http://127.0.0.1:5173'],
  timeout: 30000,
});

const electronProc = spawn(isWin ? 'npx.cmd' : 'npx', ['electron', '.'], {
  stdio: 'inherit',
  shell: isWin,
  env: {
    ...process.env,
    PROMPTDOCK_DEV_URL: 'http://127.0.0.1:5173',
  },
});

electronProc.on('exit', () => cleanup());
