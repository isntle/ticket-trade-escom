import { AvisoResultado } from "../componentes/ui/AvisoResultado";
import { BotonRegresar } from "../componentes/ui/BotonRegresar";
import { AvisoCupo } from "../componentes/taquilla/AvisoCupo";
import { eventoParaActividad, nombreActividad, modalidadActividad } from '../dominio/actividades';
import { apiActiva } from '../servicios/modoDatos';
import { REGLA_INGRESO_ACTIVIDAD, describirActividad } from '../dominio/presentacionActividad';
import { avisoOperacionReserva, capacidadActividad } from '../dominio/taquilla';
import { impedimentoActividad, impedimentoParticipante, rutaAccesoConRegreso, rutaDetalleEvento, rutaReservaActividad } from '../dominio/participacionActividad';
import { volverA, volverASeccion } from '../dominio/navegacion';
import React, { useState, useEffect, useRef } from 'react';
import { useDisponibilidadTaquilla } from '../contextos/useDisponibilidadTaquilla';
import { Clock, CheckCircle, AlertTriangle, ShieldCheck, Ticket, Users, Lock } from 'lucide-react';
import { useDatos } from '../contextos/DatosContexto';
import { useAutenticacion } from '../contextos/AutenticacionContexto';
import { useNotificaciones } from '../contextos/NotificacionesContexto';
import { MapaAsientos } from '../componentes/asientos/MapaAsientos';
import { AlertaMensaje } from '../componentes/ui/AlertaMensaje';
import { EstadoVacio } from '../componentes/ui/EstadoVacio';
import { VentanaModal } from '../componentes/ui/VentanaModal';
import { ConfiguracionAsiento, Reservacion } from '../tipos';
import { obtenerMensaje } from '../dominio/mensajes';
import { ModalListaEspera } from '../componentes/taquilla/ModalListaEspera';
import { obtenerConflictoReserva, obtenerMensajeErrorCruce } from '../dominio/crucesReservas';

interface PropiedadesSeleccionAsiento {
  eventId: string;
  dateId: string;
  accessKey?: string;
  navigate: (ruta: string) => void;
}

