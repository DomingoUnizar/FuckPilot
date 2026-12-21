// Click the same entry points as a person. Keep legacy hash routing in separate
// checks so a working deep link cannot mask a missing button.
export async function goTo(page, view) {
  const parent = ['activity', 'notes', 'moments', 'report', 'ranking', 'dossier', 'meta'].includes(view) ? 'activity'
    : ['voice', 'workshop', 'personal', 'speech', 'companion'].includes(view) ? 'voice'
      : view === 'overview' ? 'overview' : 'ecosystem';
  const clickPrimary = () => page.locator('#workspace-tabs [data-tab-btn="' + parent + '"]').click();
  if (view === 'all') {
    await page.locator('#more-tools summary').click();
    await page.locator('#more-tools [data-tab-btn=all]').click();
  } else if (parent === view) {
    await clickPrimary();
  } else if (parent === 'ecosystem') {
    await clickPrimary();
    await page.locator('#settings-index [data-go="' + view + '"]').click();
  } else {
    await clickPrimary();
    if (await page.locator('#section-picker').isVisible()) await page.selectOption('#section-picker', view);
    else await page.locator('#section-tabs [data-go="' + view + '"]').click();
  }
  await page.waitForSelector('body[data-tab="' + view + '"]');
}

export async function tool(page, selector, choice) {
  if (selector === '#theme-toggle' || selector === '#ui-lang-select') {
    if (choice) await page.locator(selector).selectOption(choice);
    else await page.locator(selector).click();
    return;
  }
  const menu = page.locator('#more-tools');
  if (!await menu.evaluate(el => el.open)) await menu.locator('summary').click();
  if (choice) await menu.locator(selector).selectOption(choice);
  else await menu.locator(selector).click();
  if (await menu.evaluate(el => el.open)) await menu.locator('summary').click();
}
