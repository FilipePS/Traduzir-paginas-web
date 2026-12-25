const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(process.env.TWP_SOURCE_ROOT || path.join(__dirname, '..'));
const script = name => fs.readFileSync(path.join(root, 'src/contentScript', name), 'utf8');
const report = [];

(async () => {
  const browser = await chromium.launch({ headless: true,
    executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  async function fixture({ host = 'x.com', dynamic = true, hover = false, unsorted = false } = {}) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
      <html><head><title>Feed</title></head><body>
      <p id="ordinary">Ordinary page text</p><article><div data-testid="tweetText" id="post">
      <span id="first">Short English post</span><span id="tail"> and more</span>
      <a id="link" href="https://example.org/security" target="_blank"><span>example.org/security</span><span>…</span></a>
      </div></article></body></html>` }));
    await page.goto(`https://${host}/feed`);
    await page.evaluate(({ dynamic, hover, unsorted }) => {
      const defaults = { targetLanguage: 'it', targetLanguages: ['it', 'en', 'de'],
        pageTranslatorService: 'google', customDictionary: new Map(), popupPanelSection: 2,
        translateDynamicallyCreatedContent: dynamic ? 'yes' : 'no', dontSortResults: unsorted ? 'yes' : 'no',
        showOriginalTextWhenHovering: hover ? 'yes' : 'no', alwaysTranslateSites: [], neverTranslateSites: [],
        alwaysTranslateLangs: [], neverTranslateLangs: [] };
      window.twpConfig = { get: name => defaults[name], set: (k, v) => defaults[k] = v,
        onReady(callback) { if (callback) callback(); return Promise.resolve(); }, onChanged() {} };
      window.platformInfo = { isMobile: { any: false } };
      window.twpLang = { fixTLanguageCode: x => x };
      window.checkedLastError = () => {};
      window.testShadowRoots = [];
      const attachShadow = HTMLElement.prototype.attachShadow;
      HTMLElement.prototype.attachShadow = function (options) {
        const shadow = attachShadow.call(this, options);
        testShadowRoots.push(shadow);
        return shadow;
      };
      window.requests = []; window.pending = []; window.hold = false;
      window.chrome = { extension: { inIncognitoContext: false }, i18n: { getMessage: () => '' },
        runtime: { getURL: p => location.origin + p, onMessage: { addListener() {} },
          sendMessage(request, callback = () => {}) {
            if (request.action === 'getTabHostName') return callback(location.hostname);
            if (request.action === 'detectTabLanguage') return callback('en');
            if (request.action === 'translateHTML') {
              window.requests.push(request);
              const response = request.sourceArray2d.map(piece => piece.map(text => `IT(${text})`));
              if (window.hold) window.pending.push(() => callback(response));
              else callback(response);
              return;
            }
            if (request.action === 'translateSingleText') return callback(`IT(${request.source})`);
            if (request.action === 'translateText') return callback(request.sourceArray.map(x => `IT(${x})`));
            callback();
          } } };
    }, { dynamic, hover, unsorted });
    for (const file of ['showOriginal.js', 'twitterTranslator.js', 'pageTranslator.js']) {
      await page.addScriptTag({ content: script(file) });
    }
    await page.waitForFunction(() => typeof pageTranslator.translatePage === 'function');
    return { page, errors };
  }
  async function test(name, fn) {
    if (process.env.TEST_FILTER && !name.includes(process.env.TEST_FILTER)) return;
    await fn(); report.push(name); console.log('PASS', name);
  }
  try {
    for (const service of ['google', 'bing']) {
      await test(`X poll labels (${service}): CSS text and accessible name follow the translation`, async () => {
        const { page, errors } = await fixture({ hover: true });
        await page.evaluate(service => {
          const style = document.createElement('style');
          style.textContent = '[data-label]::before { content: attr(data-label); } .opacity-0 { opacity: 0; }';
          document.head.append(style);
          window.insertChoice = () => {
            const row = document.createElement('div');
            row.style.setProperty('--poll-choice-share', '0');
            row.innerHTML = '<button aria-checked="false" aria-label="Yes, a lot" role="radio" type="button" data-input-modality="pointer"></button>' +
              '<span aria-hidden="true"></span><span aria-hidden="true"></span>' +
              '<span aria-hidden="true"><span class="grid min-w-0">' +
              '<span id="pollLabel" aria-hidden="true" data-label="Yes, a lot"></span>' +
              '<span id="pollSource" class="opacity-0">Yes, a lot</span></span></span>';
            const button = row.querySelector('button');
            button.textContent = '';
            button.style.cssText = 'position: absolute; width: 160px; height: 24px; z-index: 1;';
            button.onclick = () => {
              button.setAttribute('aria-checked', 'true');
              row.style.setProperty('--poll-choice-share', '0.5');
              row.querySelector('#pollSource').classList.remove('opacity-0');
            };
            window.pollButton = button;
            (service === 'google' ? post.parentElement : post).append(row);
          };
          if (service === 'google') insertChoice();
          else pageTranslator.swapTranslationService(service);
          pageTranslator.translatePage('it');
        }, service);
        if (service === 'bing') {
          await page.waitForFunction(() => first.textContent.startsWith('IT('));
          await page.evaluate(() => insertChoice());
        }
        await page.waitForFunction(() => document.getElementById('pollSource')?.textContent.trim() === 'IT(Yes, a lot)');
        assert.equal(await page.locator('#pollLabel').getAttribute('data-label'), 'IT(Yes, a lot)');
        assert.equal(await page.evaluate(() => getComputedStyle(pollLabel, '::before').content), '"IT(Yes, a lot)"');
        const radio = page.getByRole('radio', { name: 'IT(Yes, a lot)', exact: true });
        await radio.click();
        assert.equal(await radio.getAttribute('aria-checked'), 'true');
        assert.equal(await page.evaluate(() => document.querySelector('button[role="radio"]') === pollButton &&
          pollButton.parentElement.style.getPropertyValue('--poll-choice-share') === '0.5'), true);
        assert.deepEqual(await page.evaluate(() => requests.filter(r => r.sourceArray2d.flat().includes('Yes, a lot'))
          .map(r => r.translationService)), [service]);
        if (service === 'bing') await page.evaluate(() => pollButton.setAttribute('aria-label', 'Updated by X'));
        await page.evaluate(() => pageTranslator.restorePage());
        assert.equal(await page.locator('#pollLabel').getAttribute('data-label'), 'Yes, a lot');
        assert.equal(await page.locator('button[role="radio"]').getAttribute('aria-label'),
          service === 'bing' ? 'Updated by X' : 'Yes, a lot');
        assert.equal((await page.locator('#pollSource').textContent()).trim(), 'Yes, a lot');
        assert.deepEqual(errors, []); await page.close();
      });
    }
    for (const host of ['x.com', 'twitter.com', 'mobile.x.com']) {
      await test(`${host}: initial translation, links and text-node identity`, async () => {
        const { page, errors } = await fixture({ host });
        await page.evaluate(() => { window.originalNode = first.firstChild; window.originalLink = link; pageTranslator.translatePage('it'); });
        await page.waitForFunction(() => first.textContent === 'IT(Short English post) ');
        assert.equal(await page.locator('#link').textContent(), 'example.org/security…');
        assert.equal(await page.locator('#link').getAttribute('href'), 'https://example.org/security');
        assert.equal(await page.evaluate(() => first.firstChild === originalNode && link === originalLink), true);
        assert.equal(await page.evaluate(() => requests.some(r => r.sourceArray2d.flat().some(x => x.includes('example.org')))), false);
        assert.deepEqual(errors, []); await page.close();
      });
    }
    await test('Show more: reused text node, inserted inline span, retained original sources, no loop', async () => {
      const { page, errors } = await fixture();
      await page.evaluate(() => pageTranslator.translatePage('it'));
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      await page.evaluate(() => first.firstChild.data = 'Expanded English post');
      await page.waitForFunction(() => first.textContent === 'IT(Expanded English post) ');
      await page.evaluate(() => { const s = document.createElement('span'); s.id = 'inserted'; s.textContent = 'extra sentence'; post.append(s); });
      await page.waitForFunction(() => inserted.textContent === 'IT(extra sentence) ');
      assert.equal(await page.locator('#tail').textContent(), 'IT( and more) ');
      const count = await page.evaluate(() => requests.length);
      await page.waitForTimeout(1000);
      assert.equal(await page.evaluate(() => requests.length), count);
      assert.equal(await page.evaluate(() => requests.some(r => r.sourceArray2d.flat().some(t => t.includes('IT(')))), false);
      await page.evaluate(() => pageTranslator.restorePage());
      assert.equal(await page.locator('#first').textContent(), 'Expanded English post');
      assert.equal(await page.locator('#inserted').textContent(), 'extra sentence');
      assert.deepEqual(errors, []); await page.close();
    });
    await test('Rich expansion: X button label and Text node stay native while full text translates', async () => {
      const { page, errors } = await fixture({ hover: true });
      await page.evaluate(() => {
        const control = document.createElement('button');
        control.id = 'expand';
        control.textContent = 'Mostra altro';
        control.addEventListener('click', () => {
          if (control.textContent !== 'Mostra altro') return;
          const rich = document.createElement('div');
          rich.setAttribute('data-testid', 'longformRichTextComponent');
          rich.id = 'rich';
          rich.innerHTML = '<p id="full">The rest of the long post</p><p><a id="richLink" href="https://example.com/paper">Read this paper</a></p>';
          post.replaceWith(rich);
          window.fullNode = rich.querySelector('#full').firstChild;
        });
        post.append(control);
        window.controlText = control.firstChild;
        pageTranslator.translatePage('it');
      });
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      assert.equal(await page.locator('#expand').textContent(), 'Mostra altro');
      assert.equal(await page.evaluate(() => document.getElementById('expand').firstChild === controlText), true);
      assert.equal(await page.evaluate(() => requests.some(r => r.sourceArray2d.flat().includes('Mostra altro'))), false);
      await page.getByRole('button', { name: 'Mostra altro' }).click();
      await page.waitForFunction(() => document.getElementById('full')?.textContent === 'IT(The rest of the long post) ');
      assert.equal(await page.evaluate(() => document.getElementById('full').firstChild === fullNode && !rich.querySelector('font')), true);
      assert.equal(await page.locator('#richLink').textContent(), 'Read this paper');
      await page.evaluate(() => pageTranslator.restorePage());
      assert.equal(await page.locator('#full').textContent(), 'The rest of the long post');
      assert.deepEqual(errors, []); await page.close();
    });
    for (const service of ['google', 'bing']) {
      await test(`Unmarked inline expansion (${service}): retranslate the whole body after X removes its marker`, async () => {
        const { page, errors } = await fixture({ hover: true });
        const preview = 'The original preview of this longer post';
        const full = `${preview} now includes the final paragraph.`;
        await page.evaluate(({ service, preview, full }) => {
          first.textContent = `${preview}…`;
          const card = post.closest('article');
          const control = document.createElement('button');
          control.textContent = 'Mostra altro';
          post.append(control);
          const similar = document.createElement('div');
          similar.lang = 'en';
          similar.id = 'similar';
          similar.textContent = 'Other content on the same card';
          card.prepend(similar);
          control.addEventListener('click', () => {
            if (service === 'google') {
              post.removeAttribute('data-testid');
              post.lang = 'en';
              first.firstChild.data = full;
              control.remove();
              window.expandedRoot = post;
            } else {
              const replacement = document.createElement('span');
              replacement.lang = 'en';
              replacement.id = 'replacement';
              replacement.style.display = 'block';
              first.firstChild.data = full;
              replacement.append(first, link);
              post.replaceWith(replacement);
              window.expandedRoot = replacement;
            }
            window.expandedText = first.firstChild;
          });
          if (service !== 'google') pageTranslator.swapTranslationService(service);
          pageTranslator.translatePage('it');
        }, { service, preview, full });
        await page.waitForFunction(text => first.textContent === `IT(${text}…) `, preview);
        const button = page.getByRole('button', { name: 'Mostra altro' });
        if (service === 'google') await button.click();
        else await button.press('Enter');
        await page.waitForFunction(text => first.textContent === `IT(${text}) `, full, { timeout: 3500 });
        assert.equal(await page.evaluate(() => twitterTranslator.getPost(first) === expandedRoot &&
          twitterTranslator.getPost(similar) === null && first.firstChild === expandedText), true);
        assert.equal(await page.locator('#link').textContent(), 'example.org/security…');
        await page.waitForTimeout(2200);
        assert.deepEqual(await page.evaluate(text => requests.filter(r => r.sourceArray2d.flat().includes(text))
          .map(r => r.translationService), full), [service]);
        await page.evaluate(() => pageTranslator.restorePage());
        assert.equal(await page.locator('#first').textContent(), full);
        assert.deepEqual(errors, []); await page.close();
      });
    }
    for (const service of ['google', 'bing']) {
      await test(`Article without test IDs (${service}): translate both preview and inline expansion`, async () => {
        const { page, errors } = await fixture();
        const articleHTML = process.env.TWP_CAPTURED_ARTICLE
          ? fs.readFileSync(process.env.TWP_CAPTURED_ARTICLE, 'utf8')
          : '<article><div data-post-avatar="true"></div><div class="max-w-full text-body font-normal text-primary whitespace-pre-wrap wrap-anywhere" dir="auto" lang="en"><span class="max-w-full">A preview starts here. The full article continues with another paragraph.</span></div></article>';
        const { preview, full } = await page.evaluate(({ articleHTML, service }) => {
          const template = document.createElement('template');
          template.innerHTML = articleHTML;
          const article = template.content.querySelector('article');
          document.querySelector('article').replaceWith(article);
          const body = article.querySelector('div[lang].text-body.whitespace-pre-wrap');
          const span = body.querySelector('span');
          const full = span.textContent;
          const preview = full.slice(0, Math.min(160, Math.floor(full.length / 2)));
          span.textContent = preview;
          const control = document.createElement('button');
          control.textContent = 'Mostra altro';
          body.append(control);
          control.onclick = () => {
            control.remove();
            if (service === 'bing') span.replaceWith(span.cloneNode(false));
            body.querySelector('span').textContent = full;
          };
          window.actualBody = body;
          if (service === 'bing') pageTranslator.swapTranslationService(service);
          pageTranslator.translatePage('it');
          return { preview, full };
        }, { articleHTML, service });
        await page.waitForFunction(text => actualBody.textContent.includes(`IT(${text})`), preview);
        await page.locator('button').filter({ hasText: 'Mostra altro' }).click();
        await page.waitForFunction(text => actualBody.textContent.trim() === `IT(${text})`, full, { timeout: 4500 });
        assert.equal(await page.evaluate(() => twitterTranslator.getPost(actualBody) === actualBody), true);
        assert.deepEqual(await page.evaluate(text => requests.filter(r => r.sourceArray2d.flat().includes(text)).map(r => r.translationService), full), [service]);
        await page.evaluate(() => pageTranslator.restorePage());
        assert.equal(await page.evaluate(() => actualBody.textContent.trim()), full.trim());
        assert.deepEqual(errors, []); await page.close();
      });
    }
    await test('Rich expansion: a sibling body marked after insertion is translated immediately by the X helper', async () => {
      const { page, errors } = await fixture({ hover: true });
      await page.evaluate(() => pageTranslator.translatePage('it'));
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      await page.evaluate(() => {
        const rich = document.createElement('div');
        rich.id = 'promoted';
        post.after(rich);
        window.promotedBody = rich;
      });
      await page.evaluate(() => {
        const span = document.createElement('span');
        span.textContent = 'Late expanded paragraph';
        promotedBody.append(span);
        window.promotedText = span.firstChild;
      });
      await page.evaluate(() => promotedBody.setAttribute('data-testid', 'longformRichTextComponent'));
      await page.waitForFunction(() => promotedText.data === 'IT(Late expanded paragraph) ', null, { timeout: 1200 });
      assert.equal(await page.evaluate(() => promotedBody.querySelector('span').firstChild === promotedText), true);
      assert.equal(await page.evaluate(() => requests.flatMap(r => r.sourceArray2d.flat()).filter(t => t === 'Late expanded paragraph').length), 1);
      await page.evaluate(() => { promotedBody.removeAttribute('data-testid'); pageTranslator.restorePage(); });
      assert.equal(await page.locator('#promoted').textContent(), 'Late expanded paragraph');
      assert.deepEqual(errors, []); await page.close();
    });
    await test('Rich expansion: nested bodies have one owner and native legacy controls are preserved', async () => {
      const { page, errors } = await fixture();
      await page.evaluate(() => {
        post.setAttribute('role', 'button');
        const rich = document.createElement('div');
        rich.setAttribute('data-testid', 'longformRichTextComponent');
        rich.innerHTML = '<span id="nestedRich">Full rich content</span>';
        post.append(rich);
        const legacy = document.createElement('a');
        legacy.setAttribute('data-testid', 'tweet-text-show-more-link');
        legacy.href = '/example/status/123';
        legacy.textContent = 'Show more';
        post.after(legacy);
        pageTranslator.translatePage('it');
      });
      await page.waitForFunction(() => first.textContent.startsWith('IT(') && nestedRich.textContent === 'IT(Full rich content) ');
      assert.equal(await page.locator('[data-testid="tweet-text-show-more-link"]').textContent(), 'Show more');
      assert.equal(await page.evaluate(() => requests.flatMap(r => r.sourceArray2d.flat()).filter(t => t === 'Full rich content').length), 1);
      await page.evaluate(() => pageTranslator.restorePage());
      assert.equal(await page.locator('#nestedRich').textContent(), 'Full rich content');
      assert.deepEqual(errors, []); await page.close();
    });
    await test('New feed post, replaced span, quotes and tall expanded post', async () => {
      const { page, errors } = await fixture();
      await page.evaluate(() => pageTranslator.translatePage('it'));
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      await page.evaluate(() => {
        first.innerHTML = '<span id="replaced">Replaced English text</span>';
        const article = document.createElement('article');
        article.innerHTML = '<div data-testid="tweetText" id="newpost"><span>New feed post</span><a href="https://example.com">example.com</a></div><div data-testid="tweetText" id="quote">Quoted post</div>';
        document.body.append(article);
        post.style.cssText = 'position:relative;top:-400px;height:1200px';
      });
      await page.waitForFunction(() => replaced.textContent === 'IT(Replaced English text) ');
      await page.evaluate(() => { post.style.cssText = ''; });
      await page.waitForFunction(() => newpost.firstChild.textContent === 'IT(New feed post) ' && quote.textContent === 'IT(Quoted post) ');
      assert.deepEqual(errors, []); await page.close();
    });
    await test('Out-of-order responses and restore while requests are pending', async () => {
      const { page, errors } = await fixture();
      await page.evaluate(() => { hold = true; pageTranslator.translatePage('it'); });
      await page.waitForFunction(() => pending.length >= 2);
      await page.evaluate(() => { first.firstChild.data = 'Newer version'; });
      await page.waitForFunction(() => pending.length >= 3);
      await page.evaluate(() => { pending.pop()(); });
      await page.waitForFunction(() => first.textContent === 'IT(Newer version) ');
      await page.evaluate(() => { pending.splice(0).forEach(done => done()); });
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#first').textContent(), 'IT(Newer version) ');
      await page.evaluate(() => { first.firstChild.data = 'Latest version'; });
      await page.waitForFunction(() => pending.length > 0);
      await page.evaluate(() => { pageTranslator.restorePage(); pending.splice(0).forEach(done => done()); });
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#first').textContent(), 'Latest version');
      assert.deepEqual(errors, []); await page.close();
    });
    await test('Original hover enabled without wrappers; service switch and unsorted results', async () => {
      const { page, errors } = await fixture({ hover: true, unsorted: true });
      await page.evaluate(() => { window.textNode = first.firstChild; pageTranslator.translatePage('it'); });
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      assert.equal(await page.evaluate(() => first.firstChild === textNode && !post.querySelector('font')), true);
      await page.evaluate(() => first.firstChild.data = 'Expanded with hover');
      await page.waitForFunction(() => first.textContent === 'IT(Expanded with hover) ');
      await page.locator('#first').hover();
      await page.waitForTimeout(1400);
      assert.equal(await page.evaluate(() => testShadowRoots.some(root =>
        root.getElementById('originalText')?.textContent.includes('Expanded with hover')
      )), true);
      assert.equal(await page.evaluate(() => post.querySelector('font') === null), true);
      await page.evaluate(() => pageTranslator.swapTranslationService('bing'));
      await page.waitForFunction(() => requests.some(r => r.translationService === 'bing' && r.sourceArray2d.flat().includes('Expanded with hover')));
      await page.evaluate(() => pageTranslator.restorePage());
      assert.equal(await page.locator('#first').textContent(), 'Expanded with hover');
      assert.deepEqual(errors, []); await page.close();
    });
    await test('Dynamic-content setting disabled, protected ancestors, non-X pages', async () => {
      let { page, errors } = await fixture({ dynamic: false });
      await page.evaluate(() => pageTranslator.translatePage('it'));
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      await page.evaluate(() => first.firstChild.data = 'Stay original');
      await page.waitForTimeout(700);
      assert.equal(await page.locator('#first').textContent(), 'Stay original');
      assert.deepEqual(errors, []); await page.close();
      ({ page, errors } = await fixture());
      await page.evaluate(() => { post.parentElement.className = 'notranslate'; pageTranslator.translatePage('it'); });
      await page.waitForTimeout(400);
      assert.equal(await page.locator('#first').textContent(), 'Short English post');
      assert.deepEqual(errors, []); await page.close();
      ({ page, errors } = await fixture({ host: 'example.com' }));
      await page.evaluate(() => pageTranslator.translatePage('it'));
      await page.waitForFunction(() => first.textContent.startsWith('IT('));
      assert.equal(await page.evaluate(() => twitterTranslator.isTwitter), false);
      assert.deepEqual(errors, []); await page.close();
    });
    await test('Offscreen posts wait until visible; post links outside article stay intact', async () => {
      const { page, errors } = await fixture();
      await page.evaluate(() => {
        document.body.append(post);
        post.style.cssText = 'position:relative;top:1200px';
        pageTranslator.translatePage('it');
      });
      await page.waitForTimeout(400);
      assert.equal(await page.locator('#first').textContent(), 'Short English post');
      await page.evaluate(() => { post.style.top = '0px'; });
      await page.waitForFunction(() => first.textContent === 'IT(Short English post) ');
      assert.equal(await page.locator('#link').textContent(), 'example.org/security…');
      assert.deepEqual(errors, []); await page.close();
    });
    console.log(JSON.stringify({ browser: browser.version(), passed: report.length, tests: report }, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