export const SeleccionAsientoPagina: React.FC<PropiedadesSeleccionAsiento> = ({
  eventId,
  dateId,
  accessKey,
  navigate
}) => {
  const {
    listaEventos,
    listaRecintos,
    listaArreglos,
    listaReservaciones,
    listaBloqueos,
    apartarAsiento,
    liberarApartadoAsiento,
    confirmarReservacion,
    cancelarReservacion,
    unirseAListaDeEspera
  } = useDatos();

  const { usuarioActual } = useAutenticacion();
  const { mostrarNotificacion } = useNotificaciones();

  const eventoBase = listaEventos.find((e) => e.id === eventId);
  const fecha = eventoBase?.fechas.find((f) => f.id === dateId);
  const evento = eventoBase ? eventoParaActividad(eventoBase, fecha) : undefined;
  const recinto = listaRecintos.find((r) => r.id === fecha?.idRecinto);
  const rutaDetalle = rutaDetalleEvento(eventId, accessKey);
  const rutaReserva = rutaReservaActividad(eventId, dateId, accessKey);
  
  // Buscar el arreglo oficial versión final para esta fecha
  const arregloFinal = listaArreglos.find(
    (a) => a.idFechaEvento === dateId && a.idRecinto === fecha?.idRecinto && a.estado === 'version_final' && a.id === fecha?.idArregloFinal
  ) || listaArreglos.find((a) => a.idFechaEvento === dateId && a.idRecinto === fecha?.idRecinto && a.estado === 'version_final');

  // Estados del apartado
  const [asientoSeleccionado, setAsientoSeleccionado] = useState<ConfiguracionAsiento | null>(null);
  const [reservacionActiva, setReservacionActiva] = useState<Reservacion | null>(null);
  const [segundosRestantes, setSegundosRestantes] = useState<number | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [avisoReserva, setAvisoReserva] = useState<ReturnType<typeof avisoOperacionReserva> | null>(null);
  
  const accesoPrivado = evento?.visibilidad !== 'privado' ||
    (apiActiva && evento.accesoPorEnlace === true) ||
    Boolean(evento.claveAccesoPrivada && accessKey === evento.claveAccesoPrivada) ||
    usuarioActual?.id === evento.idOrganizador ||
    Boolean(usuarioActual?.roles.some((r) => r === 'subdireccion' || r === 'admin')) ||
    Boolean(usuarioActual?.eventosAsignadosStaff?.includes(evento.id)) ||
    Boolean(
      usuarioActual &&
        listaReservaciones.some(
          (r) =>
            r.idEvento === evento.id &&
            r.idUsuario === usuarioActual.id &&
            r.estado === 'confirmada',
        ),
    );
  const consultarCupo = apiActiva && !!evento && !!fecha && accesoPrivado &&
    !impedimentoParticipante(evento, usuarioActual) &&
    modalidadActividad(fecha, evento.modalidadAsistencia) !== 'libre' &&
    !impedimentoActividad(evento, fecha, listaBloqueos);
  const disponibilidad = useDisponibilidadTaquilla(consultarCupo, eventId, dateId);
  const operacionEnCurso = useRef(false);
  const operar = async (operacion: 'apartar' | 'confirmar', accion: () => Promise<void>) => {
    if (operacionEnCurso.current) return;
    operacionEnCurso.current = true;
    setAvisoReserva(null);
    setConfirmando(true);
    try {
      await accion();
    } catch {
      setAvisoReserva(avisoOperacionReserva(operacion, { codigoError: 'RESPUESTA_INVALIDA' }));
    } finally {
      operacionEnCurso.current = false;
      setConfirmando(false);
      disponibilidad.reconsultar();
    }
  };

  // CU-MT-04: confirmación de ingreso a la lista de espera
  const [modalEsperaAbierto, setModalEsperaAbierto] = useState(false);
  const [modalCancelarAbierto, setModalCancelarAbierto] = useState(false);
  const [cancelandoBoleto, setCancelandoBoleto] = useState(false);

  // Recuperar el apartado propio después de recargar o volver a la actividad.
  useEffect(() => {
    const propio = listaReservaciones.find(r => r.idUsuario === usuarioActual?.id &&
      r.idFechaEvento === dateId && r.estado === 'apartado_temporal' &&
      (r.tiempoExpiracionApartado || 0) > Date.now());
    if (!propio) return;
    setReservacionActiva(propio);
    setAsientoSeleccionado(arregloFinal?.asientos.find(a => a.id === propio.idAsiento) || null);
  }, [listaReservaciones, usuarioActual?.id, dateId, arregloFinal]);

  // Temporizador de 2 minutos (120s) para apartados temporales
  useEffect(() => {
    if (!reservacionActiva?.tiempoExpiracionApartado) {
      setSegundosRestantes(null);
      return;
    }

    const actualizarReloj = () => {
      const msRestantes = reservacionActiva.tiempoExpiracionApartado! - Date.now();
      if (msRestantes <= 0) {
        if (!apiActiva) liberarApartadoAsiento(reservacionActiva.id);
        disponibilidad.reconsultar();
        setSegundosRestantes(0);
        setReservacionActiva(null);
        setAsientoSeleccionado(null);

        const msgExpirado = obtenerMensaje('MSG-BOOKING-003');
        mostrarNotificacion(msgExpirado.titulo, msgExpirado.descripcion, msgExpirado.tipo);
      } else {
        setSegundosRestantes(Math.ceil(msRestantes / 1000));
      }
    };

    actualizarReloj();
    const intervalo = setInterval(actualizarReloj, 1000);
    return () => clearInterval(intervalo);
  }, [reservacionActiva, liberarApartadoAsiento, mostrarNotificacion, disponibilidad.reconsultar]);

  if (!evento || !fecha) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <EstadoVacio
          titulo="Actividad no disponible"
          descripcion="No se encontró la actividad solicitada dentro de este evento. Selecciónala desde su ficha."
          textoAccion="Volver al detalle del evento"
          alHacerAccion={() => navigate(volverA(rutaDetalle))}
        />
      </div>
    );
  }

  if (!accesoPrivado) {
    return <div className="max-w-4xl mx-auto px-4 py-16"><EstadoVacio titulo="Evento privado restringido" descripcion="Verifica la clave de acceso desde la ficha del evento para continuar." textoAccion="Verificar acceso" alHacerAccion={() => navigate(rutaDetalle)} /></div>;
  }

  const errorPermiso = impedimentoParticipante(evento, usuarioActual);
  if (errorPermiso) {
    const acceso = !usuarioActual?.estaActivo ? '/login' : usuarioActual.correoConfirmado !== true ? '/confirmar-correo' : undefined;
    return <div className="max-w-4xl mx-auto px-4 py-16"><EstadoVacio titulo={acceso === '/login' ? 'Inicia sesión para reservar' : acceso ? 'Confirma tu correo' : 'Público no permitido'} descripcion={errorPermiso} textoAccion={acceso === '/login' ? 'Iniciar sesión' : acceso ? 'Confirmar correo' : 'Regresar al evento'} alHacerAccion={() => navigate(acceso ? rutaAccesoConRegreso(acceso, rutaReserva) : volverA(rutaDetalle))} /></div>;
  }

  if (modalidadActividad(fecha, evento.modalidadAsistencia) === 'libre' || !apiActiva && modalidadActividad(fecha, evento.modalidadAsistencia) !== 'controlado') {
    return <div className="max-w-4xl mx-auto px-4 py-16"><EstadoVacio titulo="Esta actividad no requiere reservación" descripcion="Registra o cancela tu intención de asistencia desde la ficha del evento. No se genera boleto." textoAccion="Ver actividad" alHacerAccion={() => navigate(rutaDetalle)} /></div>;
  }

  const esSinMapa = modalidadActividad(fecha, evento.modalidadAsistencia) !== 'controlado';
  const faltaMapa = !esSinMapa && !arregloFinal?.asientos.length;
  const consultandoDisponibilidad = consultarCupo && !disponibilidad.datos && !disponibilidad.error;
  const seleccionEnPausa = consultandoDisponibilidad || !!disponibilidad.error;
  const capacidad = capacidadActividad(eventoBase!, fecha, { recintos: listaRecintos, arreglos: listaArreglos });
  const impedimento = impedimentoActividad(evento, fecha, listaBloqueos);
  if (impedimento) {
    const msg = obtenerMensaje('ERR-MT-02');
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <BotonRegresar destino="Volver al evento" alVolver={() => navigate(volverASeccion(rutaDetalle))} />
        <div className="bg-white border border-neutral-200 rounded-2xl p-6 shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-neutral-100 text-neutral-600 flex items-center justify-center mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-neutral-900">Actividad no disponible</h1>
          <p className="text-sm text-neutral-500 mt-1 mb-5">
             {nombreActividad(fecha)} · {describirActividad(fecha, recinto?.nombre)}
          </p>
          <AlertaMensaje
            tipo="advertencia"
            titulo={msg.titulo}
            mensaje={impedimento}
          />
        </div>
      </div>
    );
  }

  // Lista de asientos actualmente reservados u ocupados en esta fecha
  const reservacionConfirmadaUsuario = usuarioActual
    ? listaReservaciones.find(
        (r) =>
          r.idUsuario === usuarioActual.id &&
          r.idFechaEvento === dateId &&
          r.estado === 'confirmada',
      )
    : undefined;
  const esSoloVistaAfluencia = Boolean(reservacionConfirmadaUsuario);

  const idsAsientosReservadosBase = disponibilidad.datos?.ocupados ?? listaReservaciones
    .filter((r) => r.idFechaEvento === dateId && r.estado === 'confirmada' && r.idAsiento)
    .map((r) => r.idAsiento!);
  const idsAsientosReservados =
    esSoloVistaAfluencia && reservacionConfirmadaUsuario?.idAsiento
      ? idsAsientosReservadosBase.filter((id) => id !== reservacionConfirmadaUsuario.idAsiento)
      : idsAsientosReservadosBase;

  // Lista de asientos en apartado temporal por otros usuarios
  const idsAsientosApartados = disponibilidad.datos
    ? disponibilidad.datos.apartados.filter(id => id !== reservacionActiva?.idAsiento)
    : listaReservaciones
    .filter(
      (r) =>
        r.idFechaEvento === dateId &&
        r.estado === 'apartado_temporal' &&
        r.tiempoExpiracionApartado &&
        r.tiempoExpiracionApartado > Date.now() &&
        r.idUsuario !== usuarioActual?.id &&
        r.idAsiento
    )
    .map((r) => r.idAsiento!);

  const cupoAgotado = disponibilidad.datos?.disponibles === 0 && !reservacionActiva;
  const categoriasRemotas = disponibilidad.datos?.categorias;
  const asientosMapa = categoriasRemotas && arregloFinal ? arregloFinal.asientos.map(asiento => {
    const categoria = categoriasRemotas[asiento.id];
    return { ...asiento,
      categoria: categoria === 'vip' || categoria === 'staff' ? categoria : 'asistente' as const,
      estaBloqueado: categoria === 'bloqueado',
    };
  }) : arregloFinal?.asientos;
  const hayLugaresDisponibles = !cupoAgotado && (asientosMapa?.some((asiento) =>
    !asiento.estaBloqueado &&
    !asiento.estaEliminado &&
    asiento.categoria !== 'organizador' &&
    asiento.categoria !== 'staff' &&
    (!apiActiva || asiento.categoria !== 'vip') &&
    !idsAsientosReservados.includes(asiento.id) &&
    !idsAsientosApartados.includes(asiento.id)
  ) ?? true);

