import { EncabezadoPagina } from "../componentes/ui/EncabezadoPagina";
import { BotonRegresar } from "../componentes/ui/BotonRegresar";
import { aforoActividad, nombreActividad } from '../dominio/actividades';
import { agruparActividadesPorDia, describirActividad, etiquetaOpcionActividad } from '../dominio/presentacionActividad';
import { volverASeccion } from '../dominio/navegacion';
import React, { useEffect, useState } from 'react';
import { Users, CheckCircle, Clock, MapPin, RefreshCw } from 'lucide-react';
import { useDatos } from '../contextos/DatosContexto';
import { MapaAsientos } from '../componentes/asientos/MapaAsientos';
import { EstadoVacio } from '../componentes/ui/EstadoVacio';
import { useAutenticacion } from '../contextos/AutenticacionContexto';
import { obtenerContextoOcupacion, reglaMonitorActividad, resumirOcupacion } from '../dominio/ocupacion';

interface PropiedadesOcupabilidadVivo {
  navigate: (ruta: string) => void;
  initialEventId?: string;
  initialDateId?: string;
}

export const OcupabilidadVivoPagina: React.FC<PropiedadesOcupabilidadVivo> = ({
  navigate,
  initialEventId,
  initialDateId
}) => {
  const { listaEventos, listaArreglos, listaBoletos, listaReservaciones, listaRecintos } = useDatos();
  const { usuarioActual } = useAutenticacion();

  // Seleccionar evento y fecha
  const contextoInicial = obtenerContextoOcupacion(listaEventos, usuarioActual, initialEventId, initialDateId);

  const [idEventoSeleccionado, setIdEventoSeleccionado] = useState<string>(() => {
    return initialEventId || contextoInicial.evento?.id || '';
  });


  const [idFechaSeleccionada, setIdFechaSeleccionada] = useState<string>(() => {
    return initialDateId || contextoInicial.fecha?.id || '';
  });
  const { eventosPermitidos, evento: eventoSeleccionado, fecha: fechaSeleccionada } = obtenerContextoOcupacion(listaEventos, usuarioActual, idEventoSeleccionado, idFechaSeleccionada);

  // Sincronizar los parámetros de la ruta con los selectores cuando el monitor
  // se abre desde otro caso de uso sin desmontar la página.
  useEffect(() => {
    const contexto = obtenerContextoOcupacion(listaEventos, usuarioActual, initialEventId, initialDateId);
    const eventoInicial = initialEventId || contexto.evento?.id || '';
    const fechaInicial = initialDateId || contexto.fecha?.id || '';

    setIdEventoSeleccionado((actual) => (actual === eventoInicial ? actual : eventoInicial));
    setIdFechaSeleccionada((actual) => (actual === fechaInicial ? actual : fechaInicial));
  }, [initialEventId, initialDateId, listaEventos, usuarioActual]);
  const recinto = listaRecintos.find((r) => r.id === fechaSeleccionada?.idRecinto);

  const arregloFinal = listaArreglos.find(
    (a) => a.idFechaEvento === fechaSeleccionada?.id && a.estado === 'version_final'
  );

  if (!eventoSeleccionado || !fechaSeleccionada) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <EstadoVacio
          titulo={!eventoSeleccionado ? 'Evento no disponible para tu cuenta' : 'Actividad no disponible'}
          descripcion={!eventoSeleccionado ? 'Consulta únicamente tus eventos o los asignados a tu cuenta de personal de acceso.' : 'La actividad solicitada no pertenece al evento seleccionado.'}
          textoAccion="Volver al escáner"
          alHacerAccion={() => navigate('/staff')}
        />
      </div>
    );
  }

  // El conteo de personas con entrada es independiente del coloreado del mapa:
  // una entrada válida sin butaca cuenta en el total y no se dibuja en el mapa.
  const { totalIngresados, ingresadosSinButaca, totalConAcceso: totalReservados, idsAsientosCheckIn, idsAsientosReservados } = resumirOcupacion({
    idActividad: fechaSeleccionada.id,
    boletos: listaBoletos,
    reservaciones: listaReservaciones,
    asientos: arregloFinal?.asientos,
  });
  const regla = reglaMonitorActividad(eventoSeleccionado, fechaSeleccionada, Boolean(arregloFinal));
  const indiceActividad = Math.max(0, eventoSeleccionado.fechas.findIndex((f) => f.id === fechaSeleccionada.id));
  const nombreRecinto = (idRecinto?: string) => listaRecintos.find((r) => r.id === idRecinto)?.nombre;
  const aforo = aforoActividad(fechaSeleccionada,eventoSeleccionado.aforoMaximo) ?? arregloFinal?.totalAsientos ?? recinto?.capacidad ?? 0;
  const porcentajeOcupacion = aforo > 0
    ? Math.round((totalIngresados / aforo) * 100)
    : 0;

  return (
    <div className="max-w-7xl mx-auto overflow-x-hidden px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Botón Volver */}
      <BotonRegresar destino="Volver al control de acceso" alVolver={() => navigate(volverASeccion('/staff'))} />

      <EncabezadoPagina titulo="Ocupación de lugares"
        descripcion={<><strong>{nombreActividad(fechaSeleccionada, indiceActividad)}</strong> · {describirActividad(fechaSeleccionada, recinto?.nombre)}</>} />
      <div className="mb-6 rounded-2xl border border-neutral-200 bg-white p-4">
        {/* Selectores de Evento y Fecha */}
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <select
            aria-label="Evento para consultar ocupación"
            value={eventoSeleccionado.id}
            onChange={(e) => {
              const ev = eventosPermitidos.find(item => item.id === e.target.value);
              if (!ev) return;
              setIdEventoSeleccionado(ev.id);
              setIdFechaSeleccionada(ev.fechas[0]?.id || '');
              navigate('/staff/ocupacion?eventId=' + encodeURIComponent(ev.id) + '&dateId=' + encodeURIComponent(ev.fechas[0]?.id || ''));
            }}
            className="w-full max-w-full min-w-0 sm:w-auto px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-xl text-xs text-neutral-800 focus:outline-none"
          >
            {eventosPermitidos.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.titulo}
              </option>
            ))}
          </select>

          {eventoSeleccionado.fechas.length > 1 && (
            <select
              aria-label="Actividad para consultar ocupación"
              value={idFechaSeleccionada}
              onChange={(e) => {
                if (!eventoSeleccionado.fechas.some(dia => dia.id === e.target.value)) return;
                setIdFechaSeleccionada(e.target.value);
                navigate('/staff/ocupacion?eventId=' + encodeURIComponent(eventoSeleccionado.id) + '&dateId=' + encodeURIComponent(e.target.value));
              }}
              className="w-full max-w-full min-w-0 sm:w-auto px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-xl text-xs text-neutral-800 focus:outline-none"
            >
              {agruparActividadesPorDia(eventoSeleccionado.fechas).map((dia) => (
                <optgroup key={dia.fecha} label={dia.etiqueta}>
                  {dia.actividades.map(({ actividad, indice }) => (
                    <option key={actividad.id} value={actividad.id}>
                      {etiquetaOpcionActividad(actividad, indice, nombreRecinto(actividad.idRecinto))}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
        </div>
      </div>

      {regla.tipo === 'sin_control' ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{regla.mensaje}</p> : <>
      {/* Tarjetas de Métricas de Acceso en Vivo */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <div className="bg-white p-4 rounded-2xl border border-neutral-200 text-center shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">
            Entradas registradas
          </span>
          <div className="text-2xl font-black text-emerald-700 mt-1">{totalIngresados}</div>
          <span className="text-[11px] text-neutral-400 mt-0.5 block">{porcentajeOcupacion}% de aforo{ingresadosSinButaca > 0 ? ` · ${ingresadosSinButaca} sin butaca` : ''}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-neutral-200 text-center shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600 block">
            Accesos reservados
          </span>
          <div className="text-2xl font-black text-sky-700 mt-1">{totalReservados}</div>
          <span className="text-[11px] text-neutral-400 mt-0.5 block">Personas con acceso a esta actividad</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-neutral-200 text-center shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block">
            Por Llegar
          </span>
          <div className="text-2xl font-black text-neutral-800 mt-1">
            {Math.max(0, totalReservados - totalIngresados)}
          </div>
          <span className="text-[11px] text-neutral-400 mt-0.5 block">Reservados sin entrada registrada</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-neutral-200 text-center shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
            Capacidad Total
          </span>
          <div className="text-2xl font-black text-neutral-900 mt-1">{aforo}</div>
          <span className="text-[11px] text-neutral-400 mt-0.5 block">Cupo de la actividad</span>
        </div>
      </div>

      {/* Componente del Mapa en Modo Ocupación */}
      <p className="mb-3 text-xs text-neutral-600">{regla.mensaje}</p>
      {regla.tipo === 'mapa' && arregloFinal && <MapaAsientos
        asientos={arregloFinal.asientos}
        modo="ocupacion"
        tipoRecinto={recinto?.tipo}
        idsAsientosCheckIn={idsAsientosCheckIn}
        idsAsientosReservados={idsAsientosReservados}
        permiteEliminar={recinto?.permiteEliminarAsientos}
      />}
      </>}
    </div>
  );
};
