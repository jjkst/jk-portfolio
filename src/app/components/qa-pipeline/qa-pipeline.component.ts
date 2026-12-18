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
  /** 1 = input, 2 = review gate, 3 = test cases, 4 = feature file */
  readonly stage = signal(1);
  readonly mining = signal(false);
  readonly doc = signal('');
  readonly uploadedName = signal('');
  readonly parseError = signal('');
  readonly testCases = signal<TestCase[]>([]);
  readonly featureName = signal('');
  readonly featureDescription = signal<string[]>([]);

  readonly csv = computed(() => this.toCsv(this.testCases()));
  readonly feature = computed(() => this.toFeature(this.testCases()));
  readonly featureFile = computed(() => `${this.featureName().replace(/[^A-Za-z0-9]+/g, '') || 'UseCases'}.feature`);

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

  reset(): void {
    this.stage.set(1);
    this.doc.set('');
    this.uploadedName.set('');
    this.parseError.set('');
    this.testCases.set([]);
    this.featureName.set('');
    this.featureDescription.set([]);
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
