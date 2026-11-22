const assert = require('node:assert/strict');
const {existsSync, readFileSync} = require('node:fs');
const {chromium} = require('../.tools/browser-qa/node_modules/playwright');

const fixture = JSON.parse(readFileSync(0, 'utf8'));
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

async function verify(browser, width, language) {
  const context = await browser.newContext({viewport: {width, height: 850}});
  const zh = language === 'zh';
  const word = (cn, en) => zh ? cn : en;
  try {
    await context.addInitScript(({token, owner, language}) => {
      sessionStorage.setItem('zqzt.merchant', token);
      sessionStorage.setItem('zqzt.merchant.id', owner);
      localStorage.setItem('zqzt.language', language);
    }, {...fixture, language});
    const page = await context.newPage();
    assert.equal((await page.goto(fixture.base + '/merchant/verification')).status(), 200);
    await page.waitForURL('**/merchant/analytics');
    await page.getByRole('heading', {name: word('访问统计', 'Visit statistics'), exact: true}).waitFor();
    const details = page.locator('.merchant-analytics-table');
    await details.getByRole('rowheader', {name: 'Fixture popular product'}).waitFor();
    assert.match(await details.locator('tbody tr').first().innerText(), /Fixture popular product/);
    assert.equal(await details.locator('tbody tr').count(), 20);
    const changing = page.waitForResponse(r => r.url().includes('/api/v1/merchant/analytics?') && new URL(r.url()).searchParams.get('page') === '2');
    await page.getByRole('button', {name: word('下一页', 'Next'), exact: true}).click();
    assert.equal((await changing).status(), 200);
    await details.getByText('Fixture unvisited 00', {exact: true}).waitFor();
    assert.equal(await details.locator('tbody tr').count(), 1);

    const summary = page.locator('.merchant-analytics-summary');
    const initial = await summary.innerText();
    const search = page.getByRole('textbox', {name: word('产品名称', 'Product name'), exact: true});
    await search.fill('missing name');
    await search.press('Enter');
    await page.getByText(word('没有匹配的产品', 'No matching products')).waitFor();
    assert.equal(await summary.innerText(), initial);
    assert.equal(await page.locator('.merchant-analytics-bars button').count(), 7);
    await page.getByRole('button', {name: word('最近 90 天', 'Last 90 days'), exact: true}).click();
    await page.waitForFunction(() => document.querySelectorAll('.merchant-analytics-bars button').length === 90);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'horizontal page overflow');
    assert.equal(await summary.innerText(), initial);
    console.log(`${width}px ${language}: legacy route, totals, search, pagination and 90-day trend`);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({headless: true, executablePath: existsSync(edge) ? edge : undefined});
  try {
    await verify(browser, 1440, 'zh');
    await verify(browser, 390, 'zh');
    await verify(browser, 360, 'en');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
