import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves the game from /dont-fall/, not from the domain root.
  base: './',
  build: { rollupOptions: { input: ['index.html', 'pogo.html'] } },
});
