import React from "react";
import { CheckCircle2, AlertCircle, Info, X, XCircle } from "lucide-react";
import { VentanaModal } from "./VentanaModal";
import { textoParaUsuario } from "../../utilidades/textoParaUsuario";
import type { TipoNotificacion } from "../../contextos/NotificacionesContexto";

interface PropiedadesAvisoResultado {
  titulo: string;
  mensaje: string;
  tipo?: TipoNotificacion;
  alCerrar?: () => void;
  /** Por defecto se muestra inline para no bloquear el formulario ni ocultar qué falta corregir. */
  modal?: boolean;
}

const ESTILOS_INLINE: Record<
  TipoNotificacion,
  { contenedor: string; icono: string; titulo: string; texto: string }
> = {
  exito: {
    contenedor: "border-emerald-200 bg-emerald-50/90",
    icono: "text-emerald-700",
    titulo: "text-emerald-950",
    texto: "text-emerald-900/90",
  },
  advertencia: {
    contenedor: "border-amber-200 bg-amber-50/95",
    icono: "text-amber-700",
    titulo: "text-amber-950",
    texto: "text-amber-900/90",
  },
  error: {
    contenedor: "border-rose-200 bg-rose-50/95",
    icono: "text-rose-700",
    titulo: "text-rose-950",
    texto: "text-rose-900/90",
  },
  informacion: {
    contenedor: "border-[#7a132b]/20 bg-[#7a132b]/[0.04]",
    icono: "text-[#7a132b]",
    titulo: "text-neutral-900",
    texto: "text-neutral-700",
  },
};

export function AvisoResultado({
  titulo,
  mensaje,
  tipo = "informacion",
  alCerrar,
  modal = false,
}: PropiedadesAvisoResultado) {
  const iconos = {
    exito: CheckCircle2,
    advertencia: AlertCircle,
    error: XCircle,
    informacion: Info,
  };
  const Icono = iconos[tipo];
  const textoLimpio = textoParaUsuario(mensaje);
  const tituloLimpio = textoParaUsuario(titulo);

  if (modal && alCerrar) {
    const color =
      tipo === "exito"
        ? "bg-emerald-50 text-emerald-700"
        : tipo === "error"
          ? "bg-rose-50 text-rose-700"
          : "bg-[#7a132b]/[0.07] text-[#7a132b]";

    return (
      <VentanaModal
        estaAbierto={true}
        alCerrar={alCerrar}
        titulo={tituloLimpio}
        anchoMaximo="sm"
      >
        <div className="flex flex-col items-center text-center">
          <span className={`mb-5 grid size-16 place-items-center rounded-full ${color}`}>
            <Icono className="size-8" aria-hidden="true" strokeWidth={1.75} />
          </span>
          <p className="whitespace-pre-line break-words text-sm leading-6 text-neutral-600">
            {textoLimpio}
          </p>
          <button
            type="button"
            onClick={alCerrar}
            className="mt-7 w-full rounded-xl bg-[#7a132b] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#630f23] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b]"
          >
            Entendido
          </button>
        </div>
      </VentanaModal>
    );
  }

  const estilo = ESTILOS_INLINE[tipo];
  return (
    <div
      role={tipo === "error" || tipo === "advertencia" ? "alert" : "status"}
      className={`my-3 flex items-start gap-3 rounded-2xl border p-4 shadow-2xs ${estilo.contenedor}`}
    >
      <Icono className={`mt-0.5 h-5 w-5 shrink-0 ${estilo.icono}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-bold leading-snug ${estilo.titulo}`}>{tituloLimpio}</p>
        <p className={`mt-1 whitespace-pre-line break-words text-xs sm:text-sm leading-relaxed ${estilo.texto}`}>
          {textoLimpio}
        </p>
      </div>
      {alCerrar && (
        <button
          type="button"
          onClick={alCerrar}
          aria-label="Cerrar aviso"
          className="rounded-lg p-1 text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
