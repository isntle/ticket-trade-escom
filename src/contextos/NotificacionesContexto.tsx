import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { CheckCircle2, AlertCircle, Info, X, XCircle } from 'lucide-react';
import { textoParaUsuario } from '../utilidades/textoParaUsuario.js';

export type TipoNotificacion = 'exito' | 'advertencia' | 'error' | 'informacion';

export interface ElementoNotificacion {
  id: string;
  titulo: string;
  mensaje: string;
  tipo: TipoNotificacion;
  duracionMs?: number;
}

interface ContextoNotificacionesTipo {
  mostrarNotificacion: (
    titulo: string,
    mensaje: string,
    tipo?: TipoNotificacion,
    duracionMs?: number
  ) => void;
  eliminarNotificacion: (id: string) => void;
}

const ContextoNotificaciones = createContext<ContextoNotificacionesTipo | undefined>(undefined);

const DURACION_DEFECTO: Record<TipoNotificacion, number> = {
  exito: 4500,
  informacion: 5000,
  advertencia: 6500,
  error: 8500,
};

const ESTILOS_TOAST: Record<
  TipoNotificacion,
  { borde: string; iconoFondo: string; iconoColor: string }
> = {
  exito: {
    borde: 'border-emerald-200',
    iconoFondo: 'bg-emerald-50',
    iconoColor: 'text-emerald-700',
  },
  advertencia: {
    borde: 'border-amber-200',
    iconoFondo: 'bg-amber-50',
    iconoColor: 'text-amber-700',
  },
  error: {
    borde: 'border-rose-200',
    iconoFondo: 'bg-rose-50',
    iconoColor: 'text-rose-700',
  },
  informacion: {
    borde: 'border-neutral-200',
    iconoFondo: 'bg-[#7a132b]/[0.07]',
    iconoColor: 'text-[#7a132b]',
  },
};

const ICONOS_TOAST = {
  exito: CheckCircle2,
  advertencia: AlertCircle,
  error: XCircle,
  informacion: Info,
};

const TarjetaToast: React.FC<{
  item: ElementoNotificacion;
  alCerrar: (id: string) => void;
}> = ({ item, alCerrar }) => {
  const [pausado, setPausado] = useState(false);
  const tiempoMs = item.duracionMs ?? DURACION_DEFECTO[item.tipo];
  const cierreRef = useRef(alCerrar);
  cierreRef.current = alCerrar;

  useEffect(() => {
    if (pausado || tiempoMs <= 0) return;
    const temporizador = window.setTimeout(() => cierreRef.current(item.id), tiempoMs);
    return () => window.clearTimeout(temporizador);
  }, [item.id, tiempoMs, pausado]);

  const Icono = ICONOS_TOAST[item.tipo];
  const estilo = ESTILOS_TOAST[item.tipo];

  return (
    <div
      role={item.tipo === 'error' || item.tipo === 'advertencia' ? 'alert' : 'status'}
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
      className={`pointer-events-auto flex items-start gap-3 rounded-2xl border bg-white/95 p-4 shadow-lg backdrop-blur-xs transition-all ${estilo.borde}`}
    >
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${estilo.iconoFondo} ${estilo.iconoColor}`}>
        <Icono className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold leading-snug text-neutral-900">{item.titulo}</p>
        <p className="mt-0.5 whitespace-pre-line break-words text-xs leading-relaxed text-neutral-600">
          {item.mensaje}
        </p>
      </div>
      <button
        type="button"
        onClick={() => alCerrar(item.id)}
        aria-label="Cerrar notificación"
        className="rounded-lg p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 cursor-pointer shrink-0"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};

export const ProveedorNotificaciones: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [notificaciones, setNotificaciones] = useState<ElementoNotificacion[]>([]);

  const eliminarNotificacion = useCallback((id: string) => {
    setNotificaciones((previas) => previas.filter((n) => n.id !== id));
  }, []);

  const mostrarNotificacion = useCallback(
    (
      titulo: string,
      mensaje: string,
      tipo: TipoNotificacion = 'informacion',
      duracionMs?: number
    ) => {
      const id = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const nueva: ElementoNotificacion = {
        id,
        titulo: textoParaUsuario(titulo),
        mensaje: textoParaUsuario(mensaje),
        tipo,
        duracionMs,
      };

      setNotificaciones((previas) => {
        if (previas.some((n) => n.titulo === nueva.titulo && n.mensaje === nueva.mensaje && n.tipo === nueva.tipo)) {
          return previas;
        }
        return [...previas.slice(-2), nueva];
      });
    },
    []
  );

  return (
    <ContextoNotificaciones.Provider value={{ mostrarNotificacion, eliminarNotificacion }}>
      {children}

      {notificaciones.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-3 top-4 z-[60] flex flex-col gap-2.5 sm:inset-x-auto sm:top-auto sm:bottom-5 sm:right-5 sm:w-[24rem]"
        >
          {notificaciones.map((item) => (
            <TarjetaToast key={item.id} item={item} alCerrar={eliminarNotificacion} />
          ))}
        </div>
      )}
    </ContextoNotificaciones.Provider>
  );
};

export const useNotificaciones = () => {
  const contexto = useContext(ContextoNotificaciones);
  if (!contexto) {
    throw new Error('useNotificaciones debe ser utilizado dentro de un ProveedorNotificaciones');
  }
  return contexto;
};
