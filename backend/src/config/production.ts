type Env = Record<string, string | undefined>;

export function validateProduction(env: Env) {
  if (env.NODE_ENV !== 'production') return;
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.trim().length < 32 ||
      /default-secret|change-me|change-in-production/i.test(env.BETTER_AUTH_SECRET)) {
    throw new Error('Provide a unique BETTER_AUTH_SECRET of at least 32 characters');
  }
  if (!/^[a-f0-9]{64}$/i.test(env.CREDENTIAL_ENCRYPTION_KEY ?? '') ||
      env.BETTER_AUTH_SECRET.toLowerCase() === env.CREDENTIAL_ENCRYPTION_KEY?.toLowerCase()) {
    throw new Error('Provide a separate 32-byte hexadecimal CREDENTIAL_ENCRYPTION_KEY');
  }
  for (const raw of [env.BETTER_AUTH_URL, env.FRONTEND_URL, ...(env.CORS_ORIGIN || '').split(',')]) {
    const origin = raw?.trim();
    if (!origin) throw new Error('Set BETTER_AUTH_URL, FRONTEND_URL and CORS_ORIGIN');
    const url = new URL(origin);
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (url.origin !== origin || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
      throw new Error('Use an exact HTTPS origin or a loopback HTTP origin');
    }
  }
}

validateProduction(process.env);
