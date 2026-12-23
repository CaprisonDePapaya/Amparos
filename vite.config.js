import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';
const v = JSON.parse(readFileSync('package.json')).version;
export default defineConfig(({ mode }) => ({
  plugins: [preact(), ...(mode === 'demo' ? [viteSingleFile(), { name: 'about', transformIndexHtml: (h) => h.replace('<title>Amparo</title>', '<title>Amparo sample</title>\n<meta name="claude:search" content="Clickable sample of a phone app for a small animal rescue shared by several houses. Shows a daily care list, animal profiles, medicine and deworming courses, arrival checklist, health log and vet directory. Yellow header, white cards, made-up animals. Also called pet rescue tracker or foster tracker.">') }] : [])],
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || v) },
  build: { target: 'es2022', outDir: mode === 'demo' ? 'dist-demo' : 'dist' },
}));
