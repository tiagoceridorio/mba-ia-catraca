// Validação do corpo da compra pela API (D3, D4). Pura: importa só arquivos puros de F01 e F03 (D8).
import { isValidEmail, normalizeEmail } from '../f01-accounts/validation.js';
import { isValidCardNumber } from '../f03-purchase/model.js';

export interface PurchaseBody {
  buyerEmail: string;
  cardNumber: string;
}

export type ParsedPurchaseBody = { ok: true; value: PurchaseBody } | { ok: false };

/**
 * Texto cru do corpo → objeto JSON com `buyerEmail` (regra de e-mail do cadastro, já normalizado) e `cardNumber`
 * (16 dígitos depois de trim das pontas, como na vitrine). Campos extras são ignorados. Qualquer outra coisa → falha.
 */
export function parsePurchaseBody(raw: unknown): ParsedPurchaseBody {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return { ok: false };
  const { buyerEmail, cardNumber } = data as Record<string, unknown>;
  if (typeof buyerEmail !== 'string' || typeof cardNumber !== 'string') return { ok: false };
  const email = normalizeEmail(buyerEmail);
  if (!isValidEmail(email) || !isValidCardNumber(cardNumber)) return { ok: false };
  return { ok: true, value: { buyerEmail: email, cardNumber } };
}
