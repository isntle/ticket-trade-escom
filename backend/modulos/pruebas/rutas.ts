import { Router } from "express";
import { pool } from "../../bd/pool.js";
import { ruta, fallo } from "../../comun/http.js";

export const routerPruebas = Router();

let tablaInicializada = false;

async function asegurarTablaPruebas() {
  if (tablaInicializada) return;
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
  tablaInicializada = true;
}

routerPruebas.get(
  "/sesiones",
  ruta(async (_req, res) => {
    await asegurarTablaPruebas();
    const { rows } = await pool.query(
      `SELECT id_sesion, datos, creada_en, actualizada_en
       FROM infra.evaluacion_usabilidad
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
  ruta(async (req, res) => {
    await asegurarTablaPruebas();
    const sesion = req.body;
    if (!sesion || typeof sesion !== "object" || typeof sesion.id !== "string" || !sesion.id.trim()) {
      fallo("Sesión de evaluación inválida.", 400);
    }
    const id = String(sesion.id).slice(0, 80);
    const evaluador = String(sesion.evaluador || "Sin asignar").trim().slice(0, 120);
    const participante = String(sesion.participante || "Participante").trim().slice(0, 120);
    const perfil = String(sesion.perfilParticipante || "Estudiante").trim().slice(0, 60);
    const estado = String(sesion.estado || "en_progreso").trim().slice(0, 30);
    const puntajeSus =
      typeof sesion.puntajeSus === "number" && Number.isFinite(sesion.puntajeSus)
        ? sesion.puntajeSus
        : null;

    await pool.query(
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
         actualizada_en = NOW()`,
      [id, evaluador, participante, perfil, estado, puntajeSus, JSON.stringify(sesion)],
    );

    res.status(200).json({ datos: { id, guardada: true } });
  }),
);

routerPruebas.delete(
  "/sesiones/:id",
  ruta(async (req, res) => {
    await asegurarTablaPruebas();
    const id = String(req.params.id || "").trim();
    if (!id) fallo("Falta identificador de sesión.", 400);
    await pool.query("DELETE FROM infra.evaluacion_usabilidad WHERE id_sesion = $1", [id]);
    res.json({ datos: { eliminada: true } });
  }),
);
