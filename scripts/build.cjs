// Package the static game from its declared runtime files.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const digest = data => crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);
const index = read('index.html');
const runtimeTags = /<script src="(js\/[a-z0-9-]+\.js)"><\/script>/g;
const scripts = [...index.matchAll(runtimeTags)].map(match => match[1]);
if (!scripts.length) throw new Error('The game has no declared runtime scripts.');
const bundle = scripts.map(file => `\n/* ${file} */\n${read(file)}\n;\n`).join('');
const stylesheet = read('css/styles.css');
const bundleFile = `js/game.${digest(bundle)}.js`;
const stylesFile = `css/styles.${digest(stylesheet)}.css`;
const commit = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const saveVersion = Number(read('js/engine.js').match(/SAVE_VERSION:\s*(\d+)/)?.[1]);
if (!Number.isInteger(saveVersion)) throw new Error('The engine must declare a save version.');

const assets = ['manifest.json'];
for (const [directory, suffix] of [['fonts', '.ttf'], ['icons', '.svg'], ['images/portraits', '.jpg'], ['images/broadcast', '.jpg']]) {
    for (const file of fs.readdirSync(path.join(root, directory)).sort()) {
        if (file.endsWith(suffix)) assets.push(`${directory}/${file}`);
    }
}
if (fs.existsSync(out)) {
    if (fs.lstatSync(out).isSymbolicLink() || fs.realpathSync(out) !== out) throw new Error('The dist path must be a real directory inside this project.');
    fs.rmSync(out, { recursive: true });
}
fs.mkdirSync(out);
const write = (file, data) => {
    const destination = path.join(out, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, data);
};
for (const file of assets) write(file, fs.readFileSync(path.join(root, file)));
// Preserve the license files alongside the redistributed fonts.
for (const file of fs.readdirSync(path.join(root, 'fonts')).filter(name => name.endsWith('-OFL.txt'))) {
    write(`fonts/${file}`, read(`fonts/${file}`));
}

let first = true;
const html = index.replace(runtimeTags, () => {
    if (!first) return '';
    first = false;
    return `<script src="${bundleFile}"></script>`;
}).replace('href="css/styles.css"', `href="${stylesFile}"`);
write('index.html', html);
write(bundleFile, bundle);
write(stylesFile, stylesheet);
const offline = ['index.html', bundleFile, stylesFile, ...assets].map(file => `./${file}`);
const worker = read('service-worker.js')
    .replace(/const CACHE_NAME = '[^']+';/, `const CACHE_NAME = 'election2028-${commit}-${digest(html)}';`)
    .replace(/const ASSETS = \[[\s\S]*?\];/, `const ASSETS = ${JSON.stringify(offline, null, 4)};`);
write('service-worker.js', worker);
write('build-info.json', JSON.stringify({ commit, saveVersion, built: new Date().toISOString() }, null, 2));
console.log(`Pages artifact: ${commit} (${offline.length} offline files, fingerprinted script and stylesheet)`);
