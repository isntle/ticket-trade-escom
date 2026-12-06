import {
  calcularPromedioFuncionalidad,
  calcularPuntajeSus,
  ETIQUETAS_CATEGORIA,
  META_EVALUADOS_POR_INTEGRANTE,
  MISIONES_PRUEBA,
  PAQUETES_MISIONES,
  type SesionPruebaUsabilidad,
} from "./pruebasUsabilidad.js";

export const META_EQUIPO = 10 * META_EVALUADOS_POR_INTEGRANTE;

const TEMAS_OBSERVADOS: { nombre: string; coincide: RegExp }[] = [
  { nombre: "Acceso a la bitácora", coincide: /\b(?:acceso directo|boton directo)\b.{0,90}\bbitacora\b|\bbitacora\b.{0,90}\b(?:acceso directo|boton directo)\b/ },
  { nombre: "Vista previa de documentos", coincide: /\b(?:vista previa|previsualizar|visor)\b.{0,90}\b(?:pdf|expediente|documento)\b|\b(?:pdf|expediente|documento)\b.{0,90}\b(?:vista previa|visor)\b/ },
  { nombre: "Motivos al devolver o pedir correcciones", coincide: /\bmotivos?\b.{0,90}\b(?:correccion|rechazo|devolucion)\b/ },
  { nombre: "Agenda y mantenimiento de recintos", coincide: /\b(?:agenda|bloqueos?|mantenimiento)\b.{0,90}\brecintos?\b|\brecintos?\b.{0,90}\b(?:agenda|bloqueos?|mantenimiento)\b/ },
];

function nombreClave(valor: unknown) {
  return typeof valor === "string"
    ? valor.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().replace(/\s+/g, " ")
    : "";
}

function mediana(valores: number[]) {
  if (!valores.length) return null;
  const orden = [...valores].sort((a, b) => a - b);
  const centro = Math.floor(orden.length / 2);
  return orden.length % 2 ? orden[centro] : Math.round((orden[centro - 1] + orden[centro]) / 2);
}

function promedio(valores: number[]) {
  return valores.length ? Math.round(10 * valores.reduce((a, b) => a + b) / valores.length) / 10 : null;
}

