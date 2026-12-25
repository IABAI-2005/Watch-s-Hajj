/**
 * True only for the static GitHub Pages build (`VITE_STATIC_DEMO=1`).
 * Vite inlines this constant, so normal full-stack builds tree-shake the
 * browser-only demo backend out of the bundle entirely.
 */
export const STATIC_DEMO_MODE = import.meta.env.VITE_STATIC_DEMO === '1';
