import { Component, input, output } from '@angular/core';

export interface MergeCheck {
  label: string;
  ok: boolean;
  detail: string;
}

/** Step 8 of the QA pipeline demo: the checks a merge needs, and the reviewer's approval. */
@Component({
  selector: 'app-qa-merge-gate',
  standalone: true,
  templateUrl: './qa-merge-gate.component.html',
  styleUrl: './qa-merge-gate.component.scss'
})
export class QaMergeGateComponent {
  readonly checks = input.required<MergeCheck[]>();
  readonly reviewed = input(false);
  readonly ready = input(false);
  readonly failingUseCases = input<string[]>([]);
  /** True when the uploaded flow differs from the sample the recorded run used. */
  readonly notRun = input(false);
  readonly reviewedChange = output<boolean>();

  onReviewed(event: Event): void {
    this.reviewedChange.emit((event.target as HTMLInputElement).checked);
  }
}
