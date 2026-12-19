import { Component, Inject, PLATFORM_ID, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { QaRunReportComponent } from '../qa-run-report/qa-run-report.component';
import { QaMergeGateComponent } from '../qa-merge-gate/qa-merge-gate.component';
import { QaToastsComponent } from '../qa-toasts/qa-toasts.component';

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
  /** The use case's **API checks**: "Actor does something → what the API answers". */
  api: FlowStep[];
  /** "**Alternate flow:** …" lines: not turned into journeys, so the coverage report lists them. */
  alternates: string[];
}

/** One use case traced from the flow to its results, for the coverage report (step 7). */
interface CoverageRow {
  useCase: string;
  title: string;
  flowSteps: number;
  testCaseSteps: number;
  uiGenerated: number;
  uiByPerson: number;
  uiResult: string;
  apiChecks: number;
  apiGenerated: number;
  apiByPerson: number;
  apiResults: string;
  gaps: string[];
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

/** One step definition: a regex that binds one or more feature steps. */
interface StepBinding {
  keyword: string;
  pattern: string;
  /** The step with its parameters as placeholders: "the {actor} picks {time}". */
  template: string;
  method: string;
  params: string[];
  examples: string[];
  useCases: string[];
}

/** The UI map scripts/extract-ui-map.mjs builds from the Ruku Bookings source. */
interface UiItem { text: string; source: string; container?: string | null; }
interface UiField { label: string; control: string; type: string; required?: boolean; source: string; }
interface UiGrid { label: string; css: string; source: string; }
interface UiScreen {
  name: string;
  /** The component's host element, e.g. app-login. */
  selector?: string | null;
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

/** The API map scripts/extract-api-map.mjs builds from the RukuServiceApi controllers. */
interface ApiEndpoint {
  verb: string;
  route: string;
  method: string;
  auth: string;
  body: string | null;
  bodyFields: string[];
  source: string;
}
interface ApiController {
  name: string;
  route: string;
  entity: string | null;
  auth: string | null;
  endpoints: ApiEndpoint[];
  conflicts: string[];
  source: string;
}
interface ApiMap {
  app: string;
  controllers: ApiController[];
}

interface PageObjectFile {
  name: string;
  code: string;
  locators: number;
}

const MONTHS = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';

/** A real run of the generated suite, recorded for stage 7 (scripts can't run in the browser). */
interface SuiteResult {
  useCase: string;
  title: string;
  status: string;
  reason?: string;
  note?: string;
}

/** One suite's recorded run: the UI journeys (TypeScript) or the API checks (C#). */
interface RunSuite {
  name: string;
  language: string;
  repo: string;
  command: string;
  stepBodies: { generated: number; byPerson: number };
  consecutiveRuns: number;
  results: SuiteResult[];
}

interface RunReport {
  recordedOn: string;
  target: string;
  suites: RunSuite[];
  bindingPatterns: number;
  bindingPatternsChanged: number;
  runs: { run: string; failure: string; diagnosis: string; fixedIn: string; kind: string }[];
  findings: { useCase: string; title: string; finding: string; outcome: string; status: string }[];
}

interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warn' | 'error';
  title: string;
  text: string;
}

const SAMPLE_RUN_REPORT = '/samples/booking-run-report.json';
const TOAST_MS = 8000;

/** A form the flow submits while a required field was never filled: caught before anything runs. */
interface RequiredGap {
  useCase: string;
  button: string;
  fields: string[];
}

/** One step definition after step 6 has tried to wire it to the page objects. */
interface WiredStep {
  binding: StepBinding;
  lines: string[];
  status: 'wired' | 'partial' | 'person';
  reason: string;
}

const SAMPLE_UI_MAP = '/samples/ruku-bookings.ui.json';
const SAMPLE_API_MAP = '/samples/ruku-api.map.json';
/** API checks run as C# Reqnroll in RukuApiService, next to the API they call. */
const API_STEPS_NAMESPACE = 'RukuServiceApi.AcceptanceTests.Steps';
const API_SUPPORT_NAMESPACE = 'RukuServiceApi.AcceptanceTests.Support';

const SAMPLE_DOC = '/samples/UseCaseFlow_Booking.md';
const DOC_NAME = 'UseCaseFlow_Booking.md';
const CSV_NAME = 'TestCases_Booking.csv';

@Component({
  selector: 'app-qa-pipeline',
  standalone: true,
  imports: [QaRunReportComponent, QaMergeGateComponent, QaToastsComponent],
  templateUrl: './qa-pipeline.component.html',
  styleUrl: './qa-pipeline.component.scss'
})
export class QaPipelineComponent {
  /** 1 input, 2 review gate, 3 test cases, 4 feature file, 5 step definitions, 6 page objects, 7 run and fix, 8 review and merge */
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
  readonly apiMap = signal<ApiMap | null>(null);
  readonly reviewedUseCases = signal<UseCase[]>([]);
  readonly terms = signal<Record<string, string>>({});
  readonly selectedFeatureFile = signal(0);
  readonly selectedStepsFile = signal(0);
  readonly loadingPages = signal(false);
  readonly selectedPage = signal(0);
  readonly runReport = signal<RunReport | null>(null);
  readonly loadingRun = signal(false);
  readonly reviewed = signal(false);
  readonly toasts = signal<Toast[]>([]);
  private toastId = 0;

  readonly csv = computed(() => this.toCsv(this.testCases()));
  readonly feature = computed(() => this.toFeature(this.testCases()));
  readonly featureFile = computed(() => `${this.featureName().replace(/[^A-Za-z0-9]+/g, '') || 'UseCases'}.feature`);

  readonly featureSteps = computed(() => this.toFeatureSteps(this.testCases()));
  readonly bindings = computed(() => this.toBindings(this.featureSteps()));
  readonly bindingCheck = computed(() => this.checkBindings(this.featureSteps(), this.bindings()));
  /** UI journeys are TypeScript (playwright-bdd), the same stack as the Angular app. */
  readonly stepsFile = computed(() => `${this.featureName().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'use-cases'}.steps.ts`);
  readonly stepsCode = computed(() => this.toStepsCode(this.bindings()));

  readonly apiScenarios = computed(() => this.toApiScenarios());
  readonly apiFeatureFile = computed(() => this.featureFile().replace(/\.feature$/, '-api.feature').replace(/^./, c => c.toLowerCase()));
  readonly apiFeature = computed(() => this.toApiFeature());
  readonly apiFeatureSteps = computed(() => this.apiScenarios().flatMap(sc => sc.steps));
  readonly apiBindings = computed(() => this.toBindings(this.apiFeatureSteps()));
  readonly apiBindingCheck = computed(() => this.checkBindings(this.apiFeatureSteps(), this.apiBindings()));
  readonly apiStepsClass = computed(() => `${this.pascal(this.featureName() || 'UseCases')}ApiSteps`);
  readonly apiStepsFile = computed(() => `${this.apiStepsClass()}.cs`);
  readonly apiStepsCs = computed(() => this.toApiStepsCs(this.apiBindings()));
  readonly apiWiring = computed(() => {
    const map = this.apiMap();
    return map ? this.wireApiBindings(map) : [];
  });
  readonly apiWiredCount = computed(() => this.apiWiring().filter(w => w.status === 'wired').length);
  readonly apiPersonCount = computed(() => this.apiWiring().filter(w => w.status !== 'wired').length);

  /** Step 4: the UI journeys' feature and the API checks' feature. */
  readonly featureFiles = computed<PageObjectFile[]>(() => [
    { name: this.featureFile(), code: this.feature(), locators: 0 },
    ...(this.apiFeature() ? [{ name: this.apiFeatureFile(), code: this.apiFeature(), locators: 0 }] : [])
  ]);
  readonly currentFeatureFile = computed<PageObjectFile | null>(() => this.featureFiles()[this.selectedFeatureFile()] ?? null);

  /** Step 5: UI steps in TypeScript, API steps in C#. */
  readonly stepFiles = computed<PageObjectFile[]>(() => [
    { name: this.stepsFile(), code: this.stepsCode(), locators: 0 },
    ...(this.apiStepsCs() ? [{ name: this.apiStepsFile(), code: this.apiStepsCs(), locators: 0 }] : [])
  ]);
  readonly currentStepsFile = computed<PageObjectFile | null>(() => this.stepFiles()[this.selectedStepsFile()] ?? null);

