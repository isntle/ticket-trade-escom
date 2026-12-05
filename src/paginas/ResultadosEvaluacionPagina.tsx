import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { PAQUETES_MISIONES } from "../dominio/pruebasUsabilidad";
import type { ObservacionEvaluacion, ResumenEvaluacion } from "../dominio/resultadosEvaluacion";
import { ErrorApi, transporteApi } from "../servicios/http";

// Las evaluaciones se capturan en la misma base central, incluso si el recorrido usa el modo de demostración.
const api = transporteApi("/api", (url, opciones) => {
  const headers = new Headers(opciones?.headers);
  headers.delete("X-TicketTrade-Demo");
  return fetch(url, { ...opciones, headers, cache: "no-store" });
});
const POR_PAGINA = 12;
const numero = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1 });
const boton = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold hover:border-[#7a132b] hover:text-[#7a132b] focus-visible:outline-2 focus-visible:outline-[#7a132b] disabled:opacity-40";
type RespuestaObservaciones = { observaciones: ObservacionEvaluacion[]; total: number };

function tiempo(seg: number) {
  return seg < 60 ? seg + " s" : Math.floor(seg / 60) + " min " + seg % 60 + " s";
}

export function ResultadosEvaluacionPagina({ navegarA }: { navegarA: (ruta: string) => void }) {
  const [resumen, setResumen] = useState<ResumenEvaluacion>();
  const [ultimaConsulta, setUltimaConsulta] = useState<Date>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [observaciones, setObservaciones] = useState<RespuestaObservaciones>();
  const [pagina, setPagina] = useState(1);
  const [verNotas, setVerNotas] = useState(false);
  const [errorNotas, setErrorNotas] = useState("");
  const [rutaElegida, setRuta] = useState<ResumenEvaluacion["recorridos"][number]["id"]>();

  useEffect(() => {
    const controlador = new AbortController();
    let consultando = false;
    const actualizar = async () => {
      if (consultando || document.visibilityState === "hidden") return;
      consultando = true;
      try {
        const datos = await api<ResumenEvaluacion>("/pruebas/resultados", { signal: controlador.signal });
        if (controlador.signal.aborted) return;
        setResumen(datos);
        setUltimaConsulta(new Date());
        setError("");
      } catch (e) {
        if (controlador.signal.aborted) return;
        if (e instanceof ErrorApi && [401, 403].includes(e.estado)) {
          setResumen(undefined);
          setVerNotas(false);
          setError("Inicia sesión con una cuenta de Administración para consultar los resultados.");
        } else {
          setError("No se pudieron actualizar los resultados. Puedes volver a consultar.");
        }
      } finally {
        consultando = false;
      }
    };
    void actualizar();
    const intervalo = window.setInterval(actualizar, 30_000);
    document.addEventListener("visibilitychange", actualizar);
    return () => {
      controlador.abort();
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", actualizar);
    };
  }, [revision]);

  useEffect(() => {
    if (!verNotas) return;
    const controlador = new AbortController();
    setErrorNotas("");
    api<RespuestaObservaciones>(`/pruebas/resultados?vista=observaciones&pagina=${pagina}`, { signal: controlador.signal })
      .then(datos => {
        if (controlador.signal.aborted) return;
        setObservaciones(datos);
        if (!datos.observaciones.length && pagina > 1) setPagina(Math.max(1, Math.ceil(datos.total / POR_PAGINA)));
      })
      .catch(() => {
        if (!controlador.signal.aborted) {
          setObservaciones(undefined);
          setErrorNotas("No se pudieron cargar las observaciones.");
        }
      });
    return () => controlador.abort();
  }, [verNotas, pagina, ultimaConsulta]);

  const misionesConDatos = useMemo(() => resumen?.misiones.filter(m => m.total > 0) ?? [], [resumen]);
  const resultados = misionesConDatos.reduce((n, m) => ({
    total: n.total + m.total,
    solas: n.solas + m.sinAyuda,
    ayuda: n.ayuda + m.conAyuda,
    omitidas: n.omitidas + m.omitidas,
  }), { total: 0, solas: 0, ayuda: 0, omitidas: 0 });
  const requierenAtencion = misionesConDatos.filter(m => m.conAyuda + m.omitidas > 0)
    .sort((a, b) => b.conAyuda + b.omitidas - a.conAyuda - a.omitidas);
  const principal = requierenAtencion[0];
  const ruta = rutaElegida ?? resumen?.recorridos.find(r => r.sesiones > 0)?.id ?? "asistente";
  const siguientes = resumen?.misiones.filter(m => m.paquete === ruta) ?? [];
  const rutasPendientes = resumen?.recorridos.filter(r => r.sesiones === 0) ?? [];
  const temas = resumen?.temas ?? [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button className={boton} onClick={() => navegarA("/pruebas/panel")}><ArrowLeft size={16} /> Panel de evaluación</button>
        <button className={boton} onClick={() => setRevision(n => n + 1)}><RefreshCw size={16} /> Actualizar resultados</button>
      </div>
      <header className="rounded-2xl bg-[#70142b] px-6 py-8 text-white sm:px-9 sm:py-10">
        <p className="text-sm font-medium text-[#f9dfe8]">Evaluación de Ticket Trade</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-5xl">Lo que vimos en las pruebas</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#fff1f5]">Cómo resolvieron las tareas los participantes, en cuáles necesitaron ayuda y qué observaciones dejaron durante el recorrido.</p>
      </header>
      {error && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}
      {!resumen && !error && <p role="status" className="py-7 text-neutral-600">Consultando resultados…</p>}
      {resumen && (
        <>
          <div className="mt-5 grid gap-4 border-b border-neutral-200 pb-6 lg:grid-cols-[1.3fr_1fr_1fr]">
            <div className="rounded-xl border border-[#ecd4dd] bg-[#fff6f8] p-5">
              <h2 className="text-sm font-bold text-[#70142b]">Avance hacia la meta del equipo</h2>
              <p className="my-2 text-3xl font-black tabular-nums">{resumen.avance.acreditadas} <span className="text-lg font-semibold text-neutral-600">de {resumen.avance.meta}</span></p>
              <progress className="block h-2 w-full accent-[#7a132b]" value={Math.min(resumen.avance.acreditadas, resumen.avance.meta)} max={resumen.avance.meta} aria-label="Avance estimado" />
              <p className="mt-3 text-sm text-neutral-700">{resumen.avance.completas} sesiones completas distintas · {resumen.avance.enCurso} en curso{resumen.avance.repeticiones ? ` · ${resumen.avance.repeticiones} repetidas` : ""}</p>
              <p className="mt-2 text-xs text-neutral-600">Estimación por nombres capturados. Cuenta hasta tres participantes por evaluador.</p>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-sm font-bold">Usabilidad percibida</h2>
              <p className="my-2 text-3xl font-black tabular-nums">{resumen.sus.valor === null ? "Pendiente" : numero.format(resumen.sus.valor)}{resumen.sus.valor !== null && <span className="text-lg font-semibold text-neutral-600"> / 100</span>}</p>
              <p className="text-sm text-neutral-600">{resumen.sus.n} cuestionarios completos de la Escala de Usabilidad del Sistema (SUS).</p>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-sm font-bold">Valoración de las funciones</h2>
              <p className="my-2 text-3xl font-black tabular-nums">{resumen.funcionalidad.valor === null ? "Pendiente" : numero.format(resumen.funcionalidad.valor)}{resumen.funcionalidad.valor !== null && <span className="text-lg font-semibold text-neutral-600"> / 5</span>}</p>
              <p className="text-sm text-neutral-600">{resumen.funcionalidad.n} encuestas con las cuatro respuestas de funcionalidad.</p>
            </div>
          </div>
          <div className="my-7 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <section className="rounded-xl border-l-4 border-[#7a132b] bg-white p-5 ring-1 ring-neutral-200">
              <h2 className="text-xl font-bold">Cómo se resolvieron las tareas</h2>
              {resultados.total ? (
                <>
                  <p className="mt-2 text-neutral-700"><strong>{resultados.solas} de {resultados.total}</strong> tareas registradas se completaron sin ayuda. {resultados.ayuda} se completaron con ayuda y {resultados.omitidas} se omitieron.</p>
                  {principal && <p className="mt-3 text-sm leading-relaxed text-neutral-700"><strong>Primera tarea a revisar.</strong> {principal.titulo} tuvo {principal.conAyuda} recorridos con ayuda y {principal.omitidas} omisiones de {principal.total} registros. El detalle de las observaciones permite revisar el motivo.</p>}
                </>
              ) : <p className="mt-2 text-neutral-600">Las tareas con resultado aparecerán cuando se cierren las primeras sesiones.</p>}
            </section>
            <section className="rounded-xl border border-neutral-200 bg-white p-5">
              <h2 className="text-xl font-bold">Cómo leer este corte</h2>
              <p className="mt-2 text-sm leading-relaxed text-neutral-700">Se cuentan las sesiones completas. Si el mismo par repitió, se usa su última sesión completa. Cada tarea muestra su propia muestra y el tiempo central de quienes la terminaron.</p>
              {rutasPendientes.length > 0 && <p className="mt-2 text-sm text-neutral-700"><strong>Por evaluar.</strong> {rutasPendientes.map(r => PAQUETES_MISIONES[r.id].nombre).join(" · ")}.</p>}
              {ultimaConsulta && <p className="mt-3 text-xs text-neutral-600">Última consulta {ultimaConsulta.toLocaleString("es-MX", { timeZone: "America/Mexico_City" })} · Se actualiza cada 30 s con la página visible.</p>}
            </section>
          </div>
          <section className="rounded-xl border border-neutral-200 bg-white p-5">
            <h2 className="text-xl font-bold">Resultados por recorrido</h2>
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Recorridos evaluados">
              {resumen.recorridos.map(({ id, sesiones }) => <button className={boton + (ruta === id ? " border-[#7a132b] bg-[#fff4f7] text-[#7a132b]" : "")} key={id} aria-pressed={ruta === id} onClick={() => setRuta(id)}>
                {PAQUETES_MISIONES[id].nombre} <span className="text-neutral-600">({sesiones})</span>
              </button>)}
            </div>
            <p className="mb-2 mt-3 text-sm text-neutral-600">Resultados de las sesiones completas que registraron esa tarea.</p>
            {siguientes.map(m => (
              <article key={m.id} className="border-t border-neutral-200 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{m.titulo}</h3>
                  <p className="text-sm text-neutral-600">{m.total ? `${m.total} registros${m.medianaSeg !== null ? ` · Mediana ${tiempo(m.medianaSeg)} (n=${m.tiempos})` : ""}` : "Sin resultados registrados"}</p>
                </div>
                {m.total > 0 && <>
                  <div aria-hidden="true" className="mt-3 flex h-3 overflow-hidden rounded-full bg-neutral-100">
                    {[[m.sinAyuda, "bg-[#70142b]"], [m.conAyuda, "bg-[#c18946]"], [m.omitidas, "bg-neutral-400"]].map(([cantidad, color]) =>
                      <span key={String(color)} className={String(color)} style={{ width: `${Number(cantidad) * 100 / m.total}%` }} />)}
                  </div>
                  <p className="mt-2 text-sm text-neutral-700">{m.sinAyuda} sin ayuda · {m.conAyuda} con ayuda · {m.omitidas} omitidas</p>
                </>}
              </article>
            ))}
          </section>
          <section className="mt-7 rounded-xl border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap justify-between gap-3">
              <div><h2 className="text-xl font-bold">Observaciones de participantes</h2><p className="mt-1 text-sm text-neutral-600">{resumen.cantidadObservaciones} notas y comentarios de sesiones completas.</p></div>
              <button className={boton} aria-expanded={verNotas} onClick={() => { setPagina(1); setObservaciones(undefined); setVerNotas(!verNotas); }}>{verNotas ? "Ocultar comentarios" : "Ver comentarios originales"}</button>
            </div>
            {temas.length > 0 && <div className="mt-4 rounded-lg bg-[#fff6f8] p-4">
              <h3 className="font-bold text-[#70142b]">Temas que aparecieron en las notas</h3>
              <p className="mt-1 text-sm text-neutral-700">Cada tema cuenta una vez por sesión, aunque se mencione varias veces. Se agrupa por palabras de los comentarios.</p>
              <ul className="mt-2 divide-y divide-[#ecd4dd]">
                {temas.map(t => <li key={t.nombre} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><strong>{t.nombre}</strong><span>{t.sesiones === 1 ? "1 sesión" : `${t.sesiones} sesiones`}</span></li>)}
              </ul>
            </div>}
            {resumen.categorias.length > 0 && <ul className="mt-4 divide-y divide-neutral-100">
              {resumen.categorias.map(item => <li key={item.nombre} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><strong>{item.nombre}</strong><span>{item.notas} notas en {item.sesiones} sesiones</span></li>)}
            </ul>}
            {verNotas && <div className="mt-5 border-t border-neutral-200 pt-4">
              <p className="text-sm text-neutral-600">Los textos libres pueden contener nombres u otros datos. Revísalos antes de proyectarlos.</p>
              {errorNotas && <p role="alert" className="mt-2 text-sm text-red-800">{errorNotas}</p>}
              {!observaciones && !errorNotas && <p role="status" className="mt-2">Cargando comentarios…</p>}
              {observaciones?.total === 0 && <p className="mt-2 text-sm">Aún no hay comentarios registrados.</p>}
              {observaciones?.observaciones.map((o, i) => <blockquote key={i} className="mt-4 border-l-2 border-[#d6a9b7] bg-[#fff9fa] px-4 py-3">
                <p className="text-xs font-semibold text-[#70142b]">{o.categoria} · {o.mision}{o.severidad ? ` · Severidad ${o.severidad}` : ""}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-neutral-800">{o.nota}</p>
              </blockquote>)}
              {observaciones && observaciones.total > POR_PAGINA && <div className="mt-4 flex items-center gap-2">
                <button className={boton} aria-label="Página anterior" disabled={pagina === 1} onClick={() => { setObservaciones(undefined); setPagina(p => p - 1); }}><ChevronLeft size={16} /></button>
                <span className="text-sm">Página {pagina} de {Math.ceil(observaciones.total / POR_PAGINA)}</span>
                <button className={boton} aria-label="Página siguiente" disabled={pagina * POR_PAGINA >= observaciones.total} onClick={() => { setObservaciones(undefined); setPagina(p => p + 1); }}><ChevronRight size={16} /></button>
              </div>}
            </div>}
          </section>
        </>
      )}
    </div>
  );
}
