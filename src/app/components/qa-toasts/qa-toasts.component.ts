import { Component, input, output } from '@angular/core';

export interface QaToast {
  id: number;
  kind: 'info' | 'success' | 'warn' | 'error';
  title: string;
  text: string;
}

/** The QA pipeline demo's notifications: what just happened, and what to do next. */
@Component({
  selector: 'app-qa-toasts',
  standalone: true,
  templateUrl: './qa-toasts.component.html',
  styleUrl: './qa-toasts.component.scss'
})
export class QaToastsComponent {
  readonly toasts = input<QaToast[]>([]);
  readonly dismiss = output<number>();
}
