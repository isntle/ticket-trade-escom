import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Compass,
  FlaskConical,
  HelpCircle,
  Mic,
  MicOff,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  calcularPromedioFuncionalidad,
  calcularPuntajeSus,
  desactivarModoPruebas,
  ESCALA_LIKERT,
  ETIQUETAS_CATEGORIA,
  formatearSegundos,
  gradoSus,
  MISIONES_PRUEBA,
  obtenerEvaluadorDeUrl,
  obtenerMisionesPorPaquete,
  obtenerPaqueteDeUrl,
  PAQUETES_MISIONES,
  PREGUNTAS_LIKERT,
  type CategoriaHallazgo,
  type EstadoMision,
  type HallazgoTiempoReal,
  type PaqueteMisionesId,
  type SesionPruebaUsabilidad,
  type SeveridadHallazgo,
} from "../../dominio/pruebasUsabilidad";
import {
  descartarSesionPrueba,
  guardarSesionActivaLocal,
  guardarSesionPrueba,
  leerSesionActiva,
} from "../../servicios/pruebasUsabilidad";

interface Props {
  rutaActual: string;
  rolActivo: string;
  puedeVerResultados: boolean;
  navegarA: (ruta: string) => void;
  alSalir: () => void;
}

const INTEGRANTES_SUGERIDOS = [
  "Luis Mérida",
  "Regina",
  "Tania",
  "Integrante 4",
  "Integrante 5",
];

type VistaDock = "inicio" | "mision" | "reportar" | "seq" | "encuesta" | "resumen";

