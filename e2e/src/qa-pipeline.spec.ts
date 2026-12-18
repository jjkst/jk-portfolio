import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

test.describe('QA Pipeline Demo', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('should display the pipeline hero and demo section', async ({ page }) => {
    await expect(page.locator('.pipeline-hero h1')).toContainText('disagree');
    await expect(page.locator('app-qa-pipeline')).toBeVisible();
  });

  test('should start on stage 1 with the sample inputs', async ({ page }) => {
    const stepper = page.locator('.stepper li');
    await expect(stepper).toHaveCount(6);
    await expect(stepper.nth(0)).toHaveClass(/active/);
    await expect(page.locator('.input-card')).toHaveCount(2);
  });

  test('should reveal the review gate after generating the flow', async ({ page }) => {
    await page.getByRole('button', { name: 'Generate the use-case flow' }).click();

    await expect(page.locator('.doc-preview')).toBeVisible();
    await expect(page.locator('.doc-preview')).toContainText('Booking — Use-Case Flow');
    await expect(page.locator('.doc-preview')).toContainText('Documents vs. Implementation');
    await expect(page.locator('.doc-preview')).toContainText('## Actors');
    await expect(page.locator('.doc-preview')).toContainText('```mermaid');
    await expect(page.locator('.chip-warn')).toContainText('2 open conflicts');
    await expect(page.locator('.doc-meta')).toContainText('5 use cases');
    await expect(page.locator('.doc-meta')).toContainText('16 main-flow steps');
    await expect(page.locator('.stepper li').nth(1)).toHaveClass(/active/);
  });

  test('should round-trip the doc and generate an ADO-shaped CSV', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Generate the use-case flow' }).click();

    // Download the markdown the way a reviewer would.
    const mdDownload = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /UseCaseFlow_Booking\.md/ }).click(),
    ]).then(([download]) => download);

    const mdPath = path.join(os.tmpdir(), `pw-${testInfo.workerIndex}-UseCaseFlow_Booking.md`);
    await mdDownload.saveAs(mdPath);
    expect(fs.readFileSync(mdPath, 'utf8')).toContain('**Main flow**');

    // Re-upload it as the reviewed copy.
    await page.locator('.file-drop input[type="file"]').setInputFiles(mdPath);

    // One test case per use case in the sample doc.
    await expect(page.locator('.case')).toHaveCount(5);
    await expect(page.locator('.stage-note')).toContainText('5');

    // UC1: a set-up step plus its 5 main-flow steps, each keeping its actor and its own result.
    const uc1 = page.locator('.case').first();
    await expect(uc1.locator('tbody tr')).toHaveCount(6);
    await expect(uc1.locator('tbody tr').nth(2)).toContainText('The customer picks 15 Jan');
    await expect(uc1.locator('tbody tr').nth(2)).toContainText('Only Website Audit is offered');
    await expect(uc1.locator('tbody tr').nth(5)).toContainText('The owner opens Schedule Manager');
    await expect(uc1.locator('tbody tr').nth(5)).toContainText('The booking is listed for 15 Jan at 9 AM');
    await expect(page.locator('.case-steps').filter({ hasText: 'The action is accepted' })).toHaveCount(0);

    // Smoke scenario must come out as Priority 1, the rest as Priority 2.
    await expect(page.locator('.case').first().locator('.chip')).toHaveText('Priority 1');
    await expect(page.locator('.case').nth(1).locator('.chip')).toHaveText('Priority 2');

    // Gherkin is present and tag-free (tags belong to the .feature file).
    const gherkin = await page.locator('.case').first().locator('.case-gherkin pre').innerText();
    expect(gherkin).toContain('Scenario: UC1: Customer books a service the owner published');
    expect(gherkin).toContain('When the owner opens Schedule Manager');
    expect(gherkin).toContain('Given ');
    expect(gherkin).toContain('When ');
    expect(gherkin).toContain('Then ');
    expect(gherkin).not.toContain('@Smoke');

    // The CSV itself.
    const csvDownload = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /TestCases_Booking\.csv/ }).click(),
    ]).then(([download]) => download);

    const csvPath = path.join(os.tmpdir(), `pw-${testInfo.workerIndex}-TestCases_Booking.csv`);
    await csvDownload.saveAs(csvPath);
    const csv = fs.readFileSync(csvPath, 'utf8');
    const lines = csv.split('\n');

    expect(lines[0]).toBe(
      'ID,Work Item Type,Title,Test Step,Step Action,Step Expected,Tags,Priority,Description'
    );

    // Parent row: empty ID, Work Item Type, Title, empty D-G, Priority, quoted Gherkin.
    expect(lines[1]).toMatch(/^,Test Case,UC1: Customer books a service the owner published,,,,UC1; smoke,1,"Scenario:/);

    // Step rows carry only Test Step / Step Action / Step Expected.
    const stepRow = lines.find(l => /^,,,1,/.test(l));
    expect(stepRow).toBeDefined();
    expect(stepRow!.endsWith(',,,')).toBe(true);

    // Five parent rows, one per use case.
    expect(lines.filter(l => l.startsWith(',Test Case,')).length).toBe(5);

    // No em dashes — Excel renders them as mojibake in its default encoding.
    expect(csv).not.toContain('—');
  });

  test('should generate a Reqnroll feature file from the test cases', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Generate the use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();

    await expect(page.locator('.stepper li').nth(3)).toHaveClass(/active/);
    await expect(page.locator('.stepper li').nth(2)).toHaveClass(/done/);

    const download = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Booking\.feature/ }).click(),
    ]).then(([d]) => d);
    expect(download.suggestedFilename()).toBe('Booking.feature');

    const featurePath = path.join(os.tmpdir(), `pw-${testInfo.workerIndex}-Booking.feature`);
    await download.saveAs(featurePath);
    const feature = fs.readFileSync(featurePath, 'utf8');
    const lines = feature.split('\n');

    // Header: provenance comment, feature tag, name, description from Purpose + Actors.
    expect(lines[0]).toMatch(/^# Generated from UseCaseFlow_Booking\.md/);
    expect(lines[1]).toBe('@booking');
    expect(lines[2]).toBe('Feature: Booking');
    expect(lines[4]).toMatch(/^How an owner and their customers use Ruku Bookings end to end.*disagree\.$/);
    expect(lines[5]).toBe('Actors: Owner, Customer, Guest');

    // One tagged scenario per use case.
    expect(lines.filter(l => l.startsWith('Scenario: UC')).length).toBe(5);
    const uc1 = lines.indexOf('Scenario: UC1: Customer books a service the owner published');
    expect(lines[uc1 - 1]).toBe('@UC1 @smoke');
    expect(lines[uc1 + 1]).toMatch(/^\tGiven the owner has launched Website Audit/);
    expect(lines[uc1 + 2]).toBe('\tWhen the customer opens Schedule Manager');
    expect(feature).toContain('@UC4 @regression');
    expect(feature).toContain('\tThen "Schedule Added Successfully!" is shown');

    // Steps are tab-indented; nothing leaks the markdown arrows or emphasis.
    expect(lines.filter(l => /^\s*(Given|When|Then) /.test(l)).every(l => l.startsWith('\t'))).toBe(true);
    expect(feature).not.toMatch(/→|\*\*/);

    await page.getByRole('button', { name: 'Back to the test cases' }).click();
    await expect(page.locator('.case')).toHaveCount(5);
  });

  test('should generate step definitions that bind every feature step', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Generate the use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();

    await expect(page.locator('.stepper li').nth(4)).toHaveClass(/active/);
    await expect(page.locator('.chip-ok')).toHaveText('every step binds exactly once');

    const download = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /BookingSteps\.cs/ }).click(),
    ]).then(([d]) => d);
    const csPath = path.join(os.tmpdir(), `pw-${testInfo.workerIndex}-BookingSteps.cs`);
    await download.saveAs(csPath);
    const cs = fs.readFileSync(csPath, 'utf8');

    // Framework shape: namespace, [Binding] sealed class, Reqnroll attributes.
    expect(cs).toContain('namespace PlaywrightReqnRollCSharp.Steps;');
    expect(cs).toContain('[Binding]\npublic sealed class BookingSteps');

    // One method covers both actors; quoted messages and times become parameters.
    expect(cs).toContain('[When(@"^the (owner|customer|guest) opens Schedule Manager$")]');
    expect(cs).toContain('public Task WhenActorOpensScheduleManager(string actor)');
    expect(cs).toMatch(/\[Then\(@"\^""\(\[\^""\]\*\)"" is shown and the booking appears in their list\$"\)\]/);

    // Method names are unique, and the chip's count matches the file.
    const methods = [...cs.matchAll(/public Task (\w+)\(/g)].map(m => m[1]);
    expect(new Set(methods).size).toBe(methods.length);
    await expect(page.locator('.doc-meta')).toContainText(`${methods.length} step definitions`);
    expect(cs.match(/throw new PendingStepException\(\);/g)!.length).toBe(methods.length);
  });

  test('should generate page objects from the extracted source map', async ({ page }) => {
    await page.getByRole('button', { name: 'Generate the use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();
    await page.getByRole('button', { name: 'Generate the page objects' }).click();

    await expect(page.locator('.stepper li').nth(5)).toHaveClass(/active/);
    await expect(page.locator('.file-tab')).toHaveText([
      'LoginPage.cs', 'ServiceManagerPage.cs', 'AvailabilityManagerPage.cs', 'ScheduleManagerPage.cs', 'NotificationsPage.cs'
    ]);
    await expect(page.locator('.doc-meta')).toContainText('5 page objects');

    // Schedule Manager: opened by its feature tab; fields, grids, buttons and cards cite their source line.
    await page.getByRole('tab', { name: 'ScheduleManagerPage.cs' }).click();
    const code = page.locator('.steps-preview');
    await expect(code).toContainText('public class ScheduleManagerPage(PlaywrightContext context) : BasePage(context)');
    await expect(code).toContainText('// components/schedule-manager/schedule-manager.component.html:55');
    await expect(code).toContainText('private ILocator ChooseADateField => _page.GetByRole(AriaRole.Textbox, new() { Name = "Choose a date", Exact = true });');
    await expect(code).toContainText('private ILocator ContactNameField => _page.GetByLabel("Contact Name");');
    await expect(code).toContainText('public async Task PickService(string option)');
    await expect(code).toContainText('public async Task ClickAddSchedule()');
    await expect(code).toContainText('public async Task DeleteCard(string cardText)');

    // Login: opened by route, and its Register link is matched by text (no href, no link role).
    await page.getByRole('tab', { name: 'LoginPage.cs' }).click();
    await expect(code).toContainText('new Uri(new Uri(Hooks.Url), "login")');
    await expect(code).toContainText('_page.GetByText("Register", new() { Exact = true })');

    // Toast messages come from the components' showToast() calls.
    await page.getByRole('tab', { name: 'NotificationsPage.cs' }).click();
    await expect(code).toContainText('"Schedule Added Successfully!"');
    await expect(code).toContainText('"Availability Dates collide with existing availability."');
    await expect(code).toContainText('Shown instead:');

    // Nothing is dropped silently.
    await page.locator('.skipped summary').click();
    await expect(page.locator('.skipped li')).toHaveCount(6);
    await expect(page.locator('.skipped')).toContainText('label is built at runtime');
  });

  test('should reject a file with no use cases', async ({ page }) => {
    await page.getByRole('button', { name: 'Generate the use-case flow' }).click();

    const emptyPath = path.join(os.tmpdir(), 'pw-empty-doc.md');
    fs.writeFileSync(emptyPath, '# Booking\n\nNothing useful here.\n');

    await page.locator('.file-drop input[type="file"]').setInputFiles(emptyPath);

    await expect(page.locator('.error')).toContainText('No use cases found');
    await expect(page.locator('.case')).toHaveCount(0);
  });
});
