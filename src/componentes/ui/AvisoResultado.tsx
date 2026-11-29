import React from "react";
import { CheckCircle2, AlertCircle, Info, XCircle } from "lucide-react";
import { VentanaModal } from "./VentanaModal";
import { textoParaUsuario } from "../../utilidades/textoParaUsuario";
import type { TipoNotificacion } from "../../contextos/NotificacionesContexto";

interface PropiedadesAvisoResultado {
  titulo: string;
  mensaje: string;
  tipo?: TipoNotificacion;
  alCerrar: () => void;
}

export function AvisoResultado({ titulo, mensaje, tipo = "informacion", alCerrar }: PropiedadesAvisoResultado) {
  const iconos = { exito: CheckCircle2, advertencia: AlertCircle, error: XCircle, informacion: Info };
  const Icono = iconos[tipo];
  const color = tipo === "exito" ? "bg-emerald-50 text-emerald-700"
    : tipo === "error" ? "bg-rose-50 text-rose-700"
    : "bg-[#7a132b]/[0.07] text-[#7a132b]";

  return (
    <VentanaModal estaAbierto={true} alCerrar={alCerrar} titulo={titulo} anchoMaximo="sm">
      <div className="flex flex-col items-center text-center">
        <span className={`mb-5 grid size-16 place-items-center rounded-full ${color}`}>
          <Icono className="size-8" aria-hidden="true" strokeWidth={1.75}/>
        </span>
        <p className="whitespace-pre-line break-words text-sm leading-6 text-neutral-600">
          {textoParaUsuario(mensaje)}
        </p>
        <button type="button" onClick={alCerrar}
          className="mt-7 w-full rounded-xl bg-[#7a132b] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#630f23] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]">
          Entendido
        </button>
      </div>
    </VentanaModal>
  );
}
