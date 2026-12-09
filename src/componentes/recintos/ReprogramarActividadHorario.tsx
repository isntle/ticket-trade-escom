import React, { useState } from "react";
import { Calendar, Clock, MapPin } from "lucide-react";
import { CalendarioRecinto } from "../calendario/CalendarioRecinto";
import { AgendaHorarioRecinto } from "./AgendaHorarioRecinto";
import { inicioEnMexico } from "../../dominio/solicitudes";
import { nombreActividad } from "../../dominio/actividades";
import type { ElementoFechaSolicitada, FechaEvento } from "../../tipos";

const campo =
  "mt-1 min-w-0 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#7a132b]/30";

export function ReprogramarActividadHorario({
  fecha,
  indice,
  otrasFechas,
  nombreRecinto,
  rolActivo,
  dataInterfaz,
  onSubmit,
}: {
  fecha: FechaEvento;
  indice: number;
  otrasFechas: FechaEvento[];
  nombreRecinto: string;
  rolActivo: string;
  dataInterfaz?: string;
  onSubmit: (e: React.FormEvent<HTMLFormElement>, idFecha: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [diaElegido, setDiaElegido] = useState(fecha.fecha);
  const [horaInicio, setHoraInicio] = useState(fecha.horaInicio);
  const [horaFin, setHoraFin] = useState(fecha.horaFin);

  const inicioMs = inicioEnMexico(diaElegido, horaInicio);
  const finMs = inicioEnMexico(diaElegido, horaFin);
  const duracion =
    Number.isFinite(inicioMs) && Number.isFinite(finMs) && finMs > inicioMs
      ? Math.round((finMs - inicioMs) / 60000)
      : 0;

  const actividadActual: ElementoFechaSolicitada = {
    id: fecha.id,
    nombreActividad: nombreActividad(fecha, indice),
    fecha: diaElegido,
    horaInicio,
    horaFin,
    idRecinto: fecha.idRecinto,
  };

  const otrasActividades: ElementoFechaSolicitada[] = otrasFechas
    .filter((f) => f.id !== fecha.id && !f.cancelada)
    .map((f, idx) => ({
      id: f.id,
      nombreActividad: nombreActividad(f, idx),
      fecha: f.fecha,
      horaInicio: f.horaInicio,
      horaFin: f.horaFin,
      idRecinto: f.idRecinto,
    }));

  return (
    <details
      open={abierto}
      onToggle={(e) => setAbierto((e.currentTarget as HTMLDetailsElement).open)}
      className="rounded-xl border border-neutral-200 bg-white p-3 sm:p-4"
    >
      <summary className="cursor-pointer font-semibold text-neutral-800 select-none">
        Cambiar fecha u horario
      </summary>
      {abierto && (
        <form
          data-interfaz={dataInterfaz}
          tabIndex={-1}
          onSubmit={(e) => onSubmit(e, fecha.id)}
          className="mt-4 space-y-5 border-t border-neutral-200 pt-4"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
            <span className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#7a132b]" aria-hidden="true" />
              Fecha elegida:{" "}
              <strong className="text-neutral-900">{diaElegido}</strong>
            </span>
            <span className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#7a132b]" aria-hidden="true" />
              <strong className="text-neutral-900">{nombreRecinto}</strong>
            </span>
            <span className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#7a132b]" aria-hidden="true" />
              <strong className="text-neutral-900">
                {horaInicio}–{horaFin}
              </strong>
            </span>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold text-neutral-800">
              1. Elige la nueva fecha
            </p>
            <div className="mx-auto max-w-xl">
              <CalendarioRecinto
                key={diaElegido.slice(0, 7)}
                idRecinto={fecha.idRecinto}
                fechaSeleccionada={diaElegido}
                consultarHorario={false}
                resaltarUrgencia
                soloFechasFuturas
                alSeleccionarFecha={(nuevaFecha) => setDiaElegido(nuevaFecha)}
              />
            </div>
            <label className="block max-w-xs text-sm font-semibold text-neutral-600">
              Fecha seleccionada
              <input
                name="fecha"
                type="date"
                value={diaElegido}
                onChange={(e) => setDiaElegido(e.target.value)}
                className={campo}
              />
            </label>
          </div>

          <div className="space-y-4">
            <p className="text-sm font-semibold text-neutral-800">
              2. Elige el horario disponible en {nombreRecinto}
            </p>
            <AgendaHorarioRecinto
              actividad={actividadActual}
              otras={otrasActividades}
              idActividadExcluir={fecha.id}
              alElegir={(ini, fin) => {
                setHoraInicio(ini);
                setHoraFin(fin);
              }}
            />
            <div className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
              <label className="text-sm font-semibold text-neutral-600">
                Inicio
                <input
                  name="horaInicio"
                  type="time"
                  value={horaInicio}
                  onChange={(e) => setHoraInicio(e.target.value)}
                  className={campo}
                />
              </label>
              <label className="text-sm font-semibold text-neutral-600">
                Fin
                <input
                  name="horaFin"
                  type="time"
                  value={horaFin}
                  onChange={(e) => setHoraFin(e.target.value)}
                  className={campo}
                />
              </label>
              <div className="rounded-xl bg-[#7a132b]/5 px-4 py-3 text-[#7a132b]">
                <p className="text-xs">Duración</p>
                <p className="text-sm font-bold">
                  {duracion > 0
                    ? `${Math.floor(duracion / 60)} h ${duracion % 60 ? `${duracion % 60} min` : ""}`
                    : "Revisa las horas"}
                </p>
              </div>
            </div>
          </div>

          <input type="hidden" name="idRecinto" value={fecha.idRecinto} />

          <div className="grid gap-4">
            <label className="text-sm font-semibold text-neutral-600">
              Motivo del cambio
              <input name="motivoCambio" required className={campo} />
            </label>
            {rolActivo === "subdireccion" && (
              <label className="text-sm font-semibold text-neutral-600">
                Justificación de excepción de anticipación (solo cambios urgentes)
                <input name="motivoExcepcion" className={campo} />
              </label>
            )}
          </div>

          <button
            type="submit"
            className="w-fit rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#651024]"
          >
            Revisar horario
          </button>
        </form>
      )}
    </details>
  );
}
