import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

// Local build only: no production pages, customer data, form submissions or external APIs.
const base = 'http://127.0.0.1:3100';
const stages = ['operations', 'measurement', 'goals', 'perspectives', 'information', 'performance', 'recognition', 'growth'];
const industries = ['restaurants', 'retail', 'staffing', 'multisite'];
const sizes = [[320,568],[568,320],[375,667],[667,375],[390,844],[844,390],[430,932],[932,430],[768,1024],[1024,768],[820,1180],[1180,820],[1024,1366],[1366,768],[1366,1024],[1280,800],[1440,900],[1920,1080]];
const engines = process.env.NX_QA_ENGINE === 'chromium' ? [chromium] : process.env.NX_QA_ENGINE === 'webkit' ? [webkit] : [chromium, webkit];

async function contextFor(browser, options = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', ...options });
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === base && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  return ctx;
}
async function frame(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function render(page, path) {
  const response = await page.goto(base + path);
  assert.equal(response?.status(), 200, `route ${path} renders`);
  await page.locator('.nx-experience').waitFor();
  await frame(page);
}
async function layout(page, name) {
  const result = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const selectors = '.nav-wrap > *, .hero-copy, .hero-pillars, .nx-path, .nx-map-item, .nx-chapter-heading, .nx-chapter-layout > *, .nx-comparison article, .nx-transition, .nxv-shell, .nx-chapter-value, .nx-build-steps article, .nx-industry-card, .lead-form';
    const outside = Array.from(document.querySelectorAll(selectors)).filter(el => el.getClientRects().length).map(el => {
      const r = el.getBoundingClientRect();
      return { className: el.className, left: r.left, right: r.right, width: r.width };
    }).filter(r => r.width > 0 && (r.left < -1 || r.right > width + 1));
    const clippedHeadings = Array.from(document.querySelectorAll('.nx-experience h1, .nx-experience h2, .nx-experience h3')).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent);
    return { overflow: document.documentElement.scrollWidth - width, outside, clippedHeadings };
  });
  assert.ok(result.overflow <= 1, `${name}: horizontal document overflow (${result.overflow}px)`);
  assert.deepEqual(result.outside, [], `${name}: settled sections remain within the viewport`);
  assert.deepEqual(result.clippedHeadings, [], `${name}: chapter headings do not clip`);
}
async function jumpToChapter(page, stage) {
  await page.evaluate(id => {
    document.documentElement.style.scrollBehavior = 'auto';
    const chapter = document.getElementById(`stage-${id}`);
    const headerHeight = document.querySelector('.site-header').getBoundingClientRect().height;
    const railHeight = document.querySelector('.nx-chapter-rail')?.getBoundingClientRect().height ?? 0;
    window.scrollTo(0, chapter.getBoundingClientRect().top + window.scrollY - headerHeight - railHeight);
  }, stage);
  await frame(page);
}
async function chapterContent(page) {
  assert.equal(await page.locator('.nx-chapters > .nx-chapter').count(), 8, 'eight connected chapters');
  assert.deepEqual(await page.locator('.nx-chapters > .nx-chapter').evaluateAll(nodes => nodes.map(node => node.dataset.stage)), stages);
  assert.equal(await page.locator('.nx-rail-inner nav a').count(), 8, 'direct navigation for every chapter');
  for (const stage of stages) {
    const chapter = page.locator(`#stage-${stage}`);
    assert.equal(await chapter.locator('.nx-current').count(), 1, `${stage}: current scenario`);
    assert.equal(await chapter.locator('.nx-possible').count(), 1, `${stage}: possible scenario`);
    assert.equal(await chapter.locator('.nx-transition svg').count(), 1, `${stage}: transformation arrow`);
    assert.equal(await chapter.locator('.nxv-shell[role="img"]').count(), 2, `${stage}: two explanatory graphics`);
    assert.equal(await chapter.locator('.nx-photo img').count(), 1, `${stage}: professional photo`);
    assert.ok((await chapter.locator('.nx-photo img').getAttribute('alt'))?.length > 12, `${stage}: meaningful photo description`);
    assert.ok((await chapter.locator('.nx-chapter-value p').innerText()).trim().length > 25, `${stage}: added value explained`);
  }
}
async function oneLaptopView(page, locale) {
  for (const stage of stages) {
    await jumpToChapter(page, stage);
    const image = page.locator(`#stage-${stage} .nx-photo img`);
    await image.evaluate(img => img.decode());
    assert.ok(await image.evaluate(img => img.naturalWidth > 0), `${locale}/${stage}: photo loads`);
    const result = await page.locator(`#stage-${stage}`).evaluate(chapter => {
      const header = document.querySelector('.site-header').getBoundingClientRect();
      const rail = document.querySelector('.nx-chapter-rail').getBoundingClientRect();
      return { top: Math.max(header.bottom, rail.bottom), height: innerHeight,
        pieces: ['.nx-chapter-heading', '.nx-photo', '.nx-comparison', '.nx-chapter-value'].map(selector => {
          const r = chapter.querySelector(selector).getBoundingClientRect();
          return { selector, top: r.top, bottom: r.bottom };
        }) };
    });
    for (const piece of result.pieces) assert.ok(piece.top >= result.top - 2 && piece.bottom <= result.height + 2, `${locale}/${stage}: ${piece.selector} fits one laptop view below navigation (${JSON.stringify(result)})`);
  }
}
async function mobileMenu(page, locale) {
  const button = page.locator('.menu-trigger');
  await button.click();
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.ok(await page.locator('#main-navigation').isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  await button.click();
  await page.locator(`#main-navigation a[href="/${locale}/industries"]`).click();
  await page.waitForURL(base + `/${locale}/industries`);
  assert.equal(await page.locator('.nx-industry-card').count(), 4, 'mobile navigation reaches industry journeys');
  assert.equal(await page.locator('.menu-trigger').getAttribute('aria-expanded'), 'false', 'menu closes after navigation');
}

for (const engine of engines) {
  const browser = await engine.launch({ headless: true });
  try {
    for (const locale of ['en', 'es', 'fr']) {
      const ctx = await contextFor(browser);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(12_000);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await render(page, `/${locale}`);
        assert.equal(await page.locator('.hero-pillars .hero-pillar').count(), 5, 'approved hero keeps its five pillars');
        assert.equal(await page.locator('.site-header .nav-login').count(), 1, 'client portal stays available');
        assert.ok(await page.locator('.hero-facade').evaluate(el => getComputedStyle(el).backgroundImage.includes('nixinx-hero-facade.webp')), 'approved facade asset remains unchanged');
        assert.equal(await page.locator('.nx-path').count(), 2, 'two distinct discovery routes');
        await layout(page, `${locale} home ${width}x${height}`);
        await render(page, `/${locale}/transformation`);
        await chapterContent(page);
        await layout(page, `${locale} journey ${width}x${height}`);
        const orientation = await page.locator('#stage-measurement .nx-comparison').evaluate(el => {
          const a = el.querySelector('.nx-current').getBoundingClientRect();
          const b = el.querySelector('.nx-possible').getBoundingClientRect();
          const arrow = el.querySelector('.nx-transition').getBoundingClientRect();
          return { stacked: b.top >= a.bottom, sideBySide: b.left >= a.right, arrowBelow: arrow.top >= a.bottom, arrowBetween: arrow.left >= a.right && arrow.right <= b.left };
        });
        if (width <= 600) assert.ok(orientation.stacked && orientation.arrowBelow, 'mobile comparison has current, arrow, possible in vertical order');
        else assert.ok(orientation.sideBySide && orientation.arrowBetween, 'wide comparison visibly connects current and possible scenarios');
        if (width === 1366 && height === 768) await oneLaptopView(page, locale);
        if (width === 390 && height === 844) await mobileMenu(page, locale);
        console.log('PASS', engine.name(), locale, width, height, 'hero / journey / layout');
      }
      await page.setViewportSize({ width: 1366, height: 768 });
      for (const industry of industries) {
        await render(page, `/${locale}/industries/${industry}`);
        await chapterContent(page);
        await layout(page, `${locale}/${industry}`);
        assert.ok((await page.locator('.nx-context-line').innerText()).trim().length > 30, 'industry context links current and potential scenarios');
        await page.locator('#stage-information .nx-chapter-value a').click();
        await page.waitForURL(base + `/${locale}/transformation/information?industry=${industry}`);
        assert.equal(await page.locator('.nx-build-steps article').count(), 3, 'industry detail explains the route to change');
        assert.ok((await page.locator('.nx-example p').innerText()).length > 60, 'industry example adds depth');
      }
      for (const stage of stages) {
        await render(page, `/${locale}/transformation/${stage}`);
        assert.equal(await page.locator('.nx-chapter').count(), 1, 'dedicated detail for each capability');
        assert.equal(await page.locator('.nx-build-steps article').count(), 3, 'three concrete implementation concepts');
        assert.equal(await page.locator('.nx-scenario-detail').first().locator('li').count(), 6, 'before and after have explanatory detail');
        await layout(page, `${locale}/detail/${stage}`);
      }
      assert.deepEqual(errors, [], `${locale}: no browser runtime errors`);
      await ctx.close();

      // The entrance must finish after one threshold crossing with no further wheel event.
      const motionCtx = await contextFor(browser, { viewport: { width: 1366, height: 768 }, reducedMotion: 'no-preference' });
      const motionPage = await motionCtx.newPage();
      await render(motionPage, `/${locale}/transformation`);
      await motionPage.locator('.nx-experience[data-journey-motion="on"]').waitFor();
      const selector = '#stage-goals .nx-chapter-heading';
      assert.equal(await motionPage.locator(selector).getAttribute('data-revealed'), 'false');
      await motionPage.waitForFunction(selector => parseFloat(getComputedStyle(document.querySelector(selector)).translate.split(' ')[1] || '0') > 30, selector);
      await motionPage.evaluate(selector => {
        document.documentElement.style.scrollBehavior = 'auto';
        const el = document.querySelector(selector);
        window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - innerHeight * .7);
      }, selector);
      await motionPage.waitForFunction(selector => {
        const el = document.querySelector(selector);
        const y = parseFloat(getComputedStyle(el).translate.split(' ')[1] || '0');
        return el.dataset.revealed === 'true' && y > .2 && y < 31.9;
      }, selector);
      const fixedScroll = await motionPage.evaluate(() => window.scrollY);
      await motionPage.waitForFunction(selector => {
        const style = getComputedStyle(document.querySelector(selector));
        const y = style.translate === 'none' ? 0 : parseFloat(style.translate.split(' ')[1] || '0');
        return Math.abs(y) < .1 && Number(style.opacity) > .999;
      }, selector);
      assert.ok(Math.abs(await motionPage.evaluate(() => window.scrollY) - fixedScroll) < 1, 'entrance completes at fixed scroll');
      await motionPage.emulateMedia({ reducedMotion: 'reduce' });
      await motionPage.waitForFunction(() => !document.querySelector('.nx-experience').hasAttribute('data-journey-motion'));
      assert.equal(await motionPage.locator('[data-revealed]').count(), 0, 'system motion preference removes animation state');
      await layout(motionPage, `${locale}/reduced-motion`);
      await motionPage.emulateMedia({ reducedMotion: 'no-preference' });
      await motionPage.locator('.nx-experience[data-journey-motion="on"]').waitFor();
      await motionPage.locator('.nx-motion-toggle').click();
      assert.equal(await motionPage.locator('.nx-motion-toggle').getAttribute('aria-pressed'), 'true');
      await motionPage.waitForFunction(() => !document.querySelector('.nx-experience').hasAttribute('data-journey-motion'));
      await motionPage.locator('.nx-motion-toggle').click();
      await motionPage.locator('.nx-experience[data-journey-motion="on"]').waitFor();
      console.log('PASS', engine.name(), locale, 'motion / pause / deep routes');
      await motionCtx.close();
    }
    // Rotate touch screens without reloading; preserve accessible controls and reflow.
    for (const [pw, ph] of [[390,844],[820,1180],[1024,1366]]) {
      const ctx = await contextFor(browser, { viewport: { width: pw, height: ph }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await render(page, '/es/industries/restaurants');
      for (const [width, height] of [[pw,ph],[ph,pw],[pw,ph]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, 0); });
        await frame(page);
        assert.equal(await page.evaluate(() => innerWidth), width, 'viewport matches touch device width');
        await layout(page, `rotation ${width}x${height}`);
        await jumpToChapter(page, 'operations');
        const variants = page.locator('#stage-operations .nx-view-options button');
        await variants.nth(1).click();
        assert.equal(await variants.nth(1).getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('#stage-operations .nxv-kitchen').count(), 1, 'orders comparison shows KDS');
        await variants.nth(0).click();
        assert.equal(await page.locator('#stage-operations .nxv-phone').count(), 1, 'routine comparison shows task phone');
        console.log('PASS', engine.name(), 'touch rotation / comparison control', width, height);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}
