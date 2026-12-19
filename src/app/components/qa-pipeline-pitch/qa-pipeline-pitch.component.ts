import { Component } from '@angular/core';
import { AnimateOnScrollDirective } from '../../directives/animate-on-scroll.directive';

/** Why the use-case flow matters: shown with the demo on the QA pipeline's project page. */
@Component({
  selector: 'app-qa-pipeline-pitch',
  standalone: true,
  imports: [AnimateOnScrollDirective],
  templateUrl: './qa-pipeline-pitch.component.html',
  styleUrl: './qa-pipeline-pitch.component.scss'
})
export class QaPipelinePitchComponent {}
