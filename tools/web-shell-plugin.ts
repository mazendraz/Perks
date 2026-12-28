import type { Plugin } from 'vite';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { legacyScriptHashes } from '../packages/domain/src/browser-policy.js';
import { perksIconSvg } from '../packages/domain/src/brand.js';
export async function writePerksIcons(directory: string) {
  await mkdir(directory, { recursive: true });
  const rounded = Buffer.from(perksIconSvg({ rounded: true })),
    square = Buffer.from(perksIconSvg({ rounded: false })),
    maskable = Buffer.from(perksIconSvg({ rounded: false, maskable: true }));
  // iOS masks the apple-touch icon itself, so it gets the full-bleed square.
  await sharp(square).resize(180, 180).png().toFile(resolve(directory, 'perks-180.png'));
  for (const size of [192, 512])
    await sharp(rounded)
      .resize(size, size)
      .png()
      .toFile(resolve(directory, 'perks-' + size + '.png'));
  await sharp(maskable).resize(512, 512).png().toFile(resolve(directory, 'perks-maskable-512.png'));
}
export function webShellPlugin(): Plugin {
  let root: string, out: string;
  return {
    name: 'perks-private-shell',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      out = resolve(root, config.build.outDir);
    },
    async closeBundle() {
      for (const page of ['index.html', 'business/index.html']) {
        const html = await readFile(resolve(out, page), 'utf8');
        for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
          if (/(?:^|\s)src\s*=/.test(match[1]!) || !match[2]!.trim()) continue;
          assert.ok(
            legacyScriptHashes.includes(createHash('sha256').update(match[2]!).digest('base64')),
            'An unapproved inline script in ' + page + ' would violate CSP.',
          );
        }
      }
      await writePerksIcons(resolve(out, 'icons'));
      const files: string[] = [];
      async function walk(path: string) {
        for (const entry of await readdir(path, { withFileTypes: true })) {
          const child = resolve(path, entry.name);
          if (entry.isDirectory()) await walk(child);
          else files.push('/' + relative(out, child).replaceAll('\\', '/'));
        }
      }
      await walk(out);
      const allowed = files
        .filter(
          (path) =>
            path !== '/sw.js' && /\.(?:js|css|html|webmanifest|png|svg|ttf|otf|woff2?)$/.test(path),
        )
        .sort();
      // The app opens offline with its entry, the app chunk and whatever those import at once.
      const core = new Set<string>();
      const add = async (path: string): Promise<void> => {
        if (core.has(path) || !files.includes(path)) return;
        core.add(path);
        const code = await readFile(resolve(out, '.' + path), 'utf8');
        const imports = /System\.register\(\[([^\]]*)\]/.exec(code)?.[1] ?? '';
        for (const [, name] of imports.matchAll(/["'`]\.\/([^"'`]+)["'`]/g))
          await add('/assets/' + name);
      };
      for (const path of files)
        if (/^\/assets\/(?:index|App|api|Select|polyfills)-legacy-[^/]*\.js$/.test(path))
          await add(path);
      const shell = allowed.filter(
        (path) =>
          // Menu typefaces and the original TTFs (served as woff2) are cached on first use, so
          // installing the app does not download ~2 MB of fonts a customer may never see.
          !path.startsWith('/fonts/menu/') &&
          !(path.endsWith('.ttf') && files.includes(path.replace(/\.ttf$/, '.woff2'))) &&
          (!path.endsWith('.js') || !path.startsWith('/assets/') || core.has(path)),
      );
      const digest = createHash('sha256');
      for (const path of allowed)
        digest.update(path).update(await readFile(resolve(out, '.' + path)));
      const version = digest.digest('hex').slice(0, 20),
        template = await readFile(resolve(root, 'service-worker.template.js'), 'utf8');
      await writeFile(
        resolve(out, 'sw.js'),
        template
          .replace("'__NUQTA_VERSION__'", JSON.stringify(version))
          .replace('/*__NUQTA_SHELL__*/[]', JSON.stringify(shell))
          .replace('/*__NUQTA_ALLOWED__*/[]', JSON.stringify(allowed)),
      );
      await writeFile(
        resolve(out, 'shell-build.json'),
        JSON.stringify({ version, precache: shell, allowed, apiCached: false }, null, 2),
      );
    },
  };
}
