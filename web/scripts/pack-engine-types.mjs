import fs from 'node:fs';

const stripRel = (s) =>
  s
    .replace(/^(?:import|export)[\s\S]*?from '\.\/(?:fetch-cache|translator)';\r?\n?/gm, '')
    .trim();

const fc = fs
  .readFileSync('dist-engine/fetch-cache.d.ts', 'utf8')
  .replace(/^export (?:type ChunkCb|declare function [\s\S]*?);\r?\n?/gm, '')
  .trim();
const tr = stripRel(fs.readFileSync('dist-engine/translator.d.ts', 'utf8'));
const eng = stripRel(fs.readFileSync('dist-engine/engine.d.ts', 'utf8'));

fs.writeFileSync('dist-engine/josa-engine.d.ts', `${fc}\n${tr}\n${eng}\n`);
for (const f of ['fetch-cache.d.ts', 'translator.d.ts', 'engine.d.ts']) {
  fs.unlinkSync(`dist-engine/${f}`);
}

const insp = fs
  .readFileSync('dist-engine/inspector.d.ts', 'utf8')
  .replaceAll('./engine', './josa-engine');
fs.writeFileSync('dist-engine/josa-inspector.d.ts', insp);
fs.unlinkSync('dist-engine/inspector.d.ts');
fs.copyFileSync('src/inspector.css', 'dist-engine/josa-inspector.css');