  readonly pageObjects = computed(() => {
    const map = this.uiMap();
    return map ? this.toPageObjects(map) : [];
  });
  /** Step 6 updates step 5's definitions: each body that matches the page objects is wired. */
  readonly wiring = computed(() => {
    const map = this.uiMap();
    return map ? this.wireBindings(map) : [];
  });
  readonly wiredCount = computed(() => this.wiring().filter(w => w.status === 'wired').length);
  readonly requiredGaps = computed(() => {
    const map = this.uiMap();
    return map ? this.findRequiredGaps(map, this.wiring()) : [];
  });
  readonly personCount = computed(() => this.wiring().filter(w => w.status !== 'wired').length);
  readonly generatedFiles = computed<PageObjectFile[]>(() => {
    const pages = this.pageObjects();
    if (pages.length === 0) return [];
    const api = this.apiMap();
    return [
      ...pages,
      { name: this.stepsFile(), code: this.toWiredStepsCode(this.wiring()), locators: 0 },
      ...(api ? [
        { name: 'RukuApi.cs', code: this.toApiClient(api), locators: 0 },
        { name: this.apiStepsFile(), code: this.toWiredApiStepsCs(this.apiWiring()), locators: 0 }
      ] : [])
    ];
  });
  readonly currentPage = computed<PageObjectFile | null>(() => this.generatedFiles()[this.selectedPage()] ?? null);
  readonly apiClientCount = computed(() => {
    const map = this.apiMap();
    return map ? this.apiControllers(map).reduce((n, c) => n + c.endpoints.length, 0) : 0;
  });
  readonly locatorCount = computed(() => this.pageObjects().reduce((n, p) => n + p.locators, 0));
  readonly pageObjectCount = computed(() => this.pageObjects().filter(p => p.name.endsWith('.page.ts')).length);
  /** What the uploaded flow changes compared with the sample the recorded run (step 7) used. */
  readonly flowChanges = computed(() => {
    const uploaded = this.reviewedUseCases();
    if (uploaded.length === 0 || !this.doc()) return null;
    const sample = this.parseUseCases(this.doc());
    const steps = (u: UseCase) => [u.preconditions, ...u.flow, ...u.api].map(x => typeof x === 'string' ? x : `${x.when} → ${x.then}`);

    const added = uploaded.filter(u => !sample.some(x => x.id === u.id)).map(u => u.id);
    const removed = sample.filter(x => !uploaded.some(u => u.id === x.id)).map(x => x.id);
    const changed: string[] = [];
    let changedSteps = 0;
    for (const u of uploaded) {
      const before = sample.find(x => x.id === u.id);
      if (!before) continue;
      const a = steps(u), b = steps(before);
      let differences = 0;
      for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) differences++;
      if (differences > 0) {
        changed.push(u.id);
        changedSteps += differences;
      }
    }
    return added.length || removed.length || changed.length ? { added, removed, changed, changedSteps } : null;
  });

  /** "Your flow adds UC6 and changes 1 step in UC1", or '' when the uploaded flow is the sample. */
  readonly flowChangeSummary = computed(() => {
    const c = this.flowChanges();
    if (!c) return '';
    const parts: string[] = [];
    if (c.added.length) parts.push(`adds ${this.joinWords(c.added)}`);
    if (c.changed.length) parts.push(`changes ${c.changedSteps} ${c.changedSteps === 1 ? 'step' : 'steps'} in ${this.joinWords(c.changed)}`);
    if (c.removed.length) parts.push(`removes ${this.joinWords(c.removed)}`);
    return `Your flow ${this.joinWords(parts)}`;
  });

  /** Each use case traced from the flow through test cases, journeys, wiring and results. */
  readonly coverage = computed<CoverageRow[]>(() => {
    const useCases = this.reviewedUseCases();
    if (useCases.length === 0 || !this.uiMap() || !this.apiMap()) return [];
    const report = this.runReport();
    const changes = this.flowChanges();
    const notRun = new Set([...(changes?.added ?? []), ...(changes?.changed ?? [])]);
    const uiWiring = new Map(this.wiring().map(w => [`${w.binding.keyword} ${w.binding.pattern}`, w]));
    const apiWiring = new Map(this.apiWiring().map(w => [`${w.binding.keyword} ${w.binding.pattern}`, w]));
    const tally = (steps: FeatureStep[], wiring: Map<string, WiredStep>) => {
      const statuses = steps.map(st => wiring.get(`${st.keyword} ${this.toPattern(st.text).pattern}`)?.status);
      return { generated: statuses.filter(x => x === 'wired').length, byPerson: statuses.filter(x => x && x !== 'wired').length };
    };

    return useCases.map(u => {
      const ui = tally(this.featureSteps().filter(st => st.useCase === u.id), uiWiring);
      const api = tally(this.apiFeatureSteps().filter(st => st.useCase === u.id), apiWiring);
      const uiRecorded = report?.suites.find(su => /ui/i.test(su.name))?.results.find(r => r.useCase === u.id);
      const apiRecorded = report?.suites.find(su => /api/i.test(su.name))?.results.filter(r => r.useCase === u.id) ?? [];
      const ran = !!report && !notRun.has(u.id);

      const uiResult = !report ? 'no run yet' : !ran || !uiRecorded ? 'not run' : uiRecorded.status === 'pass' ? 'pass' : 'fail';
      const apiPass = apiRecorded.filter(r => r.status === 'pass').length;
      const apiResults = !report ? 'no run yet' : !ran || apiRecorded.length === 0 ? (u.api.length ? 'not run' : '–')
        : `${apiPass} of ${apiRecorded.length} pass`;

      const gaps: string[] = [];
      for (const a of u.alternates) gaps.push(`alternate flow has no UI journey: "${a}"`);
      if (u.api.length === 0) gaps.push('no API checks');
      if (report && !ran) gaps.push(changes?.added.includes(u.id) ? 'new: not run yet' : 'changed since the run: not run');
      if (ran && uiResult === 'fail') gaps.push(`UI journey fails${uiRecorded?.reason ? `: ${uiRecorded.reason}` : ''}`);
      if (ran) for (const r of apiRecorded.filter(r => r.status !== 'pass')) gaps.push(`API check fails: ${r.title}${r.reason ? ` (${r.reason})` : ''}`);

      return {
        useCase: u.id, title: u.title, flowSteps: u.flow.length,
        testCaseSteps: (u.preconditions ? 1 : 0) + u.flow.length,
        uiGenerated: ui.generated, uiByPerson: ui.byPerson, uiResult,
        apiChecks: u.api.length, apiGenerated: api.generated, apiByPerson: api.byPerson, apiResults,
        gaps
      };
    });
  });

  readonly coverageMarkdown = computed(() => {
    const rows = this.coverage();
    if (rows.length === 0) return '';
    const total = (f: (r: CoverageRow) => number) => rows.reduce((n, r) => n + f(r), 0);
    return [
      `# Coverage of ${this.uploadedName() || 'the use-case flow'}`,
      '',
      `${rows.length} use cases · ${total(r => r.flowSteps)} main-flow steps · ${total(r => r.apiChecks)} API checks · ` +
        `${total(r => r.gaps.length)} gaps.`,
      '',
      'Each use case traced from the reviewed flow to its test case, UI journey, API checks and the recorded run.',
      `Step bodies: generated by the pipeline (step 6) / written by a person.`,
      '',
      '| Use case | Main flow → test case | UI step bodies | UI journey | API checks | API step bodies | API results |',
      '|---|---|---|---|---|---|---|',
      ...rows.map(r => `| ${r.useCase} ${r.title} | ${r.flowSteps} steps → ${r.testCaseSteps} | ${r.uiGenerated} / ${r.uiByPerson} | ${r.uiResult} | ${r.apiChecks} | ${r.apiGenerated} / ${r.apiByPerson} | ${r.apiResults} |`),
      '',
      '## Gaps',
      '',
      ...(rows.some(r => r.gaps.length)
        ? rows.flatMap(r => r.gaps.map(g => `- **${r.useCase}**: ${g}`))
        : ['None.']),
      ''
    ].join('\n');
  });

  readonly allResults = computed(() => (this.runReport()?.suites ?? []).flatMap(s => s.results));
  readonly passCount = computed(() => this.allResults().filter(r => r.status === 'pass').length);
  readonly failing = computed(() => this.allResults().filter(r => r.status !== 'pass'));
  readonly failingUseCases = computed(() => [...new Set(this.failing().map(f => f.useCase))]);

