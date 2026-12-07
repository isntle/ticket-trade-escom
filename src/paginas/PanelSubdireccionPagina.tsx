import { EditorCartel } from "../componentes/eventos/EditorCartel";
import { GestionBloqueos } from '../componentes/recintos/GestionBloqueos';
import { apiActiva } from '../servicios/modoDatos';
import {
  inicioEnMexico,
  fechaHoyMexico,
  esFechaUrgente,
} from "../dominio/solicitudes";
import { SolicitudesSubdireccion } from "../componentes/recintos/SolicitudesSubdireccion";
import React, { useEffect, useState } from "react";
import {
  CheckCircle,
  XCircle,
  Ban,
  Calendar,
  AlertTriangle,
  Plus,
  Trash2,
  Clock,
  Shield,
  FileText,
  Monitor,
  Eye,
  AlertCircle,
} from "lucide-react";
import { useDatos } from "../contextos/DatosContexto";
import { useAutenticacion } from "../contextos/AutenticacionContexto";
import { useNotificaciones } from "../contextos/NotificacionesContexto";
import { InsigniaEstado } from "../componentes/ui/InsigniaEstado";
import { VentanaModal } from "../componentes/ui/VentanaModal";
import { VisorDisponibilidadRecintos } from "../componentes/recintos/VisorDisponibilidadRecintos";
import { useDisponibilidadRecintos } from '../contextos/useDisponibilidadRecintos';
import { SolicitudEvento, Recinto } from "../tipos";

interface PropiedadesPanelSubdireccion {
  navigate: (ruta: string) => void;
  initialTab?: "solicitudes" | "agenda" | "bloqueos" | "evento_directo";
}

export const PanelSubdireccionPagina: React.FC<
  PropiedadesPanelSubdireccion
