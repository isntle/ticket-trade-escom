CREATE TABLE IF NOT EXISTS infra.recinto_detalle (
  id_recinto bigint PRIMARY KEY REFERENCES ticket_trade."Recinto"(id_recinto),
  ubicacion text NOT NULL DEFAULT '',
  indicaciones text NOT NULL DEFAULT '',
  equipamiento jsonb NOT NULL DEFAULT '[]'::jsonb
);
CREATE TABLE IF NOT EXISTS infra.ocupacion_detalle (
  id_actividad_interna bigint PRIMARY KEY REFERENCES ticket_trade."ActividadInterna"(id_actividad_interna),
  titulo text NOT NULL,
  descripcion text NOT NULL DEFAULT '',
  id_cuenta bigint NOT NULL REFERENCES ticket_trade."Cuenta"(id_cuenta),
  creada_en timestamptz NOT NULL DEFAULT now(),
  cancelada_en timestamptz
);
ALTER TABLE infra.recinto_detalle ENABLE ROW LEVEL SECURITY;
ALTER TABLE infra.ocupacion_detalle ENABLE ROW LEVEL SECURITY;
