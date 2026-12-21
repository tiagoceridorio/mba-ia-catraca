-- F02 Eventos e gestão: evento nasce rascunho (R02), publicado vai à vitrine, cancelado (F06) sai de venda.
CREATE TABLE events (
  id           TEXT PRIMARY KEY DEFAULT ('evt_' || encode(gen_random_bytes(6), 'hex')),
  organizer_id UUID NOT NULL REFERENCES users(id),
  name         TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  starts_at    TIMESTAMPTZ NOT NULL,
  venue        TEXT NOT NULL CHECK (length(btrim(venue)) BETWEEN 1 AND 200),
  capacity     INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
  price_cents  INTEGER NOT NULL CHECK (price_cents BETWEEN 1 AND 100000000),
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  CONSTRAINT events_published_at_ck CHECK ((status = 'draft') = (published_at IS NULL)),
  CONSTRAINT events_cancelled_at_ck CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
CREATE INDEX events_organizer_idx ON events (organizer_id, starts_at);
CREATE INDEX events_on_sale_idx ON events (starts_at) WHERE status = 'published';
