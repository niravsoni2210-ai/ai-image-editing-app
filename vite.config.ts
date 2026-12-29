import pkg from './package.json' with { type: 'json' };
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// With the files that server/setup.sh makes, the app gets accounts. Without them it is built as before: no server, AI with an own Google key.
const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null), g = read('android/app/google-services.json'), maker = process.env.CLOUD_API ? { name: 'Test Maker', contact: 'help@test.dev' } : read('server/owner.json') || { name: '', contact: '' };
const cloud = process.env.CLOUD_API ?? (g ? `https://asia-south1-${g.project_info.project_id}.cloudfunctions.net/api` : '');
if (cloud && (!maker.name || !maker.contact)) throw new Error('server/owner.json needs a name and a contact address: the privacy policy must say who is responsible.');
const allow = { name: 'allow-server', transformIndexHtml: (h: string) => (cloud ? h.replace('connect-src ', `connect-src ${new URL(cloud).origin} `) : h) };
export default defineConfig({ define: { __APP_VERSION__: JSON.stringify(pkg.version), __CLOUD__: JSON.stringify(cloud), __MAKER__: JSON.stringify(maker) }, plugins: [react(), allow], base: './', build: { target: 'chrome110', chunkSizeWarningLimit: 1500 } });
