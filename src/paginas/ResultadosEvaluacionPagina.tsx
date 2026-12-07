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
const boton =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-semibold hover:border-[#7a132b] hover:text-[#7a132b] focus-visible:outline-2 focus-visible:outline-[#7a132b] disabled:opacity-40 cursor-pointer";
type RespuestaObservaciones = { observaciones: ObservacionEvaluacion[]; total: number };

function tiempo(seg: number) {
  return seg < 60 ? seg + " s" : Math.floor(seg / 60) + " min " + (seg % 60) + " s";
}

function GaugeSemicircular({
  valor,
  max,
  etiquetaValor,
  subtitulo,
  color = "#7a132b",
}: {
  valor: number | null;
  max: number;
  etiquetaValor: string;
  subtitulo: string;
  color?: string;
}) {
  const pct = valor === null ? 0 : Math.max(0, Math.min(1, valor / max));
  const radio = 54;
  const arco = Math.PI * radio;
  const offset = arco * (1 - pct);
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-24 w-40">
        <svg viewBox="0 0 140 80" className="h-full w-full overflow-visible" aria-hidden="true">
          <path
            d="M 16 70 A 54 54 0 0 1 124 70"
            fill="none"
            stroke="#e5e7eb"
            strokeWidth="12"
            strokeLinecap="round"
          />
          {valor !== null && (
            <path
              d="M 16 70 A 54 54 0 0 1 124 70"
              fill="none"
              stroke={color}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={arco}
              strokeDashoffset={offset}
            />
          )}
        </svg>
        <div className="absolute inset-x-0 bottom-0 text-center">
          <span className="text-2xl font-black tabular-nums text-neutral-900">{etiquetaValor}</span>
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-neutral-600">{subtitulo}</p>
    </div>
  );
}

function AnilloAvance({ actual, meta }: { actual: number; meta: number }) {
  const pct = meta > 0 ? Math.min(1, actual / meta) : 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-20 w-20 shrink-0">
      <svg viewBox="0 0 88 88" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="44" cy="44" r={r} fill="none" stroke="#f3d8e0" strokeWidth="9" />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="#7a132b"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-black tabular-nums text-[#70142b]">
        {Math.round(pct * 100)}%
      </span>
    </div>
  );
}

