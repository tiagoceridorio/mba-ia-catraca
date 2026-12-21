-- F03 Compra e vagas: ingresso nasce pendente com a resposta do gateway já sorteada (R06); o worker aplica a resposta
-- vencida só a ingresso pendente (R08, F03-AC-06). Pendentes + confirmados ocupam vaga (R05).
CREATE TABLE tickets (
  id              TEXT PRIMARY KEY DEFAULT ('tkt_' || encode(gen_random_bytes(6), 'hex')),
  event_id        TEXT NOT NULL REFERENCES events(id),
  code            TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  channel         TEXT NOT NULL CHECK (channel IN ('showcase', 'partner')),
  buyer_user_id   UUID REFERENCES users(id),
  buyer_email     TEXT NOT NULL CHECK (buyer_email = lower(btrim(buyer_email)) AND position('@' IN buyer_email) > 1),
  price_cents     INTEGER NOT NULL CHECK (price_cents > 0),
  card_last4      TEXT NOT NULL CHECK (card_last4 ~ '^[0-9]{4}$'),
  gateway_outcome TEXT NOT NULL CHECK (gateway_outcome IN ('approved', 'declined')),
  payment_due_at  TIMESTAMPTZ NOT NULL,
  resolved_at     TIMESTAMPTZ,
  checked_in_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tickets_channel_buyer_ck CHECK ((channel = 'showcase') = (buyer_user_id IS NOT NULL)),
  CONSTRAINT tickets_resolved_ck CHECK ((status IN ('pending', 'cancelled')) = (resolved_at IS NULL)),
  CONSTRAINT tickets_checked_in_ck CHECK (checked_in_at IS NULL OR status IN ('confirmed', 'refunded')),
  CONSTRAINT tickets_due_ck CHECK (payment_due_at > created_at)
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_due_idx ON tickets (payment_due_at) WHERE status = 'pending';
CREATE INDEX tickets_buyer_idx ON tickets (buyer_user_id, created_at DESC) WHERE buyer_user_id IS NOT NULL;
