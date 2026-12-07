import { apiActiva } from "./modoDatos";
import { cabecerasModo } from "./http";
import {
  ETIQUETAS_CATEGORIA,
  MISIONES_PRUEBA,
  PREGUNTAS_LIKERT,
  type SesionPruebaUsabilidad,
} from "../dominio/pruebasUsabilidad";

const CLAVE_SESIONES_LOCAL = "tt_pruebas_usabilidad_sesiones_v1";
const CLAVE_SESION_ACTIVA = "tt_pruebas_usabilidad_activa_v1";

function leerLocal(): SesionPruebaUsabilidad[] {
  try {
    const raw = localStorage.getItem(CLAVE_SESIONES_LOCAL);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function escribirLocal(sesiones: SesionPruebaUsabilidad[]) {
  try {
    localStorage.setItem(CLAVE_SESIONES_LOCAL, JSON.stringify(sesiones));
  } catch {}
}

export function leerSesionActiva(): SesionPruebaUsabilidad | null {
  try {
    const raw = sessionStorage.getItem(CLAVE_SESION_ACTIVA);
    return raw ? (JSON.parse(raw) as SesionPruebaUsabilidad) : null;
  } catch {
    return null;
  }
}

export function guardarSesionActivaLocal(sesion: SesionPruebaUsabilidad | null) {
  try {
    if (!sesion) sessionStorage.removeItem(CLAVE_SESION_ACTIVA);
    else sessionStorage.setItem(CLAVE_SESION_ACTIVA, JSON.stringify(sesion));
  } catch {}
}

export async function guardarSesionPrueba(sesion: SesionPruebaUsabilidad): Promise<"servidor" | "local"> {
  // Siempre guarda localmente primero para cero pérdida de datos
  const actuales = leerLocal();
  const idx = actuales.findIndex((s) => s.id === sesion.id);
  if (idx >= 0) actuales[idx] = sesion;
  else actuales.unshift(sesion);
  escribirLocal(actuales);
  guardarSesionActivaLocal(sesion);

  // Si el backend está activo, sincroniza en PostgreSQL
  if (apiActiva) {
    try {
      const respuesta = await fetch("/api/pruebas/sesiones", {
        method: "POST",
        headers: { ...cabecerasModo(), "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(sesion),
      });
      if (respuesta.ok) return "servidor";
    } catch {
      // Queda respaldado en localStorage.
    }
  }
  return "local";
}

export async function listarSesionesPrueba(): Promise<{
  sesiones: SesionPruebaUsabilidad[];
  origen: "servidor" | "local";
}> {
  if (!apiActiva) return { sesiones: leerLocal(), origen: "local" };
  const res = await fetch("/api/pruebas/sesiones", { credentials: "same-origin", headers: cabecerasModo(), cache: "no-store" });
  if (!res.ok) throw new Error("No se pudieron consultar las evaluaciones del servidor.");
  const json = await res.json();
  return { sesiones: json.datos, origen: "servidor" };
}

export async function eliminarSesionPrueba(id: string): Promise<void> {
  const restantes = leerLocal().filter((s) => s.id !== id);
  escribirLocal(restantes);
  if (apiActiva) {
    try {
      await fetch(`/api/pruebas/sesiones/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: cabecerasModo(),
        credentials: "same-origin",
      });
    } catch {}
  }
}

export async function descartarSesionPrueba(id: string): Promise<boolean> {
  escribirLocal(leerLocal().filter(s => s.id !== id));
  if (!apiActiva) return true;
  try {
    const respuesta = await fetch("/api/pruebas/sesiones", {
      method: "POST",
      headers: { ...cabecerasModo(), "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id, descartar: true }),
    });
    return respuesta.ok;
  } catch {
    return false;
  }
}

function sanitizarCelda(v: unknown): string | number {
  if (typeof v === "number") return v;
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function escaparXml(v: string | number): string {
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function construirHojaXml(nombre: string, filas: Record<string, string | number>[]): string {
  const columnas = filas.length ? Object.keys(filas[0]) : ["Info"];
  const encabezado = `<Row>${columnas
    .map((c) => `<Cell><Data ss:Type="String">${escaparXml(c)}</Data></Cell>`)
    .join("")}</Row>`;
  const cuerpo = filas
    .map(
      (f) =>
        `<Row>${columnas
          .map((c) => {
            const val = f[c] ?? "";
            const tipo = typeof val === "number" && Number.isFinite(val) ? "Number" : "String";
            return `<Cell><Data ss:Type="${tipo}">${escaparXml(val)}</Data></Cell>`;
          })
          .join("")}</Row>`,
    )
    .join("");
  return `<Worksheet ss:Name="${escaparXml(nombre)}"><Table>${encabezado}${cuerpo}</Table></Worksheet>`;
}

export function exportarResultadosPruebasExcel(sesiones: SesionPruebaUsabilidad[]) {
  const filasResumen = sesiones.map((s) => {
    const resM = Object.values(s.resultadosMisiones || {});
    const completadas = resM.filter((m) => m.estado === "completada").length;
    const conAyuda = resM.filter((m) => m.estado === "con_ayuda").length;
    const tiempoTotal = resM.reduce((acc, m) => acc + (m.segundos || 0), 0);
    return {
      ID_Sesion: sanitizarCelda(s.id),
      Evaluador: sanitizarCelda(s.evaluador),
      Participante: sanitizarCelda(s.participante),
      Perfil: sanitizarCelda(s.perfilParticipante),
      Estado: sanitizarCelda(s.estado),
      Fecha_Inicio: sanitizarCelda(s.iniciadaEn),
      Misiones_Completadas: completadas,
      Misiones_Con_Ayuda: conAyuda,
      Total_Misiones: MISIONES_PRUEBA.length,
      Tiempo_Total_Seg: tiempoTotal,
      Hallazgos_Reportados: (s.hallazgos || []).length,
      Puntaje_SUS_0_100: s.puntajeSus ?? "",
      Promedio_Funcionalidad_1_5: s.promedioFuncionalidad ?? "",
      Comentario_Final: sanitizarCelda(s.comentarioFinal || ""),
    };
  });

  const filasHallazgos = sesiones.flatMap((s) =>
    (s.hallazgos || []).map((h) => ({
      Evaluador: sanitizarCelda(s.evaluador),
      Participante: sanitizarCelda(s.participante),
      Fecha_Hora: sanitizarCelda(h.timestamp),
      Ruta_Pantalla: sanitizarCelda(h.ruta),
      Mision: sanitizarCelda(h.misionTitulo),
      Rol_Activo: sanitizarCelda(h.rolActivo),
      Segundo_En_Mision: h.segundosEnMision,
      Categoria: sanitizarCelda(ETIQUETAS_CATEGORIA[h.categoria]?.etiqueta || h.categoria),
      Severidad: sanitizarCelda(h.severidad),
      Dictado_Voz: h.dictadoPorVoz ? "Sí" : "No",
      Observacion: sanitizarCelda(h.nota),
    })),
  );

  const filasLikert = sesiones.map((s) => {
    const fila: Record<string, string | number> = {
      Evaluador: sanitizarCelda(s.evaluador),
      Participante: sanitizarCelda(s.participante),
      Puntaje_SUS: s.puntajeSus ?? "",
    };
    for (const p of PREGUNTAS_LIKERT) {
      fila[p.id] = s.respuestasLikert?.[p.id] ?? "";
    }
    return fila;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${construirHojaXml("Resumen_Sesiones", filasResumen.length ? filasResumen : [{ Info: "Sin sesiones" }])}
${construirHojaXml("Hallazgos_Tiempo_Real", filasHallazgos.length ? filasHallazgos : [{ Info: "Sin hallazgos registrados" }])}
${construirHojaXml("Respuestas_Likert", filasLikert.length ? filasLikert : [{ Info: "Sin respuestas" }])}
</Workbook>`;

  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `TicketTrade_Evaluacion_Usabilidad_${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