export function resumirEvaluacion(sesiones: SesionPruebaUsabilidad[]) {
  const completas = sesiones.filter(s => s.estado === "completada");
  const ultimas = new Map<string, SesionPruebaUsabilidad>();
  for (const s of [...completas].sort((a, b) => String(b.finalizadaEn || b.iniciadaEn).localeCompare(String(a.finalizadaEn || a.iniciadaEn)))) {
    const evaluador = nombreClave(s.evaluador);
    const participante = nombreClave(s.participante);
    const par = evaluador && participante ? JSON.stringify([evaluador, participante]) : s.id;
    if (!ultimas.has(par)) ultimas.set(par, s);
  }
  const validas = [...ultimas.values()];
  const parejas = new Map<string, Set<string>>();
  for (const s of validas) {
    const evaluador = nombreClave(s.evaluador);
    const participante = nombreClave(s.participante);
    if (!evaluador || !participante || evaluador === participante) continue;
    const personas = parejas.get(evaluador) ?? new Set<string>();
    personas.add(participante);
    parejas.set(evaluador, personas);
  }

  const sinAyuda = "completada";
  const conAyuda = "con_ayuda";
  const omitida = "omitida";
  const misiones = MISIONES_PRUEBA.map(m => {
    const intentos = validas.flatMap(s => {
      const r = s.resultadosMisiones?.[m.id];
      if (s.paqueteId && s.paqueteId !== "completo" && s.paqueteId !== m.paquete) return [];
      return r && [sinAyuda, conAyuda, omitida].includes(r.estado) ? [r] : [];
    });
    const duraciones = intentos.filter(r => r.estado !== omitida)
      .map(r => r.segundos).filter(n => Number.isFinite(n) && n > 0);
    return {
      id: m.id, titulo: m.titulo, paquete: m.paquete,
      sinAyuda: intentos.filter(r => r.estado === sinAyuda).length,
      conAyuda: intentos.filter(r => r.estado === conAyuda).length,
      omitidas: intentos.filter(r => r.estado === omitida).length,
      total: intentos.length, medianaSeg: mediana(duraciones), tiempos: duraciones.length,
    };
  });
  const sus: number[] = [];
  const funcionalidad: number[] = [];
  for (const s of validas) {
    const respuestas = Object.fromEntries(Object.entries(s.respuestasLikert ?? {})
      .filter(([, v]) => Number.isInteger(v) && v >= 1 && v <= 5));
    const indice = calcularPuntajeSus(respuestas);
    const valoracion = calcularPromedioFuncionalidad(respuestas);
    if (indice !== undefined) sus.push(indice);
    if (valoracion !== undefined && ["func_1", "func_2", "func_3", "func_4"].every(id => id in respuestas)) funcionalidad.push(valoracion);
  }
  const categorias = new Map<string, { nombre: string; notas: number; sesiones: Set<string> }>();
  const temas = TEMAS_OBSERVADOS.map(tema => ({ ...tema, sesiones: 0 }));
  const observaciones = validas.flatMap(s => {
    const hallazgos = Array.isArray(s.hallazgos) ? s.hallazgos : [];
    const notas = hallazgos.flatMap(h => {
      if (!h || typeof h.nota !== "string" || !h.nota.trim()) return [];
      const mision = MISIONES_PRUEBA.find(m => m.id === h.misionId);
      const categoria = Object.hasOwn(ETIQUETAS_CATEGORIA, h.categoria)
        ? ETIQUETAS_CATEGORIA[h.categoria].etiqueta : "Observación";
      const actual = categorias.get(categoria) ?? { nombre: categoria, notas: 0, sesiones: new Set<string>() };
      actual.notas++;
      actual.sesiones.add(s.id);
      categorias.set(categoria, actual);
      return [{
        categoria, mision: mision?.titulo ?? "General",
        severidad: ["alta", "media", "baja"].includes(h.severidad) ? h.severidad : null,
        nota: h.nota.trim().slice(0, 2000),
      }];
    });
    const comentario = typeof s.comentarioFinal === "string" ? s.comentarioFinal.trim() : "";
    if (comentario) notas.push({ categoria: "Comentario final", mision: PAQUETES_MISIONES[s.paqueteId ?? "completo"]?.nombre ?? "General", severidad: null, nota: comentario.slice(0, 2000) });
    const textos = notas.map(n => nombreClave(n.nota));
    for (const tema of temas) {
      if (textos.some(texto => tema.coincide.test(texto))) tema.sesiones++;
    }
    return notas;
  });
  const tipos = [...categorias.values()].map(c => ({ nombre: c.nombre, notas: c.notas, sesiones: c.sesiones.size }))
    .sort((a, b) => b.sesiones - a.sesiones || b.notas - a.notas || a.nombre.localeCompare(b.nombre));
  const recorridos = (["asistente", "organizador", "subdireccion"] as const).map(id => ({
    id,
    sesiones: validas.filter(s =>
      (!s.paqueteId || s.paqueteId === "completo" || s.paqueteId === id) &&
      MISIONES_PRUEBA.some(m => m.paquete === id && s.resultadosMisiones?.[m.id]),
    ).length,
  }));
  return {
    avance: {
      recibidas: sesiones.length,
      completas: validas.length,
      enCurso: sesiones.filter(s => s.estado === "en_progreso").length,
      repeticiones: completas.length - validas.length,
      acreditadas: [...parejas.values()].reduce((total, personas) => total + Math.min(personas.size, META_EVALUADOS_POR_INTEGRANTE), 0),
      evaluadores: parejas.size,
      meta: META_EQUIPO,
    },
    sus: { valor: promedio(sus), n: sus.length },
    funcionalidad: { valor: promedio(funcionalidad), n: funcionalidad.length },
    misiones,
    recorridos,
    categorias: tipos,
    temas: temas.filter(t => t.sesiones > 0)
      .sort((a, b) => b.sesiones - a.sesiones)
      .map(({ nombre, sesiones }) => ({ nombre, sesiones })),
    cantidadObservaciones: observaciones.length,
    observaciones,
  };
}

export type ResumenEvaluacion = Omit<ReturnType<typeof resumirEvaluacion>, "observaciones">;
export type ObservacionEvaluacion = ReturnType<typeof resumirEvaluacion>["observaciones"][number];
