// Regenerates src/assets/qa-pipeline.svg from scripts/qa-pipeline-card.mmd (the flowchart in
// docs/qa-pipeline-flow.md, wrapped into two rows to fit a project card) with the local Mermaid.
// Usage, from jk-portfolio: node scripts/render-pipeline-card.mjs scripts/qa-pipeline-card.mmd src/assets/qa-pipeline.svg
import { chromium } from '@playwright/test';
import fs from 'fs';

const [, , src, out] = process.argv;
const b = await chromium.launch();
const p = await b.newPage();
await p.setContent('<html><body style="margin:0"><div id="d"></div></body></html>');
await p.addScriptTag({ path: 'node_modules/mermaid/dist/mermaid.min.js' });
const svg = await p.evaluate(async (code) => {
  mermaid.initialize({
    startOnLoad: false, theme: 'base', htmlLabels: false,
    flowchart: { htmlLabels: false, curve: 'basis', padding: 14, nodeSpacing: 36, rankSpacing: 50 },
    themeVariables: {
      fontFamily: 'Helvetica, Arial, sans-serif', fontSize: '17px',
      primaryColor: '#1e2547', primaryTextColor: '#e6e9f5', primaryBorderColor: '#818cf8',
      lineColor: '#a5b4fc', clusterBkg: 'rgba(99,102,241,0.08)', clusterBorder: '#3b4170',
      edgeLabelBackground: '#0f1428', textColor: '#c7d2fe', nodeTextColor: '#e6e9f5', titleColor: '#a5b4fc'
    }
  });
  return (await mermaid.render('pipeline', code)).svg;
}, fs.readFileSync(src, 'utf8'));

const vb = /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);
const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const W = 1200, H = 675, top = 96, bottom = 52, pad = 36;
const scale = Math.min((W - 2 * pad) / vb[2], (H - top - bottom) / vb[3]);
const dx = (W - vb[2] * scale) / 2, dy = top + ((H - top - bottom) - vb[3] * scale) / 2;
const card = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t">
  <title id="t">QA pipeline: use-case flow to UI and API automation, in 8 steps</title>
  <!-- Rendered with Mermaid from the flowchart in docs/qa-pipeline-flow.md, wrapped into two rows to fit a card. -->
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0a0e1a"/><stop offset="45%" stop-color="#0f1428"/><stop offset="100%" stop-color="#151a3a"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <text x="${W / 2}" y="52" text-anchor="middle" fill="#e6e9f5" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="700">QA Pipeline</text>
  <text x="${W / 2}" y="80" text-anchor="middle" fill="#a5b4fc" font-family="Helvetica, Arial, sans-serif" font-size="17">Use-case flow → UI journeys (TypeScript) + API checks (C#)</text>
  <text x="${W / 2}" y="${H - 22}" text-anchor="middle" fill="#a5b4fc" font-family="Helvetica, Arial, sans-serif" font-size="16">↺  A missing step or a wrong rule found in steps 6–7 goes back to step 1</text>
  <svg id="pipeline" x="${dx.toFixed(1)}" y="${dy.toFixed(1)}" width="${(vb[2] * scale).toFixed(1)}" height="${(vb[3] * scale).toFixed(1)}" viewBox="${vb.join(' ')}">${inner}</svg>
</svg>
`;
fs.writeFileSync(out, card);

const q = await b.newPage({ viewport: { width: 1200, height: 675 } });
await q.setContent(`<img src="data:image/svg+xml;base64,${Buffer.from(card).toString('base64')}" style="width:1200px;height:675px;display:block">`);
await q.waitForTimeout(500);
// (also writes a PNG preview next to the SVG)
await q.screenshot({ path: out.replace(/\.svg$/, '.png') });
await b.close();
