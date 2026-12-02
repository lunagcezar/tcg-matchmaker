#!/usr/bin/env node

/**
 * Setup local do TCG Matchmaker.
 *
 * Fluxo:
 * 1. sobe o Supabase local com a CLI (idempotente);
 * 2. lê as credenciais com `supabase status -o env`;
 * 3. sincroniza `packages/frontend/.env` e `packages/worker/.dev.vars`;
 * 4. aplica migrations (ou reseta com `--reset`, que também roda o seed);
 * 5. cria/atualiza os usuários de Auth correspondentes ao seed;
 * 6. imprime um resumo do ambiente.
 *
 * Uso:
 *   pnpm setup:local
 *   pnpm setup:local -- --reset --yes
 *   pnpm setup:local -- --reset --yes --types
 *   pnpm setup:local -- --dry-run
 */

import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { ensureSeedAuthUsers, SEED_PASSWORD, SEED_USERS } from './lib/setup-local/auth-users.mjs';
import { writeEnvTargets } from './lib/setup-local/env-files.mjs';
import {
  SetupCancelledError,
  canPromptInteractively,
  confirmLocalDatabaseReset,
} from './lib/setup-local/prompts.mjs';
import {
  ROOT_DIR,
  assertSupabaseCliAvailable,
  captureCommand,
  isLocalSupabaseUrl,
  loadSupabaseStatus,
  runCommand,
} from './lib/setup-local/status.mjs';
import {
  checkDatabaseHealth,
  createAuthAdminApi,
  createRestApi,
  waitForAuth,
} from './lib/setup-local/supabase-api.mjs';

const HELP_TEXT = `
Setup local do Supabase — TCG Matchmaker

Opções:
  --skip-start        Não executa "supabase start"; apenas sincroniza o ambiente
  --skip-migrations   Não executa "supabase db push"
  --reset             Reseta o Supabase local (auth, storage e banco) e reaplica migrations + seed
  --yes, -y           Confirma o reset sem perguntar (obrigatório em modo não interativo)
  --types             Regenera packages/shared/src/database.types.ts
  --force             Sobrescreve arquivos .env que apontem para um Supabase remoto
  --non-interactive   Não pergunta nada
  --interactive       Força o fluxo interativo mesmo sem TTY
  --dry-run           Mostra o que seria alterado sem escrever arquivos nem banco
  --help, -h          Exibe esta ajuda

Exemplos:
  pnpm setup:local
  pnpm setup:local -- --reset --yes
  pnpm setup:local -- --reset --yes --types
`.trim();

function parseArgs(argv) {
  return {
    skipStart: argv.includes('--skip-start'),
    skipMigrations: argv.includes('--skip-migrations'),
    reset: argv.includes('--reset'),
    yes: argv.includes('--yes') || argv.includes('-y'),
    types: argv.includes('--types'),
    force: argv.includes('--force'),
    nonInteractive: argv.includes('--non-interactive'),
    interactive: argv.includes('--interactive'),
    dryRun: argv.includes('--dry-run'),
    help: argv.includes('--help') || argv.includes('-h'),
  };
}

function printHeader() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(' Setup local — TCG Matchmaker');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
}

function printSummary(health) {
  console.log('\nResumo do banco local:');
  console.log(`  Usuários (perfis): ${health.hasUser ? 'sim' : 'não'}`);
  console.log(`  Administrador:     ${health.hasAdmin ? 'sim' : 'não'}`);
  console.log(`  TCGs:              ${health.hasTcg ? 'sim' : 'não'}`);
  console.log(`  Lojas:             ${health.hasStore ? 'sim' : 'não'}`);
  console.log(`  Eventos:           ${health.hasEvent ? 'sim' : 'não'}`);
}

async function confirmReset(options) {
  if (options.dryRun || options.yes) return true;

  if (!canPromptInteractively(options)) {
    throw new Error('Reset destrutivo requer confirmação. Use --yes em modo não interativo.');
  }

  return confirmLocalDatabaseReset();
}

