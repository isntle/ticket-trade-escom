import { BotonRegresar } from "../componentes/ui/BotonRegresar";
import { REGLA_INGRESO_ACTIVIDAD, fechaLegible } from '../dominio/presentacionActividad';
import { apiActiva } from '../servicios/modoDatos';
import { modalidadActividad, nombreActividad, accesoMixto } from '../dominio/actividades';
import { capacidadActividad } from '../dominio/taquilla';
import { impedimentoActividad, impedimentoParticipante, rutaAccesoConRegreso, rutaDetalleEvento, rutaReservaActividad } from '../dominio/participacionActividad';
import { useImagenEvento } from '../componentes/eventos/useImagenEvento';
import { VistaItinerarios } from '../componentes/eventos/EditorItinerarios';
import { BotonAgregarCalendario } from '../componentes/ui/BotonAgregarCalendario';
import { volverASeccion } from '../dominio/navegacion';
import React, { useState } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Shield,
  Tag,
  Share2,
  Lock,
  CheckCircle2,
  UserCheck,
  ChevronDown,
  ChevronUp,
  FileText,
  Sparkles,
  BookOpen
} from 'lucide-react';
import { useDatos } from '../contextos/DatosContexto';
import { useAutenticacion } from '../contextos/AutenticacionContexto';
import { useNotificaciones } from '../contextos/NotificacionesContexto';
import { InsigniaEstado } from '../componentes/ui/InsigniaEstado';
import { EstadoVacio } from '../componentes/ui/EstadoVacio';
import { obtenerMensaje } from '../dominio/mensajes';
import { FechaEvento } from '../tipos';

interface PropiedadesDetalleEvento {
  eventId: string;
  accessKey?: string;
  navigate: (ruta: string) => void;
}

