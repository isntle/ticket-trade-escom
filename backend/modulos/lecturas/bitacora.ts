import { pool } from "../../bd/pool.js";
import { asegurarInfraEspeciales } from "../taquilla/especiales.js";
import { prepararRestricciones } from "../identidad/restricciones.js";

export type ModuloBitacora =
  | "verificacion"
  | "solicitud"
  | "bloqueo"
  | "acceso"
  | "especiales"
  | "reservacion"
  | "restriccion";

export interface RegistroBitacoraInstitucional {
  id: string;
  fecha: string;
  modulo: ModuloBitacora;
  accion: string;
  actor: string;
  entidad: string;
  detalle: string;
}

export interface FiltrosBitacora {
  modulo?: string;
  busqueda?: string;
  desde?: string;
  hasta?: string;
  limite?: number;
}

const MODULOS_VALIDOS = new Set<string>([
  "verificacion",
  "solicitud",
  "bloqueo",
  "acceso",
  "especiales",
  "reservacion",
  "restriccion",
]);

export async function leerBitacoraInstitucional(
  filtros: FiltrosBitacora = {},
): Promise<RegistroBitacoraInstitucional[]> {
  await asegurarInfraEspeciales(pool);
  await prepararRestricciones();
  const limite = Math.max(10, Math.min(200, Number(filtros.limite) || 120));
  const modulo =
    filtros.modulo && MODULOS_VALIDOS.has(filtros.modulo)
      ? filtros.modulo
      : null;
  const busqueda = (filtros.busqueda || "").trim() || null;
  const desde =
    filtros.desde && /^\d{4}-\d{2}-\d{2}$/.test(filtros.desde)
      ? filtros.desde
      : null;
  const hasta =
    filtros.hasta && /^\d{4}-\d{2}-\d{2}$/.test(filtros.hasta)
      ? filtros.hasta
      : null;

  const { rows } = await pool.query(
    `WITH eventos AS (
       -- Resoluciones de expedientes de verificación (RF-15)
       SELECT
         'verif-res-' || s.id_solicitud_verificacion::text AS id,
         s.resuelta_en AS fecha,
         'verificacion'::text AS modulo,
         CASE
           WHEN s.motivo_resolucion LIKE '[CORRECCION] %' THEN 'Corrección solicitada en expediente'
           ELSE 'Expediente ' || lower(es.nombre)
         END AS accion,
         coalesce(nullif(btrim(concat_ws(' ', rc.nombres, rc.primer_apellido)), ''), 'Subdirección') AS actor,
         coalesce(nullif(btrim(concat_ws(' ', c.nombres, c.primer_apellido)), ''), c.correo) AS entidad,
         coalesce(regexp_replace(s.motivo_resolucion, '^\\[CORRECCION\\]\\s*', ''), s.motivo_solicitud, '') AS detalle
       FROM ticket_trade."SolicitudVerificacion" s
       JOIN ticket_trade."EstadoSolicitudVerificacion" es USING(id_estado_solicitud_verificacion)
       JOIN ticket_trade."Cuenta" c ON c.id_cuenta = s.id_cuenta
       LEFT JOIN ticket_trade."Cuenta" rc ON rc.id_cuenta = s.id_cuenta_resolutora
       WHERE s.resuelta_en IS NOT NULL

       UNION ALL

       -- Revocaciones de verificación (CU-ID08)
       SELECT
         'verif-rev-' || v.id_verificacion::text AS id,
         v.retirada_en AS fecha,
         'verificacion'::text AS modulo,
         'Verificación revocada'::text AS accion,
         coalesce(nullif(btrim(concat_ws(' ', vr.nombres, vr.primer_apellido)), ''), 'Administración') AS actor,
         coalesce(nullif(btrim(concat_ws(' ', c.nombres, c.primer_apellido)), ''), c.correo) AS entidad,
         coalesce(v.motivo_retiro, '') AS detalle
       FROM ticket_trade."Verificacion" v
       JOIN ticket_trade."SolicitudVerificacion" s
         ON s.id_solicitud_verificacion = v.id_solicitud_verificacion_aprobada
       JOIN ticket_trade."Cuenta" c ON c.id_cuenta = s.id_cuenta
       LEFT JOIN ticket_trade."Cuenta" vr ON vr.id_cuenta = v.id_cuenta_retiro
       WHERE v.retirada_en IS NOT NULL

       UNION ALL

       -- Resoluciones de solicitudes de evento (CU-OR)
       SELECT
         'sol-res-' || rs.id_resolucion_solicitud::text AS id,
         rs.resuelta_en AS fecha,
         'solicitud'::text AS modulo,
         CASE
           WHEN ds.nombre IS NULL THEN 'Cierre automático de solicitud'
           ELSE 'Solicitud ' || lower(ds.nombre)
         END AS accion,
         coalesce(nullif(btrim(concat_ws(' ', rc.nombres, rc.primer_apellido)), ''), 'Sistema') AS actor,
         coalesce(nullif(btrim(e.titulo), ''), 'Solicitud #' || s.id_solicitud_evento::text) AS entidad,
         coalesce(rs.mensaje, 'Versión revisada ' || rs.version_revisada::text) AS detalle
       FROM ticket_trade."ResolucionSolicitud" rs
       JOIN ticket_trade."SolicitudEvento" s USING(id_solicitud_evento)
       JOIN ticket_trade."Evento" e USING(id_evento)
       LEFT JOIN ticket_trade."DecisionSolicitud" ds USING(id_decision_solicitud)
       LEFT JOIN ticket_trade."Cuenta" rc ON rc.id_cuenta = rs.id_cuenta_resolutora

       UNION ALL

       -- Bloqueos y cierres de recintos
       SELECT
         'bloq-' || br.id_bloqueo_recinto::text AS id,
         coalesce(br.finalizado_en, br.inicio) AS fecha,
         'bloqueo'::text AS modulo,
         CASE
           WHEN br.finalizado_en IS NOT NULL THEN 'Bloqueo finalizado (' || tb.nombre || ')'
           ELSE 'Bloqueo registrado (' || tb.nombre || ')'
         END AS accion,
         coalesce(nullif(btrim(concat_ws(' ', rc.nombres, rc.primer_apellido)), ''), 'Institucional') AS actor,
         rec.nombre AS entidad,
         br.motivo AS detalle
       FROM ticket_trade."BloqueoRecinto" br
       JOIN ticket_trade."Recinto" rec USING(id_recinto)
       JOIN ticket_trade."TipoBloqueoRecinto" tb USING(id_tipo_bloqueo_recinto)
       LEFT JOIN ticket_trade."Cuenta" rc ON rc.id_cuenta = br.id_cuenta_responsable

       UNION ALL

       -- Entradas ordinarias registradas en check-in
       SELECT
         'acc-ord-' || en.id_entrada_ordinaria::text AS id,
         en.registrada_en AS fecha,
         'acceso'::text AS modulo,
         'Entrada ordinaria registrada'::text AS accion,
         coalesce(nullif(btrim(concat_ws(' ', op.nombres, op.primer_apellido)), ''), 'Personal de acceso') AS actor,
         coalesce(e.titulo, 'Evento') || ' · ' || coalesce(a.nombre, 'Actividad') AS entidad,
         'Titular: ' || coalesce(nullif(btrim(concat_ws(' ', t.nombres, t.primer_apellido)), ''), t.correo) AS detalle
       FROM ticket_trade."EntradaOrdinaria" en
       JOIN ticket_trade."Reservacion" r USING(id_reservacion)
       JOIN ticket_trade."BoletoEvento" b USING(id_boleto_evento)
       JOIN ticket_trade."Cuenta" t ON t.id_cuenta = b.id_cuenta
       JOIN ticket_trade."CompromisoCupo" cp ON cp.id_compromiso_cupo = r.id_compromiso_cupo
       JOIN ticket_trade."Actividad" a ON a.id_actividad = cp.id_actividad
       JOIN ticket_trade."Evento" e ON e.id_evento = a.id_evento
       LEFT JOIN ticket_trade."Cuenta" op ON op.id_cuenta = en.id_cuenta_operadora

       UNION ALL

       -- Entradas especiales registradas en check-in
       SELECT
         'acc-esp-' || en.id_entrada_especial::text AS id,
         en.registrada_en AS fecha,
         'acceso'::text AS modulo,
         'Entrada especial registrada'::text AS accion,
         coalesce(nullif(btrim(concat_ws(' ', op.nombres, op.primer_apellido)), ''), 'Personal de acceso') AS actor,
         coalesce(e.titulo, 'Evento') || ' · ' || coalesce(a.nombre, 'Actividad') AS entidad,
         'Titular: ' || coalesce(bed.nombre_titular, 'Invitado especial') AS detalle
       FROM ticket_trade."EntradaEspecial" en
       JOIN ticket_trade."BoletoEspecial" b USING(id_boleto_especial)
       JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
       JOIN ticket_trade."Actividad" a USING(id_actividad)
       JOIN ticket_trade."Evento" e USING(id_evento)
       LEFT JOIN infra.boleto_especial_detalle bed USING(id_boleto_especial)
       LEFT JOIN ticket_trade."Cuenta" op ON op.id_cuenta = en.id_cuenta_operadora

       UNION ALL

       -- Emisión e invalidación de boletos especiales
       SELECT
         'esp-' || b.id_boleto_especial::text || CASE WHEN b.invalidado_en IS NOT NULL THEN '-inv' ELSE '-emi' END AS id,
         coalesce(b.invalidado_en, b.emitido_en) AS fecha,
         'especiales'::text AS modulo,
         CASE WHEN b.invalidado_en IS NOT NULL THEN 'Boleto especial invalidado' ELSE 'Boleto especial emitido' END AS accion,
         coalesce(CASE WHEN b.invalidado_en IS NOT NULL THEN bed.invalidado_por ELSE bed.emitido_por END, 'Organizador') AS actor,
         coalesce(e.titulo, 'Evento') || ' · ' || coalesce(a.nombre, 'Actividad') AS entidad,
         coalesce(bed.nombre_titular, 'Invitado') || CASE WHEN b.motivo_invalidacion IS NOT NULL THEN ' · Motivo: ' || b.motivo_invalidacion ELSE '' END AS detalle
       FROM ticket_trade."BoletoEspecial" b
       JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
       JOIN ticket_trade."Actividad" a USING(id_actividad)
       JOIN ticket_trade."Evento" e USING(id_evento)
       LEFT JOIN infra.boleto_especial_detalle bed USING(id_boleto_especial)

       UNION ALL

       -- Cancelaciones de reservaciones
       SELECT
         'res-can-' || r.id_reservacion::text AS id,
         r.cancelada_en AS fecha,
         'reservacion'::text AS modulo,
         'Reservación cancelada'::text AS accion,
         coalesce(nullif(btrim(concat_ws(' ', t.nombres, t.primer_apellido)), ''), t.correo) AS actor,
         coalesce(e.titulo, 'Evento') || ' · ' || coalesce(a.nombre, 'Actividad') AS entidad,
         coalesce(cc.nombre, 'Cancelación registrada') AS detalle
       FROM ticket_trade."Reservacion" r
       JOIN ticket_trade."BoletoEvento" b USING(id_boleto_evento)
       JOIN ticket_trade."Cuenta" t ON t.id_cuenta = b.id_cuenta
       JOIN ticket_trade."CompromisoCupo" cp ON cp.id_compromiso_cupo = r.id_compromiso_cupo
       JOIN ticket_trade."Actividad" a ON a.id_actividad = cp.id_actividad
       JOIN ticket_trade."Evento" e ON e.id_evento = a.id_evento
       LEFT JOIN ticket_trade."CausaCancelacionReservacion" cc USING(id_causa_cancelacion_reservacion)
       WHERE r.cancelada_en IS NOT NULL

       UNION ALL

       -- Restricciones de solicitudes y sus resoluciones (RF-24)
       SELECT
         'restr-' || pr.id::text AS id,
         coalesce(pr.resuelta_en, pr.fecha) AS fecha,
         'restriccion'::text AS modulo,
         CASE
           WHEN pr.estado = 'pendiente' THEN 'Petición para ' || pr.accion || ' restricción'
           WHEN pr.estado = 'aceptada' AND pr.accion = 'aplicar' THEN 'Restricción aplicada'
           WHEN pr.estado = 'aceptada' AND pr.accion = 'levantar' THEN 'Restricción levantada'
           ELSE 'Petición de restricción rechazada'
         END AS accion,
         coalesce(nullif(btrim(concat_ws(' ', res.nombres, res.primer_apellido)), ''), pr.responsable, 'Administración') AS actor,
         coalesce(nullif(btrim(concat_ws(' ', c.nombres, c.primer_apellido)), ''), c.correo) AS entidad,
         coalesce(nullif(btrim(pr.resolucion), ''), pr.motivo, '') AS detalle
       FROM infra.peticion_restriccion pr
       JOIN ticket_trade."Cuenta" c ON c.id_cuenta = pr.cuenta
       LEFT JOIN ticket_trade."Cuenta" res ON res.id_cuenta = pr.resuelta_por
     )
     SELECT id, fecha, modulo, accion, actor, entidad, detalle
     FROM eventos
     WHERE ($1::text IS NULL OR modulo = $1)
       AND ($2::date IS NULL OR (fecha AT TIME ZONE 'America/Mexico_City')::date >= $2::date)
       AND ($3::date IS NULL OR (fecha AT TIME ZONE 'America/Mexico_City')::date <= $3::date)
       AND (
         $4::text IS NULL
         OR accion ILIKE '%' || $4 || '%'
         OR actor ILIKE '%' || $4 || '%'
         OR entidad ILIKE '%' || $4 || '%'
         OR detalle ILIKE '%' || $4 || '%'
       )
     ORDER BY fecha DESC, id DESC
     LIMIT $5`,
    [modulo, desde, hasta, busqueda, limite],
  );

  return rows.map((r: any) => ({
    id: String(r.id),
    fecha: new Date(r.fecha).toISOString(),
    modulo: r.modulo as ModuloBitacora,
    accion: String(r.accion || ""),
    actor: String(r.actor || "Sistema"),
    entidad: String(r.entidad || ""),
    detalle: String(r.detalle || ""),
  }));
}
