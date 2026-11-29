import React from 'react';

/**
 * Catálogo único de nombres y colores del mapa de lugares.
 * Lo usan la reserva (modo asistente), la edición y distribución (modo editor)
 * y la ocupación en vivo, para que un mismo estado se vea y se llame igual.
 */
export type EstadoLugar =
  | 'disponible'
  | 'seleccion'
  | 'apartado'
  | 'vip'
  | 'organizador'
  | 'staff'
  | 'interno'
  | 'ocupado'
  | 'presente'
  | 'bloqueado'
  | 'suprimido';

interface DefinicionEstado {
  /** Nombre visible en la leyenda, el texto de ayuda y las herramientas. */
  nombre: string;
  /** Colores base del lugar y de su muestra en la leyenda. */
  colores: string;
}

export const ESTADOS_LUGAR: Record<EstadoLugar, DefinicionEstado> = {
  disponible: { nombre: 'Disponible', colores: 'bg-white border-neutral-300 text-neutral-800' },
  seleccion: { nombre: 'Tu selección', colores: 'bg-[#7a132b] border-[#7a132b] text-white' },
  apartado: { nombre: 'Apartado (2 min)', colores: 'bg-orange-100 border-orange-400 text-orange-900' },
  vip: { nombre: '★ VIP', colores: 'bg-amber-100 border-amber-400 text-amber-900' },
  organizador: { nombre: 'Comité / Docente', colores: 'bg-indigo-100 border-indigo-400 text-indigo-900' },
  staff: { nombre: 'Staff técnico', colores: 'bg-purple-100 border-purple-400 text-purple-900' },
  interno: { nombre: 'Uso interno', colores: 'bg-neutral-200 border-neutral-300 text-neutral-500' },
  ocupado: { nombre: 'Ocupado', colores: 'bg-sky-100 border-sky-300 text-sky-800' },
  presente: { nombre: 'Presente en sala', colores: 'bg-emerald-600 border-emerald-600 text-white' },
  bloqueado: { nombre: 'Bloqueado', colores: 'bg-neutral-100 border-neutral-300 text-neutral-400' },
  suprimido: { nombre: 'Módulo suprimido', colores: 'bg-neutral-50 border-dashed border-neutral-300 text-neutral-300' },
};

export const nombreEstado = (estado: EstadoLugar) => ESTADOS_LUGAR[estado].nombre;
export const coloresEstado = (estado: EstadoLugar) => ESTADOS_LUGAR[estado].colores;

export type ModoMapa = 'asistente' | 'editor' | 'ocupacion';

export interface ContextoLeyenda {
  esAuditorio?: boolean;
  esSalaModular?: boolean;
  /** Hay lugares de comité o staff que el público no puede reservar. */
  hayUsoInterno?: boolean;
  hayBloqueados?: boolean;
  /** Para el editor remoto: la categoría Comité / Docente no existe en la base de datos. */
  ocultarOrganizador?: boolean;
  /** Para el editor remoto: lugares ya ocupados que no se pueden editar. */
  mostrarOcupado?: boolean;
}

/** Estados que explica la leyenda de cada vista, siempre en el mismo orden. */
export function estadosLeyenda(modo: ModoMapa, contexto: ContextoLeyenda = {}): EstadoLugar[] {
  const { esAuditorio, esSalaModular, hayUsoInterno, hayBloqueados, ocultarOrganizador, mostrarOcupado } = contexto;
  if (modo === 'asistente') {
    return [
      'disponible',
      'seleccion',
      'apartado',
      'vip',
      ...(hayUsoInterno ? (['interno'] as const) : []),
      'ocupado',
      'bloqueado',
    ];
  }
  if (modo === 'ocupacion') {
    return ['disponible', 'ocupado', 'presente', ...(hayBloqueados ? (['bloqueado'] as const) : [])];
  }
  return [
    'disponible',
    'vip',
    // En el auditorio la categoría organizador solo conserva reservas internas anteriores.
    ...(ocultarOrganizador ? [] : esAuditorio ? (hayUsoInterno ? (['interno'] as const) : []) : (['organizador'] as const)),
    'staff',
    ...(mostrarOcupado ? (['ocupado'] as const) : []),
    'bloqueado',
    ...(esSalaModular ? (['suprimido'] as const) : []),
  ];
}

/** Muestra de color de la leyenda: misma forma y colores que el lugar en el mapa. */
export function MuestraEstado({ estado }: { estado: EstadoLugar }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex w-3.5 h-3.5 shrink-0 items-center justify-center rounded border text-[8px] font-bold leading-none ${coloresEstado(estado)} ${
        estado === 'apartado' ? 'animate-pulse' : ''
      }`}
    >
      {estado === 'bloqueado' ? '✕' : ''}
    </span>
  );
}

export function LeyendaMapa({ estados, className = '' }: { estados: EstadoLugar[]; className?: string }) {
  return (
    <ul
      aria-label="Simbología del mapa"
      className={`flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-neutral-700 ${className}`}
    >
      {estados.map((estado) => (
        <li key={estado} className="flex items-center gap-1.5">
          <MuestraEstado estado={estado} />
          <span className={estado === 'seleccion' ? 'font-semibold text-neutral-900' : ''}>{nombreEstado(estado)}</span>
        </li>
      ))}
    </ul>
  );
}
