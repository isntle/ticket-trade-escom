import "dotenv/config";
import pg from "pg";
import { opciones, ejecutarSql } from "./bd";
import { prepararConfiguracion, conservarPlazos } from "../modulos/organizacion/calendario";

const pool = new pg.Pool(opciones());
const cliente = await pool.connect();
try {
  await cliente.query("BEGIN");
  await prepararConfiguracion(cliente);
  await conservarPlazos(cliente);
  await ejecutarSql(cliente, "migraciones/20_calendario_ipn_2026_2027.sql");
  await cliente.query("UPDATE infra.calendario_revision SET version=version+1,actualizado_en=now()");
  await cliente.query("SELECT ticket_trade.validar_integridad()");
  await cliente.query("COMMIT");
  console.log("Calendario IPN escolarizado 2026–2027 aplicado.");
} catch (error) {
  await cliente.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  cliente.release();
  await pool.end();
}
