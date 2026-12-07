import crypto from "node:crypto";
import { encolarCorreo } from "../correos/servicio.js";
import type { PoolClient } from "pg";
import { huella } from "../../comun/seguridad.js";
import { mostrarCodigos, fallo } from "../../comun/http.js";

export async function crearToken(
  c: PoolClient,
  id: string,
  correo: string,
  proposito: string,
  opciones: {activacion?: boolean} = {},
) {
  const token = crypto.randomBytes(32).toString("hex");
  await c.query(
    `UPDATE ticket_trade."TokenCuenta" SET utilizado_en=CURRENT_TIMESTAMP
    WHERE id_cuenta=$1 AND id_proposito_token_cuenta=(SELECT id_proposito_token_cuenta FROM ticket_trade."PropositoTokenCuenta" WHERE nombre=$2) AND utilizado_en IS NULL AND vence_en>CURRENT_TIMESTAMP`,
    [id, proposito],
  );
  await c.query(
    `INSERT INTO ticket_trade."TokenCuenta"(id_cuenta,id_proposito_token_cuenta,token_hash,correo_destino,vence_en)
    VALUES($1,(SELECT id_proposito_token_cuenta FROM ticket_trade."PropositoTokenCuenta" WHERE nombre=$2),$3,$4,
    CURRENT_TIMESTAMP+CASE WHEN $2='Recuperación de contraseña' THEN interval '30 minutes' ELSE interval '24 hours' END)`,
    [id, proposito, huella(token), correo],
  );
  await encolarCorreo(c, id, "token:" + huella(token), {
    tipo: "token",
    token,
    correo,
    proposito,
    ...(opciones.activacion ? {activacion:true} : {}),
  });
  return mostrarCodigos() ? token : undefined;
}
export async function consumirToken(
  c: PoolClient,
  token: unknown,
  proposito: string,
) {
  const limpio = typeof token === "string" ? token.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{64}$/.test(limpio))
    fallo("Enlace inválido, vencido o ya utilizado. Solicita un nuevo enlace abajo.");
  const r = await c.query(
    `UPDATE ticket_trade."TokenCuenta" SET utilizado_en=CURRENT_TIMESTAMP
    WHERE token_hash=$1 AND utilizado_en IS NULL AND vence_en>CURRENT_TIMESTAMP
    AND id_proposito_token_cuenta=(SELECT id_proposito_token_cuenta FROM ticket_trade."PropositoTokenCuenta" WHERE nombre=$2)
    RETURNING id_cuenta::text id,correo_destino correo`,
    [huella(limpio), proposito],
  );
  if (!r.rowCount)
    fallo("Enlace inválido, vencido o ya utilizado. Solicita un nuevo enlace abajo.");
  return r.rows[0] as { id: string; correo: string };
}