export const DetalleEventoPagina: React.FC<PropiedadesDetalleEvento> = ({
  eventId,
  accessKey,
  navigate
}) => {
  const {
    listaEventos,
    listaRecintos,
    listaArreglos,
    listaReservaciones,
    listaBloqueos,
    listaIntencionesAsistencia,
    registrarIntencionAsistencia,
    cancelarIntencionAsistencia
  } = useDatos();
  const { usuarioActual } = useAutenticacion();
  const { mostrarNotificacion } = useNotificaciones();

  const [claveIngresada, setClaveIngresada] = useState(accessKey || '');
  const [claveVerificada, setClaveVerificada] = useState(false);
  const [procesandoRegistro, setProcesandoRegistro] = useState(false);

  // Estado para controlar qué días tienen su programa detallado desplegado
  const [diasExpandidos, setDiasExpandidos] = useState<Record<string, boolean>>({});

  // Estados para confirmación de registro de asistencia libre
  const [mostrarConfirmacionLibre, setMostrarConfirmacionLibre] = useState(false);
  const [fechaSeleccionadaParaLibre, setFechaSeleccionadaParaLibre] = useState<FechaEvento | null>(null);

  const toggleDiaPrograma = (idFecha: string) => {
    setDiasExpandidos((prev) => ({
      ...prev,
      [idFecha]: !prev[idFecha]
    }));
  };

  const evento = listaEventos.find((e) => e.id === eventId);
  const eventoConEnlace = apiActiva && evento?.accesoPorEnlace ? eventId : undefined;
  const [intentoCartel, setIntentoCartel] = useState(0);
  const cartel = useImagenEvento(evento?.urlImagen, eventoConEnlace, intentoCartel);

  // === VALIDACIÓN DE PRECONDICIONES ===
  const debeOcultarse = 
    !evento || 
    ((evento.estado as string) !== 'publicado' && 
     evento.estado !== 'en_curso' &&
     (evento.estado as string) !== 'cancelado' && 
     (evento.estado as string) !== 'suspendido');

  if (debeOcultarse) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <EstadoVacio
          titulo="Evento no disponible"
          descripcion="El evento solicitado no existe, aún no está publicado o no tienes permiso para consultarlo."
          textoAccion="Volver a la cartelera"
          alHacerAccion={() => navigate('/eventos')}
        />
      </div>
    );
  }

  // Validación de eventos privados
  const esPrivado = evento.visibilidad === 'privado';
  const accesoConcedido =
    !esPrivado ||
    (apiActiva && evento.accesoPorEnlace === true) ||
    claveVerificada ||
    (evento.claveAccesoPrivada && accessKey === evento.claveAccesoPrivada) ||
    usuarioActual?.id === evento.idOrganizador ||
    (usuarioActual?.roles.some(r => r === 'subdireccion' || r === 'admin') ?? false) ||
    Boolean(usuarioActual?.eventosAsignadosStaff?.includes(evento.id)) ||
    Boolean(
      usuarioActual &&
        listaReservaciones.some(
          r =>
            r.idEvento === evento.id &&
            r.idUsuario === usuarioActual.id &&
            r.estado === 'confirmada',
        ),
    );

  if (esPrivado && !accesoConcedido) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-sm text-center">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-neutral-900">Evento Privado Restringido</h2>
          <p className="text-xs text-neutral-500 mt-1 mb-6">
            Este evento requiere una clave de acceso institucional proporcionada por el organizador o Subdirección.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (claveIngresada.trim() === evento.claveAccesoPrivada?.trim()) {
                setClaveVerificada(true);
                mostrarNotificacion('Acceso Concedido', 'Clave de acceso verificada correctamente.', 'exito');
              } else {
                mostrarNotificacion('Clave Incorrecta', 'Verifica la clave con el organizador.', 'error');
              }
            }}
            className="space-y-3"
          >
            <input
              type="text"
              value={claveIngresada}
              onChange={(e) => setClaveIngresada(e.target.value)}
              placeholder="Ingresa la clave (ej: ABET-ESCOM-2026)"
              className="w-full px-3.5 py-2.5 bg-neutral-50 border border-neutral-300 rounded-xl text-xs font-mono text-center tracking-wider focus:outline-none focus:border-[#7a132b]"
            />
            <button
              type="submit"
              className="w-full py-2.5 bg-[#7a132b] hover:bg-[#630f23] text-white rounded-xl text-xs font-semibold cursor-pointer shadow-xs"
            >
              Desbloquear Evento
            </button>
          </form>
          <div className="mt-4">
            <BotonRegresar destino="Volver a la cartelera" alVolver={() => navigate(volverASeccion('/eventos'))} />
          </div>
        </div>
      </div>
    );
  }

  const obtenerNombreRecinto = (idRecinto: string) => {
    const r = listaRecintos.find((rec) => rec.id === idRecinto);
    return r ? r.nombre : 'Recinto ESCOM';
  };

  const claveAcceso = esPrivado && accesoConcedido && !apiActiva ? evento.claveAccesoPrivada : undefined;
  const rutaDetalle = rutaDetalleEvento(evento.id, claveAcceso);

  // Inicia el registro de intención para la actividad, nunca para un renglón del programa.
  const iniciarRegistroDirecto = (fecha: FechaEvento) => {
    const impedimento = impedimentoActividad(evento, fecha, listaBloqueos);
    if (impedimento) {
      mostrarNotificacion('Actividad no disponible', impedimento, 'error');
      return;
    }

    // Validación de sesión activa (ERR-TR-01)
    if (!usuarioActual?.estaActivo) {
      const msg = obtenerMensaje('ERR-TR-01');
      mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
      navigate(rutaAccesoConRegreso('/login', rutaDetalle));
      return;
    }

    // Validación de correo confirmado (ERR-IP-04)
    if (usuarioActual.correoConfirmado !== true) {
      const msg = obtenerMensaje('ERR-IP-04');
      mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
      navigate(rutaAccesoConRegreso('/confirmar-correo', rutaDetalle));
      return;
    }

    // Validación de público permitido (ERR-MT-01)
    const errorPermiso = impedimentoParticipante(evento, usuarioActual);
    if (errorPermiso) {
      mostrarNotificacion('Público no permitido', errorPermiso, 'error');
      return;
    }

    // Abre modal de confirmación
    setFechaSeleccionadaParaLibre(fecha);
    setMostrarConfirmacionLibre(true);
  };

  // Guarda la intención de asistencia
  const confirmarRegistroDirecto = async () => {
    if (!usuarioActual || !fechaSeleccionadaParaLibre) return;
    
    setProcesandoRegistro(true);

    const resultado = await registrarIntencionAsistencia(
      evento!.id,
      fechaSeleccionadaParaLibre.id,
      usuarioActual.id,
      usuarioActual.nombre,
      usuarioActual.correo
    );

    setProcesandoRegistro(false);
    setMostrarConfirmacionLibre(false);

    if (resultado.exito) {
      mostrarNotificacion(
        'Registro completado',
        'Registraste tu intención de asistir a esta actividad. No se generó un boleto.',
        'exito'
      );
    } else {
      mostrarNotificacion(
        'No fue posible registrar la asistencia',
        resultado.error || 'No fue posible guardar la operación.',
        'error'
      );
    }
  };

  // Cancela un registro de asistencia directa (OK-MT-02)
  const cancelarRegistroLibre = async (idFecha: string) => {
    const registro = listaIntencionesAsistencia.find(
      (intencion) =>
        intencion.idEvento === evento.id &&
        intencion.idFechaEvento === idFecha &&
        intencion.idUsuario === usuarioActual?.id
    );

    if (!registro) return;

    const resultado = await cancelarIntencionAsistencia(registro.id);
    if (!resultado.exito) {
      mostrarNotificacion('No fue posible cancelar el registro', resultado.error || 'Inténtalo de nuevo.', 'error');
      return;
    }
    const msg = obtenerMensaje('OK-MT-02');
    mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
  };

  return (
    <div data-interfaz="UI-11" tabIndex={-1} className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      {/* Botón Volver */}
      <BotonRegresar destino="Volver a la cartelera" alVolver={() => navigate(volverASeccion('/eventos'))} />

      {/* Banner Principal */}
      <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs mb-8">
        <div className="h-60 sm:h-72 w-full bg-neutral-900 relative">
          {cartel.url && (
            <img
              src={cartel.url}
              alt={evento.titulo}
              className="w-full h-full object-cover opacity-70"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-neutral-900 via-neutral-900/40 to-transparent" />
          {cartel.error && <button type="button" onClick={() => setIntentoCartel(n => n + 1)}
            className="absolute right-4 top-4 z-10 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-neutral-800">
            Volver a cargar el cartel
          </button>}
          <div className="absolute bottom-6 left-6 right-6 text-white">
            <div className="flex flex-wrap gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded bg-white/20 backdrop-blur-xs text-xs font-semibold uppercase tracking-wider">
                {evento.categoria}
              </span>
              {accesoMixto(evento)?<span className="rounded-lg bg-white/15 px-3 py-1 text-xs font-semibold text-white">Acceso según actividad</span>:<span className="rounded bg-white px-1 py-0.5"><InsigniaEstado estado={evento.modalidadAsistencia} /></span>}
              <InsigniaEstado estado={evento.visibilidad} />
              {(evento.estado as string) === 'cancelado' && (
                <span className="px-2.5 py-0.5 rounded bg-red-600/90 backdrop-blur-xs text-white text-xs font-bold uppercase tracking-wider border border-red-500/50 shadow-sm flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  CANCELADO
                </span>
              )}
              {(evento.estado as string) === 'suspendido' && (
                <span className="px-2.5 py-0.5 rounded bg-amber-500/90 backdrop-blur-xs text-neutral-900 text-xs font-bold uppercase tracking-wider border border-amber-400/50 shadow-sm flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  SUSPENDIDO
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight">{evento.titulo}</h1>
            <p className="text-xs sm:text-sm text-neutral-300 mt-1">
              Organizado por: <span className="font-semibold text-white">{evento.nombreOrganizador}</span>
            </p>
          </div>
        </div>

        {/* Resumen Superior Rápido */}
        <div className="bg-neutral-50 border-b border-neutral-200/80 px-6 sm:px-8 py-3.5 flex flex-wrap items-center gap-y-2 gap-x-6 text-xs text-neutral-700">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#7a132b] shrink-0" />
            <span>
              <strong>{new Set(evento.fechas.map(f=>f.fecha)).size} {new Set(evento.fechas.map(f=>f.fecha)).size === 1 ? 'Día programado' : 'Días programados'}:</strong>{' '}
              {[...new Set(evento.fechas.map(f => f.fecha))].sort().map(fechaLegible).join(' · ')}
            </span>
          </div>
          {(() => {
            if (!usuarioActual) return null;
            const actividadesCalendarioUsuario = evento.fechas
              .filter((f) => {
                if (f.cancelada) return false;
                const tieneReserva = listaReservaciones.some(
                  (r) =>
                    r.idEvento === evento.id &&
                    r.idFechaEvento === f.id &&
                    r.idUsuario === usuarioActual.id &&
                    r.estado === 'confirmada',
                );
                const tieneIntencion = listaIntencionesAsistencia.some(
                  (i) =>
                    i.idEvento === evento.id &&
                    i.idFechaEvento === f.id &&
                    i.idUsuario === usuarioActual.id,
                );
                return tieneReserva || tieneIntencion;
              })
              .map((f, idx) => ({
                uid: `evento-${evento.id}-act-${f.id}`,
                titulo: evento.titulo,
                actividad: nombreActividad(f, idx),
                fecha: f.fecha,
                horaInicio: f.horaInicio,
                horaFin: f.horaFin,
                ubicacion: obtenerNombreRecinto(f.idRecinto),
                descripcion: f.descripcionActividad || evento.descripcion,
                url: typeof window !== 'undefined' ? window.location.href : undefined,
              }));
            if (!actividadesCalendarioUsuario.length) return null;
            return (
              <BotonAgregarCalendario
                className="ml-auto"
                alineacion="derecha"
                etiqueta="Agregar al calendario"
                nombreArchivo={`ticket-trade-evento-${evento.id}.ics`}
                eventos={actividadesCalendarioUsuario}
              />
            );
          })()}
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#7a132b] shrink-0" />
            <span>
              <strong>Horario:</strong> {new Set(evento.fechas.map(f => `${f.horaInicio}–${f.horaFin}`)).size > 1 ? 'Varios horarios; consulta cada actividad' : `${evento.fechas[0]?.horaInicio}–${evento.fechas[0]?.horaFin} h`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#7a132b] shrink-0" />
            <span>
              <strong>Recinto:</strong> {[...new Set(evento.fechas.map(f => obtenerNombreRecinto(f.idRecinto)))].join(' · ')}
            </span>
          </div>
        </div>

        {/* Cuerpo Informativo */}
        <div className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <div>
              <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wider mb-2 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#7a132b]" />
                <span>Descripción del Evento</span>
              </h2>
              <p className="text-xs sm:text-sm text-neutral-700 leading-relaxed whitespace-pre-line">
                {evento.descripcion}
              </p>
            </div>

            {evento.ponentes && evento.ponentes.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-neutral-900 uppercase tracking-wider mb-2">
                  Ponentes e Investigadores Invitados
                </h2>
                <div className="flex flex-wrap gap-2">
                  {evento.ponentes.map((p, i) => (
                    <span
                      key={i}
                      className="px-3 py-1 bg-neutral-100 rounded-lg text-xs font-semibold text-neutral-800 border border-neutral-200"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Información Institucional */}
          <div className="p-5 rounded-xl border border-neutral-200 bg-neutral-50/50 space-y-4 text-xs">
            <h3 className="font-bold text-neutral-900 text-sm">Información</h3>
            <div className="space-y-2.5 text-neutral-600">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Aforo y acceso definidos en cada actividad</span>
              </div>
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>Validez académica con registro de asistencia</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-neutral-400 shrink-0" />
                <span>{REGLA_INGRESO_ACTIVIDAD}</span>
              </div>
            </div>

            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-[11px] leading-snug">
              ✓ Evento politécnico sin costo ni pasarelas de pago. El acceso se gestiona mediante tu cuenta institucional.
            </div>
          </div>
        </div>
      </div>

      <VistaItinerarios itinerarios={evento.itinerarios} eventoConEnlace={eventoConEnlace} />
      {/* Programa y Fechas Detalladas */}
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-200 pb-3">
          <div>
            <h2 className="text-xl font-bold text-neutral-900 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[#7a132b]" />
              <span>Actividades y horarios ({evento.fechas.length})</span>
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Consulta la fecha, el recinto y el acceso de cada actividad.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#7a132b] bg-[#7a132b]/10 px-3 py-1 rounded-full self-start sm:self-auto">
            {evento.fechas.length} actividades
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5">
          {[...evento.fechas].sort((a,b)=>(a.fecha+a.horaInicio).localeCompare(b.fecha+b.horaInicio)).map((fecha, indice) => {
            const nombreRecinto = obtenerNombreRecinto(fecha.idRecinto);
            const etiquetaDia = nombreActividad(fecha,indice);
            const numeroDia = [...new Set(evento.fechas.map(f => f.fecha))].sort().indexOf(fecha.fecha) + 1;
            const etiquetaRegistro = `Registrar asistencia (Día ${numeroDia})`;
            const impedimento = impedimentoActividad(evento, fecha, listaBloqueos);
            const inscripcionesAbiertas = !impedimento;
            const modalidad = modalidadActividad(fecha, evento.modalidadAsistencia);
            const aforo = capacidadActividad(evento, fecha, { recintos: listaRecintos, arreglos: listaArreglos });
            const expandido = diasExpandidos[fecha.id] ?? (indice === 0 || !!fecha.programa);
            
            const reservacionPropia = usuarioActual
              ? listaReservaciones.find(
                  (r) =>
                    r.idEvento === evento.id &&
                    r.idFechaEvento === fecha.id &&
                    r.idUsuario === usuarioActual.id &&
                    r.estado === 'confirmada',
                )
              : undefined;
            const yaRegistrado = usuarioActual
              ? listaIntencionesAsistencia.some(
                  (intencion) =>
                    intencion.idEvento === evento.id &&
                    intencion.idFechaEvento === fecha.id &&
                    intencion.idUsuario === usuarioActual.id
                )
              : false;

            return (
              <div
                key={fecha.id}
                data-actividad={fecha.id}
                className="bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs hover:border-neutral-300 transition-all"
              >
                {/* Cabecera de la Tarjeta del Día */}
                <div className="p-5 sm:p-6 bg-gradient-to-r from-neutral-50/80 via-white to-neutral-50/30 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-neutral-100">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-lg bg-[#7a132b] text-white font-mono text-xs font-bold shadow-2xs">
                        {etiquetaDia}
                      </span>
                      <span className="font-extrabold text-neutral-900 text-base sm:text-lg">
                        {fechaLegible(fecha.fecha)}
                      </span>
                      <span
                        className={`px-2 py-1 rounded-md border text-[10px] font-black tracking-wide ${
                          inscripcionesAbiertas
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-neutral-100 border-neutral-300 text-neutral-700'
                        }`}
                      >
                        {fecha.cancelada ? 'CANCELADA' : fecha.suspendida || impedimento?.includes('SUSPENDIDA') ? 'SUSPENDIDA' : `INSCRIPCIONES ${inscripcionesAbiertas ? 'ABIERTAS' : 'CERRADAS'}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-600 pt-0.5">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Clock className="w-4 h-4 text-[#7a132b]" />
                        <strong>Horario:</strong> {fecha.horaInicio} a {fecha.horaFin} hrs
                      </span>
                      <span className="flex items-center gap-1.5 font-medium">
                        <MapPin className="w-4 h-4 text-[#7a132b]" />
                        <strong>Recinto:</strong> {nombreRecinto}
                      </span>
                    </div>

                    {fecha.ponentes && fecha.ponentes.length > 0 && (
                      <div className="text-xs text-neutral-500 pt-0.5">
                        Ponente(s) de la actividad: <strong className="text-neutral-800">{fecha.ponentes.join(', ')}</strong>
                      </div>
                    )}
                  </div>

                  {/* Acciones de Registro */}
                  <div className="flex items-center gap-3 shrink-0">
                    {yaRegistrado && modalidad !== 'controlado' ? (
                      <button type="button" onClick={() => cancelarRegistroLibre(fecha.id)} className="px-5 py-2.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4" /><span>Cancelar registro</span>
                      </button>
                    ) : !inscripcionesAbiertas ? (
                      <button
                        type="button"
                        disabled
                        className="px-5 py-2.5 bg-neutral-100 border border-neutral-200 text-neutral-400 rounded-xl text-xs font-bold cursor-not-allowed inline-flex items-center gap-2"
                      >
                        <Lock className="w-4 h-4" />
                        <span>{fecha.cancelada ? 'Actividad cancelada' : impedimento?.includes('SUSPENDIDA') ? 'Actividad suspendida' : 'Inscripciones cerradas'}</span>
                      </button>
                    ) : (
                      modalidad === 'controlado' || apiActiva && modalidad === 'registro' ? (
                        <button
                          type="button"
                          onClick={() => navigate(rutaReservaActividad(evento.id, fecha.id, claveAcceso))}
                          className={`px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer shadow-xs inline-flex items-center gap-2 whitespace-nowrap ${
                            reservacionPropia
                              ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                              : 'bg-[#7a132b] hover:bg-[#630f23] text-white'
                          }`}
                        >
                          <span>
                            {reservacionPropia
                              ? `Ya tienes boleto (${reservacionPropia.etiquetaAsiento || 'ver lugar'})`
                              : etiquetaRegistro}
                          </span>
                        </button>
                      ) : (
                          <button
                            type="button"
                            disabled={procesandoRegistro}
                            onClick={() => iniciarRegistroDirecto(fecha)}
                            className="px-5 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs inline-flex items-center gap-2 transition-colors"
                          >
                            <UserCheck className="w-4 h-4" />
                            <span>{procesandoRegistro ? 'Registrando...' : apiActiva && modalidad === 'libre' ? 'Registrar intención de asistir' : etiquetaRegistro}</span>
                          </button>
                      )
                    )}
                  </div>
                </div>

                {fecha.descripcionActividad&&<p className="px-5 py-3 text-sm text-neutral-600">{fecha.descripcionActividad}</p>}
                <p className="px-5 py-3 text-sm font-semibold">{modalidad === 'libre' ? 'Entrada libre, sin reservación.' : `Aforo: ${aforo} personas · ${modalidad === 'controlado' ? 'Con reservación' : 'Registro de asistencia'}`}</p>
                {/* Cronograma */}
                {fecha.programa && fecha.programa.length > 0 ? (
                  <div className="p-5 sm:p-6 bg-white space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-neutral-800 uppercase tracking-wider flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[#7a132b]" />
                        <span>Programa descriptivo — {etiquetaDia}</span>
                      </h4>
                      <button
                        type="button"
                        onClick={() => toggleDiaPrograma(fecha.id)}
                        className="text-xs text-neutral-500 hover:text-neutral-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{expandido ? 'Ocultar cronograma' : 'Ver cronograma'}</span>
                        {expandido ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>

                    {expandido && (
                      <div className="space-y-3 pt-2">
                        {fecha.programa.map((item, idxProg) => (
                          <div
                            key={idxProg}
                            className="p-3.5 rounded-xl border border-neutral-100 bg-neutral-50/70 hover:bg-neutral-50 transition-colors flex flex-col sm:flex-row sm:items-start gap-3 text-xs"
                          >
                            <span className="font-mono font-bold text-[#7a132b] bg-white px-2.5 py-1 rounded-lg border border-neutral-200 shrink-0 self-start">
                              {item.hora}{item.horaFin ? `–${item.horaFin}` : ''}
                            </span>
                            <div className="space-y-1 flex-1">
                              <h5 className="font-bold text-neutral-900 text-xs sm:text-sm">
                                {item.titulo}
                              </h5>
                              {item.ponente && (
                                <p className="text-[11px] font-semibold text-neutral-700">
                                  Ponente: <span className="text-[#7a132b]">{item.ponente}</span>
                                </p>
                              )}
                              {item.descripcion && (
                                <p className="text-xs text-neutral-600 leading-relaxed">
                                  {item.descripcion}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal de Confirmación de Asistencia Libre */}
      {mostrarConfirmacionLibre && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full overflow-hidden border border-neutral-200">
            <div className="p-6">
              <h3 className="text-lg font-bold text-neutral-900 mb-2 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#7a132b]" />
                Confirmar Intención de Asistencia
              </h3>
              <p className="text-sm text-neutral-600 mb-6">
                El registro expresa tu intención de asistir. No garantiza un lugar ni genera un boleto.
              </p>
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setMostrarConfirmacionLibre(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-neutral-600 hover:bg-neutral-100 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmarRegistroDirecto}
                  className="px-4 py-2 bg-[#7a132b] hover:bg-[#630f23] text-white rounded-xl text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  Confirmar Registro
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DetalleEventoPagina;
