import { defineConfig } from 'vite';
import { cursorCSS } from './src/cursor.js';

// The red pointer goes into the page itself, so it shows while the game is still loading
const redPointer = { name: 'red-pointer', transformIndexHtml: () => [{ tag: 'style', children: cursorCSS(), injectTo: 'head-prepend' }] };

// Relative paths, so the build runs from any address, including https://<user>.github.io/<repo>/
export default defineConfig({ base: './', plugins: [redPointer], build: { chunkSizeWarningLimit: 1500 } });
