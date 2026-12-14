import { App } from './ui/app';

const root = document.getElementById('app')!;
try {
  const app = new App(root);
  app.start();
  (window as unknown as { __app: App }).__app = app;
} catch (e) {
  root.textContent = 'Keel & Plank could not start: ' + (e instanceof Error ? e.message : String(e));
  throw e;
}
