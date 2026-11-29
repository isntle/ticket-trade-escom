import React, { useState } from "react";
import { CalendarDays } from "lucide-react";
import { VentanaModal } from "../ui/VentanaModal";

const documento = "/documentos/calendario-ipn-escolarizado-2026-2027.pdf";

export function CalendarioAcademicoIPN() {
  const [abierto, setAbierto] = useState(false);
  return <>
    <button type="button" onClick={() => setAbierto(true)}
      className="inline-flex items-center gap-2 text-sm font-semibold text-[#7a132b] underline underline-offset-4">
      <CalendarDays className="size-4" aria-hidden="true"/>Ver calendario oficial IPN 2026–2027
    </button>
    <VentanaModal estaAbierto={abierto} alCerrar={() => setAbierto(false)}
      titulo="Calendario académico IPN 2026–2027" subtitulo="Modalidad escolarizada" anchoMaximo="5xl">
      <p className="mb-4 text-sm text-neutral-600">Periodo 27/1, del 24 de agosto al 18 de diciembre de 2026. Periodo 27/2, del 25 de enero al 22 de junio de 2027.</p>
      <a href={documento} target="_blank" rel="noreferrer" aria-label="Abrir el calendario oficial en PDF">
        <img src="/documentos/calendario-ipn-escolarizado-2026-2027.png"
          alt="Calendario oficial del IPN 2026–2027, modalidad escolarizada. Abre el PDF para ampliar o consultar su contenido."
          className="h-auto w-full rounded-lg border border-neutral-200"/>
      </a>
      <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold text-[#7a132b]">
        <a href={documento} target="_blank" rel="noreferrer" className="underline">Abrir PDF en otra pestaña</a>
        <a href={documento} download="Calendario-IPN-2026-2027.pdf" className="underline">Descargar PDF</a>
      </div>
    </VentanaModal>
  </>;
}
