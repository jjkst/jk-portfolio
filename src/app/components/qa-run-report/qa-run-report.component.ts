import { Component, input } from '@angular/core';

/** A recorded run of both suites, as stored in public/samples/booking-run-report.json. */
export interface RunReportView {
  runs: { run: string; failure: string; diagnosis: string; fixedIn: string; kind: string }[];
  findings: { useCase: string; title: string; finding: string; outcome: string; status: string }[];
  suites: {
    name: string;
    language: string;
    repo: string;
    command: string;
    stepBodies: { generated: number; byPerson: number };
    consecutiveRuns: number;
    results: { useCase: string; title: string; status: string; reason?: string; note?: string }[];
  }[];
}

/** One use case traced from the flow to its results. */
export interface CoverageView {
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

/** Step 7 of the QA pipeline demo: what each run caught, what it found, and each suite's result. */
@Component({
  selector: 'app-qa-run-report',
  standalone: true,
  templateUrl: './qa-run-report.component.html',
  styleUrl: './qa-run-report.component.scss'
})
export class QaRunReportComponent {
  readonly report = input.required<RunReportView>();
  /** How the uploaded flow differs from the sample this run was recorded for; '' when it doesn't. */
  readonly notRun = input('');
  /** Coverage of the reviewed use-case flow, from flow to results. */
  readonly coverage = input<CoverageView[]>([]);
}
