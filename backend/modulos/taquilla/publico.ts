import type { PoolClient } from "pg";
import { modoBaseDatos } from "../../bd/pool.js";
import { fallo } from "../../comun/http.js";

export type PublicoPermitidoCodigo = "todos" | "ipn" | "estudiantes_ipn";

const infraPublicoLista = new Set<string>();
const SQL_INFRA_PUBLICO = `
CREATE SCHEMA IF NOT EXISTS infra;
CREATE TABLE IF NOT EXISTS infra.evento_publico_permitido (
  id_evento bigint PRIMARY KEY REFERENCES ticket_trade."Evento"(id_evento) ON DELETE CASCADE,
  publico text NOT NULL DEFAULT 'todos' CHECK (publico IN ('todos', 'ipn', 'estudiantes_ipn'))
);
`;

export async function asegurarInfraPublico(c: Pick<PoolClient, "query">) {
  const modo = modoBaseDatos();
  if (infraPublicoLista.has(modo)) return;
  const { rows: [estado] } = await c.query(
    "SELECT to_regclass('infra.evento_publico_permitido') IS NOT NULL AS ok",
  );
  if (!estado?.ok) {
    await c.query(SQL_INFRA_PUBLICO);
  }
  infraPublicoLista.add(modo);
}

export async function guardarPublicoPermitido(
  c: Pick<PoolClient, "query">,
  idEvento: string,
  publico: PublicoPermitidoCodigo,
) {
  await asegurarInfraPublico(c);
  await c.query(
    `INSERT INTO infra.evento_publico_permitido(id_evento, publico)
     VALUES ($1, $2)
     ON CONFLICT (id_evento) DO UPDATE SET publico = EXCLUDED.publico`,
    [idEvento, publico],
  );
}

export async function leerPublicoPermitidoEvento(
  c: Pick<PoolClient, "query">,
  idEvento: string,
): Promise<PublicoPermitidoCodigo> {
  // to_regclass nunca aborta una transacción abierta si la tabla aún no existe.
  const { rows: [estado] } = await c.query(
    "SELECT to_regclass('infra.evento_publico_permitido') IS NOT NULL AS existe",
  );
  if (!estado?.existe) return "todos";
  const r = await c.query(
    "SELECT publico FROM infra.evento_publico_permitido WHERE id_evento=$1",
    [idEvento],
  );
  const val = r.rows[0]?.publico;
  if (val === "ipn" || val === "estudiantes_ipn") return val;
  return "todos";
}

export function usuarioCumplePublicoPermitido(
  publico: PublicoPermitidoCodigo,
  usuario: { afiliacion?: string; roles?: string[] },
): boolean {
  if (publico === "todos") return true;
  const roles = usuario.roles || [];
  const esInstitucional =
    roles.includes("admin") || roles.includes("subdireccion");
  if (publico === "ipn") {
    return esInstitucional || usuario.afiliacion !== "externo";
  }
  // estudiantes_ipn: los estudiantes de ESCOM están incluidos en estudiantes del IPN.
  return usuario.afiliacion === "alumno";
}

/**
 * RF-62: Antes de registrar intención, aviso de cupo o confirmar una reservación,
 * comprueba que la cuenta cumpla el público permitido del evento.
 */
export async function comprobarPublicoPermitido(
  c: Pick<PoolClient, "query">,
  idEvento: string,
  usuario: { afiliacion?: string; roles?: string[] },
): Promise<void> {
  const publico = await leerPublicoPermitidoEvento(c, idEvento);
  if (usuarioCumplePublicoPermitido(publico, usuario)) return;
  if (publico === "estudiantes_ipn") {
    fallo(
      "Este evento está dirigido únicamente a estudiantes del IPN.",
      403,
      "PUBLICO_NO_PERMITIDO",
    );
  }
  fallo(
    "Este evento está dirigido únicamente a integrantes de la comunidad IPN.",
    403,
    "PUBLICO_NO_PERMITIDO",
  );
}
