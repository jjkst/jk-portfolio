#!/usr/bin/env node
// Builds the UI map that step 6 of the QA pipeline demo turns into page objects.
//
// Reads the Ruku Bookings Angular templates and component classes and records, per screen,
// what a test can reach: labelled form fields, option grids, buttons (including labels set
// in code), card actions, links and toast messages. Every entry cites file:line, so a
// generated locator can be traced back to the source it came from.
//
// Usage: node scripts/extract-ui-map.mjs [path/to/ruku-bookings/src/lib] [out.json]

import fs from 'node:fs';
import path from 'node:path';

const LIB = path.resolve(process.argv[2] ?? '../ruku-features/projects/ruku-bookings/src/lib');
const OUT = path.resolve(process.argv[3] ?? 'public/samples/ruku-bookings.ui.json');

const SCREENS = [
  { dir: 'pages/login', name: 'Login', open: { route: '/login' } },
  { dir: 'components/service-manager', name: 'ServiceManager' },
  { dir: 'components/availability-manager', name: 'AvailabilityManager' },
  { dir: 'components/schedule-manager', name: 'ScheduleManager' },
];

const rel = file => path.relative(LIB, file).split(path.sep).join('/');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const cite = (file, text, index) => `${rel(file)}:${lineOf(text, index)}`;
const squash = s => s.replace(/\s+/g, ' ').trim();

function read(dir, ext) {
  const file = fs.readdirSync(path.join(LIB, dir)).find(f => f.endsWith(`.component.${ext}`) && !f.endsWith('.spec.ts'));
  if (!file) throw new Error(`No .component.${ext} in ${dir}`);
  const full = path.join(LIB, dir, file);
  return { file: full, text: fs.readFileSync(full, 'utf8') };
}

/** Feature tabs ("Service Manager", …) are how the manager screens are opened. */
function featureTabs() {
  const { file, text } = read('pages/feature', 'html');
  const tabs = {};
  for (const m of text.matchAll(/<button[^>]*routerLink="([^"]+)"[^>]*>([^<]+)<\/button>/g)) {
    tabs[m[1]] = { tab: squash(m[2]), route: `/features/${m[1]}`, source: cite(file, text, m.index) };
  }
  return tabs;
}

/** String literals assigned to a field in the component class, e.g. formbuttonText. */
function assignedStrings(ts, field) {
  const out = [];
  for (const m of ts.text.matchAll(new RegExp(`${field}\\s*=\\s*'([^']+)'`, 'g'))) {
    if (!out.some(o => o.text === m[1])) out.push({ text: m[1], source: cite(ts.file, ts.text, m.index) });
  }
  return out;
}

/**
 * The first class of the nearest element that encloses position `index` in a template, e.g.
 * "toggle-mode" for the Register link. Text matches are scoped to it, because a screen can contain
 * other components (the login screen contains the site header, which also says "Sign In").
 */
function containerClass(template, index) {
  const VOID = new Set(['input', 'img', 'br', 'hr', 'meta', 'link']);
  const open = [];
  for (const t of template.slice(0, index).matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, attrs, selfClosing] = t;
    if (closing) {
      const at = open.map(o => o.tag).lastIndexOf(tag);
      if (at !== -1) open.length = at;
    } else if (!selfClosing && !VOID.has(tag.toLowerCase())) {
      open.push({ tag, cls: /\bclass="([^"]+)"/.exec(attrs)?.[1]?.split(/\s+/)[0] ?? null });
    }
  }
  return [...open].reverse().find(o => o.cls)?.cls ?? null;
}