export function DockPruebasUsabilidad({
  rutaActual,
  rolActivo,
  puedeVerResultados,
  navegarA,
  alSalir,
}: Props) {
  const [sesion, setSesion] = useState<SesionPruebaUsabilidad | null>(() => leerSesionActiva());
  const [envioEncuesta, setEnvioEncuesta] = useState<"servidor" | "local">("local");
  const [minimizado, setMinimizado] = useState(false);
  const [vista, setVista] = useState<VistaDock>(() =>
    leerSesionActiva() ? "mision" : "inicio",
  );
  const [mostrarPasos, setMostrarPasos] = useState(true);

  // Campos de inicio (prellena evaluador y ruta desde URL si vienen)
  const [evaluador, setEvaluador] = useState(() => obtenerEvaluadorDeUrl() || "Luis Mérida");
  const [participante, setParticipante] = useState("");
  const [perfil, setPerfil] = useState<SesionPruebaUsabilidad["perfilParticipante"]>("Estudiante");
  const [paqueteId, setPaqueteId] = useState<PaqueteMisionesId>(() => obtenerPaqueteDeUrl());

  // Cronómetro, pausa, rastreo pasivo de rutas y detección de fricción
  const [segundosMision, setSegundosMision] = useState(0);
  const [pausada, setPausada] = useState(false);
  const [alertaFriccion, setAlertaFriccion] = useState(false);
  const rutasMisionRef = useRef<string[]>([rutaActual]);
  const cambiosRutaRef = useRef(0);
  const senalesFriccionRef = useRef(0);
  const ultimoClickRef = useRef<string>("");

  // Reporte en tiempo real
  const [categoria, setCategoria] = useState<CategoriaHallazgo>("no_encontre_boton");
  const [severidad, setSeveridad] = useState<SeveridadHallazgo>("media");
  const [nota, setNota] = useState("");
  const [dictando, setDictando] = useState(false);
  const [usoVoz, setUsoVoz] = useState(false);
  const [avisoBreve, setAvisoBreve] = useState("");
  const recognitionRef = useRef<any>(null);

  // Mini-SEQ al completar misión
  const [estadoPendienteSeq, setEstadoPendienteSeq] = useState<EstadoMision>("completada");

  // Encuesta Likert
  const [respuestas, setRespuestas] = useState<Record<string, number>>({});
  const [comentarioFinal, setComentarioFinal] = useState("");
  const [guardandoEncuesta, setGuardandoEncuesta] = useState(false);

  const misionesActivas = obtenerMisionesPorPaquete(sesion?.paqueteId || paqueteId);
  const misionActual = sesion
    ? misionesActivas[Math.min(sesion.misionActualIndex, misionesActivas.length - 1)]
    : null;

  // Capturar el último botón/enlace clicado fuera del dock para contexto exacto de fricción
  useEffect(() => {
    if (!sesion || sesion.estado === "completada") return;
    const alClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target || target.closest("[data-dock-pruebas='true']")) return;
      const interactivo = target.closest("button, a, input, select, label") as HTMLElement | null;
      const texto = (interactivo?.innerText || interactivo?.getAttribute("aria-label") || interactivo?.getAttribute("name") || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 60);
      if (texto) ultimoClickRef.current = texto;
    };
    document.addEventListener("click", alClick, true);
    return () => document.removeEventListener("click", alClick, true);
  }, [sesion]);

  // Atajo Alt + R para abrir reporte en vivo sin soltar el teclado
  useEffect(() => {
    if (!sesion || sesion.estado === "completada") return;
    const alTecla = (ev: KeyboardEvent) => {
      if (ev.altKey && ev.key.toLowerCase() === "r") {
        ev.preventDefault();
        setMinimizado(false);
        setVista("reportar");
      }
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [sesion]);

  // Cronómetro y detección automática de tardanza (> 90s)
  useEffect(() => {
    if (!sesion || sesion.estado === "completada" || pausada || vista === "encuesta" || vista === "resumen") {
      return;
    }
    const id = window.setInterval(() => {
      setSegundosMision((s) => {
        const next = s + 1;
        if (next === 90) {
          senalesFriccionRef.current += 1;
          setAlertaFriccion(true);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sesion, pausada, vista]);

  // Rastreo automático de rutas visitadas + detección de desvío (>= 4 cambios de ruta)
  useEffect(() => {
    if (!sesion || sesion.estado === "completada") return;
    const ultima = rutasMisionRef.current[rutasMisionRef.current.length - 1];
    if (ultima !== rutaActual) {
      rutasMisionRef.current = [...rutasMisionRef.current, rutaActual];
      cambiosRutaRef.current += 1;
      if (cambiosRutaRef.current === 4) {
        senalesFriccionRef.current += 1;
        setAlertaFriccion(true);
      }
    }
  }, [rutaActual, sesion]);

  useEffect(() => {
    if (!avisoBreve) return;
    const t = window.setTimeout(() => setAvisoBreve(""), 2800);
    return () => window.clearTimeout(t);
  }, [avisoBreve]);

  const iniciarSesion = async (e: React.FormEvent) => {
    e.preventDefault();
    const nombreEval = evaluador.trim() || "Equipo Ticket Trade";
    const nombrePart =
      participante.trim() ||
      `Participante ${new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}`;
    const nueva: SesionPruebaUsabilidad = {
      id: `eval-${crypto.randomUUID()}`,
      evaluador: nombreEval,
      participante: nombrePart,
      perfilParticipante: perfil,
      paqueteId,
      estado: "en_progreso",
      iniciadaEn: new Date().toISOString(),
      misionActualIndex: 0,
      resultadosMisiones: {},
      hallazgos: [],
      respuestasLikert: {},
    };
    rutasMisionRef.current = [rutaActual];
    cambiosRutaRef.current = 0;
    senalesFriccionRef.current = 0;
    setAlertaFriccion(false);
    setSegundosMision(0);
    setSesion(nueva);
    setVista("mision");
    await guardarSesionPrueba(nueva);
  };

  const toggleDictadoVoz = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setAvisoBreve("Tu navegador no soporta dictado por voz; escribe tu nota abajo.");
      return;
    }
    if (dictando && recognitionRef.current) {
      recognitionRef.current.stop();
      setDictando(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "es-MX";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev: any) => {
      const texto = ev?.results?.[0]?.[0]?.transcript || "";
      if (texto) {
        setNota((prev) => (prev ? `${prev} ${texto}` : texto));
        setUsoVoz(true);
      }
    };
    rec.onerror = () => setDictando(false);
    rec.onend = () => setDictando(false);
    recognitionRef.current = rec;
    setDictando(true);
    rec.start();
  };

  const guardarHallazgo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sesion || !misionActual) return;
    if (!nota.trim()) {
      setAvisoBreve("Escribe o dicta brevemente qué pasó.");
      return;
    }
    const alertaDom = document.querySelector("[role='alert']")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 120);
    const hallazgo: HallazgoTiempoReal = {
      id: `h-${Date.now()}`,
      timestamp: new Date().toISOString(),
      ruta: rutaActual,
      misionId: misionActual.id,
      misionTitulo: `${misionActual.codigo} · ${misionActual.titulo}`,
      rolActivo: rolActivo || "visitante",
      segundosEnMision: segundosMision,
      categoria,
      severidad,
      nota: nota.trim(),
      dictadoPorVoz: usoVoz,
      ultimoElementoClick: ultimoClickRef.current || undefined,
      alertaVisible: alertaDom || undefined,
    };
    const actualizada: SesionPruebaUsabilidad = {
      ...sesion,
      hallazgos: [...sesion.hallazgos, hallazgo],
    };
    setSesion(actualizada);
    setNota("");
    setUsoVoz(false);
    setAlertaFriccion(false);
    setVista("mision");
    setAvisoBreve(`Hallazgo guardado en ${rutaActual}`);
    await guardarSesionPrueba(actualizada);
  };

  const cambiarAMision = (idx: number) => {
    if (!sesion) return;
    rutasMisionRef.current = [rutaActual];
    cambiosRutaRef.current = 0;
    senalesFriccionRef.current = 0;
    setAlertaFriccion(false);
    setSegundosMision(0);
    setSesion({ ...sesion, misionActualIndex: idx });
    setVista("mision");
  };

  const cerrarMisionActual = async (estado: EstadoMision, facilidadSeq?: number) => {
    if (!sesion || !misionActual) return;
    const siguienteIdx = sesion.misionActualIndex + 1;
    const actualizada: SesionPruebaUsabilidad = {
      ...sesion,
      misionActualIndex: Math.min(siguienteIdx, misionesActivas.length - 1),
      resultadosMisiones: {
        ...sesion.resultadosMisiones,
        [misionActual.id]: {
          misionId: misionActual.id,
          estado,
          segundos: segundosMision,
          cambiosRuta: cambiosRutaRef.current,
          senalesFriccion: senalesFriccionRef.current,
          facilidadSeq,
          rutasVisitadas: [...rutasMisionRef.current],
        },
      },
    };
    rutasMisionRef.current = [rutaActual];
    cambiosRutaRef.current = 0;
    senalesFriccionRef.current = 0;
    setAlertaFriccion(false);
    setSegundosMision(0);
    setSesion(actualizada);
    await guardarSesionPrueba(actualizada);

    if (siguienteIdx >= misionesActivas.length) {
      setVista("encuesta");
    } else {
      setVista("mision");
      setAvisoBreve(`${misionActual.codigo} registrada. Siguiente misión lista.`);
    }
  };

  const finalizarEncuesta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sesion) return;
    setGuardandoEncuesta(true);
    const puntajeSus = calcularPuntajeSus(respuestas);
    const promedioFuncionalidad = calcularPromedioFuncionalidad(respuestas);
    const finalizada: SesionPruebaUsabilidad = {
      ...sesion,
      estado: "completada",
      finalizadaEn: new Date().toISOString(),
      respuestasLikert: respuestas,
      comentarioFinal: comentarioFinal.trim() || undefined,
      puntajeSus,
      promedioFuncionalidad,
    };
    setSesion(finalizada);
    setEnvioEncuesta(await guardarSesionPrueba(finalizada));
    setGuardandoEncuesta(false);
    setVista("resumen");
  };

  const cancelarYDescartar = async () => {
    const descartada = !sesion || await descartarSesionPrueba(sesion.id);
    guardarSesionActivaLocal(null);
    setSesion(null);
    setParticipante("");
    setRespuestas({});
    setComentarioFinal("");
    setSegundosMision(0);
    setPausada(false);
    setAlertaFriccion(false);
    setVista("inicio");
    setAvisoBreve(descartada ? "Prueba descartada." : "Prueba cerrada en este navegador. El servidor puede conservarla como sesión en curso.");
  };

  const nuevaEvaluacion = () => {
    guardarSesionActivaLocal(null);
    setSesion(null);
    setParticipante("");
    setRespuestas({});
    setComentarioFinal("");
    setSegundosMision(0);
    setPausada(false);
    setAlertaFriccion(false);
    setVista("inicio");
  };

  const salirDeModoPruebas = () => {
    desactivarModoPruebas();
    alSalir();
  };

  if (rutaActual === "/pruebas/panel" || rutaActual === "/pruebas/resultados") {
    return null;
  }

  // Vista minimizada (píldora institucional discreta)
  if (minimizado) {
    return (
      <div data-dock-pruebas="true" className="fixed bottom-4 right-4 z-[85] flex items-center gap-2">
        {sesion && misionActual && sesion.estado !== "completada" && (
          <button
            type="button"
            onClick={() => {
              setMinimizado(false);
              setVista("reportar");
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 shadow-md hover:bg-amber-100 cursor-pointer"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            Reportar fricción
          </button>
        )}
        <button
          type="button"
          onClick={() => setMinimizado(false)}
          className="inline-flex items-center gap-2 rounded-full border border-[#7a132b]/25 bg-white px-4 py-2 text-xs font-bold text-[#7a132b] shadow-md hover:bg-[#fafaf9] cursor-pointer"
        >
          <span className="h-2 w-2 rounded-full bg-[#7a132b]" />
          <span>
            {sesion && misionActual
              ? `${misionActual.codigo} (${sesion.misionActualIndex + 1}/${misionesActivas.length}) · ${formatearSegundos(segundosMision)}`
              : "Evaluación de usabilidad"}
          </span>
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  // Modal institucional para Encuesta Likert 1-5
  if (vista === "encuesta" && sesion) {
    const contestadas = PREGUNTAS_LIKERT.filter((p) => typeof respuestas[p.id] === "number").length;
    const susActual = calcularPuntajeSus(respuestas);
    return (
      <div data-dock-pruebas="true" className="fixed inset-0 z-[90] flex items-center justify-center bg-neutral-900/45 p-4 backdrop-blur-xs">
        <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-neutral-200 bg-[#fafaf9] px-6 py-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#7a132b]">
                Evaluación de Usabilidad y Funcionalidad · Escala Likert 1–5
              </p>
              <h2 className="mt-0.5 text-lg font-bold text-neutral-900">
                Encuesta final para {sesion.participante}
              </h2>
            </div>
            <span className="rounded-full border border-[#7a132b]/20 bg-[#7a132b]/8 px-3 py-1 text-xs font-bold text-[#7a132b]">
              {contestadas} / {PREGUNTAS_LIKERT.length}
            </span>
          </div>

          <form onSubmit={finalizarEncuesta} className="flex-1 space-y-4 overflow-y-auto p-6">
            <div className="rounded-xl border border-neutral-200 bg-[#fafaf9] px-4 py-2.5 text-xs text-neutral-700">
              <strong>Escala:</strong> 1 = Totalmente en desacuerdo · 2 = En desacuerdo · 3 = Neutral · 4 = De acuerdo · 5 = Totalmente de acuerdo
            </div>

            {PREGUNTAS_LIKERT.map((p, idx) => (
              <div
                key={p.id}
                className="rounded-xl border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-300"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-neutral-900">
                    <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#7a132b]/10 text-xs font-bold text-[#7a132b]">
                      {idx + 1}
                    </span>
                    {p.texto}
                  </p>
                  <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-neutral-600">
                    {p.bloque === "usabilidad_sus" ? "Usabilidad" : "Funcionalidad"}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-5 gap-2">
                  {ESCALA_LIKERT.map((opt) => {
                    const activo = respuestas[p.id] === opt.valor;
                    return (
                      <button
                        key={opt.valor}
                        type="button"
                        onClick={() =>
                          setRespuestas((prev) => ({ ...prev, [p.id]: opt.valor }))
                        }
                        className={`flex flex-col items-center rounded-xl border px-2 py-2 text-center transition-all cursor-pointer ${
                          activo
                            ? "border-[#7a132b] bg-[#7a132b] text-white shadow-xs"
                            : "border-neutral-200 bg-[#fafaf9] text-neutral-700 hover:border-[#7a132b]/40 hover:bg-white"
                        }`}
                      >
                        <span className="text-sm font-bold">{opt.corto}</span>
                        <span className={`mt-0.5 text-[10px] leading-tight ${activo ? "text-rose-100" : "text-neutral-500"}`}>
                          {opt.etiqueta}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div>
              <label className="block text-sm font-semibold text-neutral-900">
                ¿Qué mejorarías, agregarías o quitarías en Ticket Trade? (opcional)
              </label>
              <textarea
                rows={3}
                value={comentarioFinal}
                onChange={(e) => setComentarioFinal(e.target.value)}
                placeholder="Cualquier sugerencia general que ayude a mejorar el sistema..."
                className="mt-1.5 w-full rounded-xl border border-neutral-200 bg-[#fafaf9] px-3.5 py-2.5 text-sm focus:border-[#7a132b] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4">
              <div className="text-xs text-neutral-500">
                {typeof susActual === "number"
                  ? `Puntaje SUS preliminar: ${susActual} / 100`
                  : "Responde todas las preguntas para guardar y calcular el puntaje SUS."}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVista("mision")}
                  className="rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                >
                  Volver a misiones
                </button>
                <button
                  type="submit"
                  disabled={guardandoEncuesta || contestadas < PREGUNTAS_LIKERT.length}
                  className="rounded-xl bg-[#7a132b] px-5 py-2 text-sm font-bold text-white hover:bg-[#630f23] disabled:opacity-50 cursor-pointer"
                >
                  {guardandoEncuesta ? "Guardando..." : "Finalizar y guardar"}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (vista === "resumen" && sesion) {
    const grado = gradoSus(sesion.puntajeSus);
    return (
      <div data-dock-pruebas="true" className="fixed inset-0 z-[90] flex items-center justify-center bg-neutral-900/45 p-4 backdrop-blur-xs">
        <div className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-neutral-900">{envioEncuesta === "servidor" ? "Evaluación enviada" : "Evaluación guardada en este navegador"}</h2>
              <p className="text-sm text-neutral-600">
                {sesion.participante} · Evaluador: {sesion.evaluador}
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-neutral-200 bg-[#fafaf9] p-3">
              <p className="text-xs text-neutral-500">Puntaje SUS</p>
              <p className="mt-1 text-2xl font-extrabold text-[#7a132b]">
                {sesion.puntajeSus ?? "—"}
              </p>
              <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${grado.color}`}>
                {grado.letra} · {grado.etiqueta}
              </span>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-[#fafaf9] p-3">
              <p className="text-xs text-neutral-500">Funcionalidad</p>
              <p className="mt-1 text-2xl font-extrabold text-neutral-900">
                {sesion.promedioFuncionalidad ?? "—"}/5
              </p>
              <p className="mt-1 text-[10px] text-neutral-500">Promedio Likert</p>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-[#fafaf9] p-3">
              <p className="text-xs text-neutral-500">Hallazgos</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-700">
                {sesion.hallazgos.length}
              </p>
              <p className="mt-1 text-[10px] text-neutral-500">En tiempo real</p>
            </div>
          </div>

          {envioEncuesta === "local" && <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            <p>Para incluir esta evaluación en el panel del equipo, conéctate y usa una sesión de Ticket Trade o desbloquea el modo presentación.</p>
            <button type="button" disabled={guardandoEncuesta}
              onClick={async () => {
                setGuardandoEncuesta(true);
                setEnvioEncuesta(await guardarSesionPrueba(sesion));
                setGuardandoEncuesta(false);
              }}
              className="mt-2 font-semibold underline disabled:opacity-50">
              {guardandoEncuesta ? "Enviando…" : "Volver a enviar al servidor"}
            </button>
          </div>}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={nuevaEvaluacion}
              className="rounded-xl border border-neutral-200 px-4 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
            >
              Evaluar otra persona
            </button>
            {puedeVerResultados && <button
              type="button"
              onClick={() => {
                setMinimizado(true);
                navegarA("/pruebas/panel");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#7a132b] px-4 py-2 text-sm font-bold text-white hover:bg-[#630f23] cursor-pointer"
            >
              <BarChart3 className="h-4 w-4" />
              Ver panel de métricas
            </button>}
          </div>
        </div>
      </div>
    );
  }

  // Dock flotante institucional (estética nativa de Ticket Trade)
  return (
    <aside
      data-dock-pruebas="true"
      aria-label="Panel de pruebas de usabilidad"
      className="fixed bottom-4 right-4 z-[85] w-[min(94vw,400px)] overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl"
    >
      {/* Cabecera editorial limpia (misma línea visual que las tarjetas de Ticket Trade) */}
      <div className="flex items-center justify-between border-b border-neutral-200 bg-[#fafaf9] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#7a132b]/10 text-[#7a132b]">
            <FlaskConical className="h-3.5 w-3.5" />
          </span>
          <div>
            <span className="block text-xs font-bold text-neutral-900 leading-tight">
              Evaluación en vivo
            </span>
            <span className="block text-[10px] text-neutral-500 leading-tight">
              Ticket Trade · Modo pruebas
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {puedeVerResultados && <button
            type="button"
            title="Panel de métricas (Superadmin)"
            onClick={() => navegarA("/pruebas/panel")}
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-200/60 hover:text-[#7a132b] cursor-pointer"
          >
            <BarChart3 className="h-4 w-4" />
          </button>}
          <button
            type="button"
            title="Minimizar"
            onClick={() => setMinimizado(true)}
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-200/60 hover:text-neutral-800 cursor-pointer"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Salir del modo pruebas"
            onClick={salirDeModoPruebas}
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-200/60 hover:text-neutral-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {avisoBreve && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs font-semibold text-emerald-800">
          {avisoBreve}
        </div>
      )}

      {/* VISTA 1: INICIO DE SESIÓN DE PRUEBA */}
      {vista === "inicio" && (
        <form onSubmit={iniciarSesion} className="space-y-3.5 p-4">
          <p className="text-xs leading-5 text-neutral-600">
            Elige una ruta de tareas variadas para cubrir distintos módulos de Ticket Trade y capturar observaciones al instante.
          </p>

          <div>
            <label className="block text-xs font-semibold text-neutral-800">
              Ruta de misiones a evaluar
            </label>
            <select
              value={paqueteId}
              onChange={(e) => setPaqueteId(e.target.value as PaqueteMisionesId)}
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#fafaf9] px-2.5 py-2 text-xs text-neutral-900 focus:border-[#7a132b] focus:bg-white focus:outline-none"
            >
              {(Object.keys(PAQUETES_MISIONES) as PaqueteMisionesId[]).map((id) => (
                <option key={id} value={id}>
                  {PAQUETES_MISIONES[id].nombre}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-neutral-500">
              {PAQUETES_MISIONES[paqueteId].resumen}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-800">
              Evaluador (integrante del equipo)
            </label>
            <input
              list="integrantes-tt"
              value={evaluador}
              onChange={(e) => setEvaluador(e.target.value)}
              placeholder="Tu nombre"
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#fafaf9] px-3 py-2 text-xs text-neutral-900 focus:border-[#7a132b] focus:bg-white focus:outline-none"
            />
            <datalist id="integrantes-tt">
              {INTEGRANTES_SUGERIDOS.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-neutral-800">
                Participante
              </label>
              <input
                value={participante}
                onChange={(e) => setParticipante(e.target.value)}
                placeholder="Ej. Ana López"
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#fafaf9] px-3 py-2 text-xs text-neutral-900 focus:border-[#7a132b] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-800">
                Perfil
              </label>
              <select
                value={perfil}
                onChange={(e) => setPerfil(e.target.value as any)}
                className="mt-1 w-full rounded-xl border border-neutral-200 bg-[#fafaf9] px-2.5 py-2 text-xs text-neutral-900 focus:border-[#7a132b] focus:bg-white focus:outline-none"
              >
                <option value="Estudiante">Estudiante</option>
                <option value="Docente / Personal">Docente / Personal</option>
                <option value="Externo">Externo</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {puedeVerResultados && <button
              type="button"
              onClick={() => navegarA("/pruebas/panel")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5 text-[#7a132b]" />
              Panel métricas
            </button>}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#7a132b] px-4 py-2 text-xs font-bold text-white hover:bg-[#630f23] cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              Iniciar prueba
            </button>
          </div>
        </form>
      )}

      {/* VISTA 2: MISIÓN ACTIVA */}
      {vista === "mision" && sesion && misionActual && (
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between text-[11px] text-neutral-500">
            <span className="font-semibold text-neutral-800">
              {sesion.participante} · {misionActual.codigo} ({sesion.misionActualIndex + 1}/{misionesActivas.length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPausada((p) => !p)}
                title={pausada ? "Reanudar cronómetro" : "Pausar prueba"}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                  pausada
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                {pausada ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
                {pausada ? "Reanudar" : "Pausar"}
              </button>
              <span className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-[#fafaf9] px-2.5 py-0.5 font-mono font-bold text-neutral-700">
                <Clock className="h-3 w-3 text-[#7a132b]" />
                {formatearSegundos(segundosMision)}
              </span>
            </div>
          </div>

          {/* Selector rápido de misiones (1 clic para saltar si se requiere) */}
          <div className="flex flex-wrap gap-1">
            {misionesActivas.map((m, idx) => {
              const r = sesion.resultadosMisiones[m.id];
              const activo = idx === sesion.misionActualIndex;
              const color =
                r?.estado === "completada"
                  ? "bg-emerald-500 text-white"
                  : r?.estado === "con_ayuda"
                    ? "bg-amber-400 text-amber-950"
                    : r?.estado === "omitida"
                      ? "bg-neutral-200 text-neutral-600"
                      : activo
                        ? "bg-[#7a132b] text-white"
                        : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200";
              return (
                <button
                  key={m.id}
                  type="button"
                  title={`${m.codigo}: ${m.titulo}`}
                  onClick={() => cambiarAMision(idx)}
                  className={`flex-1 min-w-[38px] rounded-md py-1 text-[10px] font-bold transition-colors cursor-pointer ${color}`}
                >
                  {m.codigo}
                </button>
              );
            })}
          </div>

          {alertaFriccion && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <span>¿Te atoraste en esta pantalla? Cuéntanos en 1 clic.</span>
              <button
                type="button"
                onClick={() => setVista("reportar")}
                className="shrink-0 font-bold text-[#7a132b] underline cursor-pointer"
              >
                Reportar
              </button>
            </div>
          )}

          <div className="rounded-xl border border-neutral-200 bg-[#fafaf9] p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#7a132b]">
                  {misionActual.casoUso} · {misionActual.rolSugerido}
                </p>
                <h3 className="mt-0.5 text-sm font-bold text-neutral-900">
                  {misionActual.titulo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMostrarPasos((v) => !v)}
                className="text-xs font-semibold text-neutral-500 hover:text-neutral-800 cursor-pointer"
              >
                {mostrarPasos ? "Ocultar" : "Pasos"}
              </button>
            </div>
            {mostrarPasos && (
              <ul className="mt-2 space-y-1 text-xs text-neutral-700">
                {misionActual.pasos.map((p, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span className="font-bold text-[#7a132b]">{i + 1}.</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            )}
            {misionActual.rutaSugerida && rutaActual !== misionActual.rutaSugerida && (
              <button
                type="button"
                onClick={() => navegarA(misionActual.rutaSugerida!)}
                className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#7a132b] hover:underline cursor-pointer"
              >
                <ArrowUpRight className="h-3 w-3" />
                Ir a {misionActual.rutaSugerida} (si necesitas ayuda)
              </button>
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] text-neutral-500">
            <span className="inline-flex items-center gap-1 truncate">
              <Compass className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              <code className="font-mono text-neutral-700">{rutaActual}</code>
            </span>
            <span>Hallazgos: <strong>{sesion.hallazgos.length}</strong></span>
          </div>

          {/* Botón principal de fricción en tiempo real */}
          <button
            type="button"
            onClick={() => setVista("reportar")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
          >
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Me trabé / Reportar observación (Alt+R)
          </button>

          {/* Acciones de cierre de misión */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEstadoPendienteSeq("completada");
                setVista("seq");
              }}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#7a132b] px-2.5 py-2 text-xs font-bold text-white hover:bg-[#630f23] cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Lograda
            </button>
            <button
              type="button"
              onClick={() => {
                setEstadoPendienteSeq("con_ayuda");
                setVista("seq");
              }}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50 cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5 text-amber-600" />
              Con ayuda
            </button>
            <button
              type="button"
              onClick={() => cerrarMisionActual("omitida")}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 cursor-pointer"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Saltar
            </button>
          </div>

          <div className="flex justify-between border-t border-neutral-100 pt-2 text-[11px]">
            <button
              type="button"
              onClick={() => void cancelarYDescartar()}
              className="inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Cancelar sin guardar
            </button>
            <button
              type="button"
              onClick={() => setVista("encuesta")}
              className="inline-flex items-center gap-1 font-bold text-[#7a132b] hover:underline cursor-pointer"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Encuesta Likert 1–5
            </button>
          </div>
        </div>
      )}

      {/* VISTA 3: CAPTURA EN TIEMPO REAL (VOZ O TEXTO + CONTEXTO AUTOMÁTICO) */}
      {vista === "reportar" && sesion && misionActual && (
        <form onSubmit={guardarHallazgo} className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-neutral-900">
              Capturar observación en vivo
            </h3>
            <span className="rounded-md border border-neutral-200 bg-[#fafaf9] px-2 py-0.5 font-mono text-[10px] text-neutral-600">
              {rutaActual} · {formatearSegundos(segundosMision)}
            </span>
          </div>

          {ultimoClickRef.current && (
            <p className="rounded-lg bg-[#fafaf9] px-2.5 py-1 text-[11px] text-neutral-600 border border-neutral-200 truncate">
              Último clic detectado: <strong className="text-neutral-800">"{ultimoClickRef.current}"</strong>
            </p>
          )}

          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(ETIQUETAS_CATEGORIA) as CategoriaHallazgo[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoria(cat)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                  categoria === cat
                    ? "border-[#7a132b] bg-[#7a132b] text-white"
                    : "border-neutral-200 bg-[#fafaf9] text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                {ETIQUETAS_CATEGORIA[cat].etiqueta}
              </button>
            ))}
          </div>

          <div className="relative">
            <textarea
              rows={3}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Dicta con el micrófono o escribe qué no encontraste o qué te pareció confuso..."
              className="w-full rounded-xl border border-neutral-200 bg-[#fafaf9] px-3 py-2 pr-11 text-xs focus:border-[#7a132b] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={toggleDictadoVoz}
              title={dictando ? "Detener dictado" : "Dictar por voz (español)"}
              className={`absolute bottom-2.5 right-2.5 rounded-full p-2 transition-colors cursor-pointer ${
                dictando
                  ? "animate-pulse bg-[#7a132b] text-white"
                  : "bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              {dictando ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 text-[11px]">
              <span className="font-semibold text-neutral-600">Impacto:</span>
              {(["alta", "media", "baja"] as SeveridadHallazgo[]).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeveridad(sev)}
                  className={`rounded-lg px-2 py-0.5 font-semibold capitalize cursor-pointer ${
                    severidad === sev
                      ? "bg-neutral-900 text-white"
                      : "bg-neutral-100 text-neutral-600"
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setVista("mision")}
                className="rounded-xl border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#7a132b] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#630f23] cursor-pointer"
              >
                Guardar
              </button>
            </div>
          </div>
        </form>
      )}

      {/* VISTA 4: MINI-CALIFICACIÓN DE FACILIDAD (SEQ 1-5) */}
      {vista === "seq" && misionActual && (
        <div className="space-y-3 p-4">
          <p className="text-xs font-bold text-neutral-900">
            ¿Qué tan fácil fue completar {misionActual.codigo}?
          </p>
          <p className="text-[11px] text-neutral-500">
            1 = Muy difícil · 5 = Muy fácil
          </p>
          <div className="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => cerrarMisionActual(estadoPendienteSeq, n)}
                className="rounded-xl border border-neutral-200 bg-[#fafaf9] py-2.5 text-sm font-bold text-neutral-800 hover:border-[#7a132b] hover:bg-[#7a132b] hover:text-white cursor-pointer"
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
