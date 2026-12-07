import { SQL_BLOQUEO_ACTIVIDAD } from "../../bd/bloqueoActividad.js";
import { routerAvisosCupo, despacharAvisosCupo, procesarAvisosCupo } from "./avisosCupo.js";
import { routerIntenciones } from "./intenciones.js";
import {liberarApartadosVencidos} from "../../bd/apartados.js";
import { encolarAviso, registrarAvisoBandeja } from "../correos/avisos.js";
import { Router } from "express";
import crypto from "node:crypto";
import { encolarCorreo, correoHabilitado, marcarPrecalentamientoCorreo } from "../correos/servicio.js";
import { generarPdfBoleto, leerBoleto } from "../correos/boleto.js";
import type { PoolClient } from "pg";
import { conTransaccion, pool, tokenPeticion } from "../../bd/pool.js";
import { exigirSesion, usuarioSesion } from "../identidad/auth.js";
import { origenSeguro } from "../../comun/seguridad.js";
import { fallo, ruta, idEntero, texto } from "../../comun/http.js";
import {obtenerMensajeErrorCruce} from "../../../src/dominio/crucesReservas.js";
import { routerEspeciales } from "./especiales.js";
import { tokenPrivadoValido } from '../../comun/enlacePrivado.js';
import { comprobarPublicoPermitido } from "./publico.js";

export const routerTaquilla = Router();
routerTaquilla.use((req, res, next) =>
  req.method === "GET" ? next() : origenSeguro(req, res, next),
);
routerTaquilla.use(routerEspeciales);
routerTaquilla.use(routerIntenciones);
routerTaquilla.use(routerAvisosCupo);
const bloquear=liberarApartadosVencidos;
const LIMITE_CHECKIN_MANUAL_POR_MINUTO = 20;
const VENTANA_CHECKIN_MANUAL_MS = 60_000;
const fallosCheckinManual = new Map<string, number[]>();

function registrarFalloManualCheckin(idOperador: string, ahora: number) {
  const recientes = (fallosCheckinManual.get(idOperador) || []).filter(
    (t) => ahora - t < VENTANA_CHECKIN_MANUAL_MS,
  );
  recientes.push(ahora);
  fallosCheckinManual.set(idOperador, recientes);
  if (fallosCheckinManual.size > 2000) {
    for (const [k, v] of fallosCheckinManual) {
      if (!v.some((t) => ahora - t < VENTANA_CHECKIN_MANUAL_MS)) {
        fallosCheckinManual.delete(k);
      }
    }
  }
}

function segundosBloqueoManualCheckin(idOperador: string, ahora: number): number {
  const recientes = (fallosCheckinManual.get(idOperador) || []).filter(
    (t) => ahora - t < VENTANA_CHECKIN_MANUAL_MS,
  );
  if (recientes.length === 0) {
    fallosCheckinManual.delete(idOperador);
    return 0;
  }
  fallosCheckinManual.set(idOperador, recientes);
  if (recientes.length < LIMITE_CHECKIN_MANUAL_POR_MINUTO) return 0;
  return Math.max(1, Math.ceil((recientes[0] + VENTANA_CHECKIN_MANUAL_MS - ahora) / 1000));
}