function extractScreen(screen, tabs) {
  const html = read(screen.dir, 'html');
  const ts = read(screen.dir, 'ts');
  const folder = path.basename(screen.dir);
  const skipped = [];

  // Controls the component marks Validators.required, e.g. ContactName: ['', Validators.required]
  const required = new Set([...ts.text.matchAll(/(\w+)\s*:\s*\[[^\]]*Validators\.required/g)].map(m => m[1]));

  const fields = [];
  for (const m of html.text.matchAll(/<mat-form-field[\s\S]*?<\/mat-form-field>/g)) {
    const block = m[0];
    const label = /<mat-label>([\s\S]*?)<\/mat-label>/.exec(block)?.[1];
    const control = /\[?formControlName\]?="([^"]+)"/.exec(block)?.[1];
    if (!label || !control) continue;
    const at = cite(html.file, html.text, m.index + block.indexOf('<mat-label>'));
    if (label.includes('{{')) {
      skipped.push({ what: `field "${squash(label)}"`, why: 'label is built at runtime (one per list item)', source: at });
      continue;
    }
    const text = squash(label);
    if (fields.some(f => f.label === text)) continue;            // same field in login and register forms
    fields.push({ label: text, control, type: /matDatepicker/.test(block) ? 'date' : 'text', required: required.has(control), source: at });
  }

  const optionGrids = [];
  for (const m of html.text.matchAll(/<mat-label>([^<]+)<\/mat-label>\s*<div class="([a-z-]+-grid)"/g)) {
    optionGrids.push({ label: squash(m[1]).replace(/\*$/, ''), css: `.${m[2]}`, source: cite(html.file, html.text, m.index) });
  }

  const buttons = [];
  for (const m of html.text.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const [, attrs, inner] = m;
    if (/mat-icon-button/.test(attrs)) continue;                   // icon-only (arrows, remove ×)
    const at = cite(html.file, html.text, m.index);
    const bound = /\{\{\s*([\w.]+)[^}]*\}\}/.exec(inner)?.[1];
    if (bound) {
      const values = /^\w+$/.test(bound) ? assignedStrings(ts, bound) : [];
      if (values.length > 0) {
        for (const v of values) buttons.push({ text: v.text, source: `${at} (text set at ${v.source})` });
      } else {
        skipped.push({ what: `button bound to {{ ${bound} }}`, why: 'text comes from data, not code', source: at });
      }
      continue;
    }
    const text = squash(
      inner
        .replace(/<span[^>]*visually-hidden[^>]*>[\s\S]*?<\/span>/g, '')
        .replace(/<mat-(icon|spinner)[\s\S]*?<\/mat-\1>/g, '')
        .replace(/<[^>]+>/g, ' ')
    );
    if (text && !buttons.some(b => b.text === text)) buttons.push({ text, source: at });
  }

  const links = [];
  for (const m of html.text.matchAll(/<a\s[^>]*\(click\)="[^"]+"[^>]*>([^<]+)<\/a>/g)) {
    links.push({ text: squash(m[1]), container: containerClass(html.text, m.index), source: cite(html.file, html.text, m.index) });
  }

  const cardMatch = /<app-horizontal-card-list[\s\S]*?<\/app-horizontal-card-list>/.exec(html.text);
  const cardList = cardMatch
    ? {
        actions: [/\(edit\)=/.test(cardMatch[0]) && 'Edit', /\(delete\)=/.test(cardMatch[0]) && 'Delete'].filter(Boolean),
        source: cite(html.file, html.text, cardMatch.index),
      }
    : null;

  const messages = [];
  for (const m of ts.text.matchAll(/showToast\(\s*'([^']+)'/g)) {
    if (!messages.some(x => x.text === m[1])) messages.push({ text: m[1], source: cite(ts.file, ts.text, m.index) });
  }

  const tab = tabs[folder];
  // The component's host element; links are matched inside it (and inside their own container).
  const selector = /selector:\s*'([^']+)'/.exec(ts.text)?.[1] ?? null;
  return {
    name: screen.name,
    selector,
    title: tab?.tab ?? screen.name.replace(/([a-z])([A-Z])/g, '$1 $2'),
    open: screen.open ?? (tab ? { tab: tab.tab, route: tab.route, source: tab.source } : null),
    fields,
    optionGrids,
    buttons,
    links,
    cardList,
    messages,
    skipped,
  };
}

const tabs = featureTabs();
const map = {
  app: 'ruku-bookings',
  extractedFrom: 'ruku-features/projects/ruku-bookings/src/lib',
  generated: new Date().toISOString().slice(0, 10),
  toast: { css: 'mat-snack-bar-container', source: 'base/base.component.ts (MatSnackBar)' },
  screens: SCREENS.map(s => extractScreen(s, tabs)),
};

fs.writeFileSync(OUT, JSON.stringify(map, null, 2) + '\n');
for (const s of map.screens) {
  console.log(
    `${s.name.padEnd(20)} fields ${s.fields.length}  grids ${s.optionGrids.length}  buttons ${s.buttons.length}  ` +
    `links ${s.links.length}  cards ${s.cardList ? s.cardList.actions.join('/') : '-'}  messages ${s.messages.length}  skipped ${s.skipped.length}`
  );
}
console.log(`→ ${path.relative(process.cwd(), OUT)}`);
