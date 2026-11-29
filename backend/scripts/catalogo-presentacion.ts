import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import pg from "pg";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { opciones } from "./bd";
import { exigirPropuestaSinCruces, revisarDisponibilidadServidor } from "../modulos/organizacion/disponibilidad";

type Modalidad = "Entrada libre" | "Registro sin asiento asignado" | "Reservación con lugar asignado";
const libre = "Entrada libre";
const registro = "Registro sin asiento asignado";
const lugar = "Reservación con lugar asignado";
const eventos: {
  clave: string; titulo: string; descripcion: string; categoria: string; cartel: string;
  actividades: [nombre: string, descripcion: string, dia: number, inicio: string, fin: string, recinto: string, modalidad: Modalidad, cupo: number][];
}[] = [
  {
    clave: "datos-movilidad", titulo: "Jornadas de Datos para la Movilidad", categoria: "Congreso",
    descripcion: "Encuentro sobre análisis de trayectos, diagnóstico de rutas y visualización de datos de transporte. Incluye una mesa abierta y una práctica guiada.",
    cartel: "simposio-ia.jpg",
    actividades: [
      ["Conferencia inaugural", "Presentación de métodos para analizar viajes y tiempos de traslado.", 0, "14:00", "15:30", "1001", lugar, 96],
      ["Mesa de visualización urbana", "Conversación abierta sobre mapas y comunicación de datos.", 0, "13:00", "14:30", "1002", libre, 35],
      ["Laboratorio de rutas y mapas", "Práctica con un conjunto de datos de transporte y mapas interactivos.", 1, "10:00", "12:30", "1003", lugar, 18],
    ],
  },
  {
    clave: "videojuegos-accesibles", titulo: "Encuentro de Videojuegos Accesibles", categoria: "Taller",
    descripcion: "Muestra de proyectos con subtítulos, controles configurables y señales visuales para juegos estudiantiles.",
    cartel: "gamejam-escom.jpg",
    actividades: [
      ["Muestra de proyectos", "Recorrido libre por los juegos desarrollados por los equipos.", 2, "10:00", "13:00", "1001", libre, 150],
      ["Taller de controles y subtítulos", "Sesión de revisión de interfaces con ejercicios en computadora propia.", 2, "15:30", "17:00", "1002", registro, 24],
    ],
  },
  {
    clave: "robotica-sensores", titulo: "Clínica de Robótica y Sensores", categoria: "Taller",
    descripcion: "Prácticas de instrumentación y calibración para equipos de robótica móvil.",
    cartel: "robotica-autonoma.jpg",
    actividades: [
      ["Calibración de sensores", "Ajuste de sensores y revisión de mediciones por parejas.", 5, "11:00", "13:30", "1003", lugar, 16],
      ["Puesta en marcha del prototipo", "Sesión de asistencia con registro y prácticas por equipo.", 6, "12:00", "14:00", "1004", registro, 20],
    ],
  },
  {
    clave: "posgrado-proyectos", titulo: "Coloquio de Proyectos de Investigación", categoria: "Conferencia",
    descripcion: "Presentaciones breves de proyectos y conversación sobre métodos de investigación en cómputo.",
    cartel: "coloquio-posgrado.jpg",
    actividades: [
      ["Sesión de proyectos y preguntas", "Presentación de proyectos en desarrollo con acceso sin registro.", 7, "15:00", "17:00", "1001", libre, 110],
    ],
  },
  {
    clave: "web-inclusiva", titulo: "Laboratorio de Accesibilidad Web", categoria: "Taller",
    descripcion: "Revisión de sitios universitarios con navegación por teclado, lectura de pantalla y ajustes de contraste.",
    cartel: "taller-web.jpg",
    actividades: [
      ["Demostración con lector de pantalla", "Recorrido abierto por formularios y navegación accesible.", 8, "10:00", "11:30", "1001", libre, 90],
      ["Revisión guiada de formularios", "Trabajo en estaciones para corregir un formulario y probarlo con teclado.", 9, "12:00", "14:00", "1003", lugar, 20],
    ],
  },
  {
    clave: "energia-campus", titulo: "Foro de Energía y Cómputo en el Campus", categoria: "Conferencia",
    descripcion: "Discusión sobre consumo eléctrico en laboratorios, mantenimiento de equipo y formas de medir el ahorro.",
    cartel: "stem-escom.jpg",
    actividades: [
      ["Conversación sobre energía y equipos", "Mesa de diálogo con estudiantes y responsables de laboratorios.", 10, "11:00", "13:00", "1001", registro, 85],
    ],
  },
  {
    clave: "portafolios-ingenieria", titulo: "Encuentro de Portafolios de Ingeniería", categoria: "Otro",
    descripcion: "Los equipos presentan proyectos y reciben comentarios sobre la documentación, las decisiones y los resultados.",
    cartel: "feria-empleo.jpg",
    actividades: [
      ["Muestra abierta de portafolios", "Presentaciones breves y conversación con los equipos.", 14, "10:00", "12:30", "1001", libre, 130],
      ["Revisión de proyectos por equipo", "Sesión de asesoría con lugares limitados.", 14, "15:00", "17:00", "1004", registro, 20],
    ],
  },
  {
    clave: "sistemas-distribuidos", titulo: "Jornadas de Sistemas Distribuidos", categoria: "Congreso",
    descripcion: "Encuentro de diseño de servicios que toleran fallas, con ejercicios de medición y análisis.",
    cartel: "hackathon-escom.jpg",
    actividades: [
      ["Mesa de experiencias en producción", "Presentaciones sobre servicios bajo carga y recuperaciones después de una falla.", 15, "10:00", "12:00", "1001", lugar, 120],
      ["Práctica de observabilidad", "Cada estación compara tiempos de respuesta y revisa qué ocurre durante una falla simulada.", 16, "12:00", "14:30", "1003", lugar, 22],
      ["Revisión de resultados", "Ejercicio en grupo para discutir métricas y decisiones.", 17, "15:00", "16:30", "1004", registro, 15],
    ],
  },
  {
    clave: "interfaces-moviles", titulo: "Taller de Interfaces para Móvil", categoria: "Taller",
    descripcion: "Los equipos diseñan un recorrido corto, lo prueban en un teléfono y documentan qué parte confundió al usuario.",
    cartel: "taller-web.jpg",
    actividades: [
      ["Prototipos y pruebas rápidas", "Práctica de diseño por equipos en laboratorio.", 18, "10:00", "12:00", "1003", lugar, 24],
      ["Presentación de hallazgos", "Puesta en común de las pruebas de navegación y accesibilidad.", 18, "14:00", "15:30", "1001", libre, 70],
    ],
  },
  {
    clave: "matematicas-computo", titulo: "Conversatorio de Matemáticas para Cómputo", categoria: "Conferencia",
    descripcion: "Ejemplos de optimización, modelos discretos y problemas de programación que se pueden explicar en pizarrón.",
    cartel: "simposio.jpg",
    actividades: [
      ["Problemas y soluciones comentadas", "Sesión abierta con discusión de distintos enfoques.", 38, "11:00", "13:00", "1001", libre, 110],
    ],
  },
  {
    clave: "redes-campus", titulo: "Clínica de Redes del Campus", categoria: "Taller",
    descripcion: "Prácticas de configuración y diagnóstico de conectividad en una red de laboratorio sin acceso externo.",
    cartel: "ciberseguridad.jpg",
    actividades: [
      ["Lectura de topologías", "Sesión con registro para preparar el diagrama de la práctica.", 39, "09:00", "10:30", "1001", registro, 45],
      ["Diagnóstico de conectividad", "Revisión de rutas y servicios con una estación por equipo.", 39, "12:00", "14:00", "1004", lugar, 16],
      ["Documentación de incidencias", "Ejercicio de registro y explicación de hallazgos.", 40, "13:00", "15:00", "1003", lugar, 18],
    ],
  },
  {
    clave: "prototipos-salud", titulo: "Muestra de Prototipos para Salud Digital", categoria: "Otro",
    descripcion: "Recorrido por prototipos de seguimiento y accesibilidad construidos con datos ficticios.",
    cartel: "expo-escom.jpg",
    actividades: [
      ["Recorrido por los prototipos", "Visita abierta a las presentaciones de los equipos.", 42, "10:00", "13:00", "1001", libre, 150],
      ["Evaluación de interfaces", "Revisión de aspectos de usabilidad y presentación de resultados.", 42, "15:00", "17:00", "1003", registro, 22],
    ],
  },
  {
    clave: "programacion-equipos", titulo: "Encuentro de Programación por Equipos", categoria: "Otro",
    descripcion: "Sesiones de entrenamiento para resolver problemas en equipo y explicar las decisiones al resto del grupo.",
    cartel: "torneo-icpc.jpg",
    actividades: [
      ["Práctica de algoritmos", "Sesión con estación asignada y cupo menor al total del laboratorio.", 44, "10:00", "13:00", "1003", lugar, 18],
      ["Revisión abierta de soluciones", "Discusión en auditorio de distintas estrategias para el mismo problema.", 45, "11:00", "13:00", "1001", libre, 90],
    ],
  },
  {
    clave: "ciencia-datos-reproducible", titulo: "Taller de Ciencia de Datos Reproducible", categoria: "Taller",
    descripcion: "Prácticas de preparación de datos, documentación de resultados y revisión de decisiones en equipo.",
    cartel: "coloquio-posgrado.jpg",
    actividades: [
      ["Organización de un proyecto de datos", "Explicación del flujo de trabajo y los criterios de revisión.", 46, "10:30", "12:00", "1001", registro, 65],
      ["Repetir un análisis en otra estación", "Los equipos reproducen resultados a partir de los archivos de otro equipo.", 47, "12:00", "14:30", "1003", lugar, 22],
    ],
  },
  {
    clave: "robotica-movil", titulo: "Encuentro de Robótica Móvil", categoria: "Congreso",
    descripcion: "Presentación de vehículos, puesta a punto en laboratorio y discusión de los resultados de navegación.",
    cartel: "robotica.jpg",
    actividades: [
      ["Demostración de vehículos", "Presentación abierta de los recorridos y los criterios de evaluación.", 49, "10:00", "12:00", "1001", libre, 160],
      ["Ajustes y calibración por equipo", "Práctica con estaciones limitadas para medir y ajustar sensores.", 49, "14:00", "16:00", "1003", lugar, 16],
      ["Explicación de resultados", "Sesión con registro para revisar los problemas encontrados y las soluciones.", 50, "12:00", "14:00", "1004", registro, 18],
    ],
  },
  {
    clave: "proyectos-servicio-social", titulo: "Encuentro de Proyectos de Servicio Social", categoria: "Conferencia",
    descripcion: "Presentaciones sobre proyectos de software, documentación técnica y colaboración con grupos estudiantiles.",
    cartel: "feria-empleo.jpg",
    actividades: [
      ["Presentaciones y preguntas", "Charlas cortas sobre el alcance y los resultados de cada proyecto.", 52, "11:00", "13:00", "1001", lugar, 75],
      ["Mesa de vinculación", "Sesión con registro para quienes quieran conversar con los equipos.", 53, "14:00", "15:30", "1004", registro, 24],
    ],
  },
];

