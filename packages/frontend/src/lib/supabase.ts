import { createClient } from '@supabase/supabase-js';

import { envValue } from '@/lib/env';

const supabaseUrl = envValue('SUPABASE_URL');
const supabaseKey = envValue('SUPABASE_PUBLISHABLE_KEY');

export const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
