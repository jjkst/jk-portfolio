import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AnimateOnScrollDirective } from '../../directives/animate-on-scroll.directive';
import { ProjectsComponent } from '../../components/projects/projects.component';
import { HeaderComponent } from '../../components/header/header.component';
import { FooterComponent } from '../../components/footer/footer.component';
import { QaPipelineComponent } from '../../components/qa-pipeline/qa-pipeline.component';
import { QaPipelinePitchComponent } from '../../components/qa-pipeline-pitch/qa-pipeline-pitch.component';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [
    RouterLink,
    QaPipelineComponent,
    QaPipelinePitchComponent,
    ProjectsComponent,
    HeaderComponent,
    FooterComponent,
    AnimateOnScrollDirective
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.scss'
})
export class HomeComponent {}
