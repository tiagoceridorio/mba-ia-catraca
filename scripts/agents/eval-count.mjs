// Confere a linha **Itens:** de um relatório com os vereditos dos itens e com o número de itens do contrato.
// uso: node scripts/agents/eval-count.mjs <relatório> <contract.md>  → imprime "ok" ou a divergência (saída 1)
import { readFileSync } from 'node:fs';
const [report, contract] = process.argv.slice(2);
const text = readFileSync(report, 'utf8');
const items = (readFileSync(contract, 'utf8').match(/^#### `[A-Z0-9-]+`/gm) || []).length;
const count = (v) => (text.match(new RegExp(`\\*\\*Veredito:\\*\\*\\s*${v}\\b`, 'g')) || []).length;
const real = [count('PASS'), count('FAIL'), count('BLOCKED')];
const h = text.match(/\*\*Itens:\*\*\s*(\d+) aprovados\s*·\s*(\d+) reprovados\s*·\s*(\d+) bloqueados/);
const said = h ? h.slice(1, 4).map(Number) : null;
const problems = [];
if (!said) problems.push('falta a linha «- **Itens:** N aprovados · N reprovados · N bloqueados»');
else if (said.join() !== real.join()) problems.push(`a linha Itens diz ${said.join('/')} e os vereditos dos itens são ${real.join('/')}`);
if (real[0] + real[1] + real[2] !== items) problems.push(`há ${real[0] + real[1] + real[2]} vereditos para ${items} itens do contrato`);
if (problems.length) { console.log(problems.join('; ') + `. A linha Itens conta só os ${items} itens do contrato (sem os gates).`); process.exit(1); }
console.log('ok');
