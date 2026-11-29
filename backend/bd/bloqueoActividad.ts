// Las consultas que usan este fragmento deben nombrar «a» a la actividad.
export const SQL_AFECTACION_PENDIENTE = `
  (SELECT af.id_bloqueo_recinto
   FROM ticket_trade."AfectacionActividad" af
   WHERE af.id_actividad = a.id_actividad AND af.resuelta_en IS NULL
   ORDER BY af.id_bloqueo_recinto DESC LIMIT 1)`;

export const SQL_BLOQUEO_RECINTO = `
  (SELECT b.id_bloqueo_recinto
   FROM ticket_trade."BloqueoRecinto" b
   WHERE b.id_recinto = a.id_recinto
     AND b.inicio < (a.fecha + a.hora_fin) AT TIME ZONE 'America/Mexico_City'
     AND (a.fecha + a.hora_fin) AT TIME ZONE 'America/Mexico_City' > statement_timestamp()
     AND COALESCE(b.finalizado_en, 'infinity'::timestamptz) > GREATEST(
       b.inicio, statement_timestamp(), (a.fecha + a.hora_inicio) AT TIME ZONE 'America/Mexico_City'
     )
   ORDER BY b.inicio DESC, b.id_bloqueo_recinto DESC LIMIT 1)`;

export const SQL_BLOQUEO_ACTIVIDAD = `COALESCE(${SQL_AFECTACION_PENDIENTE}, ${SQL_BLOQUEO_RECINTO}, (SELECT -1::bigint FROM infra.estado_recinto er WHERE er.id_recinto=a.id_recinto AND NOT er.activo))`;