const [organizador, desde, modo, expediente] = process.argv.slice(2);
if (!/^[1-9]\d*$/.test(organizador ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(desde ?? "") ||
    !["--local", "--privado"].includes(modo ?? "") || (expediente && expediente !== "--expediente"))
  throw Error("Uso: npm run catalogo:presentacion -- <cuenta organizadora> <AAAA-MM-DD> <--local|--privado> [--expediente]");
const conexion = new URL(process.env.DATABASE_URL ?? "");
if (modo === "--local" && !["localhost", "127.0.0.1", "[::1]"].includes(conexion.hostname))
  throw Error("El modo local solo admite una base en esta computadora.");
if (expediente && modo !== "--local") throw Error("El expediente ficticio solo se instala en la base local de presentación.");

function fecha(dias: number) {
  const valor = new Date(desde + "T12:00:00Z");
  if (!Number.isFinite(valor.getTime()) || valor.toISOString().slice(0, 10) !== desde)
    throw Error("Indica una fecha válida para la primera actividad.");
  valor.setUTCDate(valor.getUTCDate() + dias);
  while ([0, 6].includes(valor.getUTCDay())) valor.setUTCDate(valor.getUTCDate() + 1);
  return valor.toISOString().slice(0, 10);
}

async function archivo(c: pg.Client, clave: string, nombre: string, mime: string, contenido: Uint8Array, titular: string) {
  const { rows } = await c.query(
    `INSERT INTO ticket_trade."Archivo"(clave_almacenamiento,nombre,id_tipo_mime,tamano_bytes)
     VALUES ($1,$2,(SELECT id_tipo_mime FROM ticket_trade."TipoMime" WHERE nombre=$3),$4) RETURNING id_archivo`,
    [clave, nombre, mime, contenido.byteLength],
  );
  await c.query(
    "INSERT INTO infra.archivo_contenido(id_archivo,id_cuenta_propietaria,contenido) VALUES($1,$2,$3)",
    [rows[0].id_archivo, titular, Buffer.from(contenido)],
  );
  return rows[0].id_archivo;
}

async function comprobante(titulo: string, texto: string) {
  const pdf = await PDFDocument.create();
  const fuente = await pdf.embedFont(StandardFonts.Helvetica);
  const pagina = pdf.addPage();
  pagina.drawText(titulo, { x: 52, y: 745, size: 17, font: fuente });
  pagina.drawText(texto, { x: 52, y: 693, size: 12, lineHeight: 19, font: fuente });
  pagina.drawText("Material ilustrativo de presentación. Sin validez oficial.", { x: 52, y: 72, size: 9, font: fuente });
  return pdf.save();
}

async function actualizarExpediente(c: pg.Client) {
  const { rows } = await c.query(`SELECT d.id_documento_verificacion,d.id_tipo_documento_verificacion,
    s.id_solicitud_verificacion,s.id_cuenta
    FROM ticket_trade."DocumentoVerificacion" d JOIN ticket_trade."SolicitudVerificacion" s USING(id_solicitud_verificacion)
    JOIN ticket_trade."Cuenta" a USING(id_cuenta)
    JOIN ticket_trade."EstadoSolicitudVerificacion" es USING(id_estado_solicitud_verificacion)
    WHERE a.correo='cuenta1005@example.invalid' AND es.nombre='Pendiente de revisión'
      AND s.id_solicitud_verificacion=1002
    ORDER BY d.id_tipo_documento_verificacion`);
  if (rows.length !== 2) throw Error("No encontré el expediente ficticio pendiente de la instalación de presentación.");
  const documentos = [
    ["Ficha de Colectivo Circuito Abierto", "Colectivo Circuito Abierto reúne a estudiantes y egresados\npara organizar talleres de tecnología y vinculación académica."],
    ["Carta de representación de Mariana Morales", "Mariana Morales Navarro coordina la comunicación del colectivo\ny puede presentar propuestas de talleres y encuentros académicos."],
  ];
  for (const [i, d] of rows.entries()) {
    const clave = "catalogo-presentacion/expediente-" + d.id_tipo_documento_verificacion;
    if ((await c.query('SELECT 1 FROM ticket_trade."Archivo" WHERE clave_almacenamiento=$1', [clave])).rowCount) continue;
    const [titulo, texto] = documentos[i];
    const idArchivo = await archivo(c, clave, titulo + ".pdf", "application/pdf", await comprobante(titulo, texto), d.id_cuenta);
    await c.query('UPDATE ticket_trade."DocumentoVerificacion" SET id_archivo=$1 WHERE id_documento_verificacion=$2', [idArchivo, d.id_documento_verificacion]);
  }
  await c.query(`UPDATE ticket_trade."SolicitudVerificacion"
    SET motivo_solicitud='Coordinar talleres de tecnología y encuentros de vinculación con estudiantes.'
    WHERE id_solicitud_verificacion=$1`, [rows[0].id_solicitud_verificacion]);
  await c.query(`UPDATE ticket_trade."DatosVerificacionExterno"
    SET nombre_entidad='Colectivo Circuito Abierto',cargo_o_relacion='Coordinadora de vinculación académica'
    WHERE id_solicitud_verificacion=$1`, [rows[0].id_solicitud_verificacion]);
}

async function agregarExpedienteEstudiantil(c: pg.Client) {
  const clave = "catalogo-presentacion/expediente-estudios";
  if ((await c.query('SELECT 1 FROM ticket_trade."Archivo" WHERE clave_almacenamiento=$1', [clave])).rowCount) return;
  const cuenta = (await c.query(`SELECT a.id_cuenta,concat_ws(' ',nombres,primer_apellido,segundo_apellido) nombre
    FROM ticket_trade."Cuenta" a JOIN ticket_trade."Estudiante" e USING(id_cuenta)
    WHERE a.correo='cuenta1004@example.invalid' AND a.correo_confirmado_en IS NOT NULL`)).rows[0];
  if (!cuenta) throw Error("No encontré la cuenta estudiantil ficticia de la instalación de presentación.");
  const solicitud = (await c.query(`INSERT INTO ticket_trade."SolicitudVerificacion"
    (id_cuenta,id_periodo_escolar,motivo_solicitud,enviada_en,id_estado_solicitud_verificacion)
    VALUES ($1,(SELECT id_periodo_escolar FROM ticket_trade."PeriodoEscolar"
      WHERE (now() AT TIME ZONE 'America/Mexico_City')::date BETWEEN inicio AND fin ORDER BY inicio DESC LIMIT 1),
      'Organizar actividades académicas con el grupo estudiantil.',now(),
      (SELECT id_estado_solicitud_verificacion FROM ticket_trade."EstadoSolicitudVerificacion" WHERE nombre='Pendiente de revisión'))
    RETURNING id_solicitud_verificacion`, [cuenta.id_cuenta])).rows[0].id_solicitud_verificacion;
  const titulo = "Resumen de inscripción académica";
  const pdf = await comprobante(titulo, cuenta.nombre + "\nTrayectoria: Ingeniería en Sistemas Computacionales.\nParticipación: comité estudiantil de actividades académicas.");
  const id = await archivo(c, clave, titulo + ".pdf", "application/pdf", pdf, cuenta.id_cuenta);
  await c.query(`INSERT INTO ticket_trade."DocumentoVerificacion"(id_solicitud_verificacion,id_tipo_documento_verificacion,id_archivo)
    VALUES ($1,(SELECT id_tipo_documento_verificacion FROM ticket_trade."TipoDocumentoVerificacion" WHERE nombre='Constancia de estudios'),$2)`, [solicitud, id]);
}

const c = new pg.Client(opciones());
await c.connect();
try {
  await c.query("BEGIN");
  await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");
  const cuenta = (await c.query('SELECT correo FROM ticket_trade."Cuenta" WHERE id_cuenta=$1', [organizador])).rows[0];
  if (!cuenta) throw Error("La cuenta organizadora no existe en la base elegida.");
  if (modo === "--local" && !cuenta.correo.endsWith("@example.invalid"))
    throw Error("El catálogo público local requiere una cuenta ficticia de la instalación académica.");
  // Los escenarios publicados en una base compartida se acceden por invitación.
  const acceso = modo === "--local" ? "Público" : "Privado";
  for (const evento of eventos) {
    const clave = "catalogo-presentacion/" + evento.clave;
    if ((await c.query('SELECT 1 FROM ticket_trade."Archivo" WHERE clave_almacenamiento=$1', [clave])).rowCount) continue;
    const actividades = evento.actividades.map(([nombre, descripcion, dia, horaInicio, horaFin, idRecinto, modalidad, cupo], indice) =>
      ({ id: String(indice), nombre, descripcion, fecha: fecha(dia), horaInicio, horaFin, idRecinto, modalidad, cupo }));
    const disponibilidad = await revisarDisponibilidadServidor(c, { id: organizador, roles: [] }, actividades);
    try {
      exigirPropuestaSinCruces(disponibilidad, true);
    } catch (error) {
      const horarios = disponibilidad.actividades.filter(a => !a.disponible)
        .map(a => `${a.fecha} ${a.horaInicio} (${a.conflictos.map(o => o.tipo).join(", ")})`).join("; ");
      throw Error(`No se puede programar «${evento.titulo}»: ${horarios}. Revisa la agenda o elige otra fecha inicial.`, { cause: error });
    }
    const cartel = await fs.readFile(new URL("../../public/imagenes/eventos/" + evento.cartel, import.meta.url));
    const idCartel = await archivo(c, clave, evento.clave + ".jpg", "image/jpeg", cartel, organizador);
    const ev = (await c.query(
      `INSERT INTO ticket_trade."Evento"(id_cuenta_organizadora,titulo,descripcion,correo_contacto,telefono_contacto,id_categoria_evento,id_visibilidad_evento,id_archivo_cartel,id_estado_evento,publicado_en,token_enlace_privado)
       VALUES($1,$2,$3,$4,'No aplica',
        (SELECT id_categoria_evento FROM ticket_trade."CategoriaEvento" WHERE nombre=$5),
        (SELECT id_visibilidad_evento FROM ticket_trade."VisibilidadEvento" WHERE nombre=$6),
        $7,(SELECT id_estado_evento FROM ticket_trade."EstadoEvento" WHERE nombre='Publicado'),now(),$8) RETURNING id_evento`,
      [organizador, evento.titulo, evento.descripcion, cuenta.correo, evento.categoria, acceso, idCartel, acceso === "Privado" ? crypto.randomBytes(24).toString("hex") : null],
    )).rows[0].id_evento;
    for (const a of actividades) {
      const id = (await c.query(
        `INSERT INTO ticket_trade."Actividad"(id_evento,nombre,descripcion,fecha,hora_inicio,hora_fin,id_recinto,id_tipo_acceso,aforo_solicitado,id_estado_actividad)
         VALUES($1,$2,$3,$4,$5,$6,$7,(SELECT id_tipo_acceso FROM ticket_trade."TipoAcceso" WHERE nombre=$8),$9,
          (SELECT id_estado_actividad FROM ticket_trade."EstadoActividad" WHERE nombre='Programada')) RETURNING id_actividad`,
        [ev, a.nombre, a.descripcion, a.fecha, a.horaInicio, a.horaFin, a.idRecinto, a.modalidad, a.cupo],
      )).rows[0].id_actividad;
      if (a.modalidad === lugar) {
        const { rowCount } = await c.query(
          `INSERT INTO ticket_trade."LugarActividad"(id_actividad,id_lugar_recinto,id_categoria_lugar_actividad)
           SELECT $1,l.id_lugar_recinto,(SELECT id_categoria_lugar_actividad FROM ticket_trade."CategoriaLugarActividad" WHERE nombre='Asistente')
           FROM ticket_trade."LugarRecinto" l LEFT JOIN ticket_trade."EstacionComputo" e USING(id_lugar_recinto)
           LEFT JOIN ticket_trade."EstadoFuncionamiento" ef USING(id_estado_funcionamiento)
           WHERE l.id_recinto=$2 AND (ef.nombre IS NULL OR ef.nombre='Funcional')
           ORDER BY l.fila,l.posicion_x,l.id_lugar_recinto LIMIT $3`, [id, a.idRecinto, a.cupo]);
        if (rowCount !== a.cupo) throw Error("El recinto no tiene suficientes lugares habilitados.");
      }
    }
  }
  if (expediente) {
    await actualizarExpediente(c);
    await agregarExpedienteEstudiantil(c);
  }
  await c.query("SELECT ticket_trade.validar_integridad()");
  await c.query("COMMIT");
  console.log("Catálogo de presentación listo.");
} catch (error) {
  await c.query("ROLLBACK");
  throw error;
} finally {
  await c.end();
}
