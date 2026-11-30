const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
global.window=globalThis;
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
for (const [, script] of html.matchAll(/<script src="(js\/[a-z0-9-]+\.js)"><\/script>/g)) {
  if (script === 'js/ui.js') continue;
  vm.runInThisContext(fs.readFileSync(path.join(root, script), 'utf8'), { filename: script });
}
