// Códigos de erro do contrato fixo do brief (seção «API de parceiros»). Puro.
export const PARTNER_ERRORS = {
  unauthorized: 'unauthorized',
  invalid_request: 'invalid_request',
  event_not_available: 'event_not_available',
  sold_out: 'sold_out',
  ticket_not_found: 'ticket_not_found',
  internal_error: 'internal_error',
} as const;

export type PartnerErrorCode = (typeof PARTNER_ERRORS)[keyof typeof PARTNER_ERRORS];

export function errorBody(code: PartnerErrorCode): { error: PartnerErrorCode } {
  return { error: code };
}
