import { Router, type RequestHandler } from "express";
import { modoBaseDatos, pool } from "../../bd/pool.js";
import { ruta, fallo } from "../../comun/http.js";
import { exigirSesion } from "../identidad/auth.js";
import { presentacionAutorizada } from "../identidad/presentacion.js";
import { origenSeguro } from "../../comun/seguridad.js";
import { resumirEvaluacion } from "../../../src/dominio/resultadosEvaluacion.js";
import type { SesionPruebaUsabilidad } from "../../../src/dominio/pruebasUsabilidad.js";

export const routerPruebas = Router();

routerPruebas.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

const exigirAdministracion: RequestHandler = (_req, res, next) => {
  if (!res.locals.usuario.roles.includes("admin")) {
    return next(Object.assign(new Error("Los resultados están reservados a Administración."), { estado: 403 }));
  }
  next();
};

const exigirAccesoCaptura: RequestHandler = (req, res, next) => {
  if (presentacionAutorizada(req)) return next();
  return exigirSesion(req, res, next);
};

const basesInicializadas = new Set<string>();

async function asegurarTablaPruebas() {
  const modo = modoBaseDatos();
  if (basesInicializadas.has(modo)) return;
  await pool.query(`
    CREATE SCHEMA IF NOT EXISTS infra;
    CREATE TABLE IF NOT EXISTS infra.evaluacion_usabilidad (
      id_sesion TEXT PRIMARY KEY,
      evaluador TEXT NOT NULL,
      participante TEXT NOT NULL,
      perfil_participante TEXT NOT NULL DEFAULT 'Estudiante',
      estado TEXT NOT NULL DEFAULT 'en_progreso',
      puntaje_sus NUMERIC(5,2),
      datos JSONB NOT NULL,
      creada_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      actualizada_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  basesInicializadas.add(modo);
}

routerPruebas.get(
  "/sesiones",
  exigirSesion,
  exigirAdministracion,
  ruta(async (_req, res) => {
    await asegurarTablaPruebas();
    const { rows } = await pool.query(
      `SELECT id_sesion, datos, creada_en, actualizada_en
       FROM infra.evaluacion_usabilidad
       WHERE estado <> 'descartada'
       ORDER BY actualizada_en DESC
       LIMIT 200`,
    );
    res.json({
      datos: rows.map((r) => ({
        ...(r.datos || {}),
        id: r.id_sesion,
        actualizadaEn: r.actualizada_en,
      })),
    });
  }),
);

routerPruebas.post(
  "/sesiones",
  origenSeguro,
  exigirAccesoCaptura,
  ruta(async (req, res) => {
    const sesion = req.body;
    if (typeof sesion?.id !== "string" || !/^[\w-]{1,80}$/.test(sesion.id)) {
      fallo("Sesión de evaluación inválida.", 400);
    }
    const id = sesion.id;
    await asegurarTablaPruebas();
    if (sesion.descartar === true) {
      const descarte = await pool.query(
        `INSERT INTO infra.evaluacion_usabilidad (id_sesion, evaluador, participante, estado, datos)
         VALUES ($1, '', '', 'descartada', '{"estado":"descartada"}')
         ON CONFLICT (id_sesion) DO UPDATE SET estado='descartada',
           datos=EXCLUDED.datos, actualizada_en=NOW()
         WHERE infra.evaluacion_usabilidad.estado IN ('en_progreso', 'descartada')`,
        [id],
      );
      if (!descarte.rowCount) fallo("Esta evaluación ya se envió.", 409);
      return void res.json({ datos: { descartada: true } });
    }
    if (!["en_progreso", "completada"].includes(sesion.estado)) fallo("Estado de evaluación inválido.");
    const evaluador = String(sesion.evaluador || "Sin asignar").trim().slice(0, 120);
    const participante = String(sesion.participante || "Participante").trim().slice(0, 120);
    const perfil = String(sesion.perfilParticipante || "Estudiante").trim().slice(0, 60);
    const estado = String(sesion.estado || "en_progreso").trim().slice(0, 30);
    const puntajeSus =
      typeof sesion.puntajeSus === "number" && Number.isFinite(sesion.puntajeSus) &&
        sesion.puntajeSus >= 0 && sesion.puntajeSus <= 100
        ? sesion.puntajeSus
        : null;

    const datos = JSON.stringify(sesion);
    const guardada = await pool.query(
      `INSERT INTO infra.evaluacion_usabilidad
        (id_sesion, evaluador, participante, perfil_participante, estado, puntaje_sus, datos, actualizada_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
       ON CONFLICT (id_sesion) DO UPDATE SET
         evaluador = EXCLUDED.evaluador,
         participante = EXCLUDED.participante,
         perfil_participante = EXCLUDED.perfil_participante,
         estado = EXCLUDED.estado,
         puntaje_sus = EXCLUDED.puntaje_sus,
         datos = EXCLUDED.datos,
         actualizada_en = NOW()
       WHERE infra.evaluacion_usabilidad.estado='en_progreso'`,
      [id, evaluador, participante, perfil, estado, puntajeSus, datos],
    );
    if (!guardada.rowCount) {
      const repetida = await pool.query(
        "SELECT 1 FROM infra.evaluacion_usabilidad WHERE id_sesion=$1 AND estado='completada' AND datos=$2::jsonb",
        [id, datos],
      );
      if (!repetida.rowCount) fallo("Esta evaluación ya se envió o se descartó.", 409);
    }

    res.status(200).json({ datos: { id, guardada: true } });
  }),
);

routerPruebas.get(
  "/resultados",
  exigirSesion,
  exigirAdministracion,
  ruta(async (req, res) => {
    await asegurarTablaPruebas();
    const { rows } = await pool.query<{ id_sesion: string; datos: SesionPruebaUsabilidad }>(
      `SELECT id_sesion, datos FROM infra.evaluacion_usabilidad WHERE estado <> 'descartada' ORDER BY actualizada_en DESC`,
    );
    const { observaciones, ...resumen } = resumirEvaluacion(rows.map(r => ({ ...r.datos, id: r.id_sesion })));
    if (req.query.vista === "observaciones") {
      const pagina = Number(req.query.pagina ?? 1);
      if (!Number.isSafeInteger(pagina) || pagina < 1) fallo("La página de observaciones no es válida.");
      const inicio = (pagina - 1) * 12;
      return void res.json({ datos: { observaciones: observaciones.slice(inicio, inicio + 12), total: observaciones.length } });
    }
    res.json({ datos: resumen });
  }),
);

routerPruebas.delete(
  "/sesiones/:id",
  origenSeguro,
  exigirSesion,
  exigirAdministracion,
  ruta(async (req, res) => {
    await asegurarTablaPruebas();
    const id = String(req.params.id || "").trim();
    if (!id) fallo("Falta identificador de sesión.", 400);
    await pool.query("DELETE FROM infra.evaluacion_usabilidad WHERE id_sesion = $1", [id]);
    res.json({ datos: { eliminada: true } });
  }),
);
