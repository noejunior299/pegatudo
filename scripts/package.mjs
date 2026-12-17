// Cria o zip da extensão para distribuição (Chrome Web Store / load unpacked):
// apenas os arquivos que a extensão precisa em runtime.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const out = `dist/grab-everything-${version}.zip`;

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

execFileSync('zip', ['-r', out, 'manifest.json', 'popup.html', 'icons', 'src'], { stdio: 'inherit' });
console.log(`\nPackaged: ${out}`);