function DonaResolucionTareas({
  solas,
  ayuda,
  omitidas,
  total,
}: {
  solas: number;
  ayuda: number;
  omitidas: number;
  total: number;
}) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const segmentos = [
    { nombre: "Sin ayuda", valor: solas, color: "#70142b" },
    { nombre: "Con ayuda", valor: ayuda, color: "#c18946" },
    { nombre: "Omitidas", valor: omitidas, color: "#a3a3a3" },
  ];
  let acumulado = 0;
  const pctExito = total > 0 ? Math.round((solas / total) * 100) : 0;

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="70" cy="70" r={r} fill="none" stroke="#f3f4f6" strokeWidth="18" />
          {total > 0 &&
            segmentos.map((s) => {
              const frac = s.valor / total;
              const dash = frac * c;
              const offset = -acumulado * c;
              acumulado += frac;
              if (s.valor === 0) return null;
              return (
                <circle
                  key={s.nombre}
                  cx="70"
                  cy="70"
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="18"
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={offset}
                />
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl font-black tabular-nums text-neutral-900">{pctExito}%</span>
          <span className="text-[11px] font-semibold text-neutral-500">sin ayuda</span>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 w-full">
        {segmentos.map((s) => {
          const pct = total > 0 ? Math.round((s.valor / total) * 100) : 0;
          return (
            <div key={s.nombre} className="flex items-center justify-between gap-3 text-sm">
              <span className="inline-flex items-center gap-2 font-medium text-neutral-700">
                <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                {s.nombre}
              </span>
              <span className="font-bold tabular-nums text-neutral-900">
                {s.valor} <span className="font-normal text-neutral-500">({pct}%)</span>
              </span>
            </div>
          );
        })}
        <div className="border-t border-neutral-100 pt-2 flex items-center justify-between text-xs text-neutral-500">
          <span>Total de tareas evaluadas</span>
          <strong className="text-neutral-800">{total}</strong>
        </div>
      </div>
    </div>
  );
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
        const datos = await api<ResumenEvaluacion>("/pruebas/resultados", {
          signal: controlador.signal,
        });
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
    api<RespuestaObservaciones>(
      `/pruebas/resultados?vista=observaciones&pagina=${pagina}`,
      { signal: controlador.signal },
    )
      .then((datos) => {
        if (controlador.signal.aborted) return;
        setObservaciones(datos);
        if (!datos.observaciones.length && pagina > 1) {
          setPagina(Math.max(1, Math.ceil(datos.total / POR_PAGINA)));
        }
      })
      .catch(() => {
        if (!controlador.signal.aborted) {
          setObservaciones(undefined);
          setErrorNotas("No se pudieron cargar las observaciones.");
        }
      });
    return () => controlador.abort();
  }, [verNotas, pagina, ultimaConsulta]);

  const misionesConDatos = useMemo(
    () => resumen?.misiones.filter((m) => m.total > 0) ?? [],
    [resumen],
  );
  const resultados = misionesConDatos.reduce(
    (n, m) => ({
      total: n.total + m.total,
      solas: n.solas + m.sinAyuda,
      ayuda: n.ayuda + m.conAyuda,
      omitidas: n.omitidas + m.omitidas,
    }),
    { total: 0, solas: 0, ayuda: 0, omitidas: 0 },
  );
  const ruta =
    rutaElegida ?? resumen?.recorridos.find((r) => r.sesiones > 0)?.id ?? "asistente";
  const siguientes = resumen?.misiones.filter((m) => m.paquete === ruta) ?? [];
  const temas = resumen?.temas ?? [];
  const maxSesionesRuta = Math.max(1, ...(resumen?.recorridos.map((r) => r.sesiones) ?? [1]));
  const maxNotasCategoria = Math.max(1, ...(resumen?.categorias.map((c) => c.notas) ?? [1]));

  return (
    <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button className={boton} onClick={() => navegarA("/pruebas/panel")}>
          <ArrowLeft size={16} /> Panel de evaluación
        </button>
        <button className={boton} onClick={() => setRevision((n) => n + 1)}>
          <RefreshCw size={16} /> Actualizar resultados
        </button>
      </div>

      <header className="rounded-2xl bg-[#70142b] px-6 py-8 text-white sm:px-9 sm:py-10">
        <p className="text-sm font-medium text-[#f9dfe8]">Evaluación de Ticket Trade</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-5xl">
          Lo que vimos en las pruebas
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#fff1f5]">
          Cómo resolvieron las tareas los participantes, en cuáles necesitaron ayuda y qué
          observaciones dejaron durante el recorrido.
        </p>
      </header>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          {error}
        </p>
      )}
      {!resumen && !error && (
        <p role="status" className="py-7 text-neutral-600">
          Consultando resultados…
        </p>
      )}

      {resumen && (
        <>
          {/* Fila 1: 3 KPIs visuales con medidores gráficos */}
          <div className="mt-6 grid gap-4 lg:grid-cols-[1.3fr_1fr_1fr]">
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#ecd4dd] bg-[#fff6f8] p-5">
              <div>
                <h2 className="text-sm font-bold text-[#70142b]">Avance hacia la meta del equipo</h2>
                <p className="mt-2 text-3xl font-black tabular-nums text-neutral-900">
                  {resumen.avance.acreditadas}{" "}
                  <span className="text-lg font-semibold text-neutral-600">
                    de {resumen.avance.meta}
                  </span>
                </p>
                <p className="mt-2 text-xs text-neutral-700">
                  {resumen.avance.completas} completas · {resumen.avance.enCurso} en curso
                  {resumen.avance.repeticiones ? ` · ${resumen.avance.repeticiones} repetidas` : ""}
                </p>
              </div>
              <AnilloAvance actual={resumen.avance.acreditadas} meta={resumen.avance.meta} />
            </div>

            <div className="rounded-2xl border border-neutral-200 bg-white p-5">
              <h2 className="mb-2 text-center text-sm font-bold text-neutral-900">
                Usabilidad percibida (SUS)
              </h2>
              <GaugeSemicircular
                valor={resumen.sus.valor}
                max={100}
                etiquetaValor={
                  resumen.sus.valor === null ? "Pendiente" : `${numero.format(resumen.sus.valor)}/100`
                }
                subtitulo={`${resumen.sus.n} cuestionarios completos`}
                color={
                  resumen.sus.valor !== null && resumen.sus.valor >= 68 ? "#059669" : "#7a132b"
                }
              />
            </div>

            <div className="rounded-2xl border border-neutral-200 bg-white p-5">
              <h2 className="mb-2 text-center text-sm font-bold text-neutral-900">
                Valoración de las funciones
              </h2>
              <GaugeSemicircular
                valor={resumen.funcionalidad.valor}
                max={5}
                etiquetaValor={
                  resumen.funcionalidad.valor === null
                    ? "Pendiente"
                    : `${numero.format(resumen.funcionalidad.valor)}/5`
                }
                subtitulo={`${resumen.funcionalidad.n} encuestas de funcionalidad`}
                color="#7a132b"
              />
            </div>
          </div>

          {/* Fila 2: Gráficas visuales (Dona de resolución + Barras por recorrido) */}
          <div className="my-6 grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-neutral-200 bg-white p-6">
              <h2 className="mb-4 text-base font-bold text-neutral-900">
                Distribución de tareas resueltas
              </h2>
              <DonaResolucionTareas
                solas={resultados.solas}
                ayuda={resultados.ayuda}
                omitidas={resultados.omitidas}
                total={resultados.total}
              />
            </section>

            <section className="rounded-2xl border border-neutral-200 bg-white p-6">
              <h2 className="mb-4 text-base font-bold text-neutral-900">
                Sesiones completadas por recorrido
              </h2>
              <div className="flex h-40 items-end justify-around gap-4 pt-4">
                {resumen.recorridos.map(({ id, sesiones }) => {
                  const alturaPct = Math.max(8, Math.round((sesiones / maxSesionesRuta) * 100));
                  const activa = ruta === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRuta(id)}
                      className="group flex flex-1 flex-col items-center gap-2 cursor-pointer"
                    >
                      <span className="text-sm font-black tabular-nums text-neutral-900">
                        {sesiones}
                      </span>
                      <div className="flex h-24 w-full max-w-[72px] items-end rounded-xl bg-neutral-100 p-1">
                        <div
                          className={`w-full rounded-lg transition-all ${
                            activa ? "bg-[#70142b]" : "bg-[#c78a9a] group-hover:bg-[#70142b]/80"
                          }`}
                          style={{ height: `${alturaPct}%` }}
                        />
                      </div>
                      <span className="text-center text-xs font-semibold text-neutral-700 leading-tight">
                        {PAQUETES_MISIONES[id].nombre.replace(/^Ruta [A-C] · /, "")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Fila 3: Resultados detallados por recorrido */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="text-xl font-bold text-neutral-900">Resultados por recorrido</h2>
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Recorridos evaluados">
              {resumen.recorridos.map(({ id, sesiones }) => (
                <button
                  className={
                    boton +
                    (ruta === id ? " border-[#7a132b] bg-[#fff4f7] text-[#7a132b]" : "")
                  }
                  key={id}
                  aria-pressed={ruta === id}
                  onClick={() => setRuta(id)}
                >
                  {PAQUETES_MISIONES[id].nombre}{" "}
                  <span className="text-neutral-600">({sesiones})</span>
                </button>
              ))}
            </div>

            <div className="mt-4 divide-y divide-neutral-200">
              {siguientes.map((m) => {
                const pctSola = m.total ? Math.round((m.sinAyuda / m.total) * 100) : 0;
                return (
                  <article key={m.id} className="py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-semibold text-neutral-900">{m.titulo}</h3>
                      <p className="text-xs font-medium text-neutral-600">
                        {m.total
                          ? `${pctSola}% sin ayuda · ${m.total} registros${
                              m.medianaSeg !== null
                                ? ` · Mediana ${tiempo(m.medianaSeg)}`
                                : ""
                            }`
                          : "Sin resultados registrados"}
                      </p>
                    </div>
                    {m.total > 0 && (
                      <>
                        <div
                          aria-hidden="true"
                          className="mt-2.5 flex h-3.5 overflow-hidden rounded-full bg-neutral-100"
                        >
                          {[
                            [m.sinAyuda, "bg-[#70142b]"],
                            [m.conAyuda, "bg-[#c18946]"],
                            [m.omitidas, "bg-neutral-400"],
                          ].map(([cantidad, color]) => (
                            <span
                              key={String(color)}
                              className={String(color)}
                              style={{ width: `${(Number(cantidad) * 100) / m.total}%` }}
                            />
                          ))}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-4 text-xs text-neutral-600">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#70142b]" />
                            {m.sinAyuda} sin ayuda
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#c18946]" />
                            {m.conAyuda} con ayuda
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-neutral-400" />
                            {m.omitidas} omitidas
                          </span>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {/* Fila 4: Observaciones de participantes */}
          <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-6">
            <div className="flex flex-wrap justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-neutral-900">
                  Observaciones de participantes
                </h2>
                <p className="mt-1 text-sm text-neutral-600">
                  {resumen.cantidadObservaciones} notas y comentarios de sesiones completas.
                </p>
              </div>
              <button
                className={boton}
                aria-expanded={verNotas}
                onClick={() => {
                  setPagina(1);
                  setObservaciones(undefined);
                  setVerNotas(!verNotas);
                }}
              >
                {verNotas ? "Ocultar comentarios" : "Ver comentarios originales"}
              </button>
            </div>

            {resumen.categorias.length > 0 && (
              <div className="mt-5 space-y-2.5">
                {resumen.categorias.map((item) => (
                  <div key={item.nombre} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <strong className="text-neutral-800">{item.nombre}</strong>
                      <span className="text-neutral-600">
                        {item.notas} notas ({item.sesiones} sesiones)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-[#7a132b]"
                        style={{ width: `${Math.round((item.notas / maxNotasCategoria) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {temas.length > 0 && (
              <div className="mt-5 rounded-xl bg-[#fff6f8] p-4">
                <h3 className="text-sm font-bold text-[#70142b]">
                  Temas recurrentes en los comentarios
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {temas.map((t) => (
                    <span
                      key={t.nombre}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#ecd4dd] bg-white px-3 py-1 text-xs font-semibold text-neutral-800"
                    >
                      {t.nombre}
                      <span className="rounded-full bg-[#70142b]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#70142b]">
                        {t.sesiones}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {verNotas && (
              <div className="mt-5 border-t border-neutral-200 pt-4">
                <p className="text-xs text-neutral-500">
                  Los textos libres pueden contener nombres u otros datos. Revísalos antes de
                  proyectarlos.
                </p>
                {errorNotas && (
                  <p role="alert" className="mt-2 text-sm text-red-800">
                    {errorNotas}
                  </p>
                )}
                {!observaciones && !errorNotas && (
                  <p role="status" className="mt-2 text-sm">
                    Cargando comentarios…
                  </p>
                )}
                {observaciones?.total === 0 && (
                  <p className="mt-2 text-sm">Aún no hay comentarios registrados.</p>
                )}
                {observaciones?.observaciones.map((o, i) => (
                  <blockquote
                    key={i}
                    className="mt-3 rounded-xl border border-neutral-200 bg-[#fafaf9] px-4 py-3"
                  >
                    <p className="text-xs font-semibold text-[#70142b]">
                      {o.categoria} · {o.mision}
                      {o.severidad ? ` · Severidad ${o.severidad}` : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-neutral-800">
                      {o.nota}
                    </p>
                  </blockquote>
                ))}
                {observaciones && observaciones.total > POR_PAGINA && (
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      className={boton}
                      aria-label="Página anterior"
                      disabled={pagina === 1}
                      onClick={() => {
                        setObservaciones(undefined);
                        setPagina((p) => p - 1);
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="text-sm">
                      Página {pagina} de {Math.ceil(observaciones.total / POR_PAGINA)}
                    </span>
                    <button
                      className={boton}
                      aria-label="Página siguiente"
                      disabled={pagina * POR_PAGINA >= observaciones.total}
                      onClick={() => {
                        setObservaciones(undefined);
                        setPagina((p) => p + 1);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
