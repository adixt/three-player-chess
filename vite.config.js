import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

function listDistAssets(rootDir, currentDir = rootDir) {
  const results = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listDistAssets(rootDir, fullPath));
      continue;
    }
    const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
    if (rel === 'sw.js' || rel.endsWith('.map')) continue;
    results.push(`./${rel}`);
  }
  return results;
}

function pwaPrecachePlugin() {
  return {
    name: 'pwa-precache-manifest',
    apply: 'build',
    writeBundle(options) {
      const outDir = options.dir ? path.resolve(options.dir) : path.resolve('dist');
      const swPath = path.join(outDir, 'sw.js');
      const templatePath = path.resolve('public', 'sw.js');

      let template;
      try {
        template = fs.readFileSync(templatePath, 'utf8');
      } catch (err) {
        if (err?.code === 'ENOENT') return;
        throw err;
      }

      const assets = Array.from(new Set(['./', ...listDistAssets(outDir)])).sort();
      const hash = crypto
        .createHash('sha256')
        .update(assets.join('\n'))
        .digest('hex')
        .slice(0, 10);

      const next = template
        .replace(/\/\*__CACHE_SUFFIX__\*\/dev/, hash)
        .replace(/\/\*__PRECACHE_ASSETS__\*\/\s*\[[\s\S]*?\];/, `${JSON.stringify(assets, null, 2)};`);
      fs.writeFileSync(swPath, next, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [pwaPrecachePlugin()],
});
