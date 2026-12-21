// F07: HTML do painel. Um item por linha com id estável; nada de <strong>, que é a marcação das mensagens da F05 (D7).
import { esc } from '../../http/html.js';
import { formatCents } from '../f02-events/index.js';
import { dashboardItems, type DashboardNumbers } from './model.js';

export function dashboardSectionHtml(numbers: DashboardNumbers): string {
  const items = dashboardItems(numbers, formatCents).map(
    (item) => `<li id="${esc(item.id)}">${esc(item.label)}: ${esc(item.value)}</li>`,
  );
  return `\n${['<h2>Painel</h2>', '<ul>', ...items, '</ul>'].join('\n')}\n`;
}