  /** The merge gate: every check must hold, and a person must approve. */
  readonly mergeChecks = computed(() => {
    const report = this.runReport();
    const check = this.bindingCheck();
    return [
      {
        label: 'Every feature step binds to exactly one step definition',
        ok: check.ok && this.apiBindingCheck().ok,
        detail: `UI ${check.steps} steps / ${check.bindings} definitions · API ${this.apiBindingCheck().steps} / ${this.apiBindingCheck().bindings}`
      },
      {
        label: 'Generated files were not edited by hand',
        ok: !!report && report.bindingPatternsChanged === 0,
        detail: report ? `${report.bindingPatternsChanged} of ${report.bindingPatterns} binding patterns changed` : 'no run yet'
      },
      {
        label: 'Every UI journey and API check passes against the real app',
        ok: !!report && this.failing().length === 0 && !this.flowChanges(),
        detail: !report
          ? 'no run yet'
          : this.flowChanges()
            ? `not verified for your flow: the run was recorded for the sample (${this.passCount()} of ${this.allResults().length} pass there)`
            : `${this.passCount()} of ${this.allResults().length} pass` +
              (this.failing().length ? `; failing: ${this.failingUseCases().join(', ')}` : '')
      },
      {
        label: 'A person has reviewed the generated and wired code',
        ok: this.reviewed(),
        detail: this.reviewed() ? 'approved' : 'waiting for a reviewer'
      }
    ];
  });
  readonly mergeReady = computed(() => this.mergeChecks().every(c => c.ok));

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
  async loadSampleFlow(): Promise<void> {
    if (!this.isBrowser || this.mining()) return;

    this.mining.set(true);
    try {
      const response = await fetch(SAMPLE_DOC);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.doc.set(await response.text());
      this.stage.set(2);
      this.notify('info', 'Sample use-case flow loaded',
        `${this.useCaseCount()} use cases, ${this.flowStepCount()} main-flow steps and ` +
        `${this.conflictCount()} places where the documents and the code disagree. ` +
        'Download it, settle those, and upload your copy: nothing after this runs until you do.');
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
      this.notify('error', 'Nothing to build from', 'The uploaded file has no use cases with a numbered main flow.');
      return;
    }

    this.testCases.set(useCases.map(u => this.toTestCase(u)));
    this.reviewedUseCases.set(useCases);
    this.terms.set(this.parseTerms(text));
    this.readFeatureHeader(text);
    this.actorRoles.set(this.parseActors(text).map(a => a.toLowerCase()));
    this.stage.set(3);
    input.value = '';
    this.notify('success', 'Your reviewed copy passed the gate',
      `${this.testCases().length} test cases with ${this.stepCount()} steps, built from ${file.name}. ` +
      'Each main-flow step kept its actor and its own expected result.');
  }

  downloadCsv(): void {
    this.download(this.csv(), CSV_NAME, 'text/csv');
  }

  // ── Step 3 → 4 ───────────────────────────────────────────
  generateFeature(): void {
    if (this.testCases().length === 0) return;
    this.stage.set(4);
    this.notify('success', 'Feature file generated',
      `${this.featureFile()}: ${this.testCases().length} scenarios, each tagged with its use case and depth ` +
      'so a run can be filtered like the test plan.');
  }

  backToTestCases(): void {
    this.stage.set(3);
  }

  downloadFeature(): void {
    const f = this.currentFeatureFile();
    if (f) this.download(f.code, f.name, 'text/plain');
  }

  selectFeatureFile(index: number): void {
    this.selectedFeatureFile.set(index);
  }

  selectStepsFile(index: number): void {
    this.selectedStepsFile.set(index);
  }

  // ── Step 4 → 5 ───────────────────────────────────────────
  generateSteps(): void {
    if (this.testCases().length === 0) return;
    this.stage.set(5);
    const check = this.bindingCheck();
    if (check.ok) {
      const api = this.apiBindingCheck();
      this.notify(api.ok ? 'success' : 'warn', 'Step definitions generated and checked',
        `UI (TypeScript): ${check.bindings} definitions for ${check.steps} steps. ` +
        `API (C#): ${api.bindings} definitions for ${api.steps} steps. ` +
        (api.ok ? 'Every step binds exactly once. ' : `${api.unbound} API steps unbound, ${api.ambiguous} ambiguous. `) +
        'Bodies stay pending until step 6.');
    } else {
      this.notify('warn', 'Some steps do not bind cleanly',
        `${check.unbound} unbound and ${check.ambiguous} ambiguous of ${check.steps} steps. Fix the wording in the use-case flow and regenerate.`);
    }
  }

  backToFeature(): void {
    this.stage.set(4);
  }

  downloadSteps(): void {
    const f = this.currentStepsFile();
    if (f) this.download(f.code, f.name, 'text/plain');
  }

  // ── Step 5 → 6 ───────────────────────────────────────────
  async generatePageObjects(): Promise<void> {
    if (!this.isBrowser || this.loadingPages() || this.testCases().length === 0) return;

    this.loadingPages.set(true);
    this.parseError.set('');
    try {
      const [ui, api] = await Promise.all([fetch(SAMPLE_UI_MAP), fetch(SAMPLE_API_MAP)]);
      if (!ui.ok || !api.ok) throw new Error('map not found');
      this.uiMap.set(await ui.json());
      this.apiMap.set(await api.json());
      this.selectedPage.set(0);
      this.stage.set(6);
      this.notify('success', 'Page objects generated, step definitions updated',
        `${this.pageObjects().length} page objects with ${this.locatorCount()} locators, each citing its template line. ` +
        `${this.wiredCount()} of ${this.bindings().length} step bodies now call them; ` +
        `${this.personCount()} stay pending for a person, each with the reason. ` +
        `API: a client for ${this.apiClientCount()} endpoints, and ${this.apiWiredCount()} of ${this.apiBindings().length} API step bodies call it.` +
        (this.requiredGaps().length
          ? ` ${this.requiredGaps().length === 1 ? 'One form submission leaves' : `${this.requiredGaps().length} form submissions leave`} a required field empty: fix the use-case flow.`
          : ''));
    } catch {
      this.parseError.set('Could not load the UI map extracted from the source. Refresh and try again.');
      this.notify('error', 'Could not read the source map', 'Refresh and try again.');
    } finally {
      this.loadingPages.set(false);
    }
  }

  // ── Step 6 → 7 ───────────────────────────────────────────
  async showRunReport(): Promise<void> {
    if (!this.isBrowser || this.loadingRun()) return;

    this.loadingRun.set(true);
    try {
      const response = await fetch(SAMPLE_RUN_REPORT);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const report: RunReport = await response.json();
      this.runReport.set(report);
      this.stage.set(7);
      const failing = this.failing();
      const summary = report.suites
        .map(s => `${s.name}: ${s.results.filter(r => r.status === 'pass').length} of ${s.results.length} pass`)
        .join('; ');
      if (this.flowChanges()) {
        this.notify('warn', 'This run was recorded for the sample flow',
          `${this.flowChangeSummary()}, and those haven't been run against the app. ` +
          `The results below are the sample's: ${summary}.`);
        return;
      }
      this.notify(failing.length ? 'warn' : 'success', 'Ran against the real app',
        `${summary}. ${report.runs.filter(r => r.kind === 'generator').length} generator faults and ` +
        `${report.runs.filter(r => r.kind === 'flow').length} gap in the use-case flow were fixed at the source; ` +
        `${report.findings.length} app findings were reported` +
        (failing.length ? `, and ${this.failingUseCases().join(', ')} still fail on them.` : '.'));
    } catch {
      this.notify('error', 'Could not load the recorded run', 'Refresh and try again.');
    } finally {
      this.loadingRun.set(false);
    }
  }

  backToPageObjects(): void {
    this.stage.set(6);
  }

  // ── Step 7 → 8 ───────────────────────────────────────────
  openMergeGate(): void {
    if (!this.runReport()) return;
    this.stage.set(8);
    const blocking = this.mergeChecks().filter(c => !c.ok && !c.label.startsWith('A person'));
    this.notify(blocking.length ? 'warn' : 'info', 'Review and merge',
      blocking.length
        ? `The merge is blocked: ${blocking.map(c => c.label.toLowerCase()).join('; ')}. Approving it does not override a failing check.`
        : 'Every automated check holds. A reviewer approves, and then it can merge.');
  }

  backToRun(): void {
    this.stage.set(7);
  }

  merge(): void {
    if (this.mergeReady()) {
      this.notify('success', 'Merged', 'Every check held and a reviewer approved.');
    } else {
      const open = this.mergeChecks().filter(c => !c.ok).map(c => c.label.toLowerCase());
      this.notify('warn', 'Not merged', `Still open: ${open.join('; ')}.`);
    }
  }

