import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AnimateOnScrollDirective } from '../../directives/animate-on-scroll.directive';

/** Why the use-case flow matters, and the plans: shown with the demo on the QA pipeline's project page. */
@Component({
  selector: 'app-qa-pipeline-pitch',
  standalone: true,
  imports: [RouterLink, AnimateOnScrollDirective],
  templateUrl: './qa-pipeline-pitch.component.html',
  styleUrl: './qa-pipeline-pitch.component.scss'
})
export class QaPipelinePitchComponent {
  /** 'all' on the project page; 'plans' on the home page, under the demo. */
  readonly show = input<'all' | 'plans'>('all');
}
