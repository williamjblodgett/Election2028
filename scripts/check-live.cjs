// A fresh browser checks that the real deployment, not only its metadata, boots.
const { chromium } = require('playwright');
const { version } = require('../package.json');

async function verify() {
    const url = new URL(process.env.LIVE_URL);
    if (url.protocol !== 'https:') throw new Error('Live verification requires an HTTPS deployment.');
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ serviceWorkers: 'block' });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const response = await page.goto(url.href, { waitUntil: 'domcontentloaded' });
        if (!response?.ok()) throw new Error(`Live page returned HTTP ${response?.status()}`);
        const bundle = await page.locator('script[src]').first().getAttribute('src');
        if (!/^js\/game\.[a-f0-9]{16}\.js$/.test(bundle)) throw new Error('The packaged game script is missing.');
        await page.getByRole('button', { name: 'CREDITS', exact: true }).click();
        const release = version.split('.').slice(0, 2).join('.');
        await page.getByRole('heading', { name: `Election 2028 · ${release}`, exact: true }).waitFor();
        await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
        await page.getByRole('button', { name: 'NEW CAMPAIGN', exact: true }).click();
        await page.locator('#screen-select').waitFor();
        if (errors.length) throw new Error(errors.join('\n'));
        console.log(`Live Election 2028 ${release} boots and opens campaign setup.`);
    } finally {
        await browser.close();
    }
}

verify().catch(error => { console.error(error.message); process.exitCode = 1; });
