import { readFileSync, writeFileSync } from 'node:fs';
let page=readFileSync('dist/index.html','utf8');
for(const filename of ['surf.webp','grain.svg','disc.svg']){
 const mime=filename.endsWith('svg')?'svg+xml':'webp';
 page=page.replaceAll('./'+filename,'data:image/'+mime+';base64,'+readFileSync('dist/'+filename).toString('base64'));
}
if(page.match(/(?:src="|href="|url\()["']?\.\//)) throw Error('Missing asset');
writeFileSync(process.argv[2]||'offline.html',page);