> = ({ navigate, initialTab = "solicitudes" }) => {
  const {
    listaSolicitudes,
    listaRecintos,
    listaBloqueos,
    crearEventoInstitucionalDirecto,
    verificarDisponibilidadRecinto,
  } = useDatos();

  const { usuarioActual } = useAutenticacion();
  const esAdministrador = Boolean(usuarioActual?.roles.includes("admin"));
  const esSubdireccion = Boolean(usuarioActual?.roles.includes("subdireccion"));
  const { mostrarNotificacion } = useNotificaciones();

  const [cartelDirecto,setCartelDirecto] = useState('');
  const [estadoCartel,setEstadoCartel] = useState({cargando:false,error:''});
  const [publicandoDirecto,setPublicandoDirecto] = useState(false);
  const [pestañaActiva, setPestañaActiva] = useState<
    "solicitudes" | "agenda" | "bloqueos" | "evento_directo"
  >(initialTab);

  useEffect(() => {
    setPestañaActiva(initialTab);
  }, [initialTab]);

  const cambiarPestaña = (
    pestaña: "solicitudes" | "agenda" | "bloqueos" | "evento_directo",
  ) => {
    setPestañaActiva(pestaña);
    navigate(`/subdireccion?tab=${pestaña}`);
  };

  // Estados para creación directa de evento institucional (con soporte multi-actividad)
  const [tituloEventoDirecto, setTituloEventoDirecto] = useState("");
  const [descripcionEventoDirecto, setDescripcionEventoDirecto] = useState("");
  const recintosDirectos = listaRecintos.filter(
    (r) => r.activo !== false && (!apiActiva || r.tipo !== "laboratorio"),
  );
  type ActividadDirecta = {
    id: string;
    nombreActividad: string;
    fecha: string;
    horaInicio: string;
    horaFin: string;
    idRecinto: string;
  };
  const [actividadesDirectas, setActividadesDirectas] = useState<ActividadDirecta[]>(() => [
    {
      id: "act-dir-1",
      nombreActividad: "",
      fecha: fechaHoyMexico(),
      horaInicio: "10:00",
      horaFin: "13:00",
      idRecinto: recintosDirectos[0]?.id || "",
    },
  ]);
  const fechaEventoDirecto = actividadesDirectas[0]?.fecha || fechaHoyMexico();
  const consultaDirecta = useDisponibilidadRecintos(pestañaActiva === 'evento_directo' ? fechaEventoDirecto : '');

  useEffect(() => {
    if (recintosDirectos.length === 0) return;
    setActividadesDirectas((prev) =>
      prev.some((a) => !recintosDirectos.some((r) => r.id === a.idRecinto))
        ? prev.map((a) =>
            recintosDirectos.some((r) => r.id === a.idRecinto)
              ? a
              : { ...a, idRecinto: recintosDirectos[0].id },
          )
        : prev,
    );
  }, [listaRecintos]);

  const solicitudesPendientes = listaSolicitudes.filter((s) =>
    ["en_revision", "requiere_correccion"].includes(s.estado),
  );
  const solicitudesUrgentes = solicitudesPendientes.filter(
    (s) =>
      s.esExcepcional && s.fechasSolicitadas.some((dia) => esFechaUrgente(dia)),
  );

  const obtenerNombreRecinto = (idRecinto: string) => {
    const r = listaRecintos.find((rec) => rec.id === idRecinto);
    return r ? r.nombre : "Recinto ESCOM";
  };

  const manejarCrearEventoDirecto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tituloEventoDirecto.trim() || !descripcionEventoDirecto.trim()) {
      mostrarNotificacion(
        "Datos incompletos",
        "El título y la descripción son obligatorios para publicar el evento.",
        "advertencia",
      );
      return;
    }
    if (
      !esSubdireccion ||
      actividadesDirectas.some(
        (act) =>
          inicioEnMexico(act.fecha, act.horaInicio) <= Date.now() ||
          act.horaFin <= act.horaInicio,
      )
    ) {
      mostrarNotificacion(
        "Fecha no válida",
        "Todas las actividades deben tener fecha futura y hora de término posterior al inicio.",
        "error",
      );
      return;
    }
    if (publicandoDirecto) return;
    if (apiActiva && (!cartelDirecto || estadoCartel.cargando || estadoCartel.error)) {
      mostrarNotificacion('Adjunta el cartel', estadoCartel.error || 'Selecciona una imagen y espera a que termine de cargar.', 'advertencia'); return;
    }
    if (!consultaDirecta.remota) {
      for (const act of actividadesDirectas) {
        const disponibilidad = verificarDisponibilidadRecinto(
          act.idRecinto,
          act.fecha,
          act.horaInicio,
          act.horaFin,
        );
        if (!disponibilidad.disponible) {
          mostrarNotificacion(
            "Recinto no disponible",
            disponibilidad.motivo || "Selecciona otro día o recinto.",
            "error",
          );
          return;
        }
      }
    }

    setPublicandoDirecto(true);
    try {
    const nuevo = await crearEventoInstitucionalDirecto({
      urlImagen: cartelDirecto,
      titulo: tituloEventoDirecto,
      descripcion: descripcionEventoDirecto,
      categoria: "Institucional",
      visibilidad: "interno",
      modalidadAsistencia: "libre",
      fechas: actividadesDirectas.map((act, idx) => ({
        id: `fec-inst-${Date.now()}-${idx}`,
        idEvento: "",
        nombreActividad: act.nombreActividad.trim() || tituloEventoDirecto.trim(),
        fecha: act.fecha,
        horaInicio: act.horaInicio,
        horaFin: act.horaFin,
        idRecinto: act.idRecinto,
        esFinalConfirmado: true,
        ponentes: ["Subdirección ESCOM"],
      })),
    });

    setTituloEventoDirecto("");
    setDescripcionEventoDirecto("");
    setActividadesDirectas([
      {
        id: `act-dir-${Date.now()}`,
        nombreActividad: "",
        fecha: fechaHoyMexico(),
        horaInicio: "10:00",
        horaFin: "13:00",
        idRecinto: recintosDirectos[0]?.id || "",
      },
    ]);
    mostrarNotificacion(
      "Evento Institucional Registrado",
      "Se creó directamente sin solicitud previa.",
      "exito",
    );
    navigate(`/organizador/eventos/${nuevo.id}`);
    } catch(error){mostrarNotificacion('No se creó el evento',error instanceof Error?error.message:'No se pudo guardar el evento.','error');} finally { setPublicandoDirecto(false); }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-5 flex flex-wrap gap-3">{esSubdireccion && <><button className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm font-semibold text-[#7a132b]" onClick={()=>navigate('/subdireccion/verificaciones')}>Solicitudes de verificación</button></>}</div>
      {/* Cabecera de Trabajo */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-sm font-bold text-[#7a132b] ">
            Organización y recintos
          </span>
          <h1 className="text-xl sm:text-2xl font-extrabold text-neutral-900 tracking-tight mt-0.5">
            {esAdministrador ? 'Administración de recintos y agenda' : 'Subdirección de Servicios Educativos e Integración Social'}
          </h1>
          <p className="text-sm text-neutral-500 mt-0.5">
            Revisa solicitudes, consulta la agenda y da seguimiento a los
            eventos y recintos.
          </p>
        </div>

        {/* Resumen Operativo Inmediato (Action-Oriented) */}
        <div className="flex items-center gap-3 bg-neutral-50 p-2 rounded-xl border border-neutral-200 text-sm shrink-0">
          <div className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200">
            <span className="text-sm text-neutral-400 block font-bold uppercase">
              Pendientes
            </span>
            <span className="font-bold text-[#7a132b] text-sm">
              {solicitudesPendientes.length}
            </span>
            {solicitudesUrgentes.length > 0 && (
              <span className="text-sm text-amber-700 font-semibold block">
                ({solicitudesUrgentes.length} urgente)
              </span>
            )}
          </div>
          <div className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200">
            <span className="text-sm text-neutral-400 block font-bold uppercase">
              Bloqueos
            </span>
            <span className="font-bold text-neutral-800 text-sm">
              {listaBloqueos.length}
            </span>
          </div>
          <div className="px-2.5 py-1 rounded-lg bg-white border border-neutral-200">
            <span className="text-sm text-neutral-400 block font-bold uppercase">
              Recintos
            </span>
            <span className="font-bold text-neutral-800 text-sm">
              {listaRecintos.filter(r => r.activo !== false).length}
            </span>
          </div>
        </div>
      </div>

      {/* Pestañas de Navegación de Trabajo */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-neutral-200 mb-6">
        <button
          type="button"
          onClick={() => cambiarPestaña("solicitudes")}
          className={`pb-3 text-sm font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            pestañaActiva === "solicitudes"
              ? "border-[#7a132b] text-[#7a132b]"
              : "border-transparent text-neutral-500 hover:text-neutral-900"
          }`}
        >
          <span>Solicitudes</span>
          {solicitudesPendientes.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#7a132b] text-white text-sm font-bold">
              {solicitudesPendientes.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => cambiarPestaña("agenda")}
          className={`pb-3 text-sm font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
            pestañaActiva === "agenda"
              ? "border-[#7a132b] text-[#7a132b]"
              : "border-transparent text-neutral-500 hover:text-neutral-900"
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Agenda</span>
        </button>

        <button
          type="button"
          onClick={() => cambiarPestaña("bloqueos")}
          className={`pb-3 text-sm font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
            pestañaActiva === "bloqueos"
              ? "border-[#7a132b] text-[#7a132b]"
              : "border-transparent text-neutral-500 hover:text-neutral-900"
          }`}
        >
          <Ban className="w-3.5 h-3.5" />
          <span>Bloqueos de recintos ({listaBloqueos.length})</span>
        </button>

        {esSubdireccion && (
          <button
          type="button"
          onClick={() => cambiarPestaña("evento_directo")}
          className={`pb-3 text-sm font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
            pestañaActiva === "evento_directo"
              ? "border-[#7a132b] text-[#7a132b]"
              : "border-transparent text-neutral-500 hover:text-neutral-900"
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Crear evento</span>
        </button>
        )}
      </div>

      {pestañaActiva === "solicitudes" && (
        <SolicitudesSubdireccion navigate={navigate} />
      )}

      {/* Pestaña: Agenda */}
      {pestañaActiva === "agenda" && (
        <div className="space-y-6">
          <VisorDisponibilidadRecintos />
        </div>
      )}

      {pestañaActiva === 'bloqueos' && <GestionBloqueos navigate={navigate} />}

      {/* Pestaña: Evento Directo */}
      {esSubdireccion && pestañaActiva === "evento_directo" && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs space-y-4 max-w-2xl">
          <h2 className="text-sm font-bold text-neutral-900 ">
            Registro Directo de Evento Institucional
          </h2>
          <p className="text-sm text-neutral-500">
            Facultad de Subdirección para dar de alta ceremonias oficiales o
            acreditaciones institucionales de forma inmediata sin someterse al
            trámite ordinario de solicitud.
          </p>

          <form
            onSubmit={manejarCrearEventoDirecto}
            className="space-y-4 text-sm"
          >
            {apiActiva && <p className="text-neutral-600">Se publicará en la cartelera con entrada libre. Completa los datos y adjunta el cartel para publicar.</p>}
            {apiActiva && <EditorCartel obligatorio urlImagen={cartelDirecto} alCambiar={url=>setCartelDirecto(url || "")} alCambiarEstado={setEstadoCartel}/>}
            <div>
              <label htmlFor="titulo-institucional" className="block font-semibold text-neutral-700 mb-1">
                Título del Evento Oficial *
              </label>
              <input id="titulo-institucional"
                type="text"
                required
                value={tituloEventoDirecto}
                onChange={(e) => setTituloEventoDirecto(e.target.value)}
                placeholder="ej: Ceremonia de Graduación Generación 2026"
                className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="descripcion-institucional" className="block font-semibold text-neutral-700 mb-1">
                Descripción
              </label>
              <textarea id="descripcion-institucional"
                rows={3}
                required
                value={descripcionEventoDirecto}
                onChange={(e) => setDescripcionEventoDirecto(e.target.value)}
                placeholder="Detalle oficial de la actividad institucional..."
                className="w-full px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl"
              />
            </div>

            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-neutral-800">
                  Actividades programadas ({actividadesDirectas.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setActividadesDirectas((prev) => [
                      ...prev,
                      {
                        id: `act-dir-${Date.now()}`,
                        nombreActividad: "",
                        fecha: prev[prev.length - 1]?.fecha || fechaHoyMexico(),
                        horaInicio: "14:00",
                        horaFin: "16:00",
                        idRecinto: recintosDirectos[0]?.id || "",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#7a132b]/25 bg-[#7a132b]/5 px-3 py-1.5 text-xs font-bold text-[#7a132b] hover:bg-[#7a132b]/10 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar actividad</span>
                </button>
              </div>

              {actividadesDirectas.map((act, idx) => (
                <div
                  key={act.id}
                  className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                      Actividad {idx + 1}
                    </span>
                    {actividadesDirectas.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setActividadesDirectas((prev) =>
                            prev.filter((item) => item.id !== act.id),
                          )
                        }
                        className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                      >
                        Quitar
                      </button>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`nombre-act-${act.id}`}
                      className="block font-semibold text-neutral-700 mb-1"
                    >
                      Nombre de la actividad
                    </label>
                    <input
                      id={`nombre-act-${act.id}`}
                      type="text"
                      value={act.nombreActividad}
                      onChange={(e) =>
                        setActividadesDirectas((prev) =>
                          prev.map((item) =>
                            item.id === act.id
                              ? { ...item, nombreActividad: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder={
                        idx === 0
                          ? "Opcional (usa el título del evento si se deja vacío)"
                          : "ej: Panel de clausura o entrega de reconocimientos"
                      }
                      className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor={`fecha-institucional-${act.id}`}
                        className="block font-semibold text-neutral-700 mb-1"
                      >
                        Fecha
                      </label>
                      <input
                        id={`fecha-institucional-${act.id}`}
                        type="date"
                        required
                        min={fechaHoyMexico()}
                        value={act.fecha}
                        onChange={(e) =>
                          setActividadesDirectas((prev) =>
                            prev.map((item) =>
                              item.id === act.id
                                ? { ...item, fecha: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`recinto-institucional-${act.id}`}
                        className="block font-semibold text-neutral-700 mb-1"
                      >
                        Recinto
                      </label>
                      <select
                        id={`recinto-institucional-${act.id}`}
                        value={act.idRecinto}
                        onChange={(e) =>
                          setActividadesDirectas((prev) =>
                            prev.map((item) =>
                              item.id === act.id
                                ? { ...item, idRecinto: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="w-full px-3 py-2 bg-white border border-neutral-200 rounded-xl"
                      >
                        {recintosDirectos.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.nombre} ({r.capacidad} lugares)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm font-semibold">
                      Hora de inicio
                      <input
                        aria-label={`Hora de inicio actividad ${idx + 1}`}
                        type="time"
                        required
                        value={act.horaInicio}
                        onChange={(e) =>
                          setActividadesDirectas((prev) =>
                            prev.map((item) =>
                              item.id === act.id
                                ? { ...item, horaInicio: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="mt-1 block w-full rounded-xl border border-neutral-200 bg-white p-2.5"
                      />
                    </label>
                    <label className="text-sm font-semibold">
                      Hora de término
                      <input
                        aria-label={`Hora de término actividad ${idx + 1}`}
                        type="time"
                        required
                        value={act.horaFin}
                        onChange={(e) =>
                          setActividadesDirectas((prev) =>
                            prev.map((item) =>
                              item.id === act.id
                                ? { ...item, horaFin: e.target.value }
                                : item,
                            ),
                          )
                        }
                        className="mt-1 block w-full rounded-xl border border-neutral-200 bg-white p-2.5"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="submit" disabled={publicandoDirecto || estadoCartel.cargando}
              className="boton-primario px-5 py-2.5 text-sm font-bold cursor-pointer shadow-xs"
            >
              {publicandoDirecto ? "Publicando evento…" : "Publicar evento en cartelera"}
            </button>
          </form>
        </div>
      )}

      {/* Modal de Nuevo Bloqueo Extraordinario (1 recinto, múltiples, o todos) */}

    </div>
  );
};
