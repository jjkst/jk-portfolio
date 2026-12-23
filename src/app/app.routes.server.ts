import { RenderMode, ServerRoute } from '@angular/ssr';
import { getProjectIds } from './app.routes';

// The live site is served as static files by nginx (no Node server runs in production),
// so the public pages are rendered to HTML at build time. That gives link previews,
// search engines and other tools that don't run JavaScript the real content, not an
// empty <app-root>. Pages behind the login stay client-rendered (index.csr.html).
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'projects', renderMode: RenderMode.Prerender },
  { path: 'about', renderMode: RenderMode.Prerender },
  { path: 'contact', renderMode: RenderMode.Prerender },
  { path: 'project/:id', renderMode: RenderMode.Prerender, getPrerenderParams: async () =>
      (await getProjectIds()).map(id => ({ id })) },
  { path: '**', renderMode: RenderMode.Client },
];