// Detección de cruce de horarios utilizando el dominio (ERR-MT-07)
  const obtenerConflicto = () => {
    if (!usuarioActual || !fecha) return null;
    const propuestaTemp = {
      id: reservacionActiva?.id || 'temp',
      idUsuario: usuarioActual.id,
      idEvento: eventId,
      idFechaEvento: dateId,
      estado: 'apartado_temporal',
    } as Reservacion;
    return obtenerConflictoReserva(propuestaTemp, listaReservaciones, listaEventos);
  };

  // Manejo de clic en un asiento del mapa
  const manejarSeleccionAsiento = async (asiento: ConfiguracionAsiento) => {
    if (!usuarioActual) {
      const msg = obtenerMensaje('ERR-TR-01');
      mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
      navigate(rutaAccesoConRegreso('/login', rutaReserva));
      return;
    }

    if (cupoAgotado || seleccionEnPausa) return;

    const yaTieneReservacionEnElDia = listaReservaciones.some(
      (reservacion) =>
        reservacion.idUsuario === usuarioActual.id &&
        reservacion.idFechaEvento === dateId &&
        reservacion.estado === 'confirmada'
    );

    if (yaTieneReservacionEnElDia) {
      const msg = obtenerMensaje('ERR-MT-06');
      setAvisoReserva(avisoOperacionReserva('apartar', { codigoError: 'RESERVA_EXISTENTE', error: msg.descripcion }));
      return;
    }

    // Verificación de empalme de horario (ERR-MT-07)
    const conflicto = obtenerConflicto();
    if (conflicto) {
      const mensaje = obtenerMensajeErrorCruce(conflicto);
      setAvisoReserva({ titulo: 'Cruce de horarios', mensaje });
      return;
    }

    // En modo API, /taquilla/apartados reemplaza el apartado previo atómicamente en una sola transacción.
    if (reservacionActiva && !apiActiva) {
      const liberacion = await liberarApartadoAsiento(reservacionActiva.id);
      if (liberacion && !liberacion.exito) {
        setAvisoReserva(avisoOperacionReserva('liberar', liberacion));
        return;
      }
      setReservacionActiva(null);
    }

    const resultado = (await apartarAsiento(
      evento.id,
      fecha.id,
      asiento.id,
      asiento.etiqueta,
      usuarioActual.id,
      usuarioActual.nombre,
      usuarioActual.correo
    ));

    if (resultado.exito && resultado.reservacion) {
      setAsientoSeleccionado(asiento);
      setReservacionActiva(resultado.reservacion);
    } else {
      if (!reservacionActiva) {
        setAsientoSeleccionado(null);
        setReservacionActiva(null);
      }
      setAvisoReserva(avisoOperacionReserva('apartar', resultado));
    }
  };

  const manejarLiberarApartado = async () => {
    if (!reservacionActiva) return;
    const liberacion = await liberarApartadoAsiento(reservacionActiva.id);
    if (liberacion && !liberacion.exito) {
      setAvisoReserva(avisoOperacionReserva('liberar', liberacion));
      return;
    }
    setReservacionActiva(null);
    setAsientoSeleccionado(null);
    setSegundosRestantes(null);
  };

  const mostrarFalloConfirmacion = (resultado: { error?: string; codigoError?: string }) => {
    if (resultado.codigoError === 'APARTADO_VENCIDO' || resultado.codigoError === 'APARTADO_NO_DISPONIBLE') {
      setReservacionActiva(null);
      setAsientoSeleccionado(null);
    }
    setAvisoReserva(avisoOperacionReserva('confirmar', resultado));
  };

  // Confirmar reservación con mapa
  const manejarConfirmacion = async () => {
    if (!reservacionActiva) return;
    const resultado = (await confirmarReservacion(reservacionActiva.id));

    if (resultado.exito) {
      const msg = obtenerMensaje('OK-MT-01', { día: nombreActividad(fecha) });
      mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
      navigate('/mis-reservaciones');
    } else {
      if (!apiActiva) {
        liberarApartadoAsiento(reservacionActiva.id);
        setAsientoSeleccionado(null);
        setReservacionActiva(null);
      }
      mostrarFalloConfirmacion(resultado);
    }
  };

  // Confirmar reservación directa sin mapa (Cupo General)
  const manejarConfirmacionGeneral = async () => {
    if (!usuarioActual) return;
    const conflicto = obtenerConflicto();
    if (conflicto) {
      const mensaje = obtenerMensajeErrorCruce(conflicto);
      setAvisoReserva({ titulo: 'Cruce de horarios', mensaje });
      return;
    }

    const lugaresOcupados = listaReservaciones.filter(
      (reservacion) =>
        reservacion.idEvento === eventId && reservacion.idFechaEvento === dateId &&
        reservacion.estado === 'confirmada'
    ).length;

    if (cupoAgotado || (!apiActiva && lugaresOcupados >= capacidad)) {
      setAvisoReserva(avisoOperacionReserva('apartar', { codigoError: 'CUPO_AGOTADO', error: obtenerMensaje('ERR-MT-03').descripcion }));
      return;
    }

    const yaTieneReservacionEnElDia = listaReservaciones.some(
      (reservacion) =>
        reservacion.idUsuario === usuarioActual.id &&
        reservacion.idFechaEvento === dateId &&
        reservacion.estado === 'confirmada'
    );

    if (yaTieneReservacionEnElDia) {
      const msg = obtenerMensaje('ERR-MT-06');
      setAvisoReserva(avisoOperacionReserva('apartar', { codigoError: 'RESERVA_EXISTENTE', error: msg.descripcion }));
      return;
    }

    if (reservacionActiva && (reservacionActiva.tiempoExpiracionApartado || 0) > Date.now()) {
      const confirmacion = await confirmarReservacion(reservacionActiva.id);
      if (confirmacion.exito) {
        const msg = obtenerMensaje('OK-MT-01', { día: nombreActividad(fecha) });
        mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
        navigate('/mis-reservaciones');
      } else mostrarFalloConfirmacion(confirmacion);
      return;
    }

    const resultadoApartado = (await apartarAsiento(
      evento.id,
      fecha.id,
      `gen-${Date.now()}`,
      'Cupo General',
      usuarioActual.id,
      usuarioActual.nombre,
      usuarioActual.correo
    ));

    if (resultadoApartado.exito && resultadoApartado.reservacion) {
      setReservacionActiva(resultadoApartado.reservacion);
      const confirmacion = (await confirmarReservacion(resultadoApartado.reservacion.id));
      
      if (confirmacion.exito) {
        const msg = obtenerMensaje('OK-MT-01', { día: nombreActividad(fecha) });
        mostrarNotificacion(msg.titulo, msg.descripcion, msg.tipo);
        navigate('/mis-reservaciones');
      } else {
        mostrarFalloConfirmacion(confirmacion);
      }
    } else {
      setAvisoReserva(avisoOperacionReserva('apartar_cupo', resultadoApartado));
    }
  };

  const formatoTiempo = (segundosTotales: number) => {
    const m = Math.floor(segundosTotales / 60);
    const s = segundosTotales % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };


  return (
    <div data-interfaz="UI-40" tabIndex={-1} className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Botón Volver */}
      <BotonRegresar destino="Volver al evento" alVolver={() => navigate(volverASeccion(rutaDetalle))} />

      {/* Cabecera de la Taquilla */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 shadow-xs mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-bold text-[#7a132b] uppercase tracking-wider">
              {esSinMapa ? 'Taquilla Digital ESCOM — Reservación de Cupo General' : 'Taquilla Digital ESCOM — Selección de Asiento'}
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-neutral-900 mt-0.5">
              {evento.titulo}
            </h1>
            <p className="text-xs text-neutral-500 mt-1">
              Actividad: <span className="font-semibold text-neutral-800">{nombreActividad(fecha)}</span> · {describirActividad(fecha, recinto?.nombre)}
            </p>
            <p className="text-xs text-neutral-500 mt-2">Aforo de esta actividad: {capacidad} personas. {REGLA_INGRESO_ACTIVIDAD}</p>
          </div>


        </div>
      </div>

      {avisoReserva && (
        <div className="mb-6">
          <AvisoResultado tipo="advertencia" titulo={avisoReserva.titulo}
            mensaje={avisoReserva.mensaje} alCerrar={() => setAvisoReserva(null)} />
        </div>
      )}

      {consultandoDisponibilidad && (
        <p role="status" className="mb-6 rounded-xl border border-neutral-200 bg-white p-4 text-sm">Consultando lugares y cupo disponibles…</p>
      )}
      {disponibilidad.error && (
        <div role="status" className="mb-6 rounded-xl border border-neutral-200 bg-white p-4 text-sm">
          <p className="font-semibold">No se pudo verificar la disponibilidad</p>
          <p className="mt-1">{disponibilidad.error}</p>
          <button type="button" className="mt-2 font-semibold underline" onClick={disponibilidad.reconsultar}>Volver a consultar</button>
        </div>
      )}

      {!seleccionEnPausa && avisoReserva?.titulo !== 'Cupo agotado' && (cupoAgotado || (!esSinMapa && !faltaMapa && !hayLugaresDisponibles)) && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4 text-sm">
          <div>
            <p className="font-semibold">{cupoAgotado ? 'Cupo agotado' : 'Sin lugares para reservar'}</p>
            <p>{cupoAgotado ? 'La actividad alcanzó su capacidad. Si se libera un cupo, aparecerá aquí.' : 'Los lugares para asistentes están apartados, ocupados o fuera de servicio.'}</p>
          </div>
          {!apiActiva && <button type="button" onClick={() => setModalEsperaAbierto(true)} className="boton-primario px-3 py-2 text-xs font-semibold">
            Unirme a la lista de espera
          </button>}
        </div>
      )}

      {apiActiva && evento.visibilidad === 'publico' && usuarioActual?.correoConfirmado && (
        <AvisoCupo key={usuarioActual.id + ':' + dateId} actividad={dateId}
          agotado={!seleccionEnPausa && avisoReserva?.titulo !== 'Cupo agotado' && (cupoAgotado || (!esSinMapa && !faltaMapa && !hayLugaresDisponibles))} />
      )}

      {/* Modal de Confirmación para Lista de Espera */}
      <ModalListaEspera
        estaAbierto={!apiActiva && modalEsperaAbierto}
        variante="confirmar_ingreso"
        evento={evento.titulo}
        dia={nombreActividad(fecha)}
        horario={`${fecha.horaInicio} a ${fecha.horaFin} hrs`}
        alCerrar={() => setModalEsperaAbierto(false)}
        alConfirmar={() => {
          setModalEsperaAbierto(false);
          if (!usuarioActual) return;
          const resultado = unirseAListaDeEspera(
            evento.id,
            fecha.id,
            usuarioActual.id,
            usuarioActual.nombre,
            usuarioActual.correo,
            usuarioActual.roles,
            usuarioActual.correoConfirmado
          );
          if (!resultado.exito) {
            mostrarNotificacion('No se pudo ingresar a la lista', resultado.error || 'Actualiza la página e inténtalo de nuevo.', 'error');
            return;
          }
          const msgOk = obtenerMensaje('OK-MT-03');
          mostrarNotificacion(msgOk.titulo, msgOk.descripcion, msgOk.tipo);
          navigate('/mis-reservaciones');
        }}
      />

      {reservacionActiva && segundosRestantes !== null && !esSoloVistaAfluencia && (
        <div
          role="region"
          aria-label="Apartado temporal activo"
          className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-2 border-[#7a132b]/35 bg-[#7a132b]/5 p-4 shadow-xs lg:hidden"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#7a132b] px-3 py-1.5 font-mono text-sm font-black tabular-nums text-white shrink-0">
              <Clock className="w-4 h-4" />
              {formatoTiempo(segundosRestantes)}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-neutral-900">
                Lugar apartado:{' '}
                <span className="text-[#7a132b]">
                  {esSinMapa
                    ? 'Cupo General'
                    : recinto?.tipo === 'laboratorio'
                      ? `Estación ${asientoSeleccionado?.etiqueta || reservacionActiva.etiquetaAsiento || ''}`
                      : asientoSeleccionado
                        ? `Fila ${asientoSeleccionado.fila}, Butaca ${asientoSeleccionado.numero}`
                        : reservacionActiva.etiquetaAsiento || 'Seleccionado'}
                </span>
              </p>
              <p className="text-xs text-neutral-600">
                Confirma ahora para generar tu boleto QR, o toca otro asiento libre en el mapa para cambiar.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={confirmando}
              onClick={() => void operar('apartar', manejarLiberarApartado)}
              className="px-3.5 py-2.5 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-bold text-neutral-700 cursor-pointer disabled:opacity-50"
            >
              Liberar lugar
            </button>
            <button
              type="button"
              disabled={confirmando || (esSinMapa && !reservacionActiva && (cupoAgotado || seleccionEnPausa))}
              onClick={() => void operar('confirmar', esSinMapa ? manejarConfirmacionGeneral : manejarConfirmacion)}
              className="px-4 py-2.5 rounded-xl bg-[#7a132b] hover:bg-[#630f23] text-xs font-bold text-white shadow-xs cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <CheckCircle className="w-4 h-4" />
              <span>{confirmando ? 'Confirmando…' : 'Confirmar mi reservación'}</span>
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] gap-6">
        
        {/* Mapa Interactivo o Contenedor de Cupo General */}
        <div className="min-w-0">
          {esSinMapa ? (
            <div className="bg-white rounded-2xl border border-neutral-200 p-8 flex flex-col items-center justify-center h-full min-h-[400px]">
               <div className="w-16 h-16 bg-neutral-50 border border-neutral-100 rounded-full flex items-center justify-center mb-4">
                 <Users className="w-8 h-8 text-neutral-400" />
               </div>
               <h3 className="text-lg font-bold text-neutral-900">Modalidad de Cupo General</h3>
               {!seleccionEnPausa && disponibilidad.datos && disponibilidad.datos.disponibles > 0 && <p className="mt-2 font-semibold text-neutral-800">
                 Cupos libres: {disponibilidad.datos.disponibles}
               </p>}
               <p className="text-sm text-neutral-500 text-center max-w-md mt-2">
                 Esta actividad tiene aforo controlado y no requiere selección de butaca en un mapa. Al confirmar, el sistema comprobará la disponibilidad del recinto para esta actividad.
               </p>
            </div>
          ) : faltaMapa ? (
            <EstadoVacio titulo="Plano de lugares no disponible"
              descripcion="Esta actividad requiere un lugar asignado. Vuelve al evento para consultar sus actividades." />
          ) : (
            <MapaAsientos
              asientos={asientosMapa ?? []}
              modo="asistente"
              tipoRecinto={recinto?.tipo}
              permitirVip={!apiActiva}
              idAsientoSeleccionado={esSoloVistaAfluencia ? reservacionConfirmadaUsuario?.idAsiento : asientoSeleccionado?.id}
              idsAsientosApartados={idsAsientosApartados}
              idsAsientosReservados={idsAsientosReservados}
              reservaDeshabilitada={esSoloVistaAfluencia || confirmando || seleccionEnPausa || cupoAgotado}
              motivoSoloVista={esSoloVistaAfluencia ? 'Ya tienes un boleto confirmado (solo consulta de afluencia)' : undefined}
              alSeleccionarAsiento={asiento => void operar('apartar', () => manejarSeleccionAsiento(asiento))}
              permiteEliminar={recinto?.permiteEliminarAsientos}
            />
          )}
        </div>

        {/* Panel Lateral de Resumen y Confirmación */}
        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs">
            <h3 className="text-sm font-bold text-neutral-900 mb-3 flex items-center gap-2">
              <Ticket className="w-4 h-4 text-[#7a132b]" />
              <span>Resumen de tu Reservación</span>
            </h3>

            {reservacionActiva && segundosRestantes !== null && (
              <div className="mb-5 flex items-center gap-4 rounded-2xl bg-neutral-50 p-4">
                <div className="relative h-24 w-24 shrink-0" role="timer" aria-label={`Tiempo para confirmar: ${formatoTiempo(segundosRestantes)}`}>
                  <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
                    <circle cx="50" cy="50" r="43" fill="none" stroke="#e5e5e5" strokeWidth="6" />
                    <circle cx="50" cy="50" r="43" fill="none" stroke={segundosRestantes <= 30 ? '#b45309' : '#7a132b'} strokeWidth="6" strokeLinecap="round" strokeDasharray={2 * Math.PI * 43} strokeDashoffset={2 * Math.PI * 43 * (1 - Math.min(120, Math.max(0, segundosRestantes)) / 120)} />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center font-mono text-xl font-bold tabular-nums text-neutral-900">{formatoTiempo(segundosRestantes)}</span>
                </div>
                <div><p className="text-sm font-semibold text-neutral-900">Tu lugar está apartado</p><p className="mt-1 text-xs leading-5 text-neutral-600">Confirma antes de que termine el tiempo. Al vencer, vuelve a estar disponible.</p></div>
              </div>
            )}

            {esSoloVistaAfluencia && reservacionConfirmadaUsuario ? (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-[#7a132b]/8 border border-[#7a132b]/25">
                  <div className="text-[11px] font-semibold text-[#7a132b]">
                    Tu lugar confirmado
                  </div>
                  <div className="text-xl font-bold font-mono text-[#7a132b] mt-0.5">
                    {esSinMapa
                      ? 'Cupo General'
                      : (() => {
                          const propio = asientosMapa?.find((a) => a.id === reservacionConfirmadaUsuario.idAsiento);
                          if (recinto?.tipo === 'laboratorio') {
                            return `Estación ${propio?.etiqueta || reservacionConfirmadaUsuario.etiquetaAsiento || 'asignada'}`;
                          }
                          return propio
                            ? `Fila ${propio.fila}, Butaca ${propio.numero}`
                            : reservacionConfirmadaUsuario.etiquetaAsiento || 'Lugar asignado';
                        })()}
                  </div>
                  <p className="text-[11px] text-neutral-600 mt-1.5 leading-relaxed">
                    Estás consultando la afluencia en tiempo real. Tu lugar aparece resaltado y los demás lugares permanecen bloqueados mientras tu boleto siga activo.
                  </p>
                </div>

                {!seleccionEnPausa && disponibilidad.datos && (
                  <div className="flex justify-between border-t border-neutral-100 pt-3 text-neutral-600">
                    <span>Lugares libres en la sala:</span>
                    <span className="font-bold text-neutral-900">{disponibilidad.datos.disponibles}</span>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/mis-reservaciones')}
                    className="w-full py-2.5 bg-[#7a132b] hover:bg-[#630f23] text-white rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Ticket className="w-4 h-4" />
                    <span>Ver mi boleto / QR</span>
                  </button>
                  <button
                    type="button"
                    disabled={cancelandoBoleto}
                    onClick={() => setModalCancelarAbierto(true)}
                    className="w-full py-2.5 bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    Cancelar boleto para elegir otro lugar
                  </button>
                </div>
              </div>
            ) : asientoSeleccionado || esSinMapa ? (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-[#7a132b]/5 border border-[#7a132b]/20">
                  <div className="text-[11px] text-neutral-500">
                    {esSinMapa
                      ? 'Tipo de Acceso'
                      : recinto?.tipo === 'laboratorio'
                        ? 'Estación Seleccionada'
                        : 'Asiento Seleccionado'}
                  </div>
                  <div className="text-xl font-bold font-mono text-[#7a132b] mt-0.5">
                    {esSinMapa
                      ? 'Cupo General'
                      : recinto?.tipo === 'laboratorio'
                        ? `Estación ${asientoSeleccionado?.etiqueta || `PC${asientoSeleccionado?.numero}`}`
                        : `Fila ${asientoSeleccionado?.fila}, Butaca ${asientoSeleccionado?.numero}`}
                  </div>
                  <div className="text-[11px] text-neutral-600 mt-1 capitalize">
                    Categoría: <span className="font-semibold">{esSinMapa ? 'General' : asientoSeleccionado?.categoria}</span>
                  </div>
                </div>

                <div className="space-y-2 border-t border-neutral-100 pt-3 text-neutral-600">
                  <div className="flex justify-between">
                    <span>Asistente registrado:</span>
                    <span className="font-semibold text-neutral-900">{usuarioActual?.nombre || 'Asistente'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Correo de tu cuenta:</span>
                    <span className="font-semibold text-neutral-900 truncate max-w-[170px]">{usuarioActual?.correo || 'correo@ipn.mx'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Costo del boleto:</span>
                    <span className="font-bold text-emerald-600">Sin costo</span>
                  </div>
                </div>

                <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl text-[11px] text-neutral-500 leading-snug">
                  Este es un servicio institucional de ESCOM. No se solicita tarjeta bancaria ni cobros por servicio.
                </div>

                <button
                  type="button"
                  disabled={confirmando || (esSinMapa && !reservacionActiva && (cupoAgotado || seleccionEnPausa))}
                  onClick={() => void operar('confirmar', esSinMapa ? manejarConfirmacionGeneral : manejarConfirmacion)}
                  className="w-full py-3 bg-[#7a132b] hover:bg-[#630f23] text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center justify-center gap-2"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>{confirmando ? 'Procesando reservación…' : 'Confirmar mi reservación'}</span>
                </button>
                {reservacionActiva && !esSinMapa && (
                  <button
                    type="button"
                    disabled={confirmando}
                    onClick={() => void operar('apartar', manejarLiberarApartado)}
                    className="w-full py-2.5 bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 rounded-xl text-xs font-semibold transition-all cursor-pointer disabled:opacity-50"
                  >
                    Liberar lugar apartado
                  </button>
                )}
              </div>
            ) : (
              <div className="text-center py-8 text-neutral-400">
                <Ticket className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-xs">{faltaMapa || seleccionEnPausa || !hayLugaresDisponibles ? 'Podrás elegir un lugar cuando esté disponible para reservar.' : 'Elige un lugar libre en el mapa para apartarlo.'}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal de confirmación para cancelar boleto y liberar lugar */}
      <VentanaModal
        estaAbierto={modalCancelarAbierto && Boolean(reservacionConfirmadaUsuario)}
        titulo="Cancelar tu boleto"
        subtitulo={evento.titulo}
        anchoMaximo="md"
        alCerrar={() => {
          if (!cancelandoBoleto) setModalCancelarAbierto(false);
        }}
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 leading-relaxed">
            Al confirmar, tu lugar actual quedará libre de inmediato y podrás seleccionar otro asiento disponible en el mapa.
          </p>
          <div className="flex justify-end gap-2.5 pt-2 border-t border-neutral-100">
            <button
              type="button"
              disabled={cancelandoBoleto}
              onClick={() => setModalCancelarAbierto(false)}
              className="rounded-xl border border-neutral-200 px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 cursor-pointer"
            >
              Conservar boleto
            </button>
            <button
              type="button"
              disabled={cancelandoBoleto}
              onClick={async () => {
                if (!reservacionConfirmadaUsuario || !usuarioActual) return;
                setCancelandoBoleto(true);
                try {
                  const res = await cancelarReservacion(
                    reservacionConfirmadaUsuario.id,
                    usuarioActual.id,
                    'Cancelación voluntaria para cambiar de lugar',
                  );
                  if (!res.exito) {
                    setAvisoReserva({
                      titulo: 'No fue posible cancelar tu boleto',
                      mensaje: res.error || 'Revisa el plazo de cancelación o inténtalo de nuevo.',
                    });
                  } else {
                    setAsientoSeleccionado(null);
                    setReservacionActiva(null);
                    mostrarNotificacion(
                      'Boleto cancelado',
                      'Tu lugar se liberó. Ahora puedes seleccionar otro asiento disponible.',
                      'exito',
                    );
                    disponibilidad.reconsultar();
                  }
                } finally {
                  setCancelandoBoleto(false);
                  setModalCancelarAbierto(false);
                }
              }}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              {cancelandoBoleto ? 'Cancelando…' : 'Sí, cancelar boleto'}
            </button>
          </div>
        </div>
      </VentanaModal>
    </div>
  );
};

export default SeleccionAsientoPagina;
