// Conferência da chave de parceiro (D2). Puro: só node:crypto.
import { createHash, timingSafeEqual } from 'node:crypto';

/** Nome do cabeçalho como o Node o entrega (minúsculo); `X-Api-Key` e `x-api-key` são o mesmo. */
export const PARTNER_KEY_HEADER = 'x-api-key';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Cabeçalho precisa ser string não vazia, igual à chave esperada (sensível a maiúsculas, sem trim). Compara os
 * sha256 com timingSafeEqual: digests de mesmo tamanho, então nem o conteúdo nem o tamanho da chave vazam por tempo.
 * Cabeçalho repetido (o Node entrega lista) é inválido.
 */
export function isPartnerKey(header: unknown, expected: string): boolean {
  if (typeof header !== 'string' || header.length === 0 || expected.length === 0) return false;
  return timingSafeEqual(digest(header), digest(expected));
}