  // ── Toasts: say what just happened, and what to do next ──
  private joinWords(words: string[]): string {
    return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  }

  downloadCoverage(): void {
    this.download(this.coverageMarkdown(), 'coverage.md', 'text/markdown');
  }

  suitePasses(suite: RunSuite): number {
    return suite.results.filter(r => r.status === 'pass').length;
  }

  dismissToast(id: number): void {
    this.toasts.update(list => list.filter(t => t.id !== id));
  }

  private notify(kind: Toast['kind'], title: string, text: string): void {
    const id = ++this.toastId;
    this.toasts.update(list => [...list.slice(-2), { id, kind, title, text }]);
    if (this.isBrowser) setTimeout(() => this.dismissToast(id), TOAST_MS);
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
    this.apiMap.set(null);
    this.reviewedUseCases.set([]);
    this.terms.set({});
    this.selectedFeatureFile.set(0);
    this.selectedStepsFile.set(0);
    this.selectedPage.set(0);
    this.runReport.set(null);
    this.reviewed.set(false);
    this.toasts.set([]);
  }

  // ── Parsing ──────────────────────────────────────────────
  /** Reads every "## UCn — title" section: its preconditions, depth and numbered main flow. */
  private parseUseCases(markdown: string): UseCase[] {
    const useCases: UseCase[] = [];
    const roles = this.parseActors(markdown);
    let current: UseCase | null = null;
    let inFlow = false;
    let inApi = false;

    for (const raw of markdown.split(/\r?\n/)) {
      const line = raw.trim();

      const heading = /^##\s+(UC\d+)\s*[—–:-]\s*(.+)$/.exec(line);
      if (heading) {
        current = { id: heading[1], title: this.clean(heading[2]), preconditions: '', depth: 'regression', priority: 2, flow: [], api: [], alternates: [] };
        useCases.push(current);
        inFlow = false;
        inApi = false;
        continue;
      }
      if (!current) continue;
      if (/^#{1,2}\s/.test(line)) {                // next top-level section ends the use case
        current = null;
        continue;
      }

      const alternate = /^\*\*Alternate flows?:\*\*\s*(.+)$/i.exec(line);
      if (alternate) {
        current.alternates.push(this.clean(alternate[1]));
        inFlow = false;
        inApi = false;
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
        inApi = false;
        continue;
      }
      if (/^\*\*API checks\*\*/i.test(line)) {
        inApi = true;
        inFlow = false;
        continue;
      }

      const item = /^\d+\.\s+(.+)$/.exec(line);
      if (inFlow && item) {
        current.flow.push(this.toFlowStep(this.clean(item[1]), roles));
      } else if (inApi && item) {
        current.api.push(this.toFlowStep(this.clean(item[1]), roles));
      } else if (line && ((inFlow && current.flow.length > 0) || (inApi && current.api.length > 0))) {
        inFlow = false;                             // the numbered list has ended
        inApi = false;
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

  // ── Feature file (Gherkin: tags per scenario, tab-indented steps) ──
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

  // ── Step definitions: regex bindings ───────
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
  private toPattern(text: string): { pattern: string; params: string[]; name: string; template: string } {
    const roles = this.actorRoles();
    const token = new RegExp(
      `"[^"]*"|\\b\\d{1,2}(?::\\d{2})? [AP]M\\b|\\b\\d{1,2} (?:${MONTHS})\\b` +
      (roles.length > 0 ? `|^the (?:${roles.join('|')})\\b` : ''),
      'g'
    );

    let pattern = '^';
    let name = '';
    const params: string[] = [];
    const parts: (string | number)[] = [];
    let last = 0;

    for (const m of text.matchAll(token)) {
      const literal = text.slice(last, m.index);
      pattern += this.escapeRegex(literal);
      name += literal;
      parts.push(literal);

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
      parts.push(params.length);
      params.push(param);
      name += ` ${param} `;
      last = m.index! + value.length;
    }

    const rest = text.slice(last);
    pattern += this.escapeRegex(rest) + '$';
    name += rest;
    parts.push(rest);

    const unique = this.uniqueNames(params);
    const template = parts
      .map(p => typeof p === 'string' ? p
        : params[p] === 'actor' ? 'the {actor}'
        : params[p] === 'message' ? `"{${unique[p]}}"`
        : `{${unique[p]}}`)
      .join('');

    return { pattern, params: unique, name, template };
  }

  private toBindings(steps: FeatureStep[]): StepBinding[] {
    const byKey = new Map<string, StepBinding>();
    const methods = new Set<string>();

    for (const step of steps) {
      const { pattern, params, name, template } = this.toPattern(step.text);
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

      byKey.set(key, { keyword: step.keyword, pattern, template, method, params, examples: [step.text], useCases: [step.useCase] });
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

  // ── Step definitions (playwright-bdd, TypeScript) ────────
  private stepSignature(b: StepBinding, fixtures: string): string {
    const params = b.params.map(p => `${p}: string`).join(', ');
    return `${b.keyword}(/${b.pattern}/, async (${fixtures}${params ? `, ${params}` : ''}) => {`;
  }

  private toStepsCode(bindings: StepBinding[]): string {
    if (bindings.length === 0) return '';
    const out: string[] = [
      `// Generated from ${this.featureFile()}. Every step in the feature binds to exactly one definition below.`,
      '// Bodies stay pending (fixme) until step 6 generates the page objects they call.',
      "import { Given, When, Then } from '../support/fixtures';",
      ''
    ];
    bindings.forEach((b, i) => {
      if (i > 0) out.push('');
      out.push(
        `// ${b.useCases.join(', ')}: ${b.examples.join(' | ')}`,
        this.stepSignature(b, '{ $test }'),
        "  $test.fixme(true, 'Pending: step 6 wires this to the page objects');",
        '});'
      );
    });
    out.push('');
    return out.join('\n');
  }

  // ── Wiring: step definitions → page objects ──────────────
  /**
   * Fills each step body from the page objects' vocabulary (screen titles, fields, option grids,
   * buttons, card actions, messages). A clause that doesn't match stays pending with the reason:
   * a wrong wiring that passes vacuously is worse than an honest "needs a person".
   */
  private wireBindings(map: UiMap): WiredStep[] {
    const screens = map.screens;
    const byTitle = (text: string) => {
      const t = text.toLowerCase();
      return screens.find(s => t.includes(s.title.toLowerCase()))
        ?? screens.find(s => t.includes(`${s.title.split(' ')[0].toLowerCase()} list`));
    };

    // A button, field or message that exists on only one screen identifies that screen.
    const labelsOf = (s: UiScreen) => [...s.buttons.map(x => x.text), ...s.fields.map(f => f.label), ...s.messages.map(m => m.text)];
    const uniqueTo = (text: string) => {
      const hits = screens.filter(sc =>
        labelsOf(sc).some(label => label.length > 3 && text.includes(label) &&
          screens.filter(o => o !== sc).every(o => !labelsOf(o).includes(label))));
      return hits.length === 1 ? hits[0] : undefined;
    };

    // Which screen each step acts on: the last one opened or identified earlier in the scenario.
    // A step before anything identifies the screen takes the first one identified after it.
    const entries: { key: string; useCase: string; screen: UiScreen | undefined }[] = [];
    let useCase = '';
    let current: UiScreen | undefined;
    for (const step of this.featureSteps()) {
      if (step.useCase !== useCase) {
        useCase = step.useCase;
        current = undefined;
      }
      if (/\b(opens|checks the)\b/.test(step.text)) current = byTitle(step.text) ?? current;
      current = uniqueTo(step.text) ?? current;
      entries.push({ key: `${step.keyword} ${this.toPattern(step.text).pattern}`, useCase, screen: current });
    }
    entries.forEach((e, i) => {
      if (!e.screen) e.screen = entries.slice(i + 1).find(n => n.useCase === e.useCase && n.screen)?.screen;
    });

    const contextOf = new Map<string, UiScreen | undefined>();
    for (const e of entries) if (!contextOf.has(e.key)) contextOf.set(e.key, e.screen);

    return this.bindings().map(b => this.wireOne(b, contextOf.get(`${b.keyword} ${b.pattern}`), byTitle));
  }

  /** The `ui` property a screen's page object is reached by: ScheduleManager → schedule. */
  private pageVar(s: UiScreen): string {
    return s.name.replace(/Manager$/, '').replace(/^./, c => c.toLowerCase());
  }

  private camel(text: string): string {
    return this.pascal(text).replace(/^./, c => c.toLowerCase());
  }

  private wireOne(b: StepBinding, context: UiScreen | undefined, byTitle: (t: string) => UiScreen | undefined): WiredStep {
    if (b.keyword === 'Given') {
      return { binding: b, lines: [], status: 'person', reason: 'set-up that spans several people and screens' };
    }

    const lines: string[] = [];
    const missed: string[] = [];
    let screen = context;
    let text = b.template;
    let note = 'actors.note(actors.current)';
    let who = 'actors.current';

    // Who acts: a role parameter, or a named person ("Bob opens …").
    const role = /^the \{actor\} (.+)$/.exec(text);
    const named = /^([A-Z][a-z]+) (.+)$/.exec(text);
    if (role) {
      lines.push('await actors.as(actor);');
      note = 'actors.note(actor)';
      who = 'actor';
      text = role[1];
    } else if (named && b.keyword === 'When') {
      who = this.ts(named[1].toLowerCase());
      lines.push(`await actors.as(${who});`);
      note = `actors.note(${who})`;
      text = named[2];
    }

    const ui = (s: UiScreen) => `ui.${this.pageVar(s)}`;
    const grid = (s: UiScreen | undefined, times: boolean) =>
      s?.optionGrids.find(g => /timeslot/i.test(g.label) === times);
    const single = (label: string) => this.pascal(label).replace(/s$/, '');
    const literalOrParam = (x: string, time: boolean) => {
      const p = /^\{(\w+)\}$/.exec(x.trim());
      if (p) return time ? `toSlot(${p[1]})` : p[1];
      return this.ts(x.trim());
    };

    // Whole-step forms first: they contain "and" that must not be split.
    let whole = /^only (.+) (?:is|are) offered$/.exec(text);
    if (b.keyword === 'Then' && whole) {
      const items = whole[1].split(/\s+and\s+/);
      const times = items.every(i => /^\{time\d*\}$/.test(i));
      const g = grid(screen, times);
      if (screen && g) {
        const list = items.map(i => literalOrParam(i, times)).join(', ');
        lines.push(`await eventually(() => ${ui(screen)}.get${single(g.label)}Options(), o => sameList(o, [${list}]), ${this.ts(`only ${whole[1]} offered`)});`);
        return { binding: b, lines, status: 'wired', reason: '' };
      }
    }
    whole = /^\{(time\d*)\} is offered again$/.exec(text);
    if (b.keyword === 'Then' && whole && screen && grid(screen, true)) {
      lines.push(`await eventually(() => ${ui(screen)}.getTimeslotOptions(), o => o.includes(toSlot(${whole[1]})), 'the slot to be offered again');`);
      return { binding: b, lines, status: 'wired', reason: '' };
    }
    whole = /^picks \{(time\d*)\} instead of \{(time\d*)\}(?: and clicks (.+))?$/.exec(text);
    if (whole && screen && grid(screen, true)) {
      lines.push(`await ${ui(screen)}.pickTimeslot(toSlot(${whole[2]}));   // slots toggle: deselect the old one`);
      lines.push(`await ${ui(screen)}.pickTimeslot(toSlot(${whole[1]}));`);
      text = whole[3] ? `clicks ${whole[3]}` : '';
    }

    let verb = '';
    for (const raw of text ? text.split(/,\s*(?:then\s+)?|\s+and\s+/) : []) {
      let clause = raw.trim();
      const leading = /^(opens|picks|adds|clicks|checks|confirms|enters)\b/.exec(clause)?.[1];
      if (leading) verb = leading;
      else if (verb === 'picks') clause = `picks ${clause}`;   // "picks 15 Jan and Website Audit"

      let m: RegExpExecArray | null;
      if (b.keyword === 'When' && /^(?:opens (.+)|checks the (.+) list)$/.test(clause) && byTitle(clause)) {
        screen = byTitle(clause)!;
        lines.push(`await ${ui(screen)}.open();`);
      } else if ((m = /^picks \{(date\d*)\}$/.exec(clause)) && screen?.fields.filter(f => f.type === 'date').length === 1) {
        const field = screen.fields.find(f => f.type === 'date')!;
        lines.push(`await ${ui(screen)}.fill${this.pascal(field.label)}(toInput(toDate(${m[1]})));`);
      } else if ((m = /^picks \{(time\d*)\}$/.exec(clause)) && grid(screen, true)) {
        lines.push(`await ${ui(screen!)}.pickTimeslot(toSlot(${m[1]}));`);
      } else if ((m = /^picks ([^{}]+)$/.exec(clause)) && grid(screen, false)) {
        lines.push(`await ${ui(screen!)}.pick${single(grid(screen, false)!.label)}(${this.ts(m[1])});`);
      } else if (/^enters (?:their|his|her) name$/.test(clause) && screen?.fields.some(f => f.required && /name/i.test(f.label))) {
        const field = screen.fields.find(f => f.required && /name/i.test(f.label))!;
        lines.push(`await ${ui(screen)}.fill${this.pascal(field.label)}(actors.displayName(${who}));`);
      } else if (/^adds a note$/.test(clause) && screen?.fields.some(f => /note/i.test(f.label))) {
        const field = screen.fields.find(f => /note/i.test(f.label))!;
        lines.push(`await ${ui(screen)}.fill${this.pascal(field.label)}(${note});`);
      } else if ((m = /^clicks (\w+) on the booking$/.exec(clause)) && screen?.cardList?.actions.includes(m[1])) {
        lines.push(`await ${ui(screen)}.${m[1].toLowerCase()}Card(${note});`);
      } else if (/^confirms$/.test(clause) && lines.some(l => l.includes('deleteCard'))) {
        lines.push('// deleteCard accepts the confirmation dialog');
      } else if ((m = /^clicks (.+)$/.exec(clause)) && screen?.buttons.some(x => x.text === m![1])) {
        lines.push(`await ${ui(screen)}.click${this.pascal(m[1])}();`);
      } else if ((m = /^"\{(message\d*)\}" is shown$/.exec(clause))) {
        lines.push(`await ui.notifications.expectMessage(${m[1]});`);
      } else if (/^the booking (appears in|leaves) their list$/.test(clause) && screen?.cardList) {
        const appears = clause.includes('appears');
        lines.push(`await eventually(() => ${ui(screen)}.getCardTexts(), c => ${appears ? '' : '!'}c.some(x => x.includes(${note})), ${this.ts(clause)});`);
      } else if ((m = /^the booking shows \{(time\d*)\}$/.exec(clause)) && screen?.cardList) {
        lines.push(`await eventually(() => ${ui(screen)}.getCardTexts(), c => c.some(x => x.includes(${note}) && x.includes(toSlotStart(${m[1]}))), ${this.ts(clause)});`);
      } else {
        missed.push(clause);
      }
    }

    if (missed.length === 0) return { binding: b, lines, status: 'wired', reason: '' };
    const did = lines.some(l => !l.startsWith('await actors.as'));
    return {
      binding: b,
      lines,
      status: did ? 'partial' : 'person',
      reason: screen
        ? `no page-object method matches "${missed.join('", "')}"`
        : `the step doesn't say which screen it acts on ("${missed.join('", "')}")`
    };
  }

  /**
   * Walks each scenario's wired steps: when one submits a form (a button whose label the component
   * sets in code, like Add Schedule), every required field on that screen must have been filled since
   * the screen was opened. A Given or When left for a person could fill anything, so the check
   * stops there; a Then only checks, so it doesn't.
   */
  private findRequiredGaps(map: UiMap, wired: WiredStep[]): RequiredGap[] {
    const byKey = new Map(wired.map(w => [`${w.binding.keyword} ${w.binding.pattern}`, w]));
    const gaps: RequiredGap[] = [];

    let useCase = '';
    let filled = new Set<string>();
    let unknown = false;
    for (const step of this.featureSteps()) {
      if (step.useCase !== useCase) {
        useCase = step.useCase;
        filled = new Set();
        unknown = false;
      }
      const w = byKey.get(`${step.keyword} ${this.toPattern(step.text).pattern}`);
      if (!w || w.status !== 'wired') {
        if (step.keyword !== 'Then') unknown = true;   // a Then only checks; it never fills a form
        continue;
      }
      for (const line of w.lines) {
        for (const screen of map.screens) {
          const v = `ui.${this.pageVar(screen)}.`;
          if (line.includes(`${v}open()`)) {
            filled = new Set();
            unknown = false;
          }
          if (line.includes(`${v}editCard(`)) {
            screen.fields.forEach(f => filled.add(`${v}${f.label}`));   // editing loads the record into the form
          }
          for (const f of screen.fields) {
            if (line.includes(`${v}fill${this.pascal(f.label)}(`)) filled.add(`${v}${f.label}`);
          }
          const submit = screen.buttons.find(b => b.source.includes('text set at') && line.includes(`${v}click${this.pascal(b.text)}()`));
          if (submit && !unknown) {
            const missing = screen.fields.filter(f => f.required && !filled.has(`${v}${f.label}`)).map(f => f.label);
            if (missing.length > 0) gaps.push({ useCase: step.useCase, button: submit.text, fields: missing });
          }
        }
      }
    }
    return gaps;
  }

  private toWiredStepsCode(wired: WiredStep[]): string {
    if (wired.length === 0) return '';
    const done = wired.filter(w => w.status === 'wired').length;
    const usesHelpers = (name: string) => wired.some(w => w.lines.some(l => l.includes(`${name}(`)));
    const helpers = ['eventually', 'sameList', 'toDate', 'toInput', 'toSlot', 'toSlotStart'].filter(usesHelpers);

    const out: string[] = [
      `// Generated from ${this.featureFile()} (step 5), then wired to the page objects (step 6).`,
      `// ${done} of ${wired.length} bodies call the page objects; the rest stay pending (fixme), each with the reason.`,
      "// `actors` (one browser per person) and booking-text (the doc's wording → the app's formats)",
      '// are support code written once per app.',
      "import { Given, When, Then } from '../support/fixtures';",
      ...(helpers.length ? [`import { ${helpers.join(', ')} } from '../support/booking-text';`] : []),
      ''
    ];

    wired.forEach((w, i) => {
      const b = w.binding;
      if (i > 0) out.push('');
      out.push(`// ${b.useCases.join(', ')}: ${b.examples.join(' | ')}`);
      if (w.status === 'wired') {
        out.push(this.stepSignature(b, '{ actors, ui }'), ...w.lines.map(l => `  ${l}`), '});');
      } else {
        out.push(
          this.stepSignature(b, '{ $test }'),
          `  // Needs a person: ${w.reason}.`,
          ...w.lines.filter(l => !l.startsWith('await actors.as')).map(l => `  // ${l}`),
          `  $test.fixme(true, ${this.ts(`Needs a person: ${w.reason}`)});`,
          '});'
        );
      }
    });

    out.push('');
    return out.join('\n');
  }

  // ── API checks (C#, Reqnroll) ────────────────────────────
  /** Gherkin for the API checks: one scenario per check, set up by the use case's preconditions. */
  private toApiFeature(): string {
    const scenarios = this.apiScenarios();
    if (scenarios.length === 0) return '';
    const name = this.featureName() || 'Use cases';
    const out: string[] = [
      `# Generated from ${this.uploadedName() || 'the reviewed use-case flow'}. Change the use-case flow and regenerate; don't edit by hand.`,
      `@${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-api`,
      `Feature: ${name} API`,
      '',
      'API checks from the use-case flow: each one calls the API the way the person would, and checks what it answers.',
      ''
    ];
    for (const sc of scenarios) {
      out.push(`@${sc.useCase} @api`, `Scenario: ${sc.title}`, ...sc.steps.map(st => `\t${st.keyword} ${st.text}`), '');
    }
    return out.join('\n');
  }

  private toApiScenarios(): { useCase: string; title: string; steps: FeatureStep[] }[] {
    return this.reviewedUseCases().flatMap(u => u.api.map((check, i) => {
      const steps: FeatureStep[] = [];
      if (u.preconditions) steps.push({ keyword: 'Given', text: this.trimPeriod(u.preconditions), useCase: u.id });
      steps.push({ keyword: 'When', text: check.when, useCase: u.id });
      steps.push({ keyword: 'Then', text: check.then || 'the response is successful', useCase: u.id });
      return { useCase: u.id, title: `${u.id} API ${i + 1}: ${this.sentence(check.when)}`, steps };
    }));
  }

  /** "booking" → /api/schedules, from the use-case flow's Terms table. */
  private parseTerms(markdown: string): Record<string, string> {
    const section = /^##\s+Terms\s*$([\s\S]*?)(?=^##\s)/m.exec(markdown)?.[1] ?? '';
    const terms: Record<string, string> = {};
    for (const m of section.matchAll(/^\|\s*\*\*([^*|]+)\*\*\s*\|[^|]*\|\s*`?(\/api\/[^`|\s]+)`?\s*\|/gm)) {
      terms[m[1].trim().toLowerCase()] = m[2].replace(/^\/api\//, '');
    }
    return terms;
  }

  private toApiStepsCs(bindings: StepBinding[]): string {
    if (bindings.length === 0) return '';
    const out: string[] = [
      `// Generated from ${this.apiFeatureFile()}. Every step in the feature binds to exactly one method below.`,
      '// Bodies stay pending until step 6 generates the API client they call.',
      'using Reqnroll;',
      '',
      `namespace ${API_STEPS_NAMESPACE};`,
      '',
      '[Binding]',
      `public sealed class ${this.apiStepsClass()}`,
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

  // ── API client (C#), generated from the API map ──────────
  private apiControllers(map: ApiMap): ApiController[] {
    const paths = Object.values(this.terms()).map(p => p.split('/')[0]);
    return map.controllers.filter(c => c.name === 'Auth' || paths.includes(c.route.replace(/^api\//, '')));
  }

  /** GET api/schedules → GetSchedules, POST api/availabilities/timeslots → PostAvailabilitiesTimeslots. */
  private clientMethod(c: ApiController, e: ApiEndpoint): { name: string; params: string; call: string } {
    const resource = c.route.replace(/^api\//, '');
    const words = e.route.split('/').filter(w => w && !w.startsWith('{'));
    const hasId = /\{\w+\}/.test(e.route);
    const verb = e.verb.charAt(0) + e.verb.slice(1).toLowerCase();
    const name = verb + this.pascal(resource) + words.map(w => this.pascal(w)).join('') + (verb === 'Get' && hasId && words.length === 0 ? 'ById' : '');
    const withBody = e.verb === 'POST' || e.verb === 'PUT';
    const params = [hasId ? 'int id' : '', withBody ? 'object body' : ''].filter(Boolean).join(', ');
    const path = `${resource}${e.route ? `/${e.route}` : ''}`.replace(/\{\w+\}/, '{id}');
    const call = `Send(HttpMethod.${verb}, ${hasId ? `$"${path}"` : `"${path}"`}${withBody ? ', body' : ''})`;
    return { name, params, call };
  }

  private toApiClient(map: ApiMap): string {
    const lines: string[] = [];
    for (const c of this.apiControllers(map)) {
      for (const e of c.endpoints) {
        const m = this.clientMethod(c, e);
        lines.push(
          `    // ${e.source} · ${e.verb} ${c.route}${e.route ? `/${e.route}` : ''} · ${e.auth}${e.body ? ` · body ${e.body}` : ''}`,
          `    public Task<ApiResponse> ${m.name}(${m.params}) => ${m.call};`,
          ''
        );
      }
    }
    return [
      '// Generated from ruku-api.map.json, extracted from the RukuServiceApi controllers.',
      '// Each method cites the endpoint it calls; regenerate rather than edit by hand.',
      'using System.Net.Http.Headers;',
      'using System.Net.Http.Json;',
      'using System.Text.Json;',
      '',
      `namespace ${API_SUPPORT_NAMESPACE};`,
      '',
      '/// <summary>The endpoints the use cases talk about, called as one signed-in person (or anonymously).</summary>',
      'public sealed class RukuApi(HttpClient http, string? token = null)',
      '{',
      ...lines,
      '    private async Task<ApiResponse> Send(HttpMethod method, string path, object? body = null)',
      '    {',
      '        using var request = new HttpRequestMessage(method, path);',
      '        if (token != null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);',
      '        if (body != null) request.Content = JsonContent.Create(body);',
      '        using var response = await http.SendAsync(request);',
      '        return new ApiResponse((int)response.StatusCode, await response.Content.ReadAsStringAsync());',
      '    }',
      '}',
      '',
      '/// <summary>What the API answered: the status, the raw body, and the 409 code if there is one.</summary>',
      'public sealed record ApiResponse(int Status, string Body)',
      '{',
      '    public string? Code => TryJson(out var json) && json.ValueKind == JsonValueKind.Object && json.TryGetProperty("code", out var code) ? code.GetString() : null;',
      '',
      '    public string[] Strings() => TryJson(out var json) && json.ValueKind == JsonValueKind.Array ? [.. json.EnumerateArray().Select(x => x.ToString())] : [];',
      '',
      '    public JsonElement[] Items() => TryJson(out var json) && json.ValueKind == JsonValueKind.Array ? [.. json.EnumerateArray()] : [];',
      '',
      '    private bool TryJson(out JsonElement json)',
      '    {',
      '        try { json = JsonDocument.Parse(Body).RootElement.Clone(); return true; }',
      '        catch (JsonException) { json = default; return false; }',
      '    }',
      '}',
      ''
    ].join('\n');
  }

  // ── Wiring: API step definitions → API client ────────────
  private wireApiBindings(map: ApiMap): WiredStep[] {
    return this.apiBindings().map(b => this.wireApiOne(b, map));
  }

  private wireApiOne(b: StepBinding, map: ApiMap): WiredStep {
    if (b.keyword === 'Given') {
      return { binding: b, lines: [], status: 'person', reason: 'set-up that spans several people and calls' };
    }
    const lines: string[] = [];
    const missed: string[] = [];
    const terms = this.terms();
    const controllers = this.apiControllers(map);
    const allCodes = map.controllers.flatMap(c => c.conflicts);
    let note = 'actors.Note(actors.Current)';

    const endpoint = (path: string, verb: string, route: string) => {
      const c = controllers.find(x => x.route === `api/${path.split('/')[0]}`);
      const sub = path.split('/').slice(1).join('/');
      const e = c?.endpoints.find(x => x.verb === verb && x.route === (sub || route));
      return c && e ? { c, e, m: this.clientMethod(c, e) } : null;
    };
    // Fill a request body from the step's values, by field name; anything else can't be guessed.
    const bodyFor = (e: ApiEndpoint, values: { date?: string; from?: string; time?: string; service?: string }) => {
      const parts: string[] = [];
      const unfilled: string[] = [];
      for (const f of e.bodyFields.filter(x => x !== 'Id' && x !== 'Uid')) {
        const key = f.charAt(0).toLowerCase() + f.slice(1);
        let value: string | null = null;
        if (/name/i.test(f)) value = 'actors.DisplayName(actors.Current)';
        else if (/^start/i.test(f) && values.from) value = values.from;
        else if (/^end/i.test(f) && values.date) value = `ApiDate(Date(${values.date}))`;
        else if (/date/i.test(f) && values.date) value = `ApiDate(Date(${values.date}))`;
        else if (/^services$/i.test(f) && values.service) value = `new[] { ${this.cs(values.service)} }`;
        else if (/^timeslots$/i.test(f) && values.time) value = `new[] { Slot(${values.time}) }`;
        else if (/note/i.test(f)) value = note;
        if (value) parts.push(`${key} = ${value}`);
        else unfilled.push(f);
      }
      return { body: `new { ${parts.join(', ')} }`, unfilled };
    };
    const call = (expr: string) => `actors.Last = await ${expr};`;

    // Then: what the API answered.
    let m: RegExpExecArray | null;
    if (b.keyword === 'Then') {
      if ((m = /^the response is (\d{3})(?: ([A-Z_]+))?$/.exec(b.template))) {
        lines.push(`Assert.AreEqual(${m[1]}, actors.Last.Status, actors.Last.Body);`);
        if (m[2] && !allCodes.includes(m[2])) {
          return { binding: b, lines, status: 'partial', reason: `the API never returns ${m[2]} (its 409 codes: ${allCodes.join(', ')})` };
        }
        if (m[2]) lines.push(`Assert.AreEqual(${this.cs(m[2])}, actors.Last.Code, actors.Last.Body);`);
        return { binding: b, lines, status: 'wired', reason: '' };
      }
      if ((m = /^only (.+) (?:is|are) offered$/.exec(b.template)) && m[1].split(/\s+and\s+/).every(i => /^\{time\d*\}$/.test(i))) {
        const slots = m[1].split(/\s+and\s+/).map(i => `Slot(${i.slice(1, -1)})`).join(', ');
        lines.push(`CollectionAssert.AreEqual(new[] { ${slots} }, actors.Last.Strings(), actors.Last.Body);`);
        return { binding: b, lines, status: 'wired', reason: '' };
      }
      if ((m = /^\{(time\d*)\} is offered again$/.exec(b.template))) {
        lines.push(`CollectionAssert.Contains(actors.Last.Strings(), Slot(${m[1]}), actors.Last.Body);`);
        return { binding: b, lines, status: 'wired', reason: '' };
      }
      return { binding: b, lines, status: 'person', reason: `no API answer matches "${b.template}"` };
    }

    // When: one or more calls, each made by whoever the clause names.
    for (const raw of b.template.split(/,\s*then\s+/)) {
      let clause = raw.trim();
      const role = /^the \{actor\} (.+)$/.exec(clause);
      const named = /^([A-Z][a-z]+) (.+)$/.exec(clause);
      if (role) {
        lines.push('await actors.As(actor);');
        note = 'actors.Note(actor)';
        clause = role[1];
      } else if (named) {
        const who = this.cs(named[1].toLowerCase());
        lines.push(`await actors.As(${who});`);
        note = `actors.Note(${who})`;
        clause = named[2];
      }

      let found: ReturnType<typeof endpoint> = null;
      if ((m = /^lists the (\w+?)s?$/.exec(clause)) && terms[m[1]] && (found = endpoint(terms[m[1]], 'GET', ''))) {
        lines.push(call(`actors.Api.${found.m.name}()`));
      } else if ((m = /^books ([^{}]+?) on \{(date\d*)\} at \{(time\d*)\}$/.exec(clause)) && terms['booking'] && (found = endpoint(terms['booking'], 'POST', ''))) {
        const { body, unfilled } = bodyFor(found.e, { service: m[1], date: m[2], time: m[3] });
        if (unfilled.length) missed.push(`${clause} (can't fill ${unfilled.join(', ')})`);
        else lines.push(call(`actors.Api.${found.m.name}(${body})`));
      } else if ((m = /^asks for the ([^{}]+?) slots on \{(date\d*)\}$/.exec(clause)) && terms['slots'] && (found = endpoint(terms['slots'], 'POST', ''))) {
        const { body, unfilled } = bodyFor(found.e, { service: m[1], date: m[2] });
        if (unfilled.length) missed.push(`${clause} (can't fill ${unfilled.join(', ')})`);
        else lines.push(call(`actors.Api.${found.m.name}(${body})`));
      } else if ((m = /^adds a ([^{}]+?) window from (\d{1,2}) to \{(date\d*)\} at \{(time\d*)\}$/.exec(clause)) && terms['window'] && (found = endpoint(terms['window'], 'POST', ''))) {
        const { body, unfilled } = bodyFor(found.e, { service: m[1], from: `ApiDate(DayOf(Date(${m[3]}), ${m[2]}))`, date: m[3], time: m[4] });
        if (unfilled.length) missed.push(`${clause} (can't fill ${unfilled.join(', ')})`);
        else lines.push(call(`actors.Api.${found.m.name}(${body})`));
      } else if ((m = /^cancels their (\w+)$/.exec(clause)) && terms[m[1]] && (found = endpoint(terms[m[1]], 'DELETE', '{id}'))) {
        const list = endpoint(terms[m[1]], 'GET', '');
        lines.push(`var id = await actors.IdOf(actors.Api.${list!.m.name}, ${note});`);
        lines.push(call(`actors.Api.${found.m.name}(id)`));
      } else {
        missed.push(clause);
      }
    }

    if (missed.length === 0) return { binding: b, lines, status: 'wired', reason: '' };
    const did = lines.some(l => !l.startsWith('await actors.As'));
    return { binding: b, lines, status: did ? 'partial' : 'person', reason: `no API call matches "${missed.join('", "')}"` };
  }

  private toWiredApiStepsCs(wired: WiredStep[]): string {
    if (wired.length === 0) return '';
    const done = wired.filter(w => w.status === 'wired').length;
    const out: string[] = [
      `// Generated from ${this.apiFeatureFile()} (step 5), then wired to the API client (step 6).`,
      `// ${done} of ${wired.length} bodies call the API; the rest stay pending, each with the reason.`,
      '// ApiActors (a signed-in API client per person) and ApiText (the doc\'s wording → the API\'s formats)',
      '// are support code written once per app.',
      'using Reqnroll;',
      `using ${API_SUPPORT_NAMESPACE};`,
      `using static ${API_SUPPORT_NAMESPACE}.ApiText;`,
      '',
      `namespace ${API_STEPS_NAMESPACE};`,
      '',
      '[Binding]',
      `public sealed class ${this.apiStepsClass()}(ApiActors actors)`,
      '{'
    ];
    wired.forEach((w, i) => {
      const b = w.binding;
      const args = b.params.map(p => `string ${p}`).join(', ');
      const awaits = w.lines.some(l => l.includes('await '));
      if (i > 0) out.push('');
      out.push(
        `    // ${b.useCases.join(', ')}: ${b.examples.join(' | ')}`,
        `    [${b.keyword}(@"${b.pattern.replace(/"/g, '""')}")]`,
        `    public ${awaits ? 'async ' : ''}Task ${b.method}(${args})`,
        '    {',
        ...w.lines.map(l => `        ${l}`),
        ...(w.status === 'wired'
          ? (awaits ? [] : ['        return Task.CompletedTask;'])
          : [`        // Needs a person: ${w.reason}.`, '        throw new PendingStepException();']),
        '    }'
      );
    });
    out.push('}', '');
    return out.join('\n');
  }

  /** A C# string literal. */
  private cs(text: string): string {
    return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }

  // ── Page objects (TypeScript, playwright-typescript-bdd framework layout) ───
  private pageFile(s: UiScreen | { name: string }): string {
    return `${s.name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}.page.ts`;
  }

  private toPageObjects(map: UiMap): PageObjectFile[] {
    return [...map.screens.map(s => this.toPageObject(s)), this.toNotificationsPage(map), this.toPagesIndex(map)];
  }

  private toPageObject(screen: UiScreen): PageObjectFile {
    const cls = `${screen.name}Page`;
    const locators: string[] = [];
    const methods: string[] = [];

    const locator = (name: string, expr: string, source: string) =>
      locators.push(`  // ${source}`, `  private get ${name}(): Locator { return ${expr}; }`, '');
    const method = (signature: string, body: string[]) =>
      methods.push(`  async ${signature} {`, ...body.map(l => `    ${l}`), '  }', '');

    if (screen.open?.tab) {
      const tab = `${this.camel(screen.open.tab)}Tab`;
      locator(tab, `this.page.getByRole('button', { name: ${this.ts(screen.open.tab)}, exact: true })`, screen.open.source ?? '');
      method('open(): Promise<void>', [
        `await this.${tab}.click();`,
        "await this.page.waitForLoadState('networkidle');   // the screen loads its data when it opens"
      ]);
    } else if (screen.open) {
      method('open(): Promise<void>', [`await this.page.goto(${this.ts(screen.open.route)});`]);
    }

    for (const f of screen.fields) {
      const name = `${this.camel(f.label)}Field`;
      // A datepicker's calendar popup carries the field's label too, so match the input by role.
      locator(name, f.type === 'date'
        ? `this.page.getByRole('textbox', { name: ${this.ts(f.label)}, exact: true })`
        : `this.page.getByLabel(${this.ts(f.label)})`, f.source + (f.required ? ' (required)' : ''));
      method(`fill${this.pascal(f.label)}(value: string): Promise<void>`, [
        `await this.${name}.fill(value);`,
        ...(f.type === 'date' ? [`await this.${name}.blur();   // the datepicker validates on blur`] : [])
      ]);
    }

    for (const g of screen.optionGrids) {
      const plural = this.camel(g.label);
      const single = this.pascal(g.label).replace(/s$/, '');
      locator(`${plural}Options`, `this.page.locator(${this.ts(`${g.css} button`)})`, g.source);
      method(`pick${single}(option: string): Promise<void>`, [
        `await this.${plural}Options.filter({ hasText: option }).click();`
      ]);
      method(`get${single}Options(): Promise<string[]>`, [
        `return (await this.${plural}Options.allInnerTexts()).map(o => o.trim());`
      ]);
    }

    for (const b of screen.buttons) {
      const name = `${this.camel(b.text)}Button`;
      locator(name, `this.page.getByRole('button', { name: ${this.ts(b.text)}, exact: true })`, b.source);
      method(`click${this.pascal(b.text)}(): Promise<void>`, [`await this.${name}.click();`]);
    }

    for (const l of screen.links) {
      const name = `${this.camel(l.text)}Link`;
      // An <a> with (click) and no href has no link role, so match it by its exact text, inside the element
      // that encloses it: a screen can contain the site header, which shows some of the same text.
      const within = [screen.selector, l.container ? `.${l.container}` : ''].filter(Boolean).join(' ');
      const scope = within ? `this.page.locator(${this.ts(within)})` : 'this.page';
      locator(name, `${scope}.getByText(${this.ts(l.text)}, { exact: true })`,
        `${l.source} (no href, so matched by text${within ? `, within ${within}` : ''})`);
      method(`click${this.pascal(l.text)}Link(): Promise<void>`, [`await this.${name}.click();`]);
    }

    if (screen.cardList) {
      locator('cards', "this.page.locator('app-horizontal-card-list mat-card')", screen.cardList.source);
      method('getCardTexts(): Promise<string[]>', ['return this.cards.allInnerTexts();']);
      for (const action of screen.cardList.actions) {
        method(`${action.toLowerCase()}Card(cardText: string): Promise<void>`, [
          ...(action === 'Delete' ? ['this.setupDialogHandler();   // Delete asks for confirmation'] : []),
          `await this.cards.filter({ hasText: cardText }).getByRole('button', { name: ${this.ts(action)} }).click();`
        ]);
      }
    }

    const code = [
      '// Generated from ruku-bookings.ui.json, extracted from the Ruku Bookings source.',
      '// Each locator cites the template line it came from; regenerate rather than edit by hand.',
      "import { Locator } from '@playwright/test';",
      "import { BasePage } from './base.page';",
      '',
      `export class ${cls} extends BasePage {`,
      ...locators,
      ...methods.slice(0, -1),
      '}',
      ''
    ].join('\n');

    return { name: this.pageFile(screen), code, locators: locators.length / 3 };
  }

  /** Toasts are shared by every screen, so they get one page object listing every message the source can show. */
  private toNotificationsPage(map: UiMap): PageObjectFile {
    const messages = [...new Set(map.screens.flatMap(s => s.messages.map(m => m.text)))];
    const code = [
      '// Generated from ruku-bookings.ui.json, extracted from the Ruku Bookings source.',
      "import { Locator } from '@playwright/test';",
      "import { BasePage } from './base.page';",
      '',
      'export class NotificationsPage extends BasePage {',
      `  // ${map.toast.source}`,
      `  private get toast(): Locator { return this.page.locator(${this.ts(map.toast.css)}); }`,
      '',
      '  /** Every message the components pass to showToast(), so a step can only expect one that exists. */',
      '  static readonly knownMessages: readonly string[] = [',
      ...messages.map(m => `    ${this.ts(m)},`),
      '  ];',
      '',
      '  async expectMessage(message: string, timeoutMs = 5000): Promise<void> {',
      '    // Toasts close on their own, so collect every one that appears while waiting:',
      '    // a failure then says what the person actually saw.',
      '    const seen: string[] = [];',
      '    const end = Date.now() + timeoutMs;',
      '    while (Date.now() < end) {',
      '      for (const text of await this.toast.allInnerTexts()) {',
      '        const shown = text.trim();',
      '        if (shown.includes(message)) return;',
      '        if (shown && !seen.includes(shown)) seen.push(shown);',
      '      }',
      '      await this.page.waitForTimeout(100);',
      '    }',
      "    throw new Error(`Expected the message \"${message}\". Shown instead: [${seen.join(' | ')}]`);",
      '  }',
      '}',
      ''
    ].join('\n');
    return { name: 'notifications.page.ts', code, locators: 1 };
  }

  /** Every page object, built on one page: the `ui` fixture builds them on whoever is acting. */
  private toPagesIndex(map: UiMap): PageObjectFile {
    const entries = [
      ...map.screens.map(s => ({ cls: `${s.name}Page`, file: this.pageFile(s), prop: this.pageVar(s) })),
      { cls: 'NotificationsPage', file: 'notifications.page.ts', prop: 'notifications' }
    ];
    const code = [
      '// Generated with the page objects: every screen, built on the page of whoever is acting.',
      "import { Page } from '@playwright/test';",
      ...entries.map(e => `import { ${e.cls} } from './${e.file.replace(/\.ts$/, '')}';`),
      '',
      'export function pagesOn(page: Page) {',
      '  return {',
      ...entries.map(e => `    ${e.prop}: new ${e.cls}(page),`),
      '  };',
      '}',
      '',
      'export type Pages = ReturnType<typeof pagesOn>;',
      ''
    ].join('\n');
    return { name: 'pages.ts', code, locators: 0 };
  }

  /** A TypeScript string literal. */
  private ts(text: string): string {
    return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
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
