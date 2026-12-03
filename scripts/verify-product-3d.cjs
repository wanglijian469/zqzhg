const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { chromium } = require('../.tools/browser-qa/node_modules/playwright');

const fixture = JSON.parse(readFileSync(0, 'utf8'));
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const endpoint = path => `${fixture.base}/api/v1${path}`;
const pageURL = path => `${fixture.base}${path}`;
const file = (name, mimeType, data) => ({ name, mimeType, buffer: Buffer.from(data, 'base64') });

async function signedPage(browser, role, width) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, hasTouch: width < 500 });
  await context.addInitScript(({ token, role, owner }) => {
    sessionStorage.setItem(`zqzt.${role}`, token);
    if (role === 'merchant') sessionStorage.setItem('zqzt.merchant.id', owner);
    localStorage.setItem('zqzt.language', 'zh');
  }, { token: fixture[role], role, owner: String(fixture.owner) });
  return context.newPage();
}

async function verifyMerchantReview(browser) {
  const platform = await signedPage(browser, 'admin', 1440);
  const merchant = await signedPage(browser, 'merchant', 390);
  try {
    const model = '.product-3d-design';
    await merchant.goto(pageURL(`/merchant/product-3d/apply?product_id=${fixture.product}`));
    await merchant.waitForURL(/\/merchant\/products\/\d+\/edit\?section=3d$/);
    const upload = merchant.getByLabel('上传已有 GLB（最大 15 MiB）');
    await upload.setInputFiles(file('fixture.glb', 'model/gltf-binary', fixture.glb));
    await merchant.getByRole('button', {name:'自动旋转'}).waitFor({timeout:25000});
    await merchant.getByRole('button', {name:'截取当前视角为封面'}).click();
    await merchant.getByText('已设置模型截图封面').waitFor({timeout:25000});
    assert.equal(await merchant.locator(model).getByText('用照片生成模型').count(), 0);
    assert.equal(await merchant.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await merchant.getByRole('button', {name:'下一步'}).click();
    const submitted = merchant.waitForResponse(r => r.url().endsWith(`/contents/${fixture.product}/submit`), {timeout: 15000}).catch(async error => {
      const alerts = await merchant.getByRole('alert').allTextContents();
      throw new Error(`Product submission did not finish. ${alerts.join(' ')}`, {cause: error});
    });
    await merchant.getByRole('button', {name:'提交审核',exact:true}).click();
    const agree = merchant.getByRole('button', {name:'同意并继续',exact:true});
    const state = await Promise.race([submitted.then(() => 'submitted'), agree.waitFor({timeout:14000}).then(() => 'agree', () => 'unseen')]);
    if (state === 'agree') await agree.click();
    const submission = await submitted;
    assert.equal(submission.status(), 200, await submission.text());
    assert.equal((await platform.request.get(endpoint(`/public/products/${fixture.product}/3d`))).status(), 404);

    await platform.goto(pageURL('/admin/product-3d'));
    await platform.waitForURL(/\/admin\/product-reviews$/);
    await platform.getByRole('link', {name:'Fixture 3D product',exact:true}).click();
    await platform.getByRole('button', {name:'预览送审 3D 模型'}).click();
    await platform.getByRole('button', {name:'视角复位'}).waitFor({timeout:25000});
    const approved = platform.waitForResponse(r => /\/revisions\/\d+\/review$/.test(r.url()));
    await platform.locator('.admin-detail-actions button').first().click();
    assert.equal((await approved).status(), 200);
    const deadline = Date.now() + 15000;
    let published;
    do {
      published = await platform.request.get(endpoint(`/public/products/${fixture.product}/3d`));
      if (published.ok()) break;
      await new Promise(resolve => setTimeout(resolve, 300));
    } while (Date.now() < deadline);
    assert.equal(published.status(), 200, await published.text());
  } finally {
    await platform.context().close();
    await merchant.context().close();
  }
}

async function verifyPublic(browser, width, lang) {
  const context = await browser.newContext({ viewport: { width, height: 850 }, hasTouch: width < 500, isMobile: width < 500 });
  await context.addInitScript(lang => localStorage.setItem('zqzt.language', lang), lang);
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  page.on('request', r => requests.push(r.url()));
  page.on('pageerror', e => errors.push(e.message));
  try {
    const noModel = /product-3d-viewer|\/3d\/access|\.glb(?:\?|$)/;
    const tabName = lang === 'en' ? '3D product view' : '3D立体展示';
    const plainInfo = page.waitForResponse(r => r.url().endsWith(`/products/${fixture.plain}/3d`));
    await page.goto(pageURL(`/products/${fixture.plain}`));
    await page.getByRole('heading', { name: lang === 'zh' ? '咨询验收产品' : 'Consultation equipment' }).waitFor();
    assert.equal((await plainInfo).status(), 404);
    assert.equal(await page.getByRole('tab', { name: tabName }).count(), 0);
    assert(!requests.some(url => noModel.test(url)));
    await page.goto(pageURL(`/products/${fixture.product}`));
    const tab = page.getByRole('tab', { name: tabName });
    await tab.waitFor();
    assert(!requests.some(url => noModel.test(url)));
    let calls = 0;
    await page.route('**/3d-delivery/**/*.glb?*', async route => {
      calls++;
      if (width === 360 && calls === 1) return route.fulfill({ status: 503, body: 'fixture unavailable' });
      if (width === 390) await new Promise(resolve => setTimeout(resolve, 400));
      return route.continue();
    });
    await tab.click();
    const specifications = page.locator('.product-3d-parameters');
    await specifications.getByText('FIX-3D', {exact:true}).waitFor();
    assert.match(await specifications.innerText(), /21\.00 MPa/);
    if (width === 360) {
      await page.getByText('The 3D model could not load.').waitFor();
      const fallback = page.getByRole('tabpanel', { name: tabName });
      const photo = fallback.locator('img[alt="Fixture 3D product"]').first();
      await photo.waitFor();
      await photo.evaluate(image => image.decode());
      assert(await photo.evaluate(image => image.naturalWidth > 0));
      const refreshed = page.waitForResponse(r => r.url().endsWith(`/products/${fixture.product}/3d`));
      await fallback.getByRole('button', { name: 'Retry' }).click();
      assert.equal((await refreshed).status(), 200);
    }
    if (width === 390) await page.getByRole('progressbar', { name: '正在加载 3D 模型' }).waitFor();
    const canvas = page.locator('.product-3d-canvas canvas');
    await canvas.waitFor();
    const rotate = page.getByRole('button', { name: lang === 'en' ? 'Auto-rotate' : '自动旋转' });
    await rotate.click();
    assert.equal(await rotate.getAttribute('aria-pressed'), 'true');
    const bounds = await canvas.boundingBox();
    if (width < 500) {
      const cdp = await context.newCDPSession(page);
      const y = bounds.y + bounds.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + 90, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bounds.x + 160, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await page.mouse.move(bounds.x + 90, bounds.y + 80);
      await page.mouse.down();
      await page.mouse.move(bounds.x + 150, bounds.y + 110, { steps: 5 });
      await page.mouse.up();
      await page.mouse.wheel(0, -300);
    }
    await page.getByRole('button', { name: lang === 'en' ? 'Reset view' : '视角复位' }).click();
    await page.getByRole('button', { name: lang === 'en' ? 'Zoom in' : '放大', exact:true }).click();
    await page.getByRole('button', { name: lang === 'en' ? 'Zoom out' : '缩小', exact:true }).click();
    const expand = page.getByRole('button', { name: lang === 'en' ? 'Full screen' : '全屏' });
    await expand.click();
    await page.waitForFunction(() => !!document.fullscreenElement || !!document.querySelector('.product-3d-expanded'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await page.getByRole('button', {name:lang==='en'?'Exit full screen':'退出全屏', exact:true}).click();
    await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('.product-3d-expanded'));
    await specifications.getByRole('link', {name:lang==='en'?'View all specifications':'查看全部参数'}).click();
    await page.locator('#product-parameters').getByText(/连接方式：法兰/).waitFor();
    assert.equal(errors.length, 0, errors.join('\n'));
  } finally { await context.close(); }
}

async function verifyShowroom(browser, width, lang) {
  const context = await browser.newContext({viewport:{width,height:850},hasTouch:width<500,isMobile:width<500});
  await context.addInitScript(lang => localStorage.setItem('zqzt.language',lang), lang);
  const page = await context.newPage();
  const modelRequests = [];
  const errors = [];
  page.on('request', request => {
    if (/\/3d\/access|\.glb(?:\?|$)/.test(request.url())) modelRequests.push(request.url());
  });
  page.on('pageerror', error => errors.push(error.message));
  const labels = lang === 'zh'
    ? {showcase:'3D 展示',products:'产品中心',picker:'切换 3D 产品',details:'查看产品详情',all:'查看全部参数',vendor:'咨询验收厂商'}
    : {showcase:'3D Showcase',products:'Products',picker:'Choose a 3D product',details:'View product details',all:'View all specifications',vendor:'Consultation manufacturer'};
  const showroom = `/v/v-${fixture.vendor}`;
  try {
    await page.goto(pageURL(showroom));
    const tab=page.getByRole('tab',{name:labels.showcase,exact:true});
    await tab.waitFor();
    const names=await page.getByRole('tab').allTextContents();
    assert.equal(names[names.indexOf(labels.products)+1],labels.showcase);
    await page.getByRole('tab',{name:labels.products,exact:true}).click();
    await page.getByRole('tabpanel',{name:labels.products}).getByRole('heading',{name:'Fixture 3D product'}).waitFor();
    assert.deepEqual(modelRequests,[]);

    await tab.click();
    await page.waitForURL(/tab=3d/);
    const panel=page.getByRole('tabpanel',{name:labels.showcase});
    const picker=panel.getByLabel(labels.picker);
    await panel.locator('canvas').waitFor();
    const first=await picker.inputValue();
    const alternate=String(fixture.product)===first?String(fixture.second):String(fixture.product);
    assert(modelRequests.some(url=>url.includes(`/products/${first}/3d/access`)));
    assert(!modelRequests.some(url=>url.includes(`/products/${alternate}/3d/access`)));

    const chosen=panel.locator('.showroom-3d-product-heading h3');
    await picker.selectOption(String(fixture.second));
    await chosen.getByText('Second 3D product',{exact:true}).waitFor();
    assert.equal(await panel.locator('.product-3d-parameters').count(),0);
    await panel.locator('canvas').waitFor();
    await picker.selectOption(String(fixture.product));
    await chosen.getByText('Fixture 3D product',{exact:true}).waitFor();
    await panel.locator('canvas').waitFor();
    const params=panel.locator('.product-3d-parameters');
    assert.match(await params.innerText(),/21\.00 MPa/);
    const modelBox=await panel.locator('.product-3d-model-area').boundingBox();
    const paramsBox=await params.boundingBox();
    assert(width<500 ? paramsBox.y>=modelBox.y+modelBox.height-1 : paramsBox.x>=modelBox.x+modelBox.width-1);
    await params.getByText(labels.all,{exact:true}).click();
    await params.getByText(/连接方式：法兰/).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);

    const deepLink=page.url();
    await panel.getByRole('link',{name:labels.details}).click();
    await page.waitForURL(url=>url.pathname===`/products/${fixture.product}`);
    const breadcrumb=page.locator('.public-detail-breadcrumb');
    await breadcrumb.getByRole('link',{name:labels.vendor}).click();
    await page.waitForURL(deepLink);
    await page.reload();
    await picker.waitFor();
    assert.equal(await picker.inputValue(),String(fixture.product));
    assert.equal(errors.length,0,errors.join('\n'));
  } finally { await context.close(); }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.PRODUCT_3D_BROWSER_PATH || (existsSync(edge) ? edge : undefined), args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    await verifyMerchantReview(browser);
    for (const [width, lang] of [[1440, 'zh'], [390, 'zh'], [360, 'en']]) {
      await verifyPublic(browser, width, lang);
      await verifyShowroom(browser, width, lang);
    }
    console.log(JSON.stringify({ passed: true, workflow: 'isolated-mysql+oss-protocol-fixture', widths: [1440, 390, 360], languages: ['zh', 'en'], failureRetry: true }));
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
