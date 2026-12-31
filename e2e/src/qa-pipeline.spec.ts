import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

test.describe('QA Pipeline Demo', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/project/9');
  });

  test('should show the demo on the QA pipeline project page, with the pitch and README', async ({ page }) => {
    await expect(page.locator('.project-header h1')).toHaveText('QA Pipeline: Use-Case Flow to Automation');
    await expect(page.locator('app-qa-pipeline')).toBeVisible();
    await expect(page.locator('.why-gate h2')).toHaveText('Why the use-case flow is the whole point');
    await expect(page.locator('.why-gate')).toContainText('one booking per slot');
    await expect(page.locator('#plans')).toHaveCount(0);
    await expect(page.locator('.readme-section')).toBeVisible();
    await expect(page.locator('.hero-image')).toHaveAttribute('src', /qa-pipeline\.svg$/);
  });

  test('should list the QA pipeline first among the test automation projects', async ({ page }) => {
    await page.goto('/projects');
    await expect(page.locator('.card-grid mat-card-title').first()).toHaveText('QA Pipeline: Use-Case Flow to Automation');
  });

  test('should start on stage 1 with the sample inputs', async ({ page }) => {
    const stepper = page.locator('.stepper li');
    await expect(stepper).toHaveCount(8);
    await expect(stepper.nth(0)).toHaveClass(/active/);
    await expect(page.locator('.input-card')).toHaveCount(2);
  });

  test('should reveal the review gate after generating the flow', async ({ page }) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();

    await expect(page.locator('.doc-preview')).toBeVisible();
    await expect(page.locator('.doc-preview')).toContainText('Booking — Use-Case Flow');
    await expect(page.locator('.doc-preview')).toContainText('Documents vs. Implementation');
    await expect(page.locator('.doc-preview')).toContainText('## Actors');
    await expect(page.locator('.doc-preview')).toContainText('```mermaid');
    await expect(page.locator('.chip-warn')).toContainText('2 open conflicts');

    // A toast says what just happened and what to do next.
    const toast = page.locator('.toast').last();
    await expect(toast).toContainText('Sample use-case flow loaded');
    await expect(toast).toContainText('5 use cases, 16 main-flow steps');
    await toast.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.locator('.toast')).toHaveCount(0);
    await expect(page.locator('.doc-meta')).toContainText('5 use cases');
    await expect(page.locator('.doc-meta')).toContainText('16 main-flow steps');
    await expect(page.locator('.stepper li').nth(1)).toHaveClass(/active/);
  });

  test('should round-trip the doc and generate an ADO-shaped CSV', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();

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

  test('should generate the UI and API feature files from the use-case flow', async ({ page }, testInfo) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();

    await expect(page.locator('.stepper li').nth(3)).toHaveClass(/active/);
    await expect(page.locator('.stepper li').nth(2)).toHaveClass(/done/);
    await expect(page.locator('.file-tab')).toHaveText(['Booking.feature', 'booking-api.feature']);

    const save = async (name: string) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: new RegExp(name.replace(/\./g, '\\.')) }).click()]);
      expect(download.suggestedFilename()).toBe(name);
      const file = path.join(os.tmpdir(), `pw-${testInfo.workerIndex}-${name}`);
      await download.saveAs(file);
      return fs.readFileSync(file, 'utf8');
    };

    // UI journeys: one tagged scenario per use case, from its main flow.
    const feature = await save('Booking.feature');
    const lines = feature.split('\n');
    expect(lines[0]).toMatch(/^# Generated from UseCaseFlow_Booking\.md/);
    expect(lines[1]).toBe('@booking');
    expect(lines[2]).toBe('Feature: Booking');
    expect(lines[4]).toMatch(/^How an owner and their customers use Ruku Bookings end to end.*disagree\.$/);
    expect(lines[5]).toBe('Actors: Owner, Customer, Guest');
    expect(lines.filter(l => l.startsWith('Scenario: UC')).length).toBe(5);
    const uc1 = lines.indexOf('Scenario: UC1: Customer books a service the owner published');
    expect(lines[uc1 - 1]).toBe('@UC1 @smoke');
    expect(lines[uc1 + 1]).toMatch(/^\tGiven the owner has launched Website Audit/);
    expect(lines[uc1 + 2]).toBe('\tWhen the customer opens Schedule Manager');
    expect(feature).toContain('\tThen "Schedule Added Successfully!" is shown');
    expect(lines.filter(l => /^\s*(Given|When|Then) /.test(l)).every(l => l.startsWith('\t'))).toBe(true);
    expect(feature).not.toMatch(/→|\*\*/);

    // API checks: one scenario per check, set up by its use case's preconditions.
    await page.getByRole('tab', { name: 'booking-api.feature' }).click();
    const api = await save('booking-api.feature');
    expect(api).toContain('Feature: Booking API');
    expect(api.split('\n').filter(l => l.startsWith('Scenario: UC')).length).toBe(10);
    expect(api).toContain('Scenario: UC4 API 2: Alice books Website Audit on 15 Jan at 9 AM, then Bob books Website Audit on 15 Jan at 9 AM');
    expect(api).toContain('\tThen the response is 409 SLOT_TAKEN');
    expect(api).toContain('\tWhen the guest lists the bookings');

    await page.getByRole('button', { name: 'Back to the test cases' }).click();
    await expect(page.locator('.case')).toHaveCount(5);
  });

  test('should generate step definitions in TypeScript for the UI and C# for the API', async ({ page }) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();

    await expect(page.locator('.stepper li').nth(4)).toHaveClass(/active/);
    await expect(page.locator('.doc-meta')).toContainText('UI: 37 steps · 32 definitions');
    await expect(page.locator('.doc-meta')).toContainText('API: 30 steps · 24 definitions');
    await expect(page.locator('.chip-ok')).toHaveText('every step binds exactly once');
    await expect(page.locator('.file-tab')).toHaveText(['booking.steps.ts', 'BookingApiSteps.cs']);

    // UI: playwright-bdd steps; one definition covers every actor; pending until step 6.
    const code = page.locator('.steps-preview');
    await expect(code).toContainText("import { Given, When, Then } from '../support/fixtures';");
    await expect(code).toContainText('When(/^the (owner|customer|guest) opens Schedule Manager$/, async ({ $test }, actor: string) => {');
    await expect(code).toContainText("$test.fixme(true, 'Pending: step 6 wires this to the page objects');");

    // API: Reqnroll steps in C#, pending until step 6.
    await page.getByRole('tab', { name: 'BookingApiSteps.cs' }).click();
    await expect(code).toContainText('namespace RukuServiceApi.AcceptanceTests.Steps;');
    await expect(code).toContainText('[When(@"^the (owner|customer|guest) lists the bookings$")]');
    await expect(code).toContainText('throw new PendingStepException();');
  });

  test('should generate page objects, an API client, and wire both suites', async ({ page }) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();
    await page.getByRole('button', { name: 'Generate the page objects' }).click();

    await expect(page.locator('.stepper li').nth(5)).toHaveClass(/active/);
    await expect(page.locator('.file-tab')).toHaveText([
      'login.page.ts', 'service-manager.page.ts', 'availability-manager.page.ts', 'schedule-manager.page.ts',
      'notifications.page.ts', 'pages.ts', 'booking.steps.ts', 'RukuApi.cs', 'BookingApiSteps.cs'
    ]);
    await expect(page.locator('.doc-meta')).toContainText('5 page objects');

    // Page objects (TypeScript): each locator cites its template line.
    await page.getByRole('tab', { name: 'schedule-manager.page.ts' }).click();
    const code = page.locator('.steps-preview');
    await expect(code).toContainText('export class ScheduleManagerPage extends BasePage {');
    await expect(code).toContainText('// components/schedule-manager/schedule-manager.component.html:55 (required)');
    await expect(code).toContainText("private get chooseADateField(): Locator { return this.page.getByRole('textbox', { name: 'Choose a date', exact: true }); }");
    await expect(code).toContainText('async pickService(option: string): Promise<void> {');
    await expect(code).toContainText('async deleteCard(cardText: string): Promise<void> {');
    await page.getByRole('tab', { name: 'login.page.ts' }).click();
    await expect(code).toContainText("await this.page.goto('/login');");
    await expect(code).toContainText("this.page.locator('app-login .toggle-mode').getByText('Register', { exact: true })");
    await page.getByRole('tab', { name: 'notifications.page.ts' }).click();
    await expect(code).toContainText("'Schedule Added Successfully!',");
    await expect(code).toContainText('Shown instead:');

    // UI steps wired to the page objects.
    await expect(page.locator('.doc-meta')).toContainText('19 of 32 step bodies wired');
    await expect(page.locator('.doc-meta')).toContainText('13 need a person');
    await expect(page.locator('.gaps')).toHaveCount(0);
    await page.getByRole('tab', { name: 'booking.steps.ts' }).click();
    await expect(code).toContainText('await actors.as(actor);\n  await ui.schedule.open();');
    await expect(code).toContainText('await ui.schedule.fillContactName(actors.displayName(actor));');
    await expect(code).toContainText("$test.fixme(true, 'Needs a person: set-up that spans several people and screens');");

    // API client (C#) from the controllers, and API steps wired to it.
    await expect(page.locator('.doc-meta')).toContainText('18 of 24 API step bodies wired');
    await page.getByRole('tab', { name: 'RukuApi.cs' }).click();
    await expect(code).toContainText('// Controllers/SchedulesController.cs:59 · POST api/schedules · AuthenticatedUser · body Schedule');
    await expect(code).toContainText('public Task<ApiResponse> PostSchedules(object body) => Send(HttpMethod.Post, "schedules", body);');
    await page.getByRole('tab', { name: 'BookingApiSteps.cs' }).click();
    await expect(code).toContainText('actors.Last = await actors.Api.PostAvailabilitiesTimeslots(new { date = ApiDate(Date(date2)), services = new[] { "Website Audit" } });');
    await expect(code).toContainText('Assert.AreEqual("SLOT_TAKEN", actors.Last.Code, actors.Last.Body);');

    // Nothing is dropped silently: pending bodies in both suites and left-out elements carry a reason.
    await page.locator('.skipped summary').first().click();
    await expect(page.locator('.skipped').first().locator('li')).toHaveCount(19);
    await page.locator('.skipped-ui summary').click();
    await expect(page.locator('.skipped-ui li')).toHaveCount(6);
  });

  test('should continue past page objects to the recorded run and the pull request for the fix', async ({ page }) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles('public/samples/UseCaseFlow_Booking.md');
    await expect(page.locator('.toast').last()).toContainText('5 test cases with 21 steps');
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();
    await expect(page.locator('.toast').last()).toContainText('Every step binds exactly once');
    await page.getByRole('button', { name: 'Generate the page objects' }).click();
    await expect(page.locator('.toast').last()).toContainText('19 of 32 step bodies now call them');

    // Step 7: both suites' recorded runs, labelled as recorded.
    await page.getByRole('button', { name: 'See it run against the app' }).click();
    await expect(page.locator('.stepper li').nth(6)).toHaveClass(/active/);
    await expect(page.locator('.recorded')).toContainText('Recorded run, 2026-12-18');
    await expect(page.locator('.not-run')).toHaveCount(0);   // the uploaded flow is the sample the run used

    // Coverage: each use case traced from the flow to its results, with the gaps listed.
    const coverage = page.locator('table.coverage tbody tr');
    await expect(coverage).toHaveCount(5);
    await expect(coverage.filter({ hasText: 'UC1' })).toContainText('5 steps → 6');
    await expect(coverage.filter({ hasText: 'UC2' })).toContainText('fail');
    await expect(page.locator('.gaps-list')).toContainText('UC4 alternate flow has no UI journey');
    await expect(page.locator('.gaps-list')).toContainText('UC5 API check fails: A customer adds a window → 403');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /coverage\.md/ }).click()]);
    const file = path.join(os.tmpdir(), 'pw-coverage.md');
    await download.saveAs(file);
    const md = fs.readFileSync(file, 'utf8');
    expect(md).toContain('# Coverage of UseCaseFlow_Booking.md');
    expect(md).toContain('5 use cases · 16 main-flow steps · 10 API checks');
    expect(md).toContain('- **UC4**: alternate flow has no UI journey');
    await expect(page.locator('.doc-meta')).toContainText('UI journeys: 4 of 5 pass');
    await expect(page.locator('.doc-meta')).toContainText('API checks: 8 of 10 pass');
    await expect(page.locator('table.report').first()).toContainText('never says the customer enters their name');
    await expect(page.locator('.findings li[data-status="decided"]')).toContainText('Who manages availability');
    await expect(page.locator('.findings')).not.toContainText('a decision for the owner');
    await expect(page.locator('.results li[data-status="fail"]')).toHaveCount(3);
    await expect(page.locator('.toast').last()).toContainText('UI journeys: 4 of 5 pass; API checks: 8 of 10 pass');

    // Step 8: the fix, before and after, ending in a pull request. Nothing here merges.
    await page.getByRole('button', { name: 'See the fix as a pull request' }).click();
    await expect(page.locator('.stepper li').nth(7)).toHaveClass(/active/);
    await expect(page.locator('.recorded')).toContainText('Recorded run, 2026-12-22');
    await expect(page.locator('.diff')).toContainText('Property("Id").CurrentValue = id');
    const rows = page.locator('.before-after tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('5 of 5 pass');
    await expect(rows.nth(1)).toContainText('9 of 10 pass');
    await expect(page.locator('.checks li.ok')).toHaveCount(3);
    await expect(page.locator('.still-open')).toContainText('UC5');
    await expect(page.locator('.still-open')).toContainText('decided separately');
    await expect(page.locator('.checks')).toContainText('UC5 still fails, on purpose in this demo');
    await expect(page.getByRole('link', { name: /Open the pull request/ }))
      .toHaveAttribute('href', 'https://github.com/jjkst/RukuApiService/pull/1');
    await expect(page.getByRole('button', { name: 'Merge', exact: true })).toHaveCount(0);
    await expect(page.locator('.toast').last()).toContainText('The pipeline stops here');
  });

  test('should flag a form the flow submits with a required field empty, before anything runs', async ({ page }) => {
    // The original UC1 flow never said the customer enters their name; Contact Name is required.
    const sample = fs.readFileSync('public/samples/UseCaseFlow_Booking.md', 'utf8');
    const withoutName = sample.replace('Customer enters their name, picks 9 AM', 'Customer picks 9 AM');
    expect(withoutName).not.toBe(sample);
    const docPath = path.join(os.tmpdir(), 'pw-flow-without-name.md');
    fs.writeFileSync(docPath, withoutName);

    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles(docPath);
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();
    await page.getByRole('button', { name: 'Generate the page objects' }).click();

    await expect(page.locator('.gaps')).toContainText('UC1: Add Schedule is clicked, but Contact Name is never filled');
    await expect(page.locator('.doc-meta')).toContainText('1 required field never filled');
    await expect(page.locator('.toast').last()).toContainText('a required field empty: fix the use-case flow');
  });

  test('should say when the uploaded flow differs from the one the recorded run used', async ({ page }) => {
    // One reworded step in UC1, and a new UC6.
    const sample = fs.readFileSync('public/samples/UseCaseFlow_Booking.md', 'utf8');
    const edited = sample
      .replace('3. Customer picks Website Audit →', '3. Customer taps Website Audit →')
      .replace('## Documents vs. Implementation', `## UC6 — Customer books two slots on one day

**Preconditions:** the customer has a 9 AM booking on 15 Jan for Website Audit.

**Main flow**
1. Customer picks 15 Jan and Website Audit → only 10 AM is offered.

---

## Documents vs. Implementation`);
    expect(edited).not.toBe(sample);
    const docPath = path.join(os.tmpdir(), 'pw-flow-edited.md');
    fs.writeFileSync(docPath, edited);

    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();
    await page.locator('.file-drop input[type="file"]').setInputFiles(docPath);
    await page.getByRole('button', { name: 'Generate the feature file' }).click();
    await page.getByRole('button', { name: 'Generate the step definitions' }).click();
    await page.getByRole('button', { name: 'Generate the page objects' }).click();
    await page.getByRole('button', { name: 'See it run against the app' }).click();

    await expect(page.locator('.not-run')).toContainText('This run was recorded for the sample flow.');
    await expect(page.locator('.not-run')).toContainText('Your flow adds UC6 and changes 1 step in UC1');
    await expect(page.locator('.toast').last()).toContainText('This run was recorded for the sample flow');
    await expect(page.locator('table.coverage tbody tr').filter({ hasText: 'UC6' })).toContainText('not run');
    await expect(page.locator('.gaps-list')).toContainText('UC6 new: not run yet');
    await expect(page.locator('.gaps-list')).toContainText('UC1 changed since the run: not run');

    await page.getByRole('button', { name: 'See the fix as a pull request' }).click();
    await expect(page.locator('.checks li').nth(2)).toContainText('not verified for your flow');
    await expect(page.locator('app-qa-fix-pr .not-run')).toContainText("Your flow's changes haven't been run");
  });

  test('should reject a file with no use cases', async ({ page }) => {
    await page.getByRole('button', { name: 'Load the sample use-case flow' }).click();

    const emptyPath = path.join(os.tmpdir(), 'pw-empty-doc.md');
    fs.writeFileSync(emptyPath, '# Booking\n\nNothing useful here.\n');

    await page.locator('.file-drop input[type="file"]').setInputFiles(emptyPath);

    await expect(page.locator('.error')).toContainText('No use cases found');
    await expect(page.locator('.case')).toHaveCount(0);
  });
});
