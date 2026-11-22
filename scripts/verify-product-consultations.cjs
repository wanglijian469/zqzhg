const assert = require('node:assert/strict');
const {existsSync, readFileSync} = require('node:fs');
const {chromium} = require('../.tools/browser-qa/node_modules/playwright');

const fixture = JSON.parse(readFileSync(0, 'utf8'));
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

async function assertFits(page, selector, width) {
  const element = await page.locator(selector).boundingBox();
  assert.ok(element && element.x >= -1 && element.x + element.width <= width + 1, selector);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'horizontal page overflow');
}

async function verify(browser, width, lang, index) {
  const zh = lang === 'zh';
  const word = (chinese, english) => zh ? chinese : english;
  const context = await browser.newContext({viewport: {width, height: 900}, locale: zh ? 'zh-CN' : 'en-US'});
  try {
    await context.addInitScript(language => localStorage.setItem('zqzt.language', language), lang);
    const page = await context.newPage();
    await page.goto(fixture.base + '/browse/products');
    for (const [name, quote] of [
      [word('咨询验收产品', 'Consultation equipment'), word('面议', 'Negotiable')],
      [word('区间报价产品', 'Range equipment'), '¥12,000–¥15,500.5'],
      [word('固定报价产品', 'Fixed price equipment'), '¥9,800.5'],
    ]) {
      const card = page.locator('article.item-card.product').filter({has: page.getByRole('heading', {name, exact: true})});
      await card.getByText(quote, {exact: true}).waitFor();
    }
    await page.goto(fixture.base + '/products/' + fixture.rangeID);
    await page.getByText(word('参考报价', 'Reference price'), {exact: true}).waitFor();
    await page.getByText('¥12,000–¥15,500.5', {exact: true}).waitFor();
    await assertFits(page, '.product-consultation', width);

    const form = page.locator('.product-consultation');
    const message = '验收留言 ' + index;
    const contact = [
      {method: 'phone', label: word('手机', 'Mobile number'), value: '13900000001'},
      {method: 'wechat', label: word('微信', 'WeChat ID'), value: 'zqzt_browser'},
      {method: 'email', label: word('邮箱', 'Email address'), value: 'browser@example.com'},
    ][index];
    await form.getByLabel(word('咨询留言', 'Your message')).fill(message);
    await form.getByRole('combobox').selectOption(contact.method);
    const contactInput = form.getByRole('textbox', {name: contact.label, exact: true});
    await contactInput.fill(contact.value);
    await form.getByRole('checkbox').check();
    const submit = form.getByRole('button', {name: word('提交咨询', 'Send enquiry')});
    if (index === 0) {
      // Lose the first response after the server stores the message, then verify the retry.
      const requests = [];
      await page.route('**/api/v1/public/products/*/consultations', async route => {
        requests.push(route.request().postDataJSON().request_id);
        const response = await route.fetch();
        if (requests.length === 1) {
          assert.equal(response.status(), 201);
          await route.abort();
        } else {
          assert.equal(response.status(), 200);
          await route.fulfill({response});
        }
      });
      await submit.click();
      await form.getByRole('alert').waitFor();
      assert.equal(await form.getByLabel(word('咨询留言', 'Your message')).inputValue(), message);
      assert.equal(await contactInput.inputValue(), contact.value);
      await submit.click();
      await form.getByRole('status').waitFor();
      assert.deepEqual(requests, [requests[0], requests[0]]);
    } else {
      await submit.click();
      await form.getByRole('status').waitFor();
    }

    await page.evaluate(({merchant, ownerID, admin}) => {
      sessionStorage.setItem('zqzt.merchant', merchant);
      sessionStorage.setItem('zqzt.merchant.id', ownerID);
      sessionStorage.setItem('zqzt.admin', admin);
    }, fixture);
    const merchantPage = await page.goto(fixture.base + '/merchant/product-consultations');
    assert.equal(merchantPage.status(), 200);
    const record = page.locator('.consultation-record').filter({has: page.getByText(message, {exact: true})});
    await record.getByText(contact.value, {exact: true}).waitFor();
    assert.equal(await record.count(), 1);
    await record.getByRole('button', {name: word('标记已处理', 'Mark as handled')}).click();
    await record.getByText(word('已处理', 'Handled'), {exact: true}).waitFor();
    await assertFits(page, '.consultation-inbox', width);

    const adminPage = await page.goto(fixture.base + '/admin/product-consultations?product=' + fixture.rangeID + '&status=handled');
    assert.equal(adminPage.status(), 200);
    const reviewed = page.locator('.consultation-record').filter({has: page.getByText(message, {exact: true})});
    await reviewed.getByText(contact.value, {exact: true}).waitFor();
    await assertFits(page, '.consultation-inbox', width);
    if (index === 0) {
      await page.goto(fixture.base + '/merchant/products/' + fixture.rangeID + '/edit');
      const merchantPrice = page.locator('[data-field="reference_price"]');
      assert.equal(await merchantPrice.getByRole('combobox').inputValue(), 'range');
      await merchantPrice.getByRole('textbox', {name: '最低金额（元）'}).fill('12000.01');
      const merchantSave = page.waitForResponse(response => response.url().endsWith('/draft') && response.request().method() === 'PUT');
      await page.locator('.product-form-actions .button.secondary').last().click();
      const merchantDraft = await merchantSave;
      assert.equal(merchantDraft.status(), 200);
      assert.deepEqual((await merchantDraft.json()).data.reference_price, {min_fen: 1200001, max_fen: 1550050});

      await page.goto(fixture.base + '/admin/contents/' + fixture.fixedID + '?edit=1');
      const adminEditor = page.locator('form.admin-editor');
      const adminPrice = adminEditor.locator('[data-field="reference_price"]').getByRole('combobox');
      assert.equal(await adminPrice.inputValue(), 'fixed');
      await adminPrice.selectOption('negotiable');
      const adminSave = page.waitForResponse(response => response.url().endsWith('/draft') && response.request().method() === 'PUT');
      await adminEditor.locator('> button.button').click();
      const adminDraft = await adminSave;
      assert.equal(adminDraft.status(), 200);
      assert.equal((await adminDraft.json()).data.reference_price, undefined);
      console.log('Merchant and platform product editors saved price drafts');
    }
    console.log(`${width}px ${lang}: price cards and detail, ${contact.method}, merchant and platform inbox`);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({headless: true, executablePath: existsSync(edge) ? edge : undefined});
  try {
    await verify(browser, 1440, 'zh', 0);
    await verify(browser, 360, 'en', 1);
    await verify(browser, 390, 'zh', 2);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
