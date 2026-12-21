#!/usr/bin/env node
// Gate dos relatórios de avaliação e do arquivo de estado (só leitura, Node + git).
// - cada relatório em docs/features/*/evals/ aparece em no máximo um commit (imutável depois de commitado);
// - cada relatório tem data, commit avaliado, ferramenta, modelo e veredito geral;
// - feature "done" no estado aponta para o relatório mais recente dela, que existe e aprova tudo.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const progress = JSON.parse(readFileSync(join(root, 'docs/prd_progress.json'), 'utf8'));
const errors = [];
const featuresDir = join(root, 'docs/features');
const dirs = existsSync(featuresDir) ? readdirSync(featuresDir) : [];

const reportsOf = (dir) => {
  const evals = join(featuresDir, dir, 'evals');
  return existsSync(evals) ? readdirSync(evals).filter((f) => /^eval-.*\.md$/.test(f)).sort() : [];
};

for (const dir of dirs) {
  for (const file of reportsOf(dir)) {
    const rel = `docs/features/${dir}/evals/${file}`;
    const commits = execFileSync('git', ['log', '--no-renames', '--format=%H', '--', rel], { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    if (commits.length > 1) errors.push(`${rel}: alterado depois de commitado (${commits.length} commits)`);
    const text = readFileSync(join(root, rel), 'utf8');
    for (const field of ['Data', 'Commit avaliado', 'Ferramenta', 'Modelo', 'Veredito geral']) {
      if (!text.includes(`**${field}:**`)) errors.push(`${rel}: falta o campo **${field}:**`);
    }
  }
}

for (const [fid, entry] of Object.entries(progress.features)) {
  if (entry.status !== 'done') continue;
  const dir = dirs.find((d) => d.startsWith(`${fid}-`));
  const latest = dir ? reportsOf(dir).at(-1) : undefined;
  if (!latest) { errors.push(`${fid}: done sem relatório`); continue; }
  const expected = `docs/features/${dir}/evals/${latest}`;
  if (entry.report_path !== expected) errors.push(`${fid}: report_path=${entry.report_path}; o mais recente é ${expected}`);
  const text = readFileSync(join(root, expected), 'utf8');
  if (!/\*\*Veredito geral:\*\* APROVADO\b/.test(text)) errors.push(`${fid}: o relatório mais recente não aprova tudo`);
  // o relatório que fecha a feature: cabeçalho igual aos vereditos, e um veredito por item do contrato
  const header = text.match(/\*\*Itens:\*\*\s*(\d+) aprovados\s*·\s*(\d+) reprovados\s*·\s*(\d+) bloqueados/);
  const count = (v) => (text.match(new RegExp(`\\*\\*Veredito:\\*\\*\\s*${v}\\b`, 'g')) || []).length;
  const real = [count('PASS'), count('FAIL'), count('BLOCKED')];
  const contract = readFileSync(join(root, `docs/features/${dir}/contract.md`), 'utf8');
  const items = (contract.match(/^#### `[A-Z0-9-]+`/gm) || []).length;
  if (!header) errors.push(`${fid}: falta a linha **Itens:** no relatório`);
  else if (header.slice(1, 4).map(Number).join() !== real.join()) errors.push(`${fid}: cabeçalho diz ${header.slice(1, 4).join('/')}, os itens dizem ${real.join('/')}`);
  if (real[0] !== items || real[1] + real[2] > 0) errors.push(`${fid}: ${real[0]} PASS para ${items} itens do contrato`);
}

if (errors.length) {
  console.error(`relatórios e estado: ${errors.length} problema(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
const done = Object.values(progress.features).filter((f) => f.status === 'done').length;
console.log(`relatórios e estado OK: ${done}/${Object.keys(progress.features).length} features done`);
