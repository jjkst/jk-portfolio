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
  priority: number;
  flow: FlowStep[];
}

interface TestStep {
  action: string;
  expected: string;
}

interface TestCase {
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
  /** 1 = input, 2 = review gate, 3 = test cases */
  readonly stage = signal(1);
  readonly mining = signal(false);
  readonly doc = signal('');
  readonly uploadedName = signal('');
  readonly parseError = signal('');
  readonly testCases = signal<TestCase[]>([]);

  readonly csv = computed(() => this.toCsv(this.testCases()));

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
    this.stage.set(3);
    input.value = '';
  }

  downloadCsv(): void {
    this.download(this.csv(), CSV_NAME, 'text/csv');
  }

  reset(): void {
    this.stage.set(1);
    this.doc.set('');
    this.uploadedName.set('');
    this.parseError.set('');
    this.testCases.set([]);
  }

  // ── Parsing ──────────────────────────────────────────────
  /** Reads every "## UCn — title" section: its preconditions, depth and numbered main flow. */
  private parseUseCases(markdown: string): UseCase[] {
    const useCases: UseCase[] = [];
    let current: UseCase | null = null;
    let inFlow = false;

    for (const raw of markdown.split(/\r?\n/)) {
      const line = raw.trim();

      const heading = /^##\s+(UC\d+)\s*[—–:-]\s*(.+)$/.exec(line);
      if (heading) {
        current = { id: heading[1], title: this.clean(heading[2]), preconditions: '', priority: 2, flow: [] };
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
        if (field[1].toLowerCase() === 'depth') current.priority = /smoke/i.test(field[2]) ? 1 : 2;
        else current.preconditions = this.clean(field[2]);
        continue;
      }
      if (/^\*\*Main flow\*\*/i.test(line)) {
        inFlow = true;
        continue;
      }

      const item = /^\d+\.\s+(.+)$/.exec(line);
      if (inFlow && item) {
        current.flow.push(this.toFlowStep(this.clean(item[1])));
      } else if (inFlow && line && current.flow.length > 0) {
        inFlow = false;                             // the numbered list has ended
      }
    }

    return useCases.filter(u => u.flow.length > 0);
  }

  /** The last arrow separates what the actor does from what they should see. */
  private toFlowStep(text: string): FlowStep {
    const parts = text.split(/\s+→\s+/).map(p => this.trimPeriod(p)).filter(p => p.length > 0);
    if (parts.length < 2) return { when: this.trimPeriod(text), then: '' };
    return { when: parts.slice(0, -1).join(', then '), then: parts[parts.length - 1] };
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

    return { title: `${u.id}: ${u.title}`, priority: u.priority, gherkin, steps };
  }

  private sentence(text: string): string {
    const t = this.trimPeriod(text);
    return t.charAt(0).toUpperCase() + t.slice(1);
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
        '',                                   // Tags — set later from the .feature file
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
