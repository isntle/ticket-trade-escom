import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FlaskConical,
  Link2,
  Mic,
  RefreshCw,
  Trash2,
  Users,
} from "lucide-react";
import {
  ETIQUETAS_CATEGORIA,
  formatearSegundos,
  gradoSus,
  META_EVALUADOS_POR_INTEGRANTE,
  MISIONES_PRUEBA,
  PAQUETES_MISIONES,
  PREGUNTAS_LIKERT,
  type CategoriaHallazgo,
  type PaqueteMisionesId,
  type SesionPruebaUsabilidad,
} from "../dominio/pruebasUsabilidad";
import {
  eliminarSesionPrueba,
  exportarResultadosPruebasExcel,
  listarSesionesPrueba,
} from "../servicios/pruebasUsabilidad";
import { useAutenticacion } from "../contextos/AutenticacionContexto";

interface Props {
  navegarA: (ruta: string) => void;
}

export function PanelPruebasUsabilidadPagina({ navegarA }: Props) {
  const { usuarioActual } = useAutenticacion();
  const esAdmin = Boolean(usuarioActual?.roles?.includes("admin"));
  const [sesiones, setSesiones] = useState<SesionPruebaUsabilidad[]>([]);
  const [error, setError] = useState("");
  const [origen, setOrigen] = useState<"servidor" | "local">("local");
  const [cargando, setCargando] = useState(true);
  const [filtroEvaluador, setFiltroEvaluador] = useState<string>("todos");
  const [filtroCategoria, setFiltroCategoria] = useState<string>("todas");
  const [nombreEnlace, setNombreEnlace] = useState<string>("Luis Mérida");
  const [rutaEnlace, setRutaEnlace] = useState<PaqueteMisionesId>("asistente");
  const [copiadoTipo, setCopiadoTipo] = useState<"" | "enlace" | "resumen">("");
  const [sesionExpandida, setSesionExpandida] = useState<string | null>(null);

  const copiarEnlaceInvitado = async () => {
    const base = window.location.origin;
    // Incluye demo=1 para aislar las cuentas/eventos de prueba y no contaminar los datos principales
    const url = `${base}/eventos?demo=1&pruebas=1&evaluador=${encodeURIComponent(nombreEnlace.trim() || "Equipo")}&ruta=${rutaEnlace}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiadoTipo("enlace");
      window.setTimeout(() => setCopiadoTipo(""), 2500);
    } catch {}
  };

  const copiarResumenPresentacion = async () => {
    const topRutas = friccionPorRuta
      .slice(0, 3)
      .map((r) => `  - ${r.ruta}: ${r.total} reporte(s)`)
      .join("\n");
    const texto = [
      `RESUMEN EVALUACIÓN TICKET TRADE (${new Date().toLocaleDateString("es-MX")})`,
      `• Evaluaciones registradas: ${kpis.totalSesiones} (${resumenPorEvaluador.length} integrantes)`,
      `• Puntaje SUS promedio: ${kpis.susPromedio ?? "—"} / 100 (${grado.letra} · ${grado.etiqueta})`,
      `• Eficacia de misiones: ${kpis.tasaExito}%`,
      `• Funcionalidad (Likert 1–5): ${kpis.funcPromedio ?? "—"} / 5`,
      `• Hallazgos capturados en tiempo real: ${kpis.totalHallazgos}`,
      topRutas ? `• Pantallas con mayor fricción:\n${topRutas}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      setCopiadoTipo("resumen");
      window.setTimeout(() => setCopiadoTipo(""), 2500);
    } catch {}
  };

  const cargar = async () => {
    setCargando(true);
    setError("");
    if (!esAdmin) {
      setSesiones([]);
      setCargando(false);
      setError("Inicia sesión con una cuenta de Administración para consultar las sesiones guardadas.");
      return;
    }
    try {
      const res = await listarSesionesPrueba();
      setSesiones(res.sesiones);
      setOrigen(res.origen);
    } catch {
      setSesiones([]);
      setError("No se pudieron consultar las sesiones del servidor.");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    void cargar();
  }, [esAdmin]);

  const sesionesFiltradas = useMemo(() => {
    if (filtroEvaluador === "todos") return sesiones;
    return sesiones.filter((s) => s.evaluador === filtroEvaluador);
  }, [sesiones, filtroEvaluador]);

  // Avance por integrante del equipo (meta 3 por integrante)
  const resumenPorEvaluador = useMemo(() => {
    const mapa = new Map<
      string,
      { evaluador: string; total: number; completadas: number; susVals: number[]; hallazgos: number }
    >();
    for (const s of sesiones) {
      const clave = s.evaluador || "Sin asignar";
      const actual = mapa.get(clave) || {
        evaluador: clave,
        total: 0,
        completadas: 0,
        susVals: [],
        hallazgos: 0,
      };
      actual.total += 1;
      if (s.estado === "completada") actual.completadas += 1;
      if (typeof s.puntajeSus === "number") actual.susVals.push(s.puntajeSus);
      actual.hallazgos += (s.hallazgos || []).length;
      mapa.set(clave, actual);
    }
    return [...mapa.values()].sort((a, b) => b.total - a.total);
  }, [sesiones]);

  // KPIs globales sobre sesiones filtradas
  const kpis = useMemo(() => {
    const susVals = sesionesFiltradas
      .map((s) => s.puntajeSus)
      .filter((v): v is number => typeof v === "number");
    const susPromedio = susVals.length
      ? Math.round((susVals.reduce((a, b) => a + b, 0) / susVals.length) * 10) / 10
      : undefined;

    const funcVals = sesionesFiltradas
      .map((s) => s.promedioFuncionalidad)
      .filter((v): v is number => typeof v === "number");
    const funcPromedio = funcVals.length
      ? Math.round((funcVals.reduce((a, b) => a + b, 0) / funcVals.length) * 100) / 100
      : undefined;

    let totalMisiones = 0;
    let misionesLogradas = 0;
    let segundosTotales = 0;
    for (const s of sesionesFiltradas) {
      for (const r of Object.values(s.resultadosMisiones || {})) {
        if (r.estado === "pendiente" || r.estado === "en_curso") continue;
        totalMisiones += 1;
        if (r.estado === "completada" || r.estado === "con_ayuda") misionesLogradas += 1;
        segundosTotales += r.segundos || 0;
      }
    }
    const tasaExito = totalMisiones ? Math.round((misionesLogradas / totalMisiones) * 100) : 0;
    const totalHallazgos = sesionesFiltradas.reduce(
      (acc, s) => acc + (s.hallazgos || []).length,
      0,
    );
    return {
      totalSesiones: sesionesFiltradas.length,
      susPromedio,
      funcPromedio,
      tasaExito,
      totalHallazgos,
      tiempoPromedioSesion: sesionesFiltradas.length
        ? Math.round(segundosTotales / sesionesFiltradas.length)
        : 0,
    };
  }, [sesionesFiltradas]);

  // Estadísticas por misión
  const statsMisiones = useMemo(() => {
    return MISIONES_PRUEBA.map((m) => {
      let completadas = 0;
      let conAyuda = 0;
      let omitidas = 0;
      let segs = 0;
      let count = 0;
      for (const s of sesionesFiltradas) {
        const r = s.resultadosMisiones?.[m.id];
        if (!r) continue;
        if (r.estado === "completada") completadas++;
        else if (r.estado === "con_ayuda") conAyuda++;
        else if (r.estado === "omitida") omitidas++;
        segs += r.segundos || 0;
        count++;
      }
      return {
        mision: m,
        completadas,
        conAyuda,
        omitidas,
        total: count,
        promedioSeg: count ? Math.round(segs / count) : 0,
      };
    });
  }, [sesionesFiltradas]);

  // Mapa de fricción por ruta
  const friccionPorRuta = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const s of sesionesFiltradas) {
      for (const h of s.hallazgos || []) {
        if (h.categoria === "positivo") continue;
        mapa.set(h.ruta, (mapa.get(h.ruta) || 0) + 1);
      }
    }
    return [...mapa.entries()]
      .map(([ruta, total]) => ({ ruta, total }))
      .sort((a, b) => b.total - a.total);
  }, [sesionesFiltradas]);

  // Todos los hallazgos en tiempo real
  const hallazgosFiltrados = useMemo(() => {
    return sesionesFiltradas
      .flatMap((s) =>
        (s.hallazgos || []).map((h) => ({
          ...h,
          evaluador: s.evaluador,
          participante: s.participante,
        })),
      )
      .filter((h) => filtroCategoria === "todas" || h.categoria === filtroCategoria)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [sesionesFiltradas, filtroCategoria]);

  const grado = gradoSus(kpis.susPromedio);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => navegarA("/pruebas/resultados")} className="rounded-lg bg-[#7a132b] px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]">
          Ver resultados para la presentación
        </button>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      </div>
      {/* Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#7a132b]/10 px-3 py-1 text-xs font-bold text-[#7a132b]">
            <FlaskConical className="h-3.5 w-3.5" />
            Panel de Superadmin · Evaluación de Usabilidad y Funcionalidad
          </span>
          <h1 className="mt-2 text-2xl font-extrabold text-neutral-900">
            Métricas de Pruebas en Tiempo Real
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Seguimiento por integrante (meta: {META_EVALUADOS_POR_INTEGRANTE} evaluados c/u), puntaje SUS, eficacia de misiones y hallazgos capturados en vivo.
            <span className="ml-2 rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">
              Origen: {origen === "servidor" ? "PostgreSQL" : "Almacenamiento local"}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void cargar()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${cargando ? "animate-spin" : ""}`} />
            Actualizar
          </button>
          <button
            type="button"
            onClick={() => void copiarResumenPresentacion()}
            disabled={!sesionesFiltradas.length}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer"
          >
            {copiadoTipo === "resumen" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiadoTipo === "resumen" ? "Resumen copiado" : "Copiar resumen"}
          </button>
          <button
            type="button"
            onClick={() => exportarResultadosPruebasExcel(sesionesFiltradas)}
            disabled={!sesionesFiltradas.length}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => navegarA("/eventos?pruebas=1")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#7a132b] px-4 py-2 text-xs font-bold text-white hover:bg-[#5e0e21] cursor-pointer"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Nueva evaluación (?pruebas=1)
          </button>
        </div>
      </div>

      {/* Generador rápido de enlace por integrante (cero fricción para invitados) */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-5 py-4 shadow-xs">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#7a132b]/10 text-[#7a132b]">
            <Link2 className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-bold text-neutral-900">Enlace directo para invitados (prellena el evaluador)</p>
            <p className="text-[11px] text-neutral-500">Compártelo por WhatsApp a tus 3 personas para que inicien sin configurar nada.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={nombreEnlace}
            onChange={(e) => setNombreEnlace(e.target.value)}
            placeholder="Nombre del integrante"
            className="w-40 rounded-xl border border-neutral-200 bg-[#fafaf9] px-3 py-1.5 text-xs focus:border-[#7a132b] focus:bg-white focus:outline-none"
          />
          <select
            value={rutaEnlace}
            onChange={(e) => setRutaEnlace(e.target.value as PaqueteMisionesId)}
            className="rounded-xl border border-neutral-200 bg-[#fafaf9] px-2.5 py-1.5 text-xs focus:border-[#7a132b] focus:bg-white focus:outline-none"
          >
            {(Object.keys(PAQUETES_MISIONES) as PaqueteMisionesId[]).map((id) => (
              <option key={id} value={id}>
                {PAQUETES_MISIONES[id].nombre}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void copiarEnlaceInvitado()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#7a132b] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#630f23] cursor-pointer"
          >
            {copiadoTipo === "enlace" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiadoTipo === "enlace" ? "Enlace copiado" : "Copiar enlace"}
          </button>
        </div>
      </section>

      {/* KPIs principales */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500">Evaluaciones</p>
          <p className="mt-1 text-3xl font-extrabold text-neutral-900">{kpis.totalSesiones}</p>
          <p className="mt-1 text-xs text-neutral-500">
            {resumenPorEvaluador.length} integrante(s) activos
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500">Puntaje SUS promedio</p>
          <p className="mt-1 text-3xl font-extrabold text-[#7a132b]">
            {kpis.susPromedio ?? "—"}
          </p>
          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${grado.color}`}>
            {grado.letra} · {grado.etiqueta}
          </span>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500">Eficacia de misiones</p>
          <p className="mt-1 text-3xl font-extrabold text-emerald-700">{kpis.tasaExito}%</p>
          <p className="mt-1 text-xs text-neutral-500">Logradas / con ayuda</p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500">Funcionalidad (Likert)</p>
          <p className="mt-1 text-3xl font-extrabold text-neutral-900">
            {kpis.funcPromedio ?? "—"}/5
          </p>
          <p className="mt-1 text-xs text-neutral-500">Escala 1 a 5</p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-semibold text-neutral-500">Hallazgos en vivo</p>
          <p className="mt-1 text-3xl font-extrabold text-amber-700">{kpis.totalHallazgos}</p>
          <p className="mt-1 text-xs text-neutral-500">
            Tiempo prom.: {formatearSegundos(kpis.tiempoPromedioSesion)}
          </p>
        </div>
      </div>

      {/* Avance por integrante del equipo */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-neutral-900">
            <Users className="h-5 w-5 text-[#7a132b]" />
            Avance por integrante del equipo (meta: {META_EVALUADOS_POR_INTEGRANTE} personas)
          </h2>
          {filtroEvaluador !== "todos" && (
            <button
              type="button"
              onClick={() => setFiltroEvaluador("todos")}
              className="text-xs font-bold text-[#7a132b] hover:underline cursor-pointer"
            >
              Ver todos los integrantes
            </button>
          )}
        </div>

        {!resumenPorEvaluador.length ? (
          <p className="mt-4 rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500">
            Aún no hay evaluaciones registradas. Haz clic en <strong>"Nueva evaluación (?pruebas=1)"</strong> para iniciar la primera prueba en vivo.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {resumenPorEvaluador.map((ev) => {
              const pct = Math.min(100, Math.round((ev.total / META_EVALUADOS_POR_INTEGRANTE) * 100));
              const susAvg = ev.susVals.length
                ? Math.round((ev.susVals.reduce((a, b) => a + b, 0) / ev.susVals.length) * 10) / 10
                : undefined;
              const activo = filtroEvaluador === ev.evaluador;
              return (
                <button
                  key={ev.evaluador}
                  type="button"
                  onClick={() => setFiltroEvaluador(activo ? "todos" : ev.evaluador)}
                  className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                    activo
                      ? "border-[#7a132b] bg-[#7a132b]/5 ring-2 ring-[#7a132b]/20"
                      : "border-neutral-200 bg-white hover:border-neutral-300"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-neutral-900">{ev.evaluador}</span>
                    <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-bold text-neutral-700">
                      {ev.total} / {META_EVALUADOS_POR_INTEGRANTE}
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-[#7a132b]"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-neutral-500">
                    <span>SUS prom.: <strong>{susAvg ?? "—"}</strong></span>
                    <span>Hallazgos: <strong>{ev.hallazgos}</strong></span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Gráficas: Eficacia por misión + Mapa de fricción por pantalla */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
          <h2 className="flex items-center gap-2 text-base font-bold text-neutral-900">
            <BarChart3 className="h-5 w-5 text-[#7a132b]" />
            Eficacia y tiempo promedio por misión
          </h2>
          <div className="mt-4 space-y-3">
            {statsMisiones.map(({ mision, completadas, conAyuda, omitidas, total, promedioSeg }) => {
              const pComp = total ? (completadas / total) * 100 : 0;
              const pAyuda = total ? (conAyuda / total) * 100 : 0;
              const pOmit = total ? (omitidas / total) * 100 : 0;
              return (
                <div key={mision.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-neutral-800">
                      {mision.codigo} · {mision.titulo}
                    </span>
                    <span className="inline-flex items-center gap-1 text-neutral-500">
                      <Clock className="h-3 w-3" />
                      {formatearSegundos(promedioSeg)} ({total})
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-neutral-100">
                    <div style={{ width: `${pComp}%` }} className="bg-emerald-500" title={`Completadas: ${completadas}`} />
                    <div style={{ width: `${pAyuda}%` }} className="bg-amber-400" title={`Con ayuda: ${conAyuda}`} />
                    <div style={{ width: `${pOmit}%` }} className="bg-neutral-300" title={`Omitidas: ${omitidas}`} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-4 text-[11px] text-neutral-600">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Lograda sin ayuda</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" />Con ayuda</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-neutral-300" />Omitida</span>
          </div>
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
          <h2 className="flex items-center gap-2 text-base font-bold text-neutral-900">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Mapa de fricción por pantalla (dónde se trabaron más)
          </h2>
          {!friccionPorRuta.length ? (
            <p className="mt-4 text-sm text-neutral-500">
              Sin reportes de fricción aún.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {friccionPorRuta.slice(0, 8).map((item) => {
                const max = friccionPorRuta[0].total || 1;
                const pct = Math.round((item.total / max) * 100);
                return (
                  <div key={item.ruta} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <code className="font-mono font-semibold text-neutral-800">{item.ruta}</code>
                      <span className="font-bold text-rose-700">{item.total} reporte(s)</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-100">
                      <div className="h-full rounded-full bg-amber-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bitácora de hallazgos en tiempo real */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-neutral-900">
            Hallazgos capturados en tiempo real ({hallazgosFiltrados.length})
          </h2>
          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value)}
            className="rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700"
          >
            <option value="todas">Todas las categorías</option>
            {(Object.keys(ETIQUETAS_CATEGORIA) as CategoriaHallazgo[]).map((c) => (
              <option key={c} value={c}>
                {ETIQUETAS_CATEGORIA[c].etiqueta}
              </option>
            ))}
          </select>
        </div>

        {!hallazgosFiltrados.length ? (
          <p className="mt-4 text-sm text-neutral-500">No hay hallazgos registrados con este filtro.</p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {hallazgosFiltrados.map((h) => {
              const metaCat = ETIQUETAS_CATEGORIA[h.categoria];
              return (
                <div
                  key={h.id}
                  className="rounded-xl border border-neutral-200 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-0.5 font-bold ${metaCat?.color || ""}`}>
                        {metaCat?.etiqueta || h.categoria}
                      </span>
                      <code className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-neutral-700">
                        {h.ruta}
                      </code>
                      <span className="text-neutral-500">
                        {h.misionTitulo} · {formatearSegundos(h.segundosEnMision)}
                      </span>
                      {h.dictadoPorVoz && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 font-semibold text-purple-700">
                          <Mic className="h-3 w-3" /> Voz
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-neutral-600">
                      {h.participante} (por {h.evaluador})
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-neutral-800">{h.nota}</p>
                  {(h.ultimoElementoClick || h.alertaVisible) && (
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-neutral-500">
                      {h.ultimoElementoClick && (
                        <span className="rounded-md bg-neutral-100 px-2 py-0.5">
                          Último clic: <strong className="text-neutral-700">"{h.ultimoElementoClick}"</strong>
                        </span>
                      )}
                      {h.alertaVisible && (
                        <span className="rounded-md bg-rose-50 px-2 py-0.5 text-rose-700">
                          Alerta en pantalla: "{h.alertaVisible}"
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Promedios Likert 1-5 por pregunta */}
      {sesionesFiltradas.some((s) => Object.keys(s.respuestasLikert || {}).length > 0) && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-bold text-neutral-900">
            Resultados promedio por pregunta (Escala Likert 1–5)
          </h2>
          <div className="mt-4 space-y-2.5">
            {PREGUNTAS_LIKERT.map((p, idx) => {
              const vals = sesionesFiltradas
                .map((s) => s.respuestasLikert?.[p.id])
                .filter((v): v is number => typeof v === "number");
              const avg = vals.length
                ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
                : 0;
              return (
                <div key={p.id} className="grid items-center gap-3 sm:grid-cols-[1fr_160px]">
                  <p className="text-xs text-neutral-800">
                    <span className="mr-1.5 font-bold text-[#7a132b]">{idx + 1}.</span>
                    {p.texto}
                  </p>
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-[#7a132b]"
                        style={{ width: `${(avg / 5) * 100}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-xs font-bold text-neutral-800">
                      {avg ? avg.toFixed(1) : "—"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tabla de sesiones */}
      {sesionesFiltradas.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-bold text-neutral-900">
            Sesiones registradas ({sesionesFiltradas.length})
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500">
                  <th className="py-2 pr-3">Evaluador</th>
                  <th className="py-2 pr-3">Participante</th>
                  <th className="py-2 pr-3">Perfil</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2 pr-3">SUS</th>
                  <th className="py-2 pr-3">Hallazgos</th>
                  <th className="py-2 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {sesionesFiltradas.map((s) => {
                  const abierta = sesionExpandida === s.id;
                  return (
                    <React.Fragment key={s.id}>
                      <tr className="hover:bg-[#fafaf9]">
                        <td className="py-2.5 pr-3 font-semibold text-neutral-900">{s.evaluador}</td>
                        <td className="py-2.5 pr-3 text-neutral-800">
                          <button
                            type="button"
                            onClick={() => setSesionExpandida(abierta ? null : s.id)}
                            className="inline-flex items-center gap-1 font-semibold text-[#7a132b] hover:underline cursor-pointer"
                          >
                            {abierta ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            {s.participante}
                          </button>
                        </td>
                        <td className="py-2.5 pr-3 text-neutral-600">{s.perfilParticipante}</td>
                        <td className="py-2.5 pr-3">
                          {s.estado === "completada" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" /> Completada
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">
                              En progreso
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-[#7a132b]">{s.puntajeSus ?? "—"}</td>
                        <td className="py-2.5 pr-3">{(s.hallazgos || []).length}</td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await eliminarSesionPrueba(s.id);
                              await cargar();
                            }}
                            title="Eliminar sesión"
                            className="rounded-lg p-1.5 text-neutral-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                      {abierta && (
                        <tr>
                          <td colSpan={7} className="bg-[#fafaf9] p-4">
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {MISIONES_PRUEBA.map((m) => {
                                const r = s.resultadosMisiones?.[m.id];
                                return (
                                  <div key={m.id} className="rounded-xl border border-neutral-200 bg-white p-2.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-neutral-900">{m.codigo}</span>
                                      <span className="text-[11px] font-semibold text-neutral-500">
                                        {r ? `${r.estado} · ${formatearSegundos(r.segundos)}` : "pendiente"}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 text-[11px] text-neutral-600">{m.titulo}</p>
                                    {r?.facilidadSeq && (
                                      <p className="mt-1 text-[10px] font-semibold text-[#7a132b]">
                                        Facilidad percibida: {r.facilidadSeq}/5 · Rutas: {r.cambiosRuta}
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            {s.comentarioFinal && (
                              <p className="mt-3 rounded-xl border border-neutral-200 bg-white p-3 text-xs text-neutral-700">
                                <strong>Comentario final:</strong> {s.comentarioFinal}
                              </p>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
