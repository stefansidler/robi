/** Resolve a path relative to the site root (e.g. 'models/sofa.glb') so the app works from any base path. */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL ?? './';
  return `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\/+/, '')}`;
}
