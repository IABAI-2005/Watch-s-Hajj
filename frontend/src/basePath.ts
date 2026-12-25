/**
 * Vite `base` support: local full-stack builds use "/", GitHub Pages uses
 * "/Watch-s-Hajj/". Everything user-visible in the address bar and every
 * absolute asset URL goes through these helpers so the same source works on both.
 */
export const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

/** Prepend the deployed base path to an app-absolute path like `/images/kaaba-2024.jpg`. */
export function withBase(path: string): string {
  if (!path.startsWith('/')) return path;
  return `${BASE_PATH}${path}`;
}

/** Remove the deployed base path from `window.location.pathname` for SPA routing. */
export function stripBase(pathname: string): string {
  if (!BASE_PATH) return pathname || '/';
  if (pathname === BASE_PATH) return '/';
  if (pathname.startsWith(`${BASE_PATH}/`)) return pathname.slice(BASE_PATH.length);
  return pathname || '/';
}