function regenerateTypes() {
  console.log('\n→ Regenerando tipos do banco (supabase gen types)...');
  const output = captureCommand('supabase gen types typescript');
  const target = path.resolve(ROOT_DIR, 'packages/shared/src/database.types.ts');
  writeFileSync(target, output, 'utf8');
  console.log('✓ packages/shared/src/database.types.ts atualizado');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(HELP_TEXT);
    return;
  }

  printHeader();
  assertSupabaseCliAvailable();

  if (options.dryRun) {
    console.log('→ Dry-run: nada será escrito e o Supabase não será iniciado');
  } else if (options.skipStart) {
    console.log('→ Pulando "supabase start" (--skip-start)');
  } else {
    console.log('→ Iniciando Supabase local (pode demorar na primeira execução)...');
    runCommand('supabase start');
  }

  console.log('→ Lendo credenciais com "supabase status -o env"...');
  let status;
  try {
    status = loadSupabaseStatus();
  } catch (error) {
    throw new Error(
      'Não foi possível ler o Supabase local. Ele está rodando? Inicie com "supabase start" ' +
        '(ou rode o setup sem --skip-start/--dry-run). Detalhe: ' +
        (error instanceof Error ? error.message : String(error)),
    );
  }
  console.log(`→ API local: ${status.url}`);
  console.log(`→ Studio: ${status.studioUrl}`);
  console.log(`→ Inbucket (emails): ${status.inbucketUrl}`);

  if (options.reset) {
    if (!isLocalSupabaseUrl(status.url)) {
      throw new Error(
        `Reset bloqueado: a API configurada (${status.url}) não é um Supabase local.`,
      );
    }

    const confirmed = await confirmReset(options);
    if (!confirmed) {
      console.log('Reset cancelado. Nenhum dado foi apagado.');
      return;
    }

    if (options.dryRun) {
      console.log('→ [dry-run] supabase db reset');
    } else {
      console.log('→ Resetando Supabase local (migrations + seed)...');
      runCommand('supabase db reset');
      console.log('✓ Supabase local resetado');
    }
  } else if (options.skipMigrations) {
    console.log('→ Pulando migrations (--skip-migrations)');
  } else if (options.dryRun) {
    console.log('→ [dry-run] supabase db push');
  } else {
    console.log('→ Aplicando migrations pendentes...');
    runCommand('supabase db push');
  }

  console.log('\n→ Sincronizando arquivos de ambiente...');
  const changedFiles = writeEnvTargets({
    rootDir: ROOT_DIR,
    status,
    dryRun: options.dryRun,
    force: options.force,
  });

  if (!options.dryRun) {
    console.log(`\n${changedFiles} arquivo(s) atualizado(s). Backups: *.bak`);
    if (changedFiles > 0) {
      console.log(
        '→ Reinicie os dev servers em execução (frontend/worker) para recarregar .env/.dev.vars.',
      );
    }
  }

  if (options.dryRun) {
    console.log('\nDry-run concluído. Nenhum arquivo ou registro foi alterado.');
    return;
  }

  if (options.types) {
    regenerateTypes();
  }

  try {
    console.log('\n→ Garantindo build de @tcg/shared...');
    runCommand('pnpm -F @tcg/shared build');
  } catch {
    console.warn(
      '! Não foi possível compilar @tcg/shared. Rode "pnpm install" e depois "pnpm -F @tcg/shared build".',
    );
  }

  console.log('\n→ Aguardando Auth API...');
  await waitForAuth(status);
  console.log('✓ Auth API pronta');

  const authApi = createAuthAdminApi(status);
  const restApi = createRestApi(status);
  const health = await checkDatabaseHealth(restApi);

  console.log('\n→ Criando usuários de Auth do seed...');
  if (!health.hasUser) {
    console.log(
      '  ! O banco não tem os perfis do seed. Rode "pnpm setup:local -- --reset --yes" para aplicar o seed.',
    );
  }
  await ensureSeedAuthUsers({ authApi, restApi, log: console.log });

  const finalHealth = await checkDatabaseHealth(restApi);
  printSummary(finalHealth);

  console.log('\nContas de desenvolvimento (senha: ' + SEED_PASSWORD + '):');
  for (const user of SEED_USERS) {
    console.log(`  ${user.email.padEnd(22)} ${user.username}`);
  }

  console.log('\nPróximos passos:');
  console.log('  pnpm dev                 # Worker + frontend juntos');
  console.log('  pnpm -F @tcg/worker dev  # Worker em http://localhost:8787');
  console.log('  pnpm -F @tcg/frontend dev# Frontend em http://localhost:9000');

  if (!finalHealth.hasTcg || !finalHealth.hasStore) {
    console.log('\n  Dica: para dados de demonstração, rode "pnpm setup:local -- --reset --yes".');
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof SetupCancelledError) {
    console.log('\nSetup cancelado. Nada foi apagado.');
    process.exitCode = 0;
  } else {
    console.error(`\n✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
