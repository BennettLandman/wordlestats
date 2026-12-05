import { readFileSync, writeFileSync } from 'node:fs';

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const flatten = source => source.replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const engine = flatten(read('engine.js'));
const worker = `${engine}\n${flatten(read('worker.js'))}`;
const dictionary = Object.fromEntries(['guesses.txt', 'answers.txt'].map(name => [name, read(`data/${name}`).trim()]));
const app = flatten(read('app.js'))
  .replace("new URL('./worker.js', import.meta.url), { type: 'module' }", 'standaloneWorker')
  .replace(/  const response = await fetch[^]*?return \(await response\.text\(\)\)\.trim\(\)\.split\(\/\\s\+\/\);/, '  return embeddedWords[filename].split(/\\s+/);');
if (app.includes('import.meta') || app.includes('await fetch')) throw new Error('Standalone entry still has external dependencies.');
const code = `(() => {\nconst embeddedWords = ${JSON.stringify(dictionary)};\nconst standaloneWorker = URL.createObjectURL(new Blob([${JSON.stringify(worker)}], {type: 'text/javascript'}));\n${engine}\n${flatten(read('visuals.js')).replace(/^const \$ = .*;\n/m, '')}\n${app}\n})();`;
const icon = `data:image/svg+xml,${encodeURIComponent(read('icon.svg'))}`;
const standalone = read('index.html')
  .replaceAll('icon.svg', icon)
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${read('style.css')}</style>`)
  .replace('<script type="module" src="app.js"></script>', '')
  .replace('</body>', () => `<!--${read('data/GUESSES-LICENSE.txt')}-->\n<script>${code.replace(/<\/script/gi, '<\\/script')}</script>\n</body>`);
writeFileSync(process.argv[2] || 'Split_Theory.html', standalone);
