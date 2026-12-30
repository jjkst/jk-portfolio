import { Component, input } from '@angular/core';

export interface FixCheck {
  label: string;
  ok: boolean;
  detail: string;
}

/** The fix for one app finding, run before and after, as stored in public/samples/booking-run-report.json. */
export interface FixView {
  useCase: string;
  title: string;
  recordedOn: string;
  pullRequest: { url: string; label: string };
  cause: string;
  change: string;
  file: string;
  diff: string[];
  results: { suite: string; before: string; after: string; note?: string }[];
  stillOpen: { useCase: string; text: string }[];
}

/** Step 8 of the QA pipeline demo: the fix, its before and after runs, and the pull request it ends in. */
@Component({
  selector: 'app-qa-fix-pr',
  standalone: true,
  templateUrl: './qa-fix-pr.component.html',
  styleUrl: './qa-fix-pr.component.scss'
})
export class QaFixPrComponent {
  readonly fix = input.required<FixView>();
  readonly checks = input.required<FixCheck[]>();
  /** True when the uploaded flow differs from the sample the recorded runs used. */
  readonly notRun = input(false);
}
