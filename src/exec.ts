import { spawn } from 'node:child_process';

/**
 * The environment for child processes, without this action's own inputs. GitHub passes inputs as INPUT_* variables,
 * and one of them is the token that can write to the repo. Build scripts and npm packages must not see it.
 */
export function childEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('INPUT_') && name !== 'ACTIONS_RUNTIME_TOKEN'),
  );
}

/** Run a program and wait for it. Its output goes straight to the Actions log. Rejects on a non-zero exit. */
export function run(command: string, args: readonly string[], options: { cwd?: string } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: childEnv(), stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`"${[command, ...args].join(' ')}" ${signal ? `was stopped by ${signal}` : `failed with exit code ${code}`}`));
    });
  });
}

/** Run a shell command line such as "npm ci && npm run build", stopping at the first failing step. */
export function runShell(commandLine: string, cwd: string): Promise<void> {
  return run('bash', ['-e', '-o', 'pipefail', '-c', commandLine], { cwd });
}
