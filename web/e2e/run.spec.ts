import { expect, test, type Browser, type Page } from '@playwright/test';
import { actAs, PEOPLE, type Person } from './wallet';

async function as(browser: Browser, who: Person, path: string, newHere?: 'yes' | 'no'): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await actAs(page, who, newHere);
  await page.goto(path);
  await page.getByRole('button', { name: 'Connect Test wallet' }).click();
  return page;
}
const done = (page: Page, text: string | RegExp) => expect(page.getByRole('status')).toHaveText(text);
/** One line of the form, by what is written in it: Quoted, Arrived, Short, In full. */
const row = (page: Page, who: string) => page.locator('.sheet tbody tr').filter({ hasText: who });
const cells = async (page: Page, who: string) => (await row(page, who).locator('td.num').allInnerTexts()).map((t) => t.trim());

test('a payment that moves nothing, seen by everyone who is part of it', async ({ browser }) => {
  // The payer gets test money, but not enough of it.
  const payer = await as(browser, 'payer', '#/money');
  await payer.getByRole('button', { name: 'Get 10,000 test USDC' }).click();
  await done(payer, 'You have 10,000 more test USDC.');
  await payer.getByLabel('Amount').fill('1,300');
  await payer.getByRole('button', { name: 'Make it private' }).click();
  await done(payer, '1,300.00 is private now.');
  await payer.getByRole('button', { name: 'Open it' }).click();
  await expect(payer.getByText('Your private balance is 1,300.00.')).toBeVisible();
  await payer.getByRole('button', { name: 'Allow it for 30 days' }).click();
  await done(payer, /^Allowed until/);

  // Two encrypted quotes.
  await payer.getByRole('link', { name: 'Open a run' }).last().click();
  const line = (n: number) => payer.getByRole('group', { name: `Line ${n}` });
  await line(1).getByLabel('Address').fill(PEOPLE.mara);
  await line(1).getByLabel('Name').fill('Mara');
  await line(1).getByLabel('Amount').fill('1,200');
  await line(2).getByLabel('Address').fill(PEOPLE.ines);
  await line(2).getByLabel('Name').fill('Ines');
  await line(2).getByLabel('Amount').fill('860');
  await payer.getByLabel('What this pays for').fill('Invoices of January');
  await payer.getByRole('button', { name: 'Encrypt and open the run' }).click();
  await expect(payer).toHaveURL(/#\/run\/\d+$/);
  const run = new URL(payer.url()).hash;
  expect(await cells(payer, 'Mara')).toEqual(['', 'nothing sent', '', '']);
  await payer.getByRole('button', { name: 'Open what I can read' }).click();
  await expect.poll(() => cells(payer, 'Mara')).toEqual(['1,200.00', 'nothing sent', '1,200.00', 'no']);

  // Ines reads her own line, accepts it, and cannot read Mara's.
  const ines = await as(browser, 'ines', run);
  await ines.getByRole('button', { name: 'Accept this quote' }).click();
  await done(ines, 'You accepted the quote.');
  await ines.getByRole('button', { name: 'Open what I can read' }).click();
  await expect.poll(() => cells(ines, ', you')).toEqual(['860.00', 'nothing sent', '860.00', 'no']);
  expect(await cells(ines, 'line 1')).toEqual(['', 'nothing sent', '', '']);

  // Both payments go through. The second one moves nothing.
  for (const [who, sum] of [['Mara', '1200'], ['Ines', '860']] as const) {
    await payer.getByLabel('Or pay one line').selectOption({ label: who });
    await payer.locator('form', { hasText: 'Or pay one line' }).getByLabel('Amount').fill(sum);
    await payer.getByRole('button', { name: 'Pay this amount' }).click();
    await done(payer, 'The payment went through. See “Arrived” for what moved.');
  }
  await expect.poll(() => cells(payer, 'Mara')).toEqual(['1,200.00', '1,200.00', '0.00', 'yes']);
  await expect.poll(() => cells(payer, 'Ines')).toEqual(['860.00', '0.00', '860.00', 'no']);
  await expect(row(payer, 'Ines')).toContainText('1 went through');

  // Nobody else can see that.
  const outsider = await as(browser, 'outsider', run);
  await expect(outsider.getByText('This account was not given access to any amount.')).toBeVisible();
  expect(await cells(outsider, 'line 2')).toEqual(['', '', '', '']);
  await expect(outsider.getByRole('button', { name: 'Open what I can read' })).toHaveCount(0);

  // The public answer is no.
  await payer.getByRole('button', { name: 'Ask and publish' }).click();
  await done(payer, /^Published: not every line was paid in full/);
  await expect(outsider.locator('.stub .word')).toHaveText('No', { timeout: 30_000 });

  // An agent pays what is short, from topped-up money, inside a budget it cannot read.
  await payer.goto('#/money');
  await payer.getByLabel('Amount').fill('2,000');
  await payer.getByRole('button', { name: 'Make it private' }).click();
  await done(payer, '2,000.00 is private now.');
  await payer.goto(run);
  await payer.getByLabel('Agent’s address').fill(PEOPLE.agent);
  await payer.getByLabel('Budget').fill('1,000');
  await payer.getByRole('button', { name: 'Give this budget' }).click();
  await done(payer, 'The agent can pay now.');
  const agent = await as(browser, 'agent', run);
  await expect(agent.getByText('You may pay these lines and can open none of them.')).toBeVisible();
  await agent.getByRole('button', { name: 'Pay what is short on both lines' }).click();
  await done(agent, /^Done\./);
  expect(await cells(agent, 'line 2')).toEqual(['', '', '', '']);
  await expect.poll(() => cells(ines, ', you'), { timeout: 40_000 }).toEqual(['860.00', '860.00', '0.00', 'yes']);
  await payer.getByRole('button', { name: 'Open what is left of the budget' }).click();
  await expect(payer.getByText('140.00 left')).toBeVisible({ timeout: 30_000 });

  // Yes, and the auditor sees two totals and no line.
  await payer.getByRole('button', { name: 'Ask and publish' }).click();
  await done(payer, 'Published: every line was paid in full.');
  await payer.getByLabel('Totals only, to an auditor').fill(PEOPLE.auditor);
  await payer.getByRole('button', { name: 'Share the totals' }).click();
  await done(payer, /^The auditor can open/);
  const auditor = await as(browser, 'auditor', run);
  await auditor.getByRole('button', { name: 'Open what I can read' }).click();
  await expect.poll(async () => (await auditor.locator('.sheet tfoot td.num').allInnerTexts()).map((t) => t.trim())).toEqual(['2,060.00', '2,060.00']);
  expect(await cells(auditor, 'line 1')).toEqual(['', '', '', '']);
  await expect(auditor.locator('.stub .word')).toHaveText('Yes');

  // Ines proves "at least 800" to the auditor, and only to the auditor.
  await ines.getByLabel('At least').fill('800');
  await ines.getByLabel('To this account').fill(PEOPLE.auditor);
  await ines.getByRole('button', { name: 'Prove it' }).click();
  await done(ines, 'The proof is ready.');
  const proof = new URL((await ines.getByText('Send them this page').getByRole('link').getAttribute('href'))!, ines.url()).hash;
  await auditor.goto(proof);
  await auditor.getByRole('button', { name: 'Open the answer' }).click();
  await expect(auditor.locator('.stub .word')).toHaveText('Yes');
  await expect(auditor.locator('li', { hasText: `${PEOPLE.payer.slice(0, 6)}` })).toContainText('one line on run 1');
  await outsider.goto(proof);
  await expect(outsider.getByText('This account cannot open it.')).toBeVisible();
});

test('says what is wrong before anything is sent', async ({ browser }) => {
  const page = await as(browser, 'mara', '#/new');
  await page.getByRole('button', { name: 'Encrypt and open the run' }).click();
  await expect(page.getByText('Fill in at least one line.')).toBeVisible();
  const first = page.getByRole('group', { name: 'Line 1' });
  await first.getByLabel('Address').fill('0x123');
  await first.getByLabel('Amount').fill('lots');
  await expect(first.getByText('This is not an address.')).toBeVisible();
  await expect(first.getByText('Enter an amount, such as 1,250.50.')).toBeVisible();
  await first.getByLabel('Address').fill(PEOPLE.mara);
  await expect(first.getByText('You cannot pay yourself.')).toBeVisible();
  await page.goto('#/run/9999');
  await expect(page.getByText('There is no run with that number.')).toBeVisible();
});

test('a wallet that has never seen the network', async ({ browser }) => {
  const willing = await as(browser, 'outsider', '#/money', 'yes');
  await willing.getByRole('button', { name: 'Get 10,000 test USDC' }).click();
  await done(willing, 'You have 10,000 more test USDC.');

  const unwilling = await as(browser, 'outsider', '#/money', 'no');
  await unwilling.getByRole('button', { name: 'Get 10,000 test USDC' }).click();
  await expect(unwilling.getByText('You declined the current wallet request. Earlier submitted transactions, if any, remain in the transaction history.')).toBeVisible();
});
