/** Swagger UI (/docs) is off in production unless ENABLE_API_DOCS=true. */
export function shouldExposeApiDocs(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.ENABLE_API_DOCS?.trim().toLowerCase() === 'true') return true;
  return env.NODE_ENV !== 'production';
}
