import { spawn } from 'node:child_process';

/** Run a program and wait for it. Its output goes straight to the Actions log. Rejects on a non-zero exit. */
export function run(command: string, args: readonly string[], options: { cwd?: string } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`"${[command, ...args].join(' ')}" failed with exit code ${code}`));
    });
  });
}

/** Run a shell command line such as "npm ci && npm run build", stopping at the first failing step. */
export function runShell(commandLine: string, cwd: string): Promise<void> {
  return run('bash', ['-e', '-o', 'pipefail', '-c', commandLine], { cwd });
}