async function actividad(c: PoolClient, id: string) {
  const r = await c.query(
    `SELECT a.*,a.id_evento::text evento,e.id_cuenta_organizadora::text organizador,ta.nombre acceso,ea.nombre estado,ee.nombre estado_evento,v.nombre visibilidad,e.token_enlace_privado,
    (${SQL_BLOQUEO_ACTIVIDAD} IS NOT NULL) afectada,
    (a.fecha+a.hora_inicio) AT TIME ZONE 'America/Mexico_City' inicio,(a.fecha+a.hora_fin) AT TIME ZONE 'America/Mexico_City' fin
    FROM ticket_trade."Actividad" a JOIN ticket_trade."Evento" e USING(id_evento) JOIN ticket_trade."TipoAcceso" ta USING(id_tipo_acceso)
    JOIN ticket_trade."EstadoActividad" ea USING(id_estado_actividad) JOIN ticket_trade."EstadoEvento" ee ON ee.id_estado_evento=e.id_estado_evento
    JOIN ticket_trade."VisibilidadEvento" v USING(id_visibilidad_evento) WHERE id_actividad=$1`,
    [id],
  );
  if (!r.rowCount) fallo("Actividad no disponible.", 404);
  return r.rows[0];
}
function reservable(a: any, token?: unknown) {
  if (a.afectada || a.estado === "Suspendida")
    fallo("La actividad está suspendida por un bloqueo del recinto.", 409);
  if (a.estado !== "Programada" || a.estado_evento !== "Publicado")
    fallo("La actividad no está disponible.", 409);
  if (a.visibilidad === "Privado" && !tokenPrivadoValido(token, a.token_enlace_privado))
    fallo("Se requiere el enlace privado.", 403);
  if (new Date(a.inicio).getTime() <= Date.now())
    fallo("La actividad ya comenzó.", 409);
  if (a.acceso === "Entrada libre")
    fallo("Esta actividad es de entrada libre y no necesita reservación.");
}
routerTaquilla.get(
  "/actividades/:id/lugares",
  ruta(async (req, res) => {
    const id = idEntero(req.params.id);
    const resultado = await conTransaccion(async (c) => {
      await bloquear(c);
      const a = await actividad(c, id);
      const enlaceValido = tokenPrivadoValido(req.get('X-TicketTrade-Enlace'), a.token_enlace_privado);
      let sesionAutorizada = false;
      if (a.visibilidad === "Privado" && !enlaceValido) {
        const u = await usuarioSesion(tokenPeticion(req));
        if (u) {
          sesionAutorizada =
            u.roles.includes("admin") ||
            u.roles.includes("subdireccion") ||
            String(a.organizador) === String(u.id) ||
            Boolean(u.eventosAsignadosStaff?.includes(String(a.evento))) ||
            Boolean(
              (
                await c.query(
                  `SELECT 1 FROM ticket_trade."BoletoEvento" be
                   JOIN ticket_trade."Reservacion" r USING(id_boleto_evento)
                   JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion)
                   WHERE be.id_evento=$1 AND be.id_cuenta=$2 AND er.nombre='Confirmada'
                   LIMIT 1`,
                  [a.evento, u.id],
                )
              ).rowCount,
            );
        }
      }
      if (a.estado_evento !== "Publicado" || a.estado !== "Programada" || a.afectada || (a.visibilidad === "Privado" && !enlaceValido && !sesionAutorizada))
        fallo("Actividad no disponible.", 404);
      const r = await c.query(
        `SELECT la.id_lugar_actividad::text id,lr.codigo,lr.fila,lr.posicion_x x,lr.posicion_y y,cl.nombre categoria,
      EXISTS(SELECT 1 FROM ticket_trade."AsignacionAsiento" s JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
      JOIN ticket_trade."EstadoCompromisoCupo" ec USING(id_estado_compromiso_cupo) WHERE s.id_lugar_actividad=la.id_lugar_actividad AND ec.nombre='Activo') ocupado,
      COALESCE(ef.nombre='Fuera de servicio',false) averiado
      FROM ticket_trade."LugarActividad" la JOIN ticket_trade."LugarRecinto" lr USING(id_lugar_recinto)
      JOIN ticket_trade."CategoriaLugarActividad" cl USING(id_categoria_lugar_actividad)
      LEFT JOIN ticket_trade."EstacionComputo" pc USING(id_lugar_recinto) LEFT JOIN ticket_trade."EstadoFuncionamiento" ef USING(id_estado_funcionamiento)
      WHERE la.id_actividad=$1 ORDER BY lr.fila,lr.posicion_x,lr.codigo`,
        [id],
      );
      const cupos = await c.query(
        `SELECT count(*)::int n FROM ticket_trade."CompromisoCupo" cp JOIN ticket_trade."EstadoCompromisoCupo" ec USING(id_estado_compromiso_cupo) WHERE cp.id_actividad=$1 AND ec.nombre='Activo'`,
        [id],
      );
      return {
        lugares: r.rows,
        disponibles: Math.max(0, a.aforo_solicitado - cupos.rows[0].n),
      };
    });
    res.set('Cache-Control', 'no-store').json({ datos: resultado });
  }),
);
// Lectura breve para el mapa: no toma el bloqueo de escritura ni modifica apartados.
routerTaquilla.get(
  "/actividades/:id/disponibilidad",
  ruta(async (req, res) => {
    const id = idEntero(req.params.id);
    const token = req.get("X-TicketTrade-Enlace");
    const u = !token ? await usuarioSesion(tokenPeticion(req)) : null;
    const resultado = await pool.query(
      `WITH visible AS (
        SELECT a.id_actividad, a.aforo_solicitado
        FROM ticket_trade."Actividad" a
        JOIN ticket_trade."Evento" e USING (id_evento)
        JOIN ticket_trade."EstadoEvento" ee USING (id_estado_evento)
        JOIN ticket_trade."EstadoActividad" ea USING (id_estado_actividad)
        JOIN ticket_trade."VisibilidadEvento" v USING (id_visibilidad_evento)
        WHERE a.id_actividad = $1 AND ee.nombre = 'Publicado' AND ea.nombre = 'Programada'
          AND (a.fecha + a.hora_inicio) AT TIME ZONE 'America/Mexico_City' > statement_timestamp()
          AND ${SQL_BLOQUEO_ACTIVIDAD} IS NULL
          AND (
            v.nombre = 'Público'
            OR (v.nombre = 'Privado' AND e.token_enlace_privado = $2)
            OR (
              $3::bigint IS NOT NULL AND (
                $4::boolean
                OR e.id_cuenta_organizadora = $3
                OR EXISTS (SELECT 1 FROM ticket_trade."StaffEvento" se WHERE se.id_evento = e.id_evento AND se.id_cuenta = $3)
                OR EXISTS (
                  SELECT 1 FROM ticket_trade."BoletoEvento" be
                  JOIN ticket_trade."Reservacion" r USING (id_boleto_evento)
                  JOIN ticket_trade."EstadoReservacion" er USING (id_estado_reservacion)
                  WHERE be.id_evento = e.id_evento AND be.id_cuenta = $3 AND er.nombre = 'Confirmada'
                )
              )
            )
          )
      ), ocupacion AS (
        SELECT cp.id_compromiso_cupo, s.id_lugar_actividad::text lugar,
               ea.nombre = 'Vigente' AS apartado
        FROM visible v
        JOIN ticket_trade."CompromisoCupo" cp USING (id_actividad)
        JOIN ticket_trade."EstadoCompromisoCupo" ec USING (id_estado_compromiso_cupo)
        LEFT JOIN ticket_trade."AsignacionAsiento" s USING (id_compromiso_cupo)
        LEFT JOIN ticket_trade."Apartado" ap USING (id_compromiso_cupo)
        LEFT JOIN ticket_trade."EstadoApartado" ea USING (id_estado_apartado)
        WHERE ec.nombre = 'Activo'
          AND (ap.id_compromiso_cupo IS NULL OR ea.nombre = 'Convertido en reservación'
            OR (ea.nombre = 'Vigente' AND ap.creado_en + interval '2 minutes' > statement_timestamp()))
      )
      SELECT greatest(0, v.aforo_solicitado - count(o.id_compromiso_cupo))::int disponibles,
        coalesce(array_agg(o.lugar) FILTER (WHERE o.lugar IS NOT NULL AND o.apartado IS TRUE), '{}') apartados,
        coalesce(array_agg(o.lugar) FILTER (WHERE o.lugar IS NOT NULL AND o.apartado IS NOT TRUE), '{}') ocupados,
        coalesce((
          SELECT jsonb_object_agg(la.id_lugar_actividad::text,
            CASE WHEN ef.nombre = 'Fuera de servicio' THEN 'bloqueado' ELSE lower(cl.nombre) END)
          FROM ticket_trade."LugarActividad" la
          JOIN ticket_trade."CategoriaLugarActividad" cl USING (id_categoria_lugar_actividad)
          LEFT JOIN ticket_trade."EstacionComputo" pc USING (id_lugar_recinto)
          LEFT JOIN ticket_trade."EstadoFuncionamiento" ef USING (id_estado_funcionamiento)
          WHERE la.id_actividad = v.id_actividad
            AND (cl.nombre <> 'Asistente' OR ef.nombre = 'Fuera de servicio')
        ), '{}'::jsonb) categorias
      FROM visible v LEFT JOIN ocupacion o ON true
      GROUP BY v.id_actividad, v.aforo_solicitado`,
      [
        id,
        token && token.length <= 256 ? token : null,
        u?.id || null,
        Boolean(u?.roles.some((r: string) => r === "admin" || r === "subdireccion")),
      ],
    );
    if (!resultado.rowCount) fallo("La actividad ya no está disponible para reservar.", 404);
    if (resultado.rows[0].disponibles > 0)
      await procesarAvisosCupo(id).catch(() => console.error("No se pudo procesar el aviso de cupo. Se conserva la solicitud."));
    res.set("Cache-Control", "no-store").json({ datos: resultado.rows[0] });
  }),
);
routerTaquilla.post(
  "/apartados",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario,
      b = req.body || {};
    if (!u.correoConfirmado)
      fallo("Confirma tu correo antes de reservar.", 403);
    const id = idEntero(b.idActividad);
    const resultado = await conTransaccion(async (c) => {
      await bloquear(c);
      const a = await actividad(c, id);
      reservable(a, b.token);
      await comprobarPublicoPermitido(c, a.evento, u);
      const existente = await c.query(
        `SELECT 1 FROM ticket_trade."Reservacion" r JOIN ticket_trade."BoletoEvento" b USING(id_boleto_evento)
      JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo) JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion)
      WHERE b.id_cuenta=$1 AND cp.id_actividad=$2 AND er.nombre='Confirmada'`,
        [u.id, id],
      );
      if (existente.rowCount)
        fallo("Ya tienes una reservación para esta actividad. Puedes encontrarla en Mis boletos.", 409, "RESERVA_EXISTENTE");
      if (a.acceso === "Reservación con lugar asignado" && !b.idLugar)
        fallo("Elige un lugar en el mapa para apartarlo.", 422, "LUGAR_REQUERIDO");
      const idLugar = a.acceso === "Reservación con lugar asignado"
        ? idEntero(b.idLugar)
        : null;
      if (!idLugar && b.idLugar) fallo("El registro sin asiento no admite selección de lugar.");
      const pendiente = await c.query(
        `SELECT ap.id_compromiso_cupo::text id, ap.creado_en + interval '2 minutes' vence,
                GREATEST(1, CEIL(EXTRACT(EPOCH FROM (ap.creado_en + interval '2 minutes' - clock_timestamp()))))::int AS segundos_restantes,
                s.id_lugar_actividad::text lugar
         FROM ticket_trade."Apartado" ap JOIN ticket_trade."CompromisoCupo" cp USING (id_compromiso_cupo)
         JOIN ticket_trade."EstadoApartado" ea USING (id_estado_apartado)
         LEFT JOIN ticket_trade."AsignacionAsiento" s USING (id_compromiso_cupo)
         WHERE ap.id_cuenta = $1 AND cp.id_actividad = $2 AND ea.nombre = 'Vigente'
           AND ap.creado_en + interval '2 minutes' > clock_timestamp()`,
        [u.id, id],
      );
      let idApartadoPrevioAReemplazar: string | null = null;
      if (pendiente.rowCount) {
        const previo = pendiente.rows[0];
        if (previo.lugar === idLugar) {
          return {
            id: previo.id,
            vence: previo.vence,
            segundosRestantes: previo.segundos_restantes,
            recuperado: true,
          };
        }
        if (b.reemplazar === true) {
          idApartadoPrevioAReemplazar = previo.id;
        } else {
          fallo("Ya tienes un apartado vigente para esta actividad. Confírmalo o espera a que venza.", 409);
        }
      }
      if (idLugar) {
        const lugar = await c.query(
          `SELECT 1 FROM ticket_trade."LugarActividad" la JOIN ticket_trade."CategoriaLugarActividad" cl USING(id_categoria_lugar_actividad)
        LEFT JOIN ticket_trade."EstacionComputo" pc USING(id_lugar_recinto)
        LEFT JOIN ticket_trade."EstadoFuncionamiento" ef USING(id_estado_funcionamiento)
        WHERE la.id_lugar_actividad=$1 AND la.id_actividad=$2 AND cl.nombre='Asistente'
          AND ef.nombre IS DISTINCT FROM 'Fuera de servicio'`,
          [idLugar, id],
        );
        if (!lugar.rowCount) fallo("Este lugar ya no está habilitado para asistentes. Elige otro lugar disponible.", 409, "LUGAR_NO_HABILITADO");
        const ocupado = await c.query(
          `SELECT 1 FROM ticket_trade."AsignacionAsiento" aa
           JOIN ticket_trade."CompromisoCupo" cp USING (id_compromiso_cupo)
           JOIN ticket_trade."EstadoCompromisoCupo" ec USING (id_estado_compromiso_cupo)
           WHERE aa.id_lugar_actividad=$1 AND ec.nombre='Activo'`,
          [idLugar],
        );
        if (ocupado.rowCount) fallo("Ese lugar ya está ocupado. Elige otro lugar disponible.", 409, "LUGAR_OCUPADO");
      }
      if (idApartadoPrevioAReemplazar) {
        await c.query(
          `UPDATE ticket_trade."Apartado"
             SET id_estado_apartado=(SELECT id_estado_apartado FROM ticket_trade."EstadoApartado" WHERE nombre='Liberado')
           WHERE id_compromiso_cupo=$1 AND id_cuenta=$2`,
          [idApartadoPrevioAReemplazar, u.id],
        );
        await c.query(
          `UPDATE ticket_trade."CompromisoCupo"
             SET id_estado_compromiso_cupo=(SELECT id_estado_compromiso_cupo FROM ticket_trade."EstadoCompromisoCupo" WHERE nombre='Liberado')
           WHERE id_compromiso_cupo=$1`,
          [idApartadoPrevioAReemplazar],
        );
      }
      const cp = await c.query(
        `INSERT INTO ticket_trade."CompromisoCupo"(id_actividad,id_estado_compromiso_cupo)
        SELECT $1, activo.id_estado_compromiso_cupo
        FROM ticket_trade."EstadoCompromisoCupo" activo
        WHERE activo.nombre = 'Activo' AND (
          SELECT count(*) FROM ticket_trade."CompromisoCupo" cp
          WHERE cp.id_actividad = $1 AND cp.id_estado_compromiso_cupo = activo.id_estado_compromiso_cupo
        ) < $2::int
        RETURNING id_compromiso_cupo::text id`,
        [id, a.aforo_solicitado],
      );
      if (!cp.rowCount) fallo("Ya no quedan cupos disponibles para esta actividad.", 409, "CUPO_AGOTADO");
      const idCupo = cp.rows[0].id;
      const ap = await c.query(
        `INSERT INTO ticket_trade."Apartado"(id_compromiso_cupo,id_cuenta,creado_en,id_estado_apartado)
      VALUES($1,$2,clock_timestamp(),(SELECT id_estado_apartado FROM ticket_trade."EstadoApartado" WHERE nombre='Vigente'))
      RETURNING creado_en+interval '2 minutes' vence, 120::int AS segundos_restantes`,
        [idCupo, u.id],
      );
      if (idLugar)
        await c.query(
          'INSERT INTO ticket_trade."AsignacionAsiento" VALUES($1,$2)',
          [idCupo, idLugar],
        );
      return {
        id: idCupo,
        vence: ap.rows[0].vence,
        segundosRestantes: ap.rows[0].segundos_restantes,
      };
    });
    marcarPrecalentamientoCorreo();
    res.status("recuperado" in resultado ? 200 : 201).json({ datos: resultado });
  }),
);
routerTaquilla.post(
  "/apartados/:id/liberacion",
  exigirSesion,
  ruta(async (req, res) => {
    await conTransaccion(async (c) => {
      await bloquear(c);
      const r = await c.query(
        `UPDATE ticket_trade."Apartado" SET id_estado_apartado=(SELECT id_estado_apartado FROM ticket_trade."EstadoApartado" WHERE nombre='Liberado')
        WHERE id_compromiso_cupo=$1 AND id_cuenta=$2 AND id_estado_apartado=(SELECT id_estado_apartado FROM ticket_trade."EstadoApartado" WHERE nombre='Vigente') RETURNING id_compromiso_cupo`,
        [idEntero(req.params.id), res.locals.usuario.id],
      );
      if (r.rowCount)
        await c.query(
          `UPDATE ticket_trade."CompromisoCupo" SET id_estado_compromiso_cupo=(SELECT id_estado_compromiso_cupo FROM ticket_trade."EstadoCompromisoCupo" WHERE nombre='Liberado') WHERE id_compromiso_cupo=$1`,
          [req.params.id],
        );
      await despacharAvisosCupo(c);
    });
    res.json({ datos: { exito: true } });
  }),
);
routerTaquilla.post(
  "/apartados/:id/confirmacion",
  exigirSesion,
  ruta(async (req, res) => {
    const inicioConfirmacion = Date.now();
    const id = idEntero(req.params.id),
      u = res.locals.usuario;
    const resultado = await conTransaccion(async (c) => {
      await bloquear(c);
      const previa = await c.query(
        `SELECT r.id_reservacion::text id, b.id_boleto_evento::text "idPase"
         FROM ticket_trade."Apartado" ap
         JOIN ticket_trade."Reservacion" r USING (id_compromiso_cupo)
         JOIN ticket_trade."EstadoReservacion" er USING (id_estado_reservacion)
         JOIN ticket_trade."BoletoEvento" b USING (id_boleto_evento)
         WHERE ap.id_compromiso_cupo = $1 AND ap.id_cuenta = $2 AND b.id_cuenta = $2
           AND er.nombre = 'Confirmada'`,
        [id, u.id],
      );
      if (previa.rowCount) return { ...previa.rows[0], recuperado: true };
      const ap = await c.query(
        `SELECT cp.id_actividad::text actividad FROM ticket_trade."Apartado" ap JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
      JOIN ticket_trade."EstadoApartado" ea USING(id_estado_apartado) WHERE ap.id_compromiso_cupo=$1 AND ap.id_cuenta=$2
      AND ea.nombre='Vigente' AND ap.creado_en+interval '2 minutes'>clock_timestamp() FOR UPDATE OF ap`,
        [id, u.id],
      );
      if (!ap.rowCount)
        fallo("El apartado ya no está disponible. Si ya lo confirmaste, revisa Mis boletos. Si venció, vuelve a elegir un lugar o cupo.", 409, "APARTADO_NO_DISPONIBLE");
      const a = await actividad(c, ap.rows[0].actividad);
      reservable(a, req.body?.token);
      await comprobarPublicoPermitido(c, a.evento, u);
      const cruce = await c.query(
        `SELECT a2.nombre AS actividad,e2.titulo AS evento,a2.id_evento::text AS id_evento,
          to_char(a2.hora_inicio,'HH24:MI') AS inicio,to_char(a2.hora_fin,'HH24:MI') AS fin
          FROM ticket_trade."Reservacion" r2
          JOIN ticket_trade."BoletoEvento" b2 USING(id_boleto_evento)
          JOIN ticket_trade."CompromisoCupo" cp2 USING(id_compromiso_cupo)
          JOIN ticket_trade."Actividad" a2 ON a2.id_actividad=cp2.id_actividad
          JOIN ticket_trade."Evento" e2 ON e2.id_evento=a2.id_evento
          JOIN ticket_trade."EstadoReservacion" er2 ON er2.id_estado_reservacion=r2.id_estado_reservacion
          WHERE b2.id_cuenta=$1 AND er2.nombre='Confirmada' AND a2.fecha=$2
            AND $3::time < a2.hora_fin AND a2.hora_inicio < $4::time
          LIMIT 1`,
        [u.id, a.fecha, a.hora_inicio, a.hora_fin],
      );
      if (cruce.rowCount) {
        const ch = cruce.rows[0];
        const nombreCruce =
          ch.id_evento === a.evento
            ? ch.actividad || ch.evento
            : ch.evento || ch.actividad;
        fallo(
          obtenerMensajeErrorCruce({
            actividad: nombreCruce,
            inicio: ch.inicio,
            fin: ch.fin,
          }),
          409,
        );
      }
      let pase = (
        await c.query(
          'SELECT id_boleto_evento::text id FROM ticket_trade."BoletoEvento" WHERE id_cuenta=$1 AND id_evento=$2',
          [u.id, a.evento],
        )
      ).rows[0];
      if (!pase)
        pase = (
          await c.query(
            `INSERT INTO ticket_trade."BoletoEvento"(id_cuenta,id_evento,codigo_qr,codigo_manual)
      VALUES($1,$2,$3,$4) RETURNING id_boleto_evento::text id`,
            [
              u.id,
              a.evento,
              crypto.randomBytes(32).toString("hex"),
              crypto.randomBytes(8).toString("hex").toUpperCase(),
            ],
          )
        ).rows[0];
      await c.query(
        `UPDATE ticket_trade."Apartado" SET id_estado_apartado=(SELECT id_estado_apartado FROM ticket_trade."EstadoApartado" WHERE nombre='Convertido en reservación') WHERE id_compromiso_cupo=$1`,
        [id],
      );
      const r = await c.query(
        `INSERT INTO ticket_trade."Reservacion"(id_boleto_evento,id_compromiso_cupo,confirmada_en,id_estado_reservacion)
      VALUES($1,$2,clock_timestamp(),(SELECT id_estado_reservacion FROM ticket_trade."EstadoReservacion" WHERE nombre='Confirmada')) RETURNING id_reservacion::text id`,
        [pase.id, id],
      ).catch((error: unknown) => {
        if (error instanceof Error && "code" in error && error.code === "23514" && error.message.startsWith("TT042:")) {
          fallo("Tu apartado venció. Vuelve a elegir un lugar o cupo disponible.", 409, "APARTADO_VENCIDO");
        }
        throw error;
      });
      const ocupacion = await c.query(
        `SELECT count(*)::int confirmadas FROM ticket_trade."Reservacion" r
         JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
         JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion)
         WHERE cp.id_actividad=$1 AND er.nombre='Confirmada'`,
        [a.id_actividad],
      );
      const capacidad = Number(a.aforo_solicitado),
        confirmadas = ocupacion.rows[0].confirmadas;
      if (capacidad > 0 && confirmadas * 10 >= capacidad * 9 && (confirmadas - 1) * 10 < capacidad * 9) {
        await c.query("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", [
          "actividad90:" + a.id_actividad,
        ]);
        const organizador = await c.query(
          'SELECT id_cuenta_organizadora::text organizador FROM ticket_trade."Evento" WHERE id_evento=$1',
          [a.evento],
        );
        await registrarAvisoBandeja(c, {
          destinatario: organizador.rows[0].organizador,
          tipo: "actividad_90:" + a.id_actividad,
          titulo: "Actividad con 90% de reservas confirmadas",
          mensaje:
            `Motivo: La actividad "${a.nombre}" alcanzó ${confirmadas} de ${capacidad} reservas confirmadas ` +
            `(${Math.round((confirmadas / capacidad) * 100)}%).\n` +
            "Siguiente paso: Monitorea el cupo restante y prepara la logística.",
          referencia: "/organizador/eventos/" + a.evento,
        });
      }
      const correoPendiente = await encolarCorreo(
        c,
        u.id,
        "reserva:" + r.rows[0].id,
        { tipo: "boleto", idPase: pase.id, pdfAdjunto: false },
      );
      return { id: r.rows[0].id, idPase: pase.id, correoPendiente };
    });
    if (resultado.correoPendiente) {
      res.locals.claveCorreoPrioritaria = "reserva:" + resultado.id;
      console.info("Reserva confirmada con correo pendiente", {
        idReservacion: resultado.id,
        idPase: resultado.idPase,
        confirmacionMs: Date.now() - inicioConfirmacion,
      });
    }
    res.status("recuperado" in resultado ? 200 : 201).json({ datos: resultado });
  }),
);
routerTaquilla.get(
  "/mis-boletos",
  exigirSesion,
  ruta(async (_req, res) => {
    const r = await pool.query(
      `SELECT v.*,e.titulo FROM ticket_trade.v_pase_actividades v JOIN ticket_trade."Evento" e USING(id_evento) WHERE v.id_cuenta=$1 ORDER BY v.fecha,v.hora_inicio`,
      [res.locals.usuario.id],
    );
    res.json({ datos: r.rows });
  }),
);
routerTaquilla.post(
  "/reservaciones/:id/cancelacion",
  exigirSesion,
  ruta(async (req, res) => {
    await conTransaccion(async (c) => {
      await bloquear(c);
      const r = await c.query(
        `SELECT r.id_compromiso_cupo::text cupo,cp.id_actividad::text actividad FROM ticket_trade."Reservacion" r
      JOIN ticket_trade."BoletoEvento" b USING(id_boleto_evento) JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
      JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion) WHERE r.id_reservacion=$1 AND b.id_cuenta=$2 AND er.nombre='Confirmada'
      AND NOT EXISTS(SELECT 1 FROM ticket_trade."EntradaOrdinaria" en WHERE en.id_reservacion=r.id_reservacion)`,
        [idEntero(req.params.id), res.locals.usuario.id],
      );
      if (!r.rowCount) fallo("La reservación no puede cancelarse.", 409);
      const a = await actividad(c, r.rows[0].actividad);
      const inicioMs = new Date(a.inicio).getTime();
      if (inicioMs <= Date.now())
        fallo("La actividad ya comenzó.", 409);
      if (inicioMs - Date.now() < 24 * 60 * 60 * 1000)
        fallo(
          "Las reservaciones solo pueden cancelarse con al menos 24 horas de anticipación.",
          409,
        );
      await c.query(
        `UPDATE ticket_trade."Reservacion" SET id_estado_reservacion=(SELECT id_estado_reservacion FROM ticket_trade."EstadoReservacion" WHERE nombre='Cancelada'),
      cancelada_en=clock_timestamp(),id_causa_cancelacion_reservacion=(SELECT id_causa_cancelacion_reservacion FROM ticket_trade."CausaCancelacionReservacion" WHERE nombre='Cancelación voluntaria') WHERE id_reservacion=$1`,
        [req.params.id],
      );
      await c.query(
        `UPDATE ticket_trade."CompromisoCupo" SET id_estado_compromiso_cupo=(SELECT id_estado_compromiso_cupo FROM ticket_trade."EstadoCompromisoCupo" WHERE nombre='Liberado') WHERE id_compromiso_cupo=$1`,
        [r.rows[0].cupo],
      );
      await encolarAviso(
        c,
        res.locals.usuario.id,
        "reserva-cancelada:" + req.params.id,
        "Tu reservación fue cancelada",
        `Cancelaste tu reservación para ${a.nombre} (${a.fecha}). Las demás actividades de tu pase conservan su estado. Consulta el detalle y el boleto actualizado.`,
        "/mis-reservaciones",
      );
      await despacharAvisosCupo(c);
    });
    res.json({ datos: { exito: true } });
  }),
);
routerTaquilla.get(
  "/operacion",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario;
    const idEvento =
      typeof req.query.idEvento === "string" && req.query.idEvento.trim()
        ? idEntero(req.query.idEvento)
        : null;
    const filas = await conTransaccion(async (c) => {
      await bloquear(c);
      const r = await c.query(
        `SELECT v.*,v.id_actividad::text id FROM ticket_trade.v_actividades v
          WHERE ($1::boolean OR ($3::boolean AND v.id_cuenta_organizadora=$2)
            OR EXISTS(SELECT 1 FROM ticket_trade."StaffEvento" s WHERE s.id_evento=v.id_evento AND s.id_cuenta=$2))
            AND ($4::bigint IS NULL OR v.id_evento=$4)
          ORDER BY fecha,hora_inicio`,
        [
          u.roles.includes("admin") || u.roles.includes("subdireccion"),
          u.id,
          u.roles.includes("organizador"),
          idEvento,
        ],
      );
      return r.rows;
    });
    res.json({ datos: filas });
  }),
);
routerTaquilla.post(
  "/checkin",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario,
      id = idEntero(req.body?.idActividad),
      codigo = texto(req.body?.codigo, "el código", 200),
      capturaManual = req.body?.capturaManual === true;
    if (req.body.idOperadorEsperado !== undefined && String(u.id) !== req.body.idOperadorEsperado)
      fallo("Vuelve a iniciar sesión con la cuenta que capturó los escaneos.", 401);
    if (capturaManual) {
      const esperaSeg = segundosBloqueoManualCheckin(String(u.id), Date.now());
      if (esperaSeg > 0) {
        fallo(
          `Límite de capturas manuales excedido. Espera ${esperaSeg} s antes de intentar de nuevo.`,
          429,
          "LIMITE_CAPTURA_MANUAL",
        );
      }
    }
    const resultado = await conTransaccion(async (c) => {
      await bloquear(c);
      const a = await actividad(c, id);
      const staff = await c.query(
        'SELECT 1 FROM ticket_trade."StaffEvento" WHERE id_evento=$1 AND id_cuenta=$2',
        [a.evento, u.id],
      );
      const esOrganizadorPropio =
        u.roles.includes("organizador") && String(a.organizador) === String(u.id);
      if (!staff.rowCount && !u.roles.includes("admin") && !esOrganizadorPropio)
        fallo("Solo el personal asignado o el organizador del evento puede registrar el acceso.", 403);
      if (a.acceso === "Entrada libre")
        fallo(
          "Esta actividad es de entrada libre y no utiliza control de acceso.",
          409,
        );
      if (
        a.estado !== "Programada" ||
        a.estado_evento !== "Publicado" ||
        a.afectada
      )
        fallo(
          a.estado === "Suspendida" || a.afectada
            ? "La actividad está suspendida temporalmente por un bloqueo del recinto."
            : "La actividad no está habilitada.",
          409,
        );
      if (
        Date.now() < new Date(a.inicio).getTime() - 30 * 60000 ||
        Date.now() > new Date(a.fin).getTime()
      )
        fallo(
          "El ingreso abre 30 minutos antes y cierra al terminar la actividad.",
          409,
        );
      const r = await c.query(
        `SELECT r.id_reservacion::text id,er.nombre estado FROM ticket_trade."Reservacion" r
          JOIN ticket_trade."BoletoEvento" b USING(id_boleto_evento)
          JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
          JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion)
          WHERE cp.id_actividad=$1 AND (upper(b.codigo_qr)=upper($2) OR upper(b.codigo_manual)=upper($2))
          ORDER BY (er.nombre='Confirmada') DESC, r.id_reservacion DESC`,
        [id, codigo],
      );
      const confirmada = r.rows.find((f: any) => f.estado === "Confirmada");
      if (confirmada) {
        if (
          (
            await c.query(
              'SELECT 1 FROM ticket_trade."EntradaOrdinaria" WHERE id_reservacion=$1',
              [confirmada.id],
            )
          ).rowCount
        )
          fallo("Este boleto ya fue utilizado para esta actividad.", 409);
        const ins = await c.query(
          'INSERT INTO ticket_trade."EntradaOrdinaria"(id_reservacion,id_cuenta_operadora,registrada_en) VALUES($1,$2,clock_timestamp()) RETURNING id_entrada_ordinaria::text id_entrada,registrada_en::text registrada_en',
          [confirmada.id, u.id],
        );
        return {
          exito: true,
          resultado: "exito",
          mensaje: "Acceso registrado correctamente.",
          idReservacion: confirmada.id,
          idEntrada: ins.rows[0].id_entrada,
          registradaEn: ins.rows[0].registrada_en,
          operador: u.nombre,
        };
      }
      if (r.rowCount) {
        fallo("Boleto inválido o cancelado para esta actividad.", 409);
      }
      const esp = await c.query(
        `SELECT b.id_boleto_especial::text id,cp.id_actividad::text actividad,b.invalidado_en
          FROM ticket_trade."BoletoEspecial" b
          JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
          WHERE upper(b.codigo_qr)=upper($1) OR upper(b.codigo_manual)=upper($1)`,
        [codigo],
      );
      if (esp.rowCount) {
        const b = esp.rows[0];
        if (b.actividad !== id)
          fallo("El pase no tiene una reservación para esta actividad.", 409);
        if (b.invalidado_en)
          fallo("Boleto inválido o cancelado para esta actividad.", 409);
        if (
          (
            await c.query(
              'SELECT 1 FROM ticket_trade."EntradaEspecial" WHERE id_boleto_especial=$1',
              [b.id],
            )
          ).rowCount
        )
          fallo("Este boleto ya fue utilizado para esta actividad.", 409);
        const ins = await c.query(
          'INSERT INTO ticket_trade."EntradaEspecial"(id_boleto_especial,id_cuenta_operadora,registrada_en) VALUES($1,$2,clock_timestamp()) RETURNING id_entrada_especial::text id_entrada,registrada_en::text registrada_en',
          [b.id, u.id],
        );
        return {
          exito: true,
          resultado: "exito",
          mensaje: "Acceso registrado correctamente.",
          idBoletoEspecial: b.id,
          idEntrada: ins.rows[0].id_entrada,
          registradaEn: ins.rows[0].registrada_en,
          operador: u.nombre,
        };
      }
      const paseExistente = await c.query(
        `SELECT 1 FROM ticket_trade."BoletoEvento" b WHERE upper(b.codigo_qr)=upper($1) OR upper(b.codigo_manual)=upper($1)`,
        [codigo],
      );
      if (paseExistente.rowCount) {
        fallo("El pase no tiene una reservación para esta actividad.", 409);
      }
      if (capturaManual) {
        registrarFalloManualCheckin(String(u.id), Date.now());
      }
      fallo("El código no corresponde a un boleto emitido.", 409);
    });
    res.json({ datos: resultado });
  }),
);

