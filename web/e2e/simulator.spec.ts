import { expect, test, type Download, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

async function download(page: Page, label: string): Promise<Buffer> {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', {name: label, exact:true}).click();
  const file: Download = await pending;
  expect(await file.failure()).toBeNull();
  return readFile((await file.path())!);
}

test('baseline playback, daily KPI, and reproducible file exports', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const scenario = page.getByLabel('Scenario preset');
  await scenario.selectOption('basic_200');
  const finished = page.waitForResponse(r => r.url().includes('/api/simulate') && r.request().method() === 'POST');
  await page.getByRole('button', {name:'Run',exact:true}).click();
  const answer = await (await finished).json();
  await page.getByRole('button', {name:'Jump to end'}).click();
  const sick = page.getByRole('article').filter({has: page.getByRole('heading',{name:'Sick now'})});
  await expect(sick.locator('strong')).toHaveText(answer.metrics.final_S.toLocaleString('en-US',{maximumFractionDigits:2}));
  await expect(page.getByLabel('Playback day')).toHaveValue('200');
  await page.getByRole('button',{name:'Previous day'}).click();
  await expect(page.getByLabel('Playback day')).toHaveValue('199');
  await page.getByText('Files', {exact:true}).click();
  const csvBytes = await download(page, 'Export CSV');
  expect(csvBytes.subarray(0,3).toString('hex')).toBe('efbbbf');
  const csv = csvBytes.subarray(3).toString();
  expect(csv).toContain('# parameters=');
  const data = csv.trim().split(/\r?\n/).filter(line => !line.startsWith('#'));
  expect(data).toHaveLength(202);
  expect(data.at(-1)).toMatch(/^200,/);
  await page.getByLabel('Export or inspect human compartments').click();
  const png = await download(page,'Download PNG · dark');
  expect(png.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.includes(Buffer.from('iTXt'))).toBe(true);
  await page.getByLabel('Export or inspect human compartments').click();
  const svg = (await download(page,'Download SVG · light')).toString();
  expect(svg).toMatch(/<svg\b/);
  expect(svg).toContain('<metadata');
  expect(svg).toContain('Poppins');
  await page.getByText('Files', {exact:true}).click();
  const json = await download(page,'Save scenario');
  expect(JSON.parse(json.toString()).params.T).toBe(200);
  await scenario.selectOption('basic_2000');
  await page.getByLabel('Scenario JSON file').setInputFiles({name:'saved.json',mimeType:'application/json',buffer:json});
  await expect(scenario).toHaveValue('basic_200');
  expect(errors).toEqual([]);
});

test('comparison, parameter sweep and daily table', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Scenario preset').selectOption('itn60_2000');
  const response = page.waitForResponse(r=>r.url().includes('/api/simulate') && r.request().method()==='POST');
  await page.getByRole('button',{name:'Run',exact:true}).click(); await response;
  await expect(page.getByRole('button',{name:'Pause',exact:true})).toBeEnabled();
  await page.getByRole('link',{name:'Compare',exact:true}).click();
  await expect(page.getByLabel('Comparison summary')).toContainText('$0.0469');
  const compareCSV = (await download(page,'Export comparison CSV')).toString();
  expect(compareCSV).toContain('12469'); // magnitude of the baseline-to-ITN difference
  await page.getByRole('link',{name:'Sensitivity',exact:true}).click();
  await page.getByLabel('Vary parameter').selectOption('kappa');
  await page.getByLabel('Values, separated by commas').fill('0.01, 0.02, 0.05');
  await page.getByRole('button',{name:'Run sweep'}).click();
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(4);
  expect((await download(page,'Export sweep CSV')).toString()).toContain('"final_I_share"');
  expect((await download(page,'SVG')).toString()).toContain('kappa');
  await page.getByRole('link',{name:'Results table'}).click();
  await page.getByLabel('Columns').selectOption('All series');
  await page.getByLabel('Go to day').fill('2000');
  await page.getByRole('button',{name:'Go',exact:true}).click();
  await expect(page.getByRole('rowheader',{name:'2000',exact:true})).toBeVisible();
});

test('keyboard access, local validation and accessible dashboard', async ({page, browserName}) => {
  await page.goto('/');
  await expect(page.getByLabel('Playback day')).toHaveValue('200');
  await page.evaluate(()=>document.body.focus());
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByLabel('Playback day')).toHaveValue('199');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Playback day')).toHaveValue('200');
  await page.getByRole('button',{name:'Parameters',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Parameters'});
  const horizon=dialog.getByLabel('Run length',{exact:true});
  await horizon.fill('0');
  await expect(horizon).toHaveAttribute('aria-invalid','true');
  await horizon.fill('200');
  await expect(horizon).toHaveAttribute('aria-invalid','false');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.evaluate(()=>document.fonts.ready);
  expect(await page.evaluate(()=>document.fonts.check('16px Poppins'))).toBe(true);
  // Run the automated WCAG audit in Chromium. The role/keyboard checks above run in every engine.
  if (browserName === 'chromium') {
    const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
    expect(audit.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  }
});
