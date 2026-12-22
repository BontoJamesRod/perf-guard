import { describe, expect, it } from 'vitest';
import { childEnv, runShell } from '../src/exec';

describe('childEnv', () => {
  it("hides the action's token and inputs from build commands, and keeps the rest", () => {
    const env = { PATH: '/bin', CI: 'true', 'INPUT_GITHUB-TOKEN': 'secret', INPUT_PATH: '.', ACTIONS_RUNTIME_TOKEN: 'secret' };
    expect(childEnv(env)).toEqual({ PATH: '/bin', CI: 'true' });
  });
});

describe('runShell', () => {
  it('says how a command failed', async () => {
    await expect(runShell('exit 3', '.')).rejects.toThrow('failed with exit code 3');
    await expect(runShell('kill -9 $$', '.')).rejects.toThrow('was stopped by SIGKILL');
  });
});
