#!/usr/bin/env node
// Builds the API map that the QA pipeline demo turns into a C# API client (step 6).
//
// Reads the RukuServiceApi controllers and models and records, per controller: its route, auth
// policy, every endpoint (verb, route, method, auth override) including the ones inherited from
// BaseController<TEntity>, the 409 codes it can return, and its entity's fields. Every entry cites
// file:line, so a generated client method can be traced back to the code it calls.
//
// Usage: node scripts/extract-api-map.mjs [path/to/RukuApiService/RukuServiceApi] [out.json]

import fs from 'node:fs';
import path from 'node:path';

const API = path.resolve(process.argv[2] ?? '../RukuApiService/RukuServiceApi');
const OUT = path.resolve(process.argv[3] ?? 'public/samples/ruku-api.map.json');

const rel = file => path.relative(API, file).split(path.sep).join('/');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const read = file => fs.readFileSync(file, 'utf8');

/** A route without parameter constraints: {id:int} and {id} are the same route. */
const bare = route => route.replace(/\{(\w+):[^}]+\}/g, '{$1}');

const VERBS = { HttpGet: 'GET', HttpPost: 'POST', HttpPut: 'PUT', HttpDelete: 'DELETE' };

/** [HttpX("route")] attributes in a class body, with the method each one decorates. */
function endpointsIn(file, text) {
  const out = [];
  const rx = /\[(HttpGet|HttpPost|HttpPut|HttpDelete)(?:\("([^"]*)"\))?\]([\s\S]*?)public\s+(?:override\s+|virtual\s+)?(?:async\s+)?[\w<>\[\],\s]+?\s(\w+)\s*\(/g;
  for (const m of text.matchAll(rx)) {
    // Attributes can sit above the [HttpX] line too: take the attribute lines just before it.
    const before = text.slice(0, m.index).split('\n').slice(-4).filter(l => /^\s*\[/.test(l)).join('\n');
    const between = `${before}\n${m[3]}`;
    // The request body's type, e.g. ([FromBody] TimeslotRequest request): its fields are what the call sends.
    const params = text.slice(m.index + m[0].length, text.indexOf(')', m.index + m[0].length));
    const bodyType = /\[FromBody\]\s*(\w+)/.exec(params)?.[1] ?? null;
    out.push({
      verb: VERBS[m[1]],
      route: m[2] ?? '',
      method: m[4],
      body: bodyType,
      auth: /\[AllowAnonymous\]/.test(between) ? 'anonymous'
        : /Authorize\(Policy = AuthorizationPolicies\.(\w+)\)/.exec(between)?.[1] ?? null,
      source: `${rel(file)}:${lineOf(text, m.index)}`,
    });
  }
  return out;
}

/** Public properties of a class in Models/ or Controllers/, e.g. Schedule.ContactName : string. */
function fieldsOf(entity) {
  const candidates = [path.join(API, 'Models', `${entity}.cs`),
    ...fs.readdirSync(path.join(API, 'Controllers')).map(f => path.join(API, 'Controllers', f)),
    ...fs.readdirSync(path.join(API, 'Models')).map(f => path.join(API, 'Models', f))];
  const file = candidates.find(f => fs.existsSync(f) && new RegExp(`class\\s+${entity}\\b`).test(read(f)));
  if (!file) return [];
  const whole = read(file);
  // Only the entity's own class: a model file can hold more than one (Service.cs also has PricingPlan).
  const start = whole.search(new RegExp(`class\\s+${entity}\\b`));
  if (start === -1) return [];
  const next = whole.slice(start + 1).search(/\n\s*public\s+(?:sealed\s+)?class\s/);
  const text = next === -1 ? whole.slice(start) : whole.slice(start, start + 1 + next);
  return [...text.matchAll(/public\s+([\w<>?\[\]]+)\s+(\w+)\s*\{\s*get;\s*set;\s*\}/g)].map(m => ({
    name: m[2],
    type: m[1],
    source: `${rel(file)}:${lineOf(whole, start + m.index)}`,
  }));
}

const baseFile = path.join(API, 'Controllers', 'BaseController.cs');
const baseText = read(baseFile);
const baseEndpoints = endpointsIn(baseFile, baseText);

const controllers = [];
for (const name of fs.readdirSync(path.join(API, 'Controllers')).filter(f => f.endsWith('Controller.cs') && f !== 'BaseController.cs')) {
  const file = path.join(API, 'Controllers', name);
  const text = read(file);
  const cls = /public\s+(?:sealed\s+)?class\s+(\w+)Controller/.exec(text);
  if (!cls) continue;

  const entity = /:\s*BaseController<(\w+)\s*,/.exec(text)?.[1] ?? null;
  const classAuth = /\[Authorize\(Policy = AuthorizationPolicies\.(\w+)\)\][^\n]*\n(?:\[[^\n]*\n)*public\s+(?:sealed\s+)?class/.exec(text)?.[1]
    ?? (/\[Authorize\][^\n]*\n(?:\[[^\n]*\n)*public\s+(?:sealed\s+)?class/.test(text) ? 'Authenticated' : null);

  // Own endpoints, plus BaseController's that this controller doesn't override.
  const own = endpointsIn(file, text);
  const inherited = entity
    ? baseEndpoints
        .filter(b => !own.some(o => o.verb === b.verb && bare(o.route) === bare(b.route)))
        .map(b => ({ ...b, inheritedFrom: 'BaseController' }))
    : [];

  const conflicts = [...new Set([...text.matchAll(/code\s*=\s*"([A-Z_]+)"/g)].map(m => m[1]))];

  controllers.push({
    name: cls[1],
    route: `api/${cls[1].toLowerCase()}`,
    entity,
    auth: classAuth,
    endpoints: [...own, ...inherited].map(e => ({
      ...e,
      route: bare(e.route),
      auth: e.auth ?? classAuth ?? 'anonymous',
      body: e.body === 'TEntity' ? entity : e.body,
      bodyFields: e.body ? fieldsOf(e.body === 'TEntity' ? entity : e.body).map(f => f.name) : [],
    })),
    conflicts,
    fields: entity ? fieldsOf(entity) : [],
    source: `${rel(file)}:${lineOf(text, cls.index)}`,
  });
}

const map = {
  app: 'RukuServiceApi',
  extractedFrom: 'RukuApiService/RukuServiceApi',
  generated: new Date().toISOString().slice(0, 10),
  controllers: controllers.sort((a, b) => a.name.localeCompare(b.name)),
};

fs.writeFileSync(OUT, JSON.stringify(map, null, 2) + '\n');
for (const c of map.controllers) {
  console.log(`${c.route.padEnd(24)} ${String(c.endpoints.length).padStart(2)} endpoints  auth ${c.auth ?? '-'}  entity ${c.entity ?? '-'}  409s ${c.conflicts.join(',') || '-'}`);
}
console.log(`→ ${path.relative(process.cwd(), OUT)}`);
