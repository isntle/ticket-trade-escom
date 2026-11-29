CREATE TABLE IF NOT EXISTS infra.estado_recinto (
  id_recinto bigint PRIMARY KEY REFERENCES ticket_trade."Recinto"(id_recinto),
  activo boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  id_cuenta bigint NOT NULL REFERENCES ticket_trade."Cuenta"(id_cuenta),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE infra.estado_recinto ENABLE ROW LEVEL SECURITY;
