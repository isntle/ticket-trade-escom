import { SQL_AFECTACION_PENDIENTE, SQL_BLOQUEO_RECINTO } from "../../bd/bloqueoActividad.js";
import {SQL_VERSION_EVENTO} from "../organizacion/version.js";
import { pool, modoBaseDatos } from "../../bd/pool.js";
export async function leerRecintos() {
  const consulta = `
      SELECT
        r.id_recinto::text AS id,
        r.nombre,
        r.descripcion, rd.ubicacion, rd.indicaciones, rd.equipamiento,
        r.numero_salon AS "numeroSalon",
        r.aforo_maximo AS "aforoMaximo",
        coalesce(er.activo,true) AS activo, coalesce(er.version,0) AS version,
        tr.nombre AS tipo
      FROM ticket_trade."Recinto" r
      LEFT JOIN infra.recinto_detalle rd USING(id_recinto)
      LEFT JOIN infra.estado_recinto er USING(id_recinto)
      JOIN ticket_trade."TipoRecinto" tr ON tr.id_tipo_recinto = r.id_tipo_recinto
      ORDER BY r.id_recinto;
    `;
  const resultado = await pool.query(consulta);

  const recintosAdaptados = resultado.rows.map((r) => {
    const tipoLower = (r.tipo || "").toLowerCase();
    const tipo = tipoLower.includes("auditorio")
      ? "auditorio"
      : tipoLower.includes("sala")
        ? "sala"
        : "laboratorio";

    return {
      id: r.id,
      nombre: r.nombre,
      codigo: r.numeroSalon || `REC-${r.id}`,
      tipo,
      capacidad: Number(r.aforoMaximo) || 0,
      ubicacion: r.ubicacion || r.numeroSalon || "",
      indicaciones: r.indicaciones || "",
      equipamiento: r.equipamiento || [],
      descripcion: r.descripcion || "",
      permiteEliminarAsientos: tipo === "sala",
      activo: r.activo,
      version: r.version,
    };
  });

  return recintosAdaptados;
}