routerTaquilla.get(
  "/pases/:id/pdf",
  exigirSesion,
  ruta(async (req, res) => {
    const b = await leerBoleto(pool, idEntero(req.params.id), res.locals.usuario.id);
    const { pdf } = await generarPdfBoleto(b);
    res
      .set({
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
        "Content-Disposition": 'attachment; filename="boleto-tickettrade.pdf"',
      })
      .send(pdf);
  }),
);
routerTaquilla.post(
  "/pases/:id/correo",
  exigirSesion,
  ruta(async (req, res) => {
    if (!correoHabilitado())
      fallo("El envío de correos no está configurado.", 503);
    const id = idEntero(req.params.id),
      cuenta = res.locals.usuario.id;
    const resultado = await conTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock($1::bigint)", [cuenta]);
      await leerBoleto(c, id, cuenta);
      const reciente = (
        await c.query(
          `SELECT 1 FROM infra.correo_salida WHERE id_cuenta=$1 AND clave LIKE $2 AND creada_en>now()-interval '1 minute'`,
          [cuenta, "reenvio:" + id + ":%"],
        )
      ).rowCount;
      if (reciente) fallo("Espera un minuto antes de reenviar.", 429);
      const claveReenvio = "reenvio:" + id + ":" + crypto.randomUUID();
      await encolarCorreo(
        c,
        cuenta,
        claveReenvio,
        { tipo: "boleto", idPase: id },
      );
      return {
        claveReenvio,
        exito: true,
        mensaje: "El envío quedó pendiente; esto no confirma recepción.",
      };
    });
    res.locals.claveCorreoPrioritaria = resultado.claveReenvio;
    res.status(202).json({
      datos: { exito: resultado.exito, mensaje: resultado.mensaje },
    });
  }),
);

routerTaquilla.get(
  "/pases/:id/correo",
  exigirSesion,
  ruta(async (req, res) => {
    const id = idEntero(req.params.id),
      cuenta = res.locals.usuario.id;
    await leerBoleto(pool, id, cuenta);
    const r = await pool.query(
      `SELECT estado,actualizada_en FROM infra.correo_salida WHERE id_cuenta=$1 AND id_pase=$2 ORDER BY creada_en DESC LIMIT 1`,
      [cuenta, id],
    );
    res.set("Cache-Control", "no-store").json({
      datos: r.rows[0] || {
        estado: correoHabilitado() ? "sin_envio" : "no_configurado",
      },
    });
  }),
);
