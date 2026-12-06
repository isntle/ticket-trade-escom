export type CategoriaHallazgo =
  | "no_encontre_boton"
  | "texto_confuso"
  | "flujo_lento_o_error"
  | "sugerencia"
  | "positivo";

export type SeveridadHallazgo = "alta" | "media" | "baja";

export type EstadoMision = "pendiente" | "en_curso" | "completada" | "con_ayuda" | "omitida";

export type PaqueteMisionesId = "asistente" | "organizador" | "subdireccion" | "completo";

export interface MisionPrueba {
  id: string;
  codigo: string;
  paquete: Exclude<PaqueteMisionesId, "completo">;
  titulo: string;
  casoUso: string;
  rolSugerido: string;
  descripcion: string;
  pasos: string[];
  rutaSugerida?: string;
}

export const PAQUETES_MISIONES: Record<
  PaqueteMisionesId,
  { nombre: string; resumen: string }
> = {
  asistente: {
    nombre: "Ruta A · Asistente y Taquilla",
    resumen: "Cartelera, reserva de asiento, QR, calendario y expediente de identidad (4 misiones)",
  },
  organizador: {
    nombre: "Ruta B · Organizador y Staff",
    resumen: "Solicitar evento, editar mapa de asientos, ver registrados/Excel, boletos especiales y check-in (5 misiones)",
  },
  subdireccion: {
    nombre: "Ruta C · Subdirección y Admin",
    resumen: "Aprobar expediente, devolver/rechazar solicitud de evento, recintos y bitácora (4 misiones)",
  },
  completo: {
    nombre: "Recorrido completo (todas)",
    resumen: "Las 13 misiones cubriendo todos los módulos de Ticket Trade",
  },
};

export interface ResultadoMision {
  misionId: string;
  estado: EstadoMision;
  segundos: number;
  cambiosRuta: number;
  senalesFriccion?: number;
  facilidadSeq?: number; // 1 (muy difícil) a 5 (muy fácil)
  rutasVisitadas: string[];
}

export interface HallazgoTiempoReal {
  id: string;
  timestamp: string;
  ruta: string;
  misionId: string;
  misionTitulo: string;
  rolActivo: string;
  segundosEnMision: number;
  categoria: CategoriaHallazgo;
  severidad: SeveridadHallazgo;
  nota: string;
  dictadoPorVoz?: boolean;
  ultimoElementoClick?: string;
  alertaVisible?: string;
}

export interface PreguntaLikert {
  id: string;
  bloque: "usabilidad_sus" | "funcionalidad";
  invertida?: boolean; // SUS pares son invertidas (2,4,6,8,10)
  texto: string;
}

export interface SesionPruebaUsabilidad {
  id: string;
  evaluador: string;
  participante: string;
  perfilParticipante: "Estudiante" | "Docente / Personal" | "Externo";
  paqueteId?: PaqueteMisionesId;
  estado: "en_progreso" | "completada";
  iniciadaEn: string;
  finalizadaEn?: string;
  misionActualIndex: number;
  resultadosMisiones: Record<string, ResultadoMision>;
  hallazgos: HallazgoTiempoReal[];
  respuestasLikert: Record<string, number>; // 1..5
  comentarioFinal?: string;
  puntajeSus?: number;
  promedioFuncionalidad?: number;
}

export const META_EVALUADOS_POR_INTEGRANTE = 3;

export const ETIQUETAS_CATEGORIA: Record<
  CategoriaHallazgo,
  { etiqueta: string; color: string }
