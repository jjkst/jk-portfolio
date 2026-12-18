import { Component, Inject, PLATFORM_ID, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/** One numbered main-flow step, as the author wrote it: "Actor does X → what they see". */
interface FlowStep {
  when: string;
  then: string;
}

interface UseCase {
  id: string;
  title: string;
  preconditions: string;
  depth: string;
  priority: number;
  flow: FlowStep[];
}

interface TestStep {
  action: string;
  expected: string;
}

interface TestCase {
  id: string;
  tags: string[];
  title: string;
  priority: number;
  gherkin: string;
  steps: TestStep[];
}

/** A step as it appears in the feature file. */
interface FeatureStep {
  keyword: string;
  text: string;
  useCase: string;
}

/** One Reqnroll step definition: a regex that binds one or more feature steps. */
interface StepBinding {
  keyword: string;
  pattern: string;
  method: string;
  params: string[];
  examples: string[];
  useCases: string[];
}

/** The UI map scripts/extract-ui-map.mjs builds from the Ruku Bookings source. */
interface UiItem { text: string; source: string; }
interface UiField { label: string; control: string; type: string; source: string; }
interface UiGrid { label: string; css: string; source: string; }
interface UiScreen {
  name: string;
  title: string;
  open: { tab?: string; route: string; source?: string } | null;
  fields: UiField[];
  optionGrids: UiGrid[];
  buttons: UiItem[];
  links: UiItem[];
  cardList: { actions: string[]; source: string } | null;
  messages: UiItem[];
  skipped: { what: string; why: string; source: string }[];
}
interface UiMap {
  app: string;
  extractedFrom: string;
  toast: { css: string; source: string };
  screens: UiScreen[];
}

interface PageObjectFile {
  name: string;
  code: string;
  locators: number;
}

const MONTHS = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
/** Matches PlaywrightReqnRollCSharp, so the generated file drops into that framework. */
const STEPS_NAMESPACE = 'PlaywrightReqnRollCSharp.Steps';

const PAGES_NAMESPACE = 'PlaywrightReqnRollCSharp.PageObjects.Booking';
const SAMPLE_UI_MAP = '/samples/ruku-bookings.ui.json';

const SAMPLE_DOC = '/samples/UseCaseFlow_Booking.md';
const DOC_NAME = 'UseCaseFlow_Booking.md';
const CSV_NAME = 'TestCases_Booking.csv';

@Component({
  selector: 'app-qa-pipeline',
  standalone: true,
  templateUrl: './qa-pipeline.component.html',
  styleUrl: './qa-pipeline.component.scss'
})
export class QaPipelineComponent {
  /** 1 input, 2 review gate, 3 test cases, 4 feature file, 5 step definitions, 6 page objects */
  readonly stage = signal(1);
  readonly mining = signal(false);
  readonly doc = signal('');
  readonly uploadedName = signal('');
  readonly parseError = signal('');
  readonly testCases = signal<TestCase[]>([]);
  readonly featureName = signal('');
  readonly featureDescription = signal<string[]>([]);
  readonly actorRoles = signal<string[]>([]);
  readonly uiMap = signal<UiMap | null>(null);
  readonly loadingPages = signal(false);
  readonly selectedPage = signal(0);

  readonly csv = computed(() => this.toCsv(this.testCases()));
  readonly feature = computed(() => this.toFeature(this.testCases()));
  readonly featureFile = computed(() => `${this.featureName().replace(/[^A-Za-z0-9]+/g, '') || 'UseCases'}.feature`);

  readonly featureSteps = computed(() => this.toFeatureSteps(this.testCases()));
  readonly bindings = computed(() => this.toBindings(this.featureSteps()));
  readonly bindingCheck = computed(() => this.checkBindings(this.featureSteps(), this.bindings()));
  readonly stepsClass = computed(() => this.featureFile().replace(/\.feature$/, 'Steps'));
  readonly stepsFile = computed(() => `${this.stepsClass()}.cs`);
  readonly stepsCs = computed(() => this.toStepsCs(this.bindings()));

  readonly pageObjects = computed(() => {
    const map = this.uiMap();
    return map ? this.toPageObjects(map) : [];
  });
  readonly currentPage = computed<PageObjectFile | null>(() => this.pageObjects()[this.selectedPage()] ?? null);
  readonly locatorCount = computed(() => this.pageObjects().reduce((n, p) => n + p.locators, 0));
  readonly skippedUi = computed(() =>
    (this.uiMap()?.screens ?? []).flatMap(s => s.skipped.map(k => ({ ...k, screen: s.name })))
  );

  // Review-gate counts, read from the document itself so the chips can't drift from it.
  readonly docName = DOC_NAME;
  readonly csvName = CSV_NAME;
  readonly useCases = computed(() => this.parseUseCases(this.doc()));
  readonly useCaseCount = computed(() => this.useCases().length);
  readonly flowStepCount = computed(() => this.useCases().reduce((n, u) => n + u.flow.length, 0));
  readonly conflictCount = computed(() =>
    this.doc().split(/\r?\n/).filter(l => l.trim().startsWith('|') && l.includes('⚠ CONFLICT')).length
  );
  readonly stepCount = computed(() =>
    this.testCases().reduce((n, tc) => n + tc.steps.length, 0)
  );

  private readonly isBrowser: boolean;

  constructor(@Inject(PLATFORM_ID) platformId: Object) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  // ── Step 1 → 2 ───────────────────────────────────────────
  async mineUseCaseFlow(): Promise<void> {
    if (!this.isBrowser || this.mining()) return;

    this.mining.set(true);
    try {
      const response = await fetch(SAMPLE_DOC);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.doc.set(await response.text());
      this.stage.set(2);
    } catch {
      this.parseError.set('Could not load the sample document. Refresh and try again.');
    } finally {
      this.mining.set(false);
    }
  }

  downloadDoc(): void {
    this.download(this.doc(), DOC_NAME, 'text/markdown');
  }

  // ── Step 2 → 3 ───────────────────────────────────────────
  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.parseError.set('');
    this.uploadedName.set(file.name);

    const text = await file.text();
    const useCases = this.parseUseCases(text);

    if (useCases.length === 0) {
      this.parseError.set(
        'No use cases found. The reviewed file must keep its "## UC1 — …" sections, each with a ' +
        'numbered **Main flow** — they are the contract between the two steps.'
      );
      this.testCases.set([]);
      return;
    }

    this.testCases.set(useCases.map(u => this.toTestCase(u)));
    this.readFeatureHeader(text);
    this.actorRoles.set(this.parseActors(text).map(a => a.toLowerCase()));
    this.stage.set(3);
    input.value = '';
  }

  downloadCsv(): void {
    this.download(this.csv(), CSV_NAME, 'text/csv');
  }

  // ── Step 3 → 4 ───────────────────────────────────────────
  generateFeature(): void {
    if (this.testCases().length > 0) this.stage.set(4);
  }

  backToTestCases(): void {
    this.stage.set(3);
  }

  downloadFeature(): void {
    this.download(this.feature(), this.featureFile(), 'text/plain');
  }

  // ── Step 4 → 5 ───────────────────────────────────────────
  generateSteps(): void {
    if (this.testCases().length > 0) this.stage.set(5);
  }

  backToFeature(): void {
    this.stage.set(4);
  }

  downloadSteps(): void {
    this.download(this.stepsCs(), this.stepsFile(), 'text/plain');
  }

  // ── Step 5 → 6 ───────────────────────────────────────────
  async generatePageObjects(): Promise<void> {
    if (!this.isBrowser || this.loadingPages() || this.testCases().length === 0) return;

    this.loadingPages.set(true);
    this.parseError.set('');
    try {
      const response = await fetch(SAMPLE_UI_MAP);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.uiMap.set(await response.json());
      this.selectedPage.set(0);
      this.stage.set(6);
    } catch {
      this.parseError.set('Could not load the UI map extracted from the source. Refresh and try again.');
    } finally {
      this.loadingPages.set(false);
    }
  }

  backToSteps(): void {
    this.stage.set(5);
  }

  selectPage(index: number): void {
    this.selectedPage.set(index);
  }

  downloadPage(): void {
    const page = this.currentPage();
    if (page) this.download(page.code, page.name, 'text/plain');
  }

  reset(): void {
    this.stage.set(1);
    this.doc.set('');
    this.uploadedName.set('');
    this.parseError.set('');
    this.testCases.set([]);
    this.featureName.set('');
    this.featureDescription.set([]);
    this.actorRoles.set([]);
    this.uiMap.set(null);
    this.selectedPage.set(0);
  }

  // ── Parsing ──────────────────────────────────────────────
  /** Reads every "## UCn — title" section: its preconditions, depth and numbered main flow. */
  private parseUseCases(markdown: string): UseCase[] {
    const useCases: UseCase[] = [];
    const roles = this.parseActors(markdown);
    let current: UseCase | null = null;
    let inFlow = false;

    for (const raw of markdown.split(/\r?\n/)) {
      const line = raw.trim();

      const heading = /^##\s+(UC\d+)\s*[—–:-]\s*(.+)$/.exec(line);
      if (heading) {
        current = { id: heading[1], title: this.clean(heading[2]), preconditions: '', depth: 'regression', priority: 2, flow: [] };
        useCases.push(current);
        inFlow = false;
        continue;
      }
      if (!current) continue;
      if (/^#{1,2}\s/.test(line)) {                // next top-level section ends the use case
        current = null;
        continue;
      }

      const field = /^\*\*(Preconditions|Depth):\*\*\s*(.*)$/i.exec(line);
      if (field) {
        if (field[1].toLowerCase() === 'depth') {
          current.depth = /smoke/i.test(field[2]) ? 'smoke' : 'regression';
          current.priority = current.depth === 'smoke' ? 1 : 2;
        }
        else current.preconditions = this.clean(field[2]);
        continue;
      }
      if (/^\*\*Main flow\*\*/i.test(line)) {
        inFlow = true;
        continue;
      }

      const item = /^\d+\.\s+(.+)$/.exec(line);
      if (inFlow && item) {
        current.flow.push(this.toFlowStep(this.clean(item[1]), roles));
      } else if (inFlow && line && current.flow.length > 0) {
        inFlow = false;                             // the numbered list has ended
      }
    }

    return useCases.filter(u => u.flow.length > 0);
  }

  /** Feature name from the "# <Name> — Use-Case Flow" title; description from Purpose and Actors. */
  private readFeatureHeader(markdown: string): void {
    const lines = markdown.split(/\r?\n/).map(l => l.trim());

    const title = lines.find(l => /^#\s+/.test(l)) ?? '';
    this.featureName.set(
      this.clean(title.replace(/^#\s+/, '').replace(/\s*[—–-]\s*Use-Case Flow\s*$/i, '')) || 'Use cases'
    );

    const description: string[] = [];
    const purpose = lines.findIndex(l => /^##\s+Purpose\s*$/i.test(l));
    if (purpose !== -1) {
      const body: string[] = [];
      for (const l of lines.slice(purpose + 1)) {
        if (l.startsWith('#')) break;
        if (l.length === 0 && body.length > 0) break;   // first paragraph only
        if (l.length > 0) body.push(l);
      }
      const firstSentence = this.clean(body.join(' ')).split(/(?<=\.)\s+/)[0];
      if (firstSentence) description.push(firstSentence);
    }

    const actors = this.parseActors(markdown);
    if (actors.length > 0) description.push(`Actors: ${actors.join(', ')}`);

    this.featureDescription.set(description);
  }

  /** Actor names from the bold first column of the "## Actors" table (Owner, Customer, …). */
  private parseActors(markdown: string): string[] {
    const section = /^##\s+Actors\s*$([\s\S]*?)(?=^##\s)/m.exec(markdown)?.[1] ?? '';
    return [...section.matchAll(/^\|\s*\*\*([^*|]+)\*\*\s*\|/gm)].map(m => m[1].trim());
  }

  /**
   * The last arrow separates what the actor does from what they should see. A step that
   * starts with an actor role reads "the customer …", so one binding covers every actor.
   */
  private toFlowStep(text: string, roles: string[]): FlowStep {
    const parts = text.split(/\s+→\s+/).map(p => this.trimPeriod(p)).filter(p => p.length > 0);
    const when = this.theActor(parts.length < 2 ? this.trimPeriod(text) : parts.slice(0, -1).join(', then '), roles);
    return { when, then: parts.length < 2 ? '' : parts[parts.length - 1] };
  }

  private theActor(text: string, roles: string[]): string {
    const role = roles.find(r => text.startsWith(`${r} `));
    return role ? `the ${role.toLowerCase()}${text.slice(role.length)}` : text;
  }

  /** Strips markdown emphasis and backticks, collapses whitespace. */
  private clean(cell: string): string {
    return cell
      .replace(/`/g, '')
      .replace(/\*+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private trimPeriod(text: string): string {
    return text.trim().replace(/\.$/, '');
  }

  // ── Generation ───────────────────────────────────────────
  /** One test case per use case; each main-flow step keeps its actor and its own expected result. */
  private toTestCase(u: UseCase): TestCase {
    const steps: TestStep[] = [];
    if (u.preconditions) {
      steps.push({
        action: this.sentence(`Set up: ${u.preconditions}`),
        expected: 'The preconditions are in place'
      });
    }
    for (const s of u.flow) {
      steps.push({
        action: this.sentence(s.when),
        expected: s.then ? this.sentence(s.then) : 'The step completes without an error'
      });
    }

    const gherkin = [
      `Scenario: ${u.id}: ${u.title}`,
      ...(u.preconditions ? [`  Given ${this.trimPeriod(u.preconditions)}`] : []),
      ...u.flow.flatMap(s => [
        `  When ${s.when}`,
        `  Then ${s.then || 'the step completes without an error'}`
      ])
    ].join('\n');

    return { id: u.id, tags: [`@${u.id}`, `@${u.depth}`], title: `${u.id}: ${u.title}`, priority: u.priority, gherkin, steps };
  }

  private sentence(text: string): string {
    const t = this.trimPeriod(text);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // ── Feature file (Reqnroll: tags per scenario, tab-indented steps) ──
  private toFeature(cases: TestCase[]): string {
    if (cases.length === 0) return '';
    const name = this.featureName() || 'Use cases';
    const out: string[] = [
      `# Generated from ${this.uploadedName() || 'the reviewed use-case flow'}. Change the use-case flow and regenerate; don't edit by hand.`,
      `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      `Feature: ${name}`,
      ''
    ];
    if (this.featureDescription().length > 0) out.push(...this.featureDescription(), '');

    for (const tc of cases) {
      const [scenario, ...steps] = tc.gherkin.split('\n');
      out.push(tc.tags.join(' '), scenario, ...steps.map(st => `\t${st.trim()}`), '');
    }
    return out.join('\n');
  }

  // ── Step definitions (Reqnroll regex bindings, C#) ───────
  private toFeatureSteps(cases: TestCase[]): FeatureStep[] {
    return cases.flatMap(tc =>
      tc.gherkin.split('\n').slice(1).flatMap(line => {
        const m = /^\s*(Given|When|Then)\s+(.+)$/.exec(line);
        return m ? [{ keyword: m[1], text: m[2], useCase: tc.id }] : [];
      })
    );
  }

  /**
   * Turns a step into a regex: quoted text, times, dates and a leading actor become
   * parameters; everything else is matched literally.
   */
  private toPattern(text: string): { pattern: string; params: string[]; name: string } {
    const roles = this.actorRoles();
    const token = new RegExp(
      `"[^"]*"|\\b\\d{1,2}(?::\\d{2})? [AP]M\\b|\\b\\d{1,2} (?:${MONTHS})\\b` +
      (roles.length > 0 ? `|^the (?:${roles.join('|')})\\b` : ''),
      'g'
    );

    let pattern = '^';
    let name = '';
    const params: string[] = [];
    let last = 0;

    for (const m of text.matchAll(token)) {
      const literal = text.slice(last, m.index);
      pattern += this.escapeRegex(literal);
      name += literal;

      const value = m[0];
      let param: string;
      if (value.startsWith('"')) {
        pattern += '"([^"]*)"';
        param = 'message';
      } else if (/[AP]M$/.test(value)) {
        pattern += '(\\d{1,2}(?::\\d{2})? [AP]M)';
        param = 'time';
      } else if (value.startsWith('the ')) {
        pattern += `the (${roles.join('|')})`;
        param = 'actor';
      } else {
        pattern += `(\\d{1,2} (?:${MONTHS}))`;
        param = 'date';
      }
      params.push(param);
      name += ` ${param} `;
      last = m.index! + value.length;
    }

    const rest = text.slice(last);
    pattern += this.escapeRegex(rest) + '$';
    name += rest;

    return { pattern, params: this.uniqueNames(params), name };
  }

  private toBindings(steps: FeatureStep[]): StepBinding[] {
    const byKey = new Map<string, StepBinding>();
    const methods = new Set<string>();

    for (const step of steps) {
      const { pattern, params, name } = this.toPattern(step.text);
      const key = `${step.keyword} ${pattern}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.examples.includes(step.text) && existing.examples.length < 2) existing.examples.push(step.text);
        if (!existing.useCases.includes(step.useCase)) existing.useCases.push(step.useCase);
        continue;
      }

      let method = step.keyword + this.pascal(name);
      for (let i = 2; methods.has(method); i++) method = `${step.keyword}${this.pascal(name)}${i}`;
      methods.add(method);

      byKey.set(key, { keyword: step.keyword, pattern, method, params, examples: [step.text], useCases: [step.useCase] });
    }
    return [...byKey.values()];
  }

  /** The validator: every feature step must bind to exactly one step definition. */
  private checkBindings(steps: FeatureStep[], bindings: StepBinding[]) {
    const compiled = bindings.map(b => ({ keyword: b.keyword, re: new RegExp(b.pattern) }));
    let unbound = 0;
    let ambiguous = 0;
    for (const s of steps) {
      const n = compiled.filter(c => c.keyword === s.keyword && c.re.test(s.text)).length;
      if (n === 0) unbound++;
      else if (n > 1) ambiguous++;
    }
    return { steps: steps.length, bindings: bindings.length, unbound, ambiguous, ok: unbound === 0 && ambiguous === 0 };
  }

  private toStepsCs(bindings: StepBinding[]): string {
    if (bindings.length === 0) return '';
    const out: string[] = [
      `// Generated from ${this.featureFile()}. Every step in the feature binds to exactly one method below.`,
      '// Bodies stay pending until step 6 generates the page objects they call.',
      'using Reqnroll;',
      '',
      `namespace ${STEPS_NAMESPACE};`,
      '',
      '[Binding]',
      `public sealed class ${this.stepsClass()}`,
      '{'
    ];

    bindings.forEach((b, i) => {
      if (i > 0) out.push('');
      out.push(
        `    // ${b.useCases.join(', ')}: ${b.examples.join(' | ')}`,
        `    [${b.keyword}(@"${b.pattern.replace(/"/g, '""')}")]`,
        `    public Task ${b.method}(${b.params.map(p => `string ${p}`).join(', ')})`,
        '    {',
        '        throw new PendingStepException();',
        '    }'
      );
    });

    out.push('}', '');
    return out.join('\n');
  }

  // ── Page objects (C#, PlaywrightReqnRollCSharp layout) ───
  private toPageObjects(map: UiMap): PageObjectFile[] {
    return [...map.screens.map(s => this.toPageObject(s)), this.toNotificationsPage(map)];
  }

  private toPageObject(screen: UiScreen): PageObjectFile {
    const cls = `${screen.name}Page`;
    const locators: string[] = [];
    const methods: string[] = [];
    const usesHooks = !!screen.open && !screen.open.tab;

    const locator = (name: string, expr: string, source: string) =>
      locators.push(`    // ${source}`, `    private ILocator ${name} => ${expr};`);
    const method = (signature: string, body: string[]) =>
      methods.push(`    public async ${signature}`, '    {', ...body.map(l => `        ${l}`), '    }', '');

    if (screen.open?.tab) {
      const tab = `${this.pascal(screen.open.tab)}Tab`;
      locator(tab, `_page.GetByRole(AriaRole.Button, new() { Name = ${this.cs(screen.open.tab)}, Exact = true })`, screen.open.source ?? '');
      method('Task Open()', [`await ${tab}.ClickAsync();`]);
    } else if (screen.open) {
      method('Task Open()', [`await _page.GotoAsync(new Uri(new Uri(Hooks.Url), ${this.cs(screen.open.route.replace(/^\//, ''))}).ToString());`]);
    }

    for (const f of screen.fields) {
      const name = `${this.pascal(f.label)}Field`;
      // A datepicker's calendar popup carries the field's label too, so match the input by role.
      locator(name, f.type === 'date'
        ? `_page.GetByRole(AriaRole.Textbox, new() { Name = ${this.cs(f.label)}, Exact = true })`
        : `_page.GetByLabel(${this.cs(f.label)})`, f.source);
      method(`Task Fill${this.pascal(f.label)}(string value)`, [
        `await ${name}.FillAsync(value);`,
        ...(f.type === 'date' ? [`await ${name}.BlurAsync();   // the datepicker validates on blur`] : [])
      ]);
    }

    for (const g of screen.optionGrids) {
      const plural = this.pascal(g.label);
      const single = plural.replace(/s$/, '');
      locator(`${plural}Options`, `_page.Locator(${this.cs(`${g.css} button`)})`, g.source);
      method(`Task Pick${single}(string option)`, [
        `await ${plural}Options.Filter(new() { HasText = option }).ClickAsync();`
      ]);
      method(`Task<List<string>> Get${single}Options()`, [
        `var options = await ${plural}Options.AllInnerTextsAsync();`,
        'return [.. options.Select(o => o.Trim())];'
      ]);
    }

    for (const b of screen.buttons) {
      const name = `${this.pascal(b.text)}Button`;
      locator(name, `_page.GetByRole(AriaRole.Button, new() { Name = ${this.cs(b.text)}, Exact = true })`, b.source);
      method(`Task Click${this.pascal(b.text)}()`, [`await ${name}.ClickAsync();`]);
    }

    for (const l of screen.links) {
      const name = `${this.pascal(l.text)}Link`;
      // An <a> with (click) and no href has no link role, so match it by its exact text.
      locator(name, `_page.GetByText(${this.cs(l.text)}, new() { Exact = true })`, `${l.source} (no href, so matched by text)`);
      method(`Task Click${this.pascal(l.text)}Link()`, [`await ${name}.ClickAsync();`]);
    }

    if (screen.cardList) {
      locator('Cards', '_page.Locator("app-horizontal-card-list mat-card")', screen.cardList.source);
      method('Task<List<string>> GetCardTexts()', [
        'var cards = await Cards.AllInnerTextsAsync();',
        'return [.. cards];'
      ]);
      for (const action of screen.cardList.actions) {
        method(`Task ${action}Card(string cardText)`, [
          ...(action === 'Delete' ? ['SetupDialogHandler();   // Delete asks for confirmation'] : []),
          `await Cards.Filter(new() { HasText = cardText }).GetByRole(AriaRole.Button, new() { Name = ${this.cs(action)} }).ClickAsync();`
        ]);
      }
    }

    const code = [
      `// Generated from ruku-bookings.ui.json, extracted from the Ruku Bookings source.`,
      '// Each locator cites the template line it came from; regenerate rather than edit by hand.',
      'using Microsoft.Playwright;',
      ...(usesHooks ? ['using PlaywrightReqnRollCSharp.Steps;'] : []),
      'using PlaywrightReqnRollCSharp.Support;',
      '',
      `namespace ${PAGES_NAMESPACE};`,
      '',
      `public class ${cls}(PlaywrightContext context) : BasePage(context)`,
      '{',
      ...locators,
      '',
      ...methods.slice(0, -1),
      '}',
      ''
    ].join('\n');

    return { name: `${cls}.cs`, code, locators: locators.length / 2 };
  }

  /** Toasts are shared by every screen, so they get one page object listing every message the source can show. */
  private toNotificationsPage(map: UiMap): PageObjectFile {
    const messages = [...new Set(map.screens.flatMap(s => s.messages.map(m => m.text)))];
    const code = [
      '// Generated from ruku-bookings.ui.json, extracted from the Ruku Bookings source.',
      'using Microsoft.Playwright;',
      'using PlaywrightReqnRollCSharp.Support;',
      '',
      `namespace ${PAGES_NAMESPACE};`,
      '',
      'public class NotificationsPage(PlaywrightContext context) : BasePage(context)',
      '{',
      `    // ${map.toast.source}`,
      `    private ILocator Toast => _page.Locator(${this.cs(map.toast.css)});`,
      '',
      '    /** Every message the components pass to showToast(), so a step can only expect one that exists. */',
      '    public static readonly IReadOnlyList<string> KnownMessages =',
      '    [',
      ...messages.map((m, i) => `        ${this.cs(m)}${i < messages.length - 1 ? ',' : ''}`),
      '    ];',
      '',
      '    public async Task ExpectMessage(string message, int timeoutMs = 5000)',
      '    {',
      '        // Toasts close on their own, so collect every one that appears while waiting:',
      '        // a failure then says what the person actually saw.',
      '        var seen = new List<string>();',
      '        var clock = System.Diagnostics.Stopwatch.StartNew();',
      '        while (clock.ElapsedMilliseconds < timeoutMs)',
      '        {',
      '            foreach (var text in await Toast.AllInnerTextsAsync())',
      '            {',
      '                var shown = text.Trim();',
      '                if (shown.Contains(message)) return;',
      '                if (shown.Length > 0 && !seen.Contains(shown)) seen.Add(shown);',
      '            }',
      '            await Task.Delay(100);',
      '        }',
      '        throw new PlaywrightException($"Expected the message \\"{message}\\". Shown instead: [{string.Join(" | ", seen)}]");',
      '    }',
      '}',
      ''
    ].join('\n');
    return { name: 'NotificationsPage.cs', code, locators: 1 };
  }

  /** A C# string literal. */
  private cs(text: string): string {
    return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }

  private escapeRegex(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
  }

  private uniqueNames(names: string[]): string[] {
    const seen = new Map<string, number>();
    return names.map(n => {
      const count = (seen.get(n) ?? 0) + 1;
      seen.set(n, count);
      return count === 1 ? n : `${n}${count}`;
    });
  }

  private pascal(text: string): string {
    return text
      .split(/[^A-Za-z0-9]+/)
      .filter(w => w.length > 0)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join('')
      .slice(0, 80);
  }

  // ── CSV (ADO import contract: 9 columns, parent row + numbered step rows) ──
  private toCsv(cases: TestCase[]): string {
    const header = 'ID,Work Item Type,Title,Test Step,Step Action,Step Expected,Tags,Priority,Description';
    const rows: string[] = [header];

    for (const tc of cases) {
      rows.push([
        '',
        'Test Case',
        this.cell(tc.title),
        '', '', '',
        this.cell(tc.tags.map(t => t.replace(/^@/, '')).join('; ')),   // same tags as the .feature
        String(tc.priority),
        this.cell(tc.gherkin)
      ].join(','));

      tc.steps.forEach((step, i) => {
        rows.push([
          '', '', '',
          String(i + 1),
          this.cell(step.action),
          this.cell(step.expected),
          '', '', ''
        ].join(','));
      });
    }

    return rows.join('\n') + '\n';
  }

  /** Quote when the value holds a comma, quote or newline; double embedded quotes. */
  private cell(value: string): string {
    const v = value.replace(/—/g, '-');     // em dash breaks Excel's CP-1252 default
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }

  private download(content: string, filename: string, mime: string): void {
    if (!this.isBrowser || !content) return;

    const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }
}
