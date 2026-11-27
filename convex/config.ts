// The deployment's external origins, read from its Convex env (npx convex env set). Each is read when it is used, so
// a missing one fails only the feature that needs it, with an error that names the variable.
declare const process: { env: Record<string, string | undefined> };

function env(name: string, fallback?: string): string {
  const value = process.env[name] || fallback;
  if (!value) throw new Error(`${name} is not set`);
  return value.replace(/\/+$/, '');
}

/** This deployment's HTTP actions origin (https://<deployment>.convex.site), which Convex sets on every deployment. */
export const siteUrl = (): string => env('CONVEX_SITE_URL');

/** Capy's REST API. CAPY_API_URL overrides the public one. */
export const capyApi = (): string => env('CAPY_API_URL', 'https://api.capy.ai/api/v1');
