import React, { useEffect, useRef, useState } from "react";
import { CalendarPlus, ChevronDown, Download, ExternalLink } from "lucide-react";
import {
  descargarCalendarioIcs,
  urlGoogleCalendar,
  urlOutlookCalendar,
  type EventoCalendarioIcs,
} from "../../utilidades/calendarioIcs";

interface Props {
  eventos: EventoCalendarioIcs[];
  nombreArchivo: string;
  etiqueta?: string;
  className?: string;
  alineacion?: "izquierda" | "derecha";
}

export function BotonAgregarCalendario({
  eventos,
  nombreArchivo,
  etiqueta = "Agregar al calendario",
  className = "",
  alineacion = "izquierda",
}: Props) {
  const [abierto, setAbierto] = useState(false);
  const [avisoIcs, setAvisoIcs] = useState(false);
  const contenedorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alClickFuera = (ev: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(ev.target as Node)) {
        setAbierto(false);
      }
    };
    document.addEventListener("mousedown", alClickFuera);
    return () => document.removeEventListener("mousedown", alClickFuera);
  }, [abierto]);

  if (!eventos.length) return null;

  const primero = eventos[0];
  const linkGoogle = urlGoogleCalendar(primero);
  const linkOutlook = urlOutlookCalendar(primero);

  const manejarDescargarIcs = () => {
    descargarCalendarioIcs(nombreArchivo, eventos);
    setAvisoIcs(true);
    window.setTimeout(() => setAvisoIcs(false), 6000);
  };

  return (
    <div ref={contenedorRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-neutral-800 hover:border-[#7a132b] hover:text-[#7a132b] transition-colors cursor-pointer"
      >
        <CalendarPlus className="h-4 w-4 text-[#7a132b] shrink-0" aria-hidden="true" />
        <span>{etiqueta}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-60 shrink-0" aria-hidden="true" />
      </button>

      {abierto && (
        <div
          className={`absolute z-40 mt-2 w-72 rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl ${
            alineacion === "derecha" ? "right-0" : "left-0"
          }`}
        >
          <p className="px-3 py-1.5 text-[11px] font-semibold text-neutral-500">
            Elige dónde guardar {eventos.length > 1 ? `las ${eventos.length} actividades` : "este evento"}:
          </p>

          {linkGoogle && (
            <a
              href={linkGoogle}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setAbierto(false)}
              className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-neutral-800 hover:bg-[#7a132b]/8 hover:text-[#7a132b]"
            >
              <span>Abrir en Google Calendar</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </a>
          )}

          {linkOutlook && (
            <a
              href={linkOutlook}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setAbierto(false)}
              className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-neutral-800 hover:bg-[#7a132b]/8 hover:text-[#7a132b]"
            >
              <span>Abrir en Outlook Calendar</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
            </a>
          )}

          <button
            type="button"
            onClick={manejarDescargarIcs}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-neutral-800 hover:bg-[#7a132b]/8 hover:text-[#7a132b] cursor-pointer"
          >
            <span>
              Descargar archivo .ics
              <span className="block text-[10px] font-normal text-neutral-500">
                Para Apple Calendar, celular u otras apps
              </span>
            </span>
            <Download className="h-3.5 w-3.5 shrink-0 opacity-70" />
          </button>

          {avisoIcs && (
            <p className="mt-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] leading-relaxed text-emerald-900">
              Listo: abre el archivo <strong>.ics</strong> descargado para guardarlo automáticamente en tu calendario.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
