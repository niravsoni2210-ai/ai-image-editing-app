// Writes the made-up settings the local tests run with. Nothing here is real, and existing files are left alone.
import { existsSync, writeFileSync } from 'node:fs'; const f = (n) => new URL(`functions/${n}`, import.meta.url), put = (n, s) => { if (!existsSync(f(n))) writeFileSync(f(n), s); };
put('.env.local', 'OWNER_EMAIL=owner@test.dev\nUPSTREAM=http://127.0.0.1:9177\n'); put('.secret.local', 'GEMINI_KEY=KEY-FROM-SECRET\n');
