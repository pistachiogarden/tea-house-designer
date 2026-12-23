import { defineConfig } from 'vite';

// Relative paths, so the build runs from any address, including https://<user>.github.io/<repo>/
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500 } });