> = {
  no_encontre_boton: {
    etiqueta: "No encontré el botón / ruta",
    color: "bg-rose-50 text-rose-800 border-rose-200",
  },
  texto_confuso: {
    etiqueta: "Texto o flujo confuso",
    color: "bg-amber-50 text-amber-800 border-amber-200",
  },
  flujo_lento_o_error: {
    etiqueta: "Error o lentitud",
    color: "bg-red-50 text-red-800 border-red-200",
  },
  sugerencia: {
    etiqueta: "Sugerencia de mejora",
    color: "bg-sky-50 text-sky-800 border-sky-200",
  },
  positivo: {
    etiqueta: "Me pareció claro / bueno",
    color: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
};

export const ESCALA_LIKERT = [
  { valor: 1, corto: "1", etiqueta: "Totalmente en desacuerdo" },
  { valor: 2, corto: "2", etiqueta: "En desacuerdo" },
  { valor: 3, corto: "3", etiqueta: "Neutral" },
  { valor: 4, corto: "4", etiqueta: "De acuerdo" },
  { valor: 5, corto: "5", etiqueta: "Totalmente de acuerdo" },
] as const;

export const MISIONES_PRUEBA: MisionPrueba[] = [
  // RUTA A: ASISTENTE Y TAQUILLA
  {
    id: "m1_explorar",
    codigo: "M1",
    paquete: "asistente",
    titulo: "Explorar cartelera e iniciar sesión",
    casoUso: "CU-AU01 · Cartelera",
    rolSugerido: "Visitante / Asistente",
    descripcion: "Ubica un evento en la cartelera, filtra o consulta su detalle e inicia sesión.",
    pasos: [
      "Explora la cartelera y abre el detalle de cualquier evento publicado.",
      "Inicia sesión (o entra con un perfil de demostración).",
    ],
    rutaSugerida: "/eventos",
  },
  {
    id: "m2_boleto_qr",
    codigo: "M2",
    paquete: "asistente",
    titulo: "Reservar boleto con asiento y abrir QR",
    casoUso: "CU-TQ01 · Taquilla",
    rolSugerido: "Asistente",
    descripcion: "Elige una actividad con mapa de asientos, confirma tu lugar y abre tu pase QR.",
    pasos: [
      "Entra a un evento con selección de butaca o computadora y elige un lugar.",
      "Confirma tu reservación y abre el código QR (prueba el Modo puerta).",
    ],
    rutaSugerida: "/eventos",
  },
  {
    id: "m3_mis_boletos",
    codigo: "M3",
    paquete: "asistente",
    titulo: "Gestionar pase en Mis boletos",
    casoUso: "CU-TQ04 · Mis boletos",
    rolSugerido: "Asistente",
    descripcion: "Consulta tus boletos activos, prueba agregar al calendario (.ics) o revisa cómo cancelar.",
    pasos: [
      "Entra a 'Mis boletos' y localiza tu reservación vigente.",
      "Prueba descargar el archivo de calendario (.ics) o revisar la opción de cancelación.",
    ],
    rutaSugerida: "/mis-reservaciones",
  },
  {
    id: "m4_verificacion",
    codigo: "M4",
    paquete: "asistente",
    titulo: "Solicitar verificación de identidad",
    casoUso: "CU-ID01 · Expediente",
    rolSugerido: "Estudiante / Externo",
    descripcion: "Encuentra 'Mi expediente', revisa los requisitos inline y envía tu documentación.",
    pasos: [
      "Navega a 'Mi expediente' desde tu perfil o menú.",
      "Revisa la lista de requisitos, adjunta tu PDF y envía la solicitud.",
    ],
    rutaSugerida: "/mi-expediente",
  },

  // RUTA B: ORGANIZADOR Y STAFF
  {
    id: "m5_solicitar_evento",
    codigo: "M5",
    paquete: "organizador",
    titulo: "Crear solicitud de evento con cartel e itinerario",
    casoUso: "CU-EV01 · Solicitud",
    rolSugerido: "Usuario verificado",
    descripcion: "Llena una solicitud de evento con cartel, itinerario y al menos 2 actividades en recintos distintos.",
    pasos: [
      "Abre 'Solicitar evento' y completa título, descripción, cartel e itinerario.",
      "Agrega 2 actividades eligiendo recinto, fecha y horario sin cruces.",
    ],
    rutaSugerida: "/solicitar-evento",
  },
  {
    id: "m6_distribucion_asientos",
    codigo: "M6",
    paquete: "organizador",
    titulo: "Cambiar la distribución de asientos de un evento",
    casoUso: "CU-EV04 · Distribución",
    rolSugerido: "Organizador",
    descripcion: "Entra a un evento propio, abre el editor de asientos y asigna lugares VIP, Staff o bloqueados.",
    pasos: [
      "Desde el Panel de Organizador, abre la configuración o distribución de un evento.",
      "Cambia la categoría de algunos lugares (Asistente, VIP, Staff o bloqueado) y guarda.",
    ],
    rutaSugerida: "/organizador",
  },
  {
    id: "m7_consultar_registrados",
    codigo: "M7",
    paquete: "organizador",
    titulo: "Consultar registrados, ocupación y exportar Excel",
    casoUso: "CU-EV06 · Participación",
    rolSugerido: "Organizador",
    descripcion: "Localiza la pantalla donde se ve cuánta gente se registró a tu evento y prueba la exportación.",
    pasos: [
      "Entra al panel de taquilla / participación de uno de tus eventos.",
      "Revisa el total de registrados por actividad y descarga el reporte en Excel.",
    ],
    rutaSugerida: "/organizador",
  },
  {
    id: "m8_boletos_especiales",
    codigo: "M8",
    paquete: "organizador",
    titulo: "Emitir boletos especiales o gestionar Staff",
    casoUso: "CU-EV05 · Especiales",
    rolSugerido: "Organizador",
    descripcion: "Abre el módulo de boletos especiales (cortesías/ponentes) o invitación de Staff para un evento.",
    pasos: [
      "Desde la gestión de tu evento, entra a 'Boletos especiales' o 'Personal de acceso'.",
      "Revisa el formulario de emisión con correo de entrega automática.",
    ],
    rutaSugerida: "/organizador",
  },
  {
    id: "m9_checkin_staff",
    codigo: "M9",
    paquete: "organizador",
    titulo: "Validar acceso en el escáner de Staff",
    casoUso: "CU-AC01 · Check-in",
    rolSugerido: "Staff / Organizador",
    descripcion: "Abre el escáner de accesos y evalúa la claridad del registro manual, cámara y contador en vivo.",
    pasos: [
      "Entra al escáner de accesos como Staff u Organizador.",
      "Revisa el contador de asistencia en vivo y prueba la captura manual de folio.",
    ],
    rutaSugerida: "/staff",
  },

  // RUTA C: SUBDIRECCIÓN Y ADMINISTRACIÓN
  {
    id: "m10_aprobar_expediente",
    codigo: "M10",
    paquete: "subdireccion",
    titulo: "Revisar y dictaminar un expediente de identidad",
    casoUso: "CU-ID05 · Revisión",
    rolSugerido: "Subdirección",
    descripcion: "Ingresa como Subdirección, abre un expediente pendiente y aprueba o devuelve con motivo.",
    pasos: [
      "Entra al Panel de Subdirección y abre la pestaña de expedientes.",
      "Consulta el documento adjunto y prueba aprobar o devolver con observaciones.",
    ],
    rutaSugerida: "/subdireccion",
  },
  {
    id: "m11_rechazar_o_devolver_solicitud",
    codigo: "M11",
    paquete: "subdireccion",
    titulo: "Devolver o rechazar una solicitud de evento",
    casoUso: "CU-EV02 · Dictamen",
    rolSugerido: "Subdirección",
    descripcion: "Revisa una solicitud de evento pendiente e intenta devolverla con correcciones o rechazarla.",
    pasos: [
      "Abre una solicitud de evento en el Panel de Subdirección.",
      "Verifica qué tan claro es ingresar el motivo para devolverla o rechazarla.",
    ],
    rutaSugerida: "/subdireccion",
  },
  {
    id: "m12_recintos_bloqueos",
    codigo: "M12",
    paquete: "subdireccion",
    titulo: "Consultar recintos, bloqueos y ocupación en vivo",
    casoUso: "CU-RE01 · Recintos",
    rolSugerido: "Subdirección / Admin",
    descripcion: "Revisa el catálogo de recintos, agenda o bloqueos de mantenimiento.",
    pasos: [
      "Navega a la administración de recintos o disponibilidad.",
      "Revisa horarios ocupados y cómo se registra un bloqueo de recinto.",
    ],
    rutaSugerida: "/admin/recintos",
  },
  {
    id: "m13_bitacora_admin",
    codigo: "M13",
    paquete: "subdireccion",
    titulo: "Consultar bitácora institucional o alta de usuarios",
    casoUso: "CU-AD01 · Administración",
    rolSugerido: "Administrador",
    descripcion: "Entra al panel de Administración, revisa la bitácora unificada o el modal de registro de usuario.",
    pasos: [
      "Abre el Panel de Administración o /admin/bitacora.",
      "Filtra eventos de auditoría o abre 'Registrar usuario' para evaluar sus validaciones.",
    ],
    rutaSugerida: "/admin",
  },
];

export function obtenerMisionesPorPaquete(paquete: PaqueteMisionesId): MisionPrueba[] {
  if (paquete === "completo") return MISIONES_PRUEBA;
  return MISIONES_PRUEBA.filter((m) => m.paquete === paquete);
}

export function obtenerPaqueteDeUrl(): PaqueteMisionesId {
  if (typeof window === "undefined") return "asistente";
  const val = new URLSearchParams(window.location.search).get("ruta");
  if (val === "asistente" || val === "organizador" || val === "subdireccion" || val === "completo") {
    return val;
  }
  return "asistente";
}

export const PREGUNTAS_LIKERT: PreguntaLikert[] = [
  // 10 reactivos estándar SUS (System Usability Scale)
  { id: "sus_1", bloque: "usabilidad_sus", texto: "Creo que me gustaría usar Ticket Trade con frecuencia para eventos en ESCOM." },
  { id: "sus_2", bloque: "usabilidad_sus", invertida: true, texto: "Encontré el sistema innecesariamente complejo." },
  { id: "sus_3", bloque: "usabilidad_sus", texto: "Pensé que el sistema era fácil de usar." },
  { id: "sus_4", bloque: "usabilidad_sus", invertida: true, texto: "Creo que necesitaría apoyo de alguien técnico para poder usar este sistema." },
  { id: "sus_5", bloque: "usabilidad_sus", texto: "Encontré que las distintas funciones del sistema estaban bien integradas." },
  { id: "sus_6", bloque: "usabilidad_sus", invertida: true, texto: "Pensé que había demasiada inconsistencia en el sistema." },
  { id: "sus_7", bloque: "usabilidad_sus", texto: "Imagino que la mayoría de las personas aprendería a usar este sistema muy rápidamente." },
  { id: "sus_8", bloque: "usabilidad_sus", invertida: true, texto: "Encontré el sistema muy confuso o incómodo de usar." },
  { id: "sus_9", bloque: "usabilidad_sus", texto: "Me sentí seguro(a) usando el sistema durante las tareas." },
  { id: "sus_10", bloque: "usabilidad_sus", invertida: true, texto: "Necesité aprender muchas cosas antes de poder avanzar en el sistema." },
  // 4 reactivos de Funcionalidad y Claridad
  { id: "func_1", bloque: "funcionalidad", texto: "Los botones, menús y formularios me permitieron completar las tareas sin perderme." },
  { id: "func_2", bloque: "funcionalidad", texto: "Los avisos, errores y requisitos en pantalla fueron claros y me ayudaron a corregir." },
  { id: "func_3", bloque: "funcionalidad", texto: "El sistema respondió con rapidez y sin fallos inesperados." },
  { id: "func_4", bloque: "funcionalidad", texto: "Las funciones cubren bien las necesidades reales para gestionar y asistir a eventos." },
];

export function calcularPuntajeSus(respuestas: Record<string, number>): number | undefined {
  const sus = PREGUNTAS_LIKERT.filter((p) => p.bloque === "usabilidad_sus");
  const contestadas = sus.filter((p) => typeof respuestas[p.id] === "number");
  if (contestadas.length < sus.length) return undefined;
  const suma = sus.reduce((acc, p) => {
    const val = respuestas[p.id];
    return acc + (p.invertida ? 5 - val : val - 1);
  }, 0);
  return Math.round(suma * 2.5 * 10) / 10;
}

export function calcularPromedioFuncionalidad(respuestas: Record<string, number>): number | undefined {
  const funcs = PREGUNTAS_LIKERT.filter((p) => p.bloque === "funcionalidad");
  const vals = funcs.map((p) => respuestas[p.id]).filter((v): v is number => typeof v === "number");
  if (!vals.length) return undefined;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100;
}

export function gradoSus(puntaje?: number): { letra: string; etiqueta: string; color: string } {
  if (typeof puntaje !== "number") {
    return { letra: "—", etiqueta: "Sin encuesta", color: "text-neutral-500 bg-neutral-100" };
  }
  if (puntaje >= 80.3) return { letra: "A", etiqueta: "Excelente", color: "text-emerald-800 bg-emerald-100" };
  if (puntaje >= 68) return { letra: "B", etiqueta: "Buena (sobre el estándar)", color: "text-sky-800 bg-sky-100" };
  if (puntaje >= 51) return { letra: "C", etiqueta: "Aceptable / Mejorable", color: "text-amber-800 bg-amber-100" };
  return { letra: "D", etiqueta: "Crítica (requiere mejoras)", color: "text-rose-800 bg-rose-100" };
}

const CLAVE_MODO_PRUEBAS = "tt_modo_pruebas_activo";

export function modoPruebasActivo(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get("pruebas") === "0") {
    try {
      sessionStorage.removeItem(CLAVE_MODO_PRUEBAS);
    } catch {}
    return false;
  }
  if (params.get("pruebas") === "1" || params.get("evaluacion") === "1") {
    try {
      sessionStorage.setItem(CLAVE_MODO_PRUEBAS, "1");
    } catch {}
    return true;
  }
  try {
    return sessionStorage.getItem(CLAVE_MODO_PRUEBAS) === "1";
  } catch {
    return false;
  }
}

export function desactivarModoPruebas() {
  try {
    sessionStorage.removeItem(CLAVE_MODO_PRUEBAS);
  } catch {}
}

export function formatearSegundos(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(min).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function obtenerEvaluadorDeUrl(): string {
  if (typeof window === "undefined") return "";
  const val = new URLSearchParams(window.location.search).get("evaluador");
  return val ? val.trim().slice(0, 80) : "";
}
