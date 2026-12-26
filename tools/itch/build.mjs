// Builds the game as plain files and packs them for itch.io: dist/itch/orbital-lines.zip
// usage: npm run build:itch
//
// itch.io shows the game in an iframe and serves it from a subfolder, so no address may start with a slash.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const OUT = 'out';
const ZIP = join('dist', 'itch', 'orbital-lines.zip');
/** https://itch.io/docs/creators/html5 */
const LIMIT = { files: 1000, total: 500e6, single: 200e6, path: 240 };

function run(command, args, options = {}) {
    const { status, error } = spawnSync(command, args, { stdio: 'inherit', ...options });
    if (error || status !== 0) throw new Error(`${command} failed${error ? `: ${error.message}` : ''}`);
}

rmSync(OUT, { recursive: true, force: true });
run(process.execPath, ['node_modules/next/dist/bin/next', 'build'], { env: { ...process.env, ITCH: '1' } });

const page = join(OUT, 'index.html');
// `assetPrefix` does not reach the icon, and the address inside the page data is escaped
writeFileSync(page, readFileSync(page, 'utf8').replace(/(["'])\/(icon\.svg|_next\/)/g, '$1./$2'));

const all = () => readdirSync(OUT, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

// Error pages and data for page changes: the game has one page and itch.io never asks for these
for (const file of all()) if (/\.txt$/.test(file) || (/\.html$/.test(file) && file !== page)) rmSync(file);

const files = all();
const sizes = files.map((file) => statSync(file).size);
const total = sizes.reduce((sum, size) => sum + size, 0);
const problems = [
    files.length > LIMIT.files && `${files.length} files`,
    total > LIMIT.total && `${total} bytes in total`,
    Math.max(...sizes) > LIMIT.single && 'one file is too large',
    files.some((file) => relative(OUT, file).length > LIMIT.path) && 'a path is too long',
    ...files.filter((file) => /\.(html|css)$/.test(file) && /(?:["'(])\/(?:_next|fonts|audio|sounds|models|textures|icon)/.test(readFileSync(file, 'utf8')))
        .map((file) => `${file} has an address that starts with a slash`),
].filter(Boolean);
if (problems.length) throw new Error(`Not suitable for itch.io: ${problems.join(', ')}`);

mkdirSync(dirname(ZIP), { recursive: true });
rmSync(ZIP, { force: true });
// The tar of Windows and macOS writes ZIP files; Linux has `zip`
const windowsTar = join(process.env.SystemRoot ?? '', 'System32', 'tar.exe');
if (process.platform === 'linux') run('zip', ['-qr', join('..', ZIP), '.'], { cwd: OUT });
else run(process.platform === 'win32' && existsSync(windowsTar) ? windowsTar : 'tar', ['-a', '-cf', ZIP, '-C', OUT, ...readdirSync(OUT)]);

console.log(`${ZIP}: ${files.length} files, ${(total / 1e6).toFixed(1)} MB, packed ${(statSync(ZIP).size / 1e6).toFixed(1)} MB`);
