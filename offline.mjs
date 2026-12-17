import { readFileSync, writeFileSync } from 'node:fs';

const MIME = {
  svg: 'image/svg+xml',
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  avif: 'image/avif',
};

let page = readFileSync('dist/index.html', 'utf8');

// Inline any local module scripts emitted by Astro/Vite so the single HTML works via file://
page = page.replace(
  /<script\s+type="module"\s+src="(?:\.\/|\/)([^"]+\.js)"><\/script>/g,
  (_, relPath) => {
    const code = readFileSync(`dist/${relPath}`, 'utf8').replaceAll('</script', '<\\/script');
    return `<script type="module">${code}</script>`;
  }
);

const assets = new Set();
for (const match of page.matchAll(/(?:src="|href="|url\()["']?\.\/([^"')]+)/g)) {
  assets.add(match[1]);
}

for (const asset of assets) {
  const ext = asset.split('.').pop()?.toLowerCase() || '';
  const mime = MIME[ext];
  if (!mime) throw Error(`Unsupported asset type: ${asset}`);
  const data = readFileSync(`dist/${asset}`).toString('base64');
  page = page.replaceAll(`./${asset}`, `data:${mime};base64,${data}`);
}

if (page.match(/(?:src="|href="|url\()["']?\.\//)) throw Error('Missing asset');
writeFileSync(process.argv[2] || 'offline.html', page);
