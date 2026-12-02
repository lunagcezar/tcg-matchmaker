import { defineBoot } from '#q-app';
import { envValue } from '@/lib/env';
import { supabase } from '@/lib/supabase';

export default defineBoot(({ app }) => {
  if (!supabase) {
    const missing = [
      !envValue('SUPABASE_URL') ? 'SUPABASE_URL' : null,
      !envValue('SUPABASE_PUBLISHABLE_KEY') ? 'SUPABASE_PUBLISHABLE_KEY' : null,
    ].filter(Boolean);

    console.warn(
      `Supabase credentials not configured (${missing.join(', ') || 'unknown'}). ` +
        'Run "pnpm setup:local" and restart the dev server. Auth will not work.',
    );
    return;
  }

  app.provide('supabase', supabase);
});
