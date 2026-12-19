export interface Project {
  Id: number;
  Title: string;
  Subtitle?: string;
  Type: string;
  TechStack?: string;
  FileName: string;
  Github?: string;
  Webpage?: string;
  readmeExcludeSections?: string[];
  /** An interactive demo shown on the project page, e.g. 'qa-pipeline'. */
  Demo?: string;
}
