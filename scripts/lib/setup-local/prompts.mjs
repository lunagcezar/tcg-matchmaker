import { createInterface } from 'node:readline/promises';

export class SetupCancelledError extends Error {
  constructor() {
    super('Setup cancelado');
    this.name = 'SetupCancelledError';
  }
}

export function canPromptInteractively({ nonInteractive = false, interactive = false } = {}) {
  if (nonInteractive) return false;
  if (interactive) return true;
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export async function confirmLocalDatabaseReset() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      '\n⚠  --reset apaga TODOS os dados locais (auth, storage e banco) e reaplica migrations + seed.\n' +
        '   Continuar? [y/N] ',
    );
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}
