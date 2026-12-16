import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseClient: SupabaseClient | null =
  url && anonKey && !url.includes('your-project')
    ? createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    : null;