export async function leerEventos(usuario: any = null, eventoEnlace?: string) {
  // 1. Consultar eventos
  const consultaEventos = `
      SELECT
        e.id_evento::text AS id,
        ${SQL_VERSION_EVENTO} AS "versionServidor",
        e.id_cuenta_organizadora::text AS "idOrganizador",
        concat_ws(' ', cu.nombres, cu.primer_apellido) AS "nombreOrganizador",
        e.titulo,
        (ee.nombre = 'Publicado' OR EXISTS (
          SELECT 1 FROM ticket_trade."SolicitudEvento" s
          JOIN ticket_trade."EstadoSolicitudEvento" es USING (id_estado_solicitud_evento)
          WHERE s.id_evento = e.id_evento AND es.nombre = 'Aprobada'
        )) AS "solicitudAutorizada",
        e.descripcion,
        e.total_senales_interes AS "totalSenalesInteres",
        COALESCE(ce.nombre, 'Otro') AS categoria,
        ee.nombre AS estado,
        ve.nombre AS visibilidad,
        arc.id_archivo::text AS "idArchivo",
        arc.clave_almacenamiento AS "claveArchivo",
        arc.nombre AS "nombreArchivo"
      FROM ticket_trade."Evento" e
      JOIN ticket_trade."Cuenta" cu ON cu.id_cuenta = e.id_cuenta_organizadora
      LEFT JOIN ticket_trade."CategoriaEvento" ce ON ce.id_categoria_evento = e.id_categoria_evento
      JOIN ticket_trade."EstadoEvento" ee ON ee.id_estado_evento = e.id_estado_evento
      JOIN ticket_trade."VisibilidadEvento" ve ON ve.id_visibilidad_evento = e.id_visibilidad_evento
      LEFT JOIN ticket_trade."Archivo" arc ON arc.id_archivo = e.id_archivo_cartel
      WHERE NOT EXISTS(SELECT 1 FROM ticket_trade."SolicitudEvento" sd JOIN ticket_trade."EstadoSolicitudEvento" ed USING(id_estado_solicitud_evento) WHERE sd.id_evento=e.id_evento AND ee.nombre='Borrador' AND ed.nombre='Cancelada' AND sd.envio_inicial IS NULL) AND ((ee.nombre='Publicado' AND ve.nombre='Público') OR (ee.nombre='Publicado' AND e.id_evento::text=$3) OR ($1::text IS NOT NULL AND (e.id_cuenta_organizadora::text=$1 OR $2::boolean OR EXISTS(SELECT 1 FROM ticket_trade."StaffEvento" se WHERE se.id_evento=e.id_evento AND se.id_cuenta::text=$1) OR EXISTS(SELECT 1 FROM ticket_trade."BoletoEvento" be JOIN ticket_trade."Reservacion" r USING(id_boleto_evento) JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion) WHERE be.id_evento=e.id_evento AND be.id_cuenta::text=$1 AND er.nombre='Confirmada'))))
      ORDER BY e.id_evento;
    `;
  const resEventos = await pool.query(consultaEventos, [
    usuario?.id || null,
    !!usuario?.roles?.some((r: string) =>
      ["admin", "subdireccion"].includes(r),
    ),
    eventoEnlace || null,
  ]);

  const idsEventos = resEventos.rows.map(e => e.id);
  if (!idsEventos.length) return [];
  const idsConHistorial = usuario
    ? resEventos.rows.filter(e => usuario.id === e.idOrganizador || usuario.roles?.includes("subdireccion")).map(e => e.id)
    : [];
  const sufijoArchivo = modoBaseDatos() === "demo" ? "?demo=1" : "";

  // Consultar solo las actividades y archivos de los eventos visibles.
  const consultaActividades = `
      SELECT
        a.id_actividad::text AS id,
        a.id_evento::text AS "idEvento",
        a.nombre AS "nombreActividad",
        a.descripcion AS "descripcionActividad",
        to_char(a.fecha, 'YYYY-MM-DD') AS fecha,
        to_char(a.hora_inicio, 'HH24:MI') AS "horaInicio",
        to_char(a.hora_fin, 'HH24:MI') AS "horaFin",
        a.id_recinto::text AS "idRecinto",
        a.aforo_solicitado AS "aforoMaximo",
        NOT EXISTS(SELECT 1 FROM infra.estado_recinto er WHERE er.id_recinto=a.id_recinto AND NOT er.activo) AS "recintoActivo",
        (a.fecha + a.hora_inicio) AT TIME ZONE 'America/Mexico_City' AS "limiteInscripciones",
        ta.nombre AS "tipoAcceso",
        ea.nombre AS "estadoActividad",
        COALESCE(${SQL_AFECTACION_PENDIENTE},
          CASE WHEN a.id_evento = ANY($2::bigint[]) THEN ${SQL_BLOQUEO_RECINTO} END
        )::text AS "idBloqueoSuspension"
      FROM ticket_trade."Actividad" a
      JOIN ticket_trade."TipoAcceso" ta ON ta.id_tipo_acceso = a.id_tipo_acceso
      JOIN ticket_trade."EstadoActividad" ea ON ea.id_estado_actividad = a.id_estado_actividad
      WHERE a.id_evento = ANY($1::bigint[])
      ORDER BY a.fecha, a.hora_inicio;
    `;
  const [resActividades, resItinerarios, resHistorial] = await Promise.all([
    pool.query(consultaActividades, [idsEventos, resEventos.rows.filter(e => e.estado === "Publicado").map(e => e.id)]),
    pool.query(
      `SELECT i.id_evento::text "idEvento", to_char(i.fecha,'YYYY-MM-DD') fecha,
              i.id_archivo::text "idArchivo", a.nombre, a.clave_almacenamiento
       FROM ticket_trade."ItinerarioDia" i
       JOIN ticket_trade."Archivo" a USING (id_archivo)
       WHERE i.id_evento = ANY($1::bigint[]) ORDER BY i.fecha`,
      [idsEventos],
    ),
    idsConHistorial.length
      ? pool.query(
        `SELECT referencia_destino "idEvento", mensaje FROM ticket_trade."Notificacion"
         WHERE tipo = 'evento_operacion' AND referencia_destino = ANY($1::text[])
         ORDER BY id_notificacion`,
        [idsConHistorial],
      )
      : { rows: [] },
  ]);
  const agruparPorEvento = <T extends { idEvento: string }>(filas: T[]) => {
    const grupos = new Map<string, T[]>();
    for (const fila of filas) {
      const grupo = grupos.get(fila.idEvento);
      if (grupo) grupo.push(fila);
      else grupos.set(fila.idEvento, [fila]);
    }
    return grupos;
  };
  const itinerarios = agruparPorEvento(resItinerarios.rows);
  const historial = agruparPorEvento(resHistorial.rows);

  // Agrupar actividades por evento
  const actividadesPorEvento = new Map<string, any[]>();
  for (const act of resActividades.rows) {
    const accesoLower = (act.tipoAcceso || "").toLowerCase();
    const modalidad = accesoLower.includes("libre")
      ? "libre"
      : accesoLower.includes("registro")
        ? "registro"
        : "controlado";

    const actividadAdaptada = {
      id: act.id,
      idEvento: act.idEvento,
      nombreActividad: act.nombreActividad,
      descripcionActividad: act.descripcionActividad || "",
      fecha: act.fecha,
      horaInicio: act.horaInicio,
      horaFin: act.horaFin,
      idRecinto: act.idRecinto,
      modalidadAsistencia: modalidad,
      asistenciaEstimada: act.aforoMaximo,
      esFinalConfirmado: false,
      suspendida: !act.recintoActivo || act.estadoActividad === "Suspendida" ||
        (act.estadoActividad === "Programada" && Boolean(act.idBloqueoSuspension)),
      idBloqueoSuspension: act.idBloqueoSuspension || undefined,
      cancelada: act.estadoActividad === "Cancelada",
      ponentes: [],
      fechaLimiteInscripciones: new Date(act.limiteInscripciones).toISOString(),
      estadoInscripciones: act.estadoActividad === "Programada" && act.recintoActivo && !act.idBloqueoSuspension &&
        new Date(act.limiteInscripciones).getTime() > Date.now() ? "abiertas" : "cerradas",
    };

    const lista = actividadesPorEvento.get(act.idEvento) || [];
    lista.push(actividadAdaptada);
    actividadesPorEvento.set(act.idEvento, lista);
  }

  // Combinar evento con sus fechas
  const eventosAdaptados = resEventos.rows.map((e) => {
    const fechas = actividadesPorEvento.get(e.id) || [];
    const visibLower = (e.visibilidad || "").toLowerCase();
    const estadoLower = (e.estado || "").toLowerCase();

    return {
      id: e.id,
      versionServidor: e.versionServidor,
      solicitudAutorizada: e.solicitudAutorizada,
      historialCambios: (historial.get(e.id) || [])
        .map((r, i) => {
          try {
            return { ...JSON.parse(r.mensaje), version: i + 1 };
          } catch {
            return null;
          }
        })
        .filter(Boolean),
      itinerarios: (itinerarios.get(e.id) || []).map(i => ({
        fecha: i.fecha,
        nombreArchivo: i.nombre,
        idArchivo: i.idArchivo,
        urlImagen: i.clave_almacenamiento?.startsWith("/imagenes/eventos/")
          ? i.clave_almacenamiento
          : `/api/archivos/${i.idArchivo}${sufijoArchivo}`,
      })),
      idOrganizador: e.idOrganizador,
      nombreOrganizador: e.nombreOrganizador,
      titulo: e.titulo,
      descripcion: e.descripcion || "",
      categoria: e.categoria || "Conferencia",
      visibilidad: visibLower.includes("privad") ? "privado" : "publico",
      modalidadAsistencia: fechas[0]?.modalidadAsistencia || "controlado",
      estado: estadoLower.includes("cancel")
        ? "cancelado"
        : estadoLower.includes("borr")
          ? "borrador"
          : "publicado",
      fechas,
      idArchivoCartel: e.idArchivo || undefined,
      urlImagen: e.claveArchivo
        ? e.claveArchivo.startsWith("/imagenes/eventos/") ||
          /^https?:\/\//.test(e.claveArchivo)
          ? e.claveArchivo
          : `/api/archivos/${e.idArchivo}${modoBaseDatos() === "demo" ? "?demo=1" : ""}`
        : e.nombreArchivo
          ? `/imagenes/eventos/${e.nombreArchivo}`
          : undefined,
      ponentes: [],
      etiquetas: [e.categoria].filter(Boolean),
      // El aforo es por actividad; no se inventa un aforo global sumando recintos.
      inscripcionesAbiertas: estadoLower === "publicado" && fechas.some(f => f.estadoInscripciones === "abiertas"),
    };
  });

  return eventosAdaptados;
}
