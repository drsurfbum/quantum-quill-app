// Run against the synthetic showcase server after vite build. Desktop WebKit
// has no native iPad keyboard, so simulate its viewport changes explicitly.
import assert from 'node:assert/strict';
const { webkit } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseURL = 'http://127.0.0.1:5097';
const browser = await webkit.launch();
try {
  const page = await browser.newPage({ baseURL, isMobile: true, hasTouch: true,
    viewport: { width: 1194, height: 834 } });
  page.setDefaultTimeout(6000);
  const login = await page.request.post('/api/login', {
    data: { username: 'demo-writer', password: 'synthetic-showcase-only' },
  });
  assert.ok(login.ok());
  await page.addInitScript(() => {
    localStorage.setItem('quantum-quill:interface-tour:1', JSON.stringify({versions:{'1':'dismissed'}}));
    Object.defineProperty(navigator, "maxTouchPoints", {value: 5});
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (...args) => args[0] === '-webkit-touch-callout' || supports(...args);
    window.keyboard = (height, offsetTop) => {
      Object.defineProperties(visualViewport, {
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: offsetTop },
      });
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
    };
  });
  await page.goto('/project/1/story-bible?entry=1&section=develop');
  const notes = page.getByLabel('Story notes', {exact:true});
  await notes.waitFor();
  const initial = "A line of synthetic notes.\n".repeat(24);
  await notes.fill(initial);
  for (const [height, offset, label] of [[780,0,'hardware'],[780,180,'pan'],
      [410,120,'software'],[340,0,'small'],[834,0,'dismissed']]) {
    await page.evaluate(([h,y]) => window.keyboard(h,y), [height,offset]);
    await page.waitForFunction(([h,y]) => {
      const shell = document.querySelector("main.bible-touch-viewport");
      return shell?.offsetHeight === h && shell.getBoundingClientRect().top === y;
    }, [height,offset]);
    if (height < 560) await page.keyboard.insertText(" " + label);
    else await page.keyboard.type(" " + label);
    const state = await notes.evaluate(field => {
      const shell = field.closest('main');
      const panel = field.closest('.bible-tab-panel').getBoundingClientRect();
      const box = field.getBoundingClientRect();
      return [scrollY, shell.scrollTop, shell.querySelector('[role=region]').scrollTop,
        shell.getBoundingClientRect().top, box.top >= panel.top - 1,
        box.bottom <= panel.bottom + 1, box.height, document.activeElement === field];
    });
    console.log(label, state);
    assert.deepEqual(state.slice(0,6), [0,0,0,offset,true,true]);
    assert.ok(state[6] >= 44 && state[7]);
  }
  const expected = await notes.inputValue();
  assert.equal(expected,initial + ' hardware pan software small dismissed');
  await page.waitForFunction(async value =>
    (await (await fetch('/api/story-bible/1')).json()).content === value, expected, {polling:250});
  await page.reload();
  assert.equal(await notes.inputValue(), expected);
} finally {
  await browser.close();
}
