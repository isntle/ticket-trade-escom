import React, { createContext, useContext, useState, useCallback } from 'react';
import { AvisoResultado } from '../componentes/ui/AvisoResultado';
import { textoParaUsuario } from '../utilidades/textoParaUsuario';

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
      _duracionMs?: number
    ) => {
      const id = `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const nueva: ElementoNotificacion = { id, titulo: textoParaUsuario(titulo), mensaje: textoParaUsuario(mensaje), tipo };

      // Los resultados permanecen hasta que la persona los cierra. Se conserva
      // el parámetro de duración para los llamadores existentes.
      setNotificaciones((previas) => previas.some(n =>
        n.titulo === nueva.titulo && n.mensaje === nueva.mensaje && n.tipo === nueva.tipo)
        ? previas : [...previas, nueva]);
    },
    []
  );

  return (
    <ContextoNotificaciones.Provider value={{ mostrarNotificacion, eliminarNotificacion }}>
      {children}

      {notificaciones[0] && <AvisoResultado
        key={notificaciones[0].id}
        titulo={notificaciones[0].titulo}
        mensaje={notificaciones[0].mensaje}
        tipo={notificaciones[0].tipo}
        alCerrar={() => eliminarNotificacion(notificaciones[0].id)}
      />}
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
