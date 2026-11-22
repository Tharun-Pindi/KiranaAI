import dotenv from 'dotenv';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createSupabaseClients } from './config/supabase.js';

// Load the .env file from the project root.
dotenv.config({ path: '../.env' });

const env = loadEnv();

const {
  authClient,
  serviceClient,
  getUserClient,
} = createSupabaseClients(env);

const app = createApp({
  authClient,
  serviceClient,
  getUserClient,
  clientUrl: env.clientUrl,
  supabaseUrl: env.supabaseUrl,
  supabaseAnonKey: env.supabaseAnonKey,
  cronSecret: env.cronSecret,
});

app.listen(env.port, () => {
  console.log(`Server listening on port ${env.port}`);
});

export default app;