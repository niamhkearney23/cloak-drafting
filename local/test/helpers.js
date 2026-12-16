// Shared by the tests: decide everything on the review screen the quick way.
export async function finishReview(session) {
  let d = session.reviewData();
  for (const u of d.unsure) d = await session.reviewAction({ type: 'fine', text: u.text });
  for (const m of d.merges) d = await session.reviewAction({ type: 'confirmMerge', tag: m.tag });
  for (const a of d.shortForms) d = await session.reviewAction({ type: 'confirmShortForm', tag: a.tag, also: a.also });
  for (const f of d.files.filter((x) => x.status === 'manual' && !x.checkedBy)) {
    if (f.nonLatinShowing) await session.reviewAction({ type: 'hideNonLatin', number: f.number });
    await session.approveFile(f.number);
  }
  await session.completeReview();
  return confirmAll(session);
}

/** "Confirm what is hidden": tick every group that is not ticked, as a reviewer would after reading it. */
export async function confirmAll(session) {
  let d = session.reviewData();
  for (const g of d.confirm.groups.filter((x) => !x.confirmed)) d = await session.confirmHidden(g.id);
  return d;
}

/** The same in the app window: open the Confirm tab and tick each group. */
export async function confirmAllInWindow(page) {
  await page.click('[data-tab="confirm"]');
  for (let n = await page.locator('[data-cg]:not(:checked)').count(); n > 0; n = await page.locator('[data-cg]:not(:checked)').count()) {
    // The screen can still be redrawing from the double check, so a click may land on a box that is then replaced: try again.
    for (let tries = 0; ; tries++) {
      await page.locator('[data-cg]:not(:checked)').first().click();
      const fewer = await page.waitForFunction((before) => document.querySelectorAll('[data-cg]:not(:checked)').length < before, n, { timeout: 5000 }).then(() => true, () => false);
      if (fewer) break;
      if (tries === 4) throw new Error('A group on the Confirm tab would not tick');
    }
  }
}
