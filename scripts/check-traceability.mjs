#!/usr/bin/env node
// Gate de rastreabilidade (só leitura, Node puro). Confere no PRD e nos contratos:
// R01–R13 citadas; cada aresta do grafo com critério cross-feature; uma wave com 2+ features;
// cada feature com spec/plano/contrato quando já especificada (obrigatório para todas quando o estado diz done);
// cada critério da feature e cada cross-feature que a envolve no mapeamento de algum contrato.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const prd = readFileSync(join(root, 'docs/PRD.md'), 'utf8');
const progress = JSON.parse(readFileSync(join(root, 'docs/prd_progress.json'), 'utf8'));
const errors = [];

const criteria = [...prd.matchAll(/\*\*((?:F0\d-AC-\d\d)|(?:X-F0\d-F0\d-\d\d))\*\*([^\n]*)/g)].map((m) => ({ id: m[1], text: m[2] }));
for (let r = 1; r <= 13; r += 1) {
  const rid = `R${String(r).padStart(2, '0')}`;
  if (!criteria.some((c) => c.text.includes(rid))) errors.push(`${rid} não é citada em nenhum critério do PRD`);
}
const edges = [...prd.matchAll(/^\s*(F0\d) --> (F0\d)\s*$/gm)].map((m) => [m[1], m[2]]);
if (edges.length === 0) errors.push('PRD sem arestas no grafo mermaid');
for (const [from, to] of edges) {
  if (!criteria.some((c) => c.id.startsWith(`X-${to}-${from}-`))) errors.push(`aresta ${from} --> ${to} sem critério X-${to}-${from}-nn`);
}
const waves = [...prd.matchAll(/^- \*\*W\d[^*]*\*\*:? (.*)$/gm)].map((m) => m[1].match(/F0\d/g) ?? []);
if (!waves.some((w) => w.length >= 2)) errors.push('nenhuma wave com duas ou mais features');
if (!/## 7\. Out of Scope/.test(prd)) errors.push('PRD sem seção de fora de escopo');

const featureIds = Object.keys(progress.features);
const dirs = existsSync(join(root, 'docs/features')) ? readdirSync(join(root, 'docs/features')) : [];
const allDone = featureIds.every((f) => progress.features[f].status === 'done');
const manifests = {};
for (const fid of featureIds) {
  const dir = dirs.find((d) => d.startsWith(`${fid}-`));
  const required = allDone || progress.features[fid].status !== 'pending';
  if (!dir) {
    if (required) errors.push(`${fid}: pasta docs/features/${fid}-* ausente`);
    continue;
  }
  for (const file of ['spec.md', 'plan.md', 'contract.md']) {
    if (!existsSync(join(root, 'docs/features', dir, file))) errors.push(`${fid}: ${file} ausente`);
  }
  const contractPath = join(root, 'docs/features', dir, 'contract.md');
  if (!existsSync(contractPath)) continue;
  const contract = readFileSync(contractPath, 'utf8');
  const manifest = contract.split(/^## Coverage Manifest/m)[1]?.split(/^## /m)[0] ?? '';
  if (!manifest) errors.push(`${fid}: contract.md sem seção "## Coverage Manifest"`);
  const items = new Set([...contract.matchAll(/^#### `([A-Z0-9-]+)`/gm)].map((m) => m[1]));
  manifests[fid] = manifest;
  for (const c of criteria.filter((c) => c.id.startsWith(`${fid}-AC-`))) {
    const row = manifest.split('\n').find((l) => l.includes(c.id));
    if (!row) { errors.push(`${fid}: ${c.id} fora do Coverage Manifest`); continue; }
    const refs = [...row.matchAll(/`([A-Z0-9]+-[A-Z0-9-]+-\d\d)`/g)].map((m) => m[1]);
    if (refs.length === 0) errors.push(`${fid}: ${c.id} sem item no manifest`);
    for (const ref of refs) if (!items.has(ref)) errors.push(`${fid}: ${c.id} aponta para item inexistente ${ref}`);
  }
}
for (const c of criteria.filter((c) => c.id.startsWith('X-'))) {
  const [, consumer, provider] = c.id.split('-');
  const involved = [consumer, provider];
  const specified = involved.filter((f) => manifests[f] !== undefined);
  if (specified.length < involved.length && !allDone) continue; // ainda não há os dois contratos
  if (!involved.some((f) => (manifests[f] ?? '').includes(c.id))) errors.push(`${c.id}: não está no mapeamento de ${involved.join(' nem de ')}`);
}

if (errors.length) {
  console.error(`rastreabilidade: ${errors.length} problema(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`rastreabilidade OK: ${criteria.length} critérios, ${edges.length} arestas, R01–R13 citadas`);
