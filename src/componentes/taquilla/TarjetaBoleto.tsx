import { AvisoResultado } from "../ui/AvisoResultado";
import React, { useState } from "react";
import { apiActiva } from "../../servicios/modoDatos";
import { cabecerasModo } from "../../servicios/http";
import { QrCode, CalendarDays, CalendarPlus, MapPin, Clock3 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { InsigniaEstadoTaquilla } from "./InsigniaEstadoTaquilla";
import { descargarCalendarioIcs, extraerHorarioRango } from "../../utilidades/calendarioIcs";
import { BotonAgregarCalendario } from "../ui/BotonAgregarCalendario";
import type { BoletoDigital } from "../../tipos";

export type AccesoBoleto = BoletoDigital & {
  nombreDia: string;
  idPase?: string;
  entradaPendiente?: boolean;
  restriccionCancelacion?: string;
};
interface PropiedadesTarjetaBoleto {
  boleto: AccesoBoleto;
  accesos?: AccesoBoleto[];
  alAmpliarQr: (boleto: AccesoBoleto) => void;
  alCancelar: (boleto: BoletoDigital) => void;
}
export const TarjetaBoleto: React.FC<PropiedadesTarjetaBoleto> = ({
  boleto,
  accesos = [boleto],
  alAmpliarQr,
  alCancelar,
}) => {
  const [descargando, setDescargando] = useState(false);
  const [errorPdf, setErrorPdf] = useState('');
  const idPase = boleto.idPase;
  async function descargar() {
    if (!idPase || descargando) return;
    setDescargando(true); setErrorPdf('');
    try {
      const respuesta = await fetch('/api/taquilla/pases/' + idPase + '/pdf', { credentials: 'same-origin', headers: cabecerasModo() });
      if (!respuesta.ok) throw new Error('No se pudo descargar el PDF. Inténtalo de nuevo.');
      const url = URL.createObjectURL(await respuesta.blob());
      const enlace = document.createElement('a'); enlace.href = url; enlace.download = 'boleto-tickettrade.pdf'; enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { setErrorPdf(e instanceof Error ? e.message : 'No se pudo descargar el PDF.'); }
    finally { setDescargando(false); }
  }
  const pendientes = accesos.filter(
    (a) => a.entradaPendiente ?? a.estado === "valido",
  ).length;
  return (
    <article className="min-w-0 rounded-3xl bg-white shadow-sm ring-1 ring-neutral-200">
      <header className="overflow-hidden rounded-t-3xl border-b border-neutral-100 bg-[#7a132b]/5 p-5 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-wider text-[#7a132b]">
          Ticket Trade · Boleto del evento
        </p>
        <h3 className="mt-2 text-xl font-bold leading-snug text-neutral-900">
          {boleto.tituloEvento}
        </h3>
        <p className="mt-2 text-sm text-neutral-600">
          {boleto.nombreUsuario} · {pendientes}{" "}
          {pendientes === 1
            ? "actividad con acceso pendiente"
            : "actividades con acceso pendiente"}
        </p>
      </header>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-neutral-50 p-4">
          {pendientes > 0 && (
            <div className="rounded-xl bg-white p-2 ring-1 ring-neutral-200">
              <QRCodeSVG
                value={boleto.codigoQr}
                size={112}
                level="M"
                includeMargin
                title="Código QR del evento"
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-neutral-900">
              {pendientes > 0
                ? "Un código para tus actividades"
                : "Registro del boleto"}
            </p>
            <p className="mt-1 text-sm text-neutral-500">
              {pendientes > 0
                ? "Preséntalo en cada recinto. Cada entrada se registra por separado."
                : "Las actividades de este boleto ya no tienen entradas pendientes."}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => alAmpliarQr(boleto)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                <QrCode size={16} />
                {pendientes > 0
                  ? "Ver boleto y ampliar QR"
                  : "Ver actividades del boleto"}
              </button>
              {apiActiva && idPase && (
                <button
                  type="button"
                  disabled={descargando}
                  onClick={() => void descargar()}
                  className="rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-800 hover:border-[#7a132b] hover:text-[#7a132b] disabled:opacity-50 cursor-pointer"
                >
                  {descargando ? 'Descargando…' : 'Descargar PDF'}
                </button>
              )}
              <BotonAgregarCalendario
                nombreArchivo={`ticket-trade-evento-${boleto.idEvento}.ics`}
                eventos={accesos
                  .filter((a) => a.estado === "valido")
                  .map((a) => {
                    const rango = extraerHorarioRango(a.horaEvento) || { inicio: "09:00", fin: "10:00" };
                    return {
                      uid: `boleto-${a.id}`,
                      titulo: a.tituloEvento,
                      actividad: a.nombreDia,
                      fecha: a.fechaEvento,
                      horaInicio: rango.inicio,
                      horaFin: rango.fin,
                      ubicacion: `${a.nombreRecinto} · ${a.etiquetaAsiento || "Acceso general"}`,
                      descripcion: `Titular: ${a.nombreUsuario} · Presenta tu QR en puerta 30 min antes.`,
                    };
                  })}
              />
            </div>
            {errorPdf && <AvisoResultado titulo="No se pudo descargar el boleto" mensaje={errorPdf} tipo="error" alCerrar={() => setErrorPdf('')}/>}
          </div>
        </div>
        <ul className="space-y-3" aria-label="Actividades reservadas">
          {accesos.map((acceso) => (
            <li
              key={acceso.id}
              className="space-y-3 rounded-2xl border border-neutral-200 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h4 className="min-w-0 font-bold text-neutral-900">
                  {acceso.nombreDia}
                </h4>
                {acceso.estado === "valido" &&
                acceso.entradaPendiente === false ? (
                  <span className="text-xs font-semibold text-neutral-500">
                    Actividad finalizada o no disponible
                  </span>
                ) : (
                  <InsigniaEstadoTaquilla estado={acceso.estado} />
                )}
              </div>
              <div className="space-y-1.5 text-sm text-neutral-600">
                <p className="flex items-center gap-2">
                  <CalendarDays size={15} />
                  {acceso.fechaEvento}
                </p>
                <p className="flex items-center gap-2">
                  <Clock3 size={15} />
                  {acceso.horaEvento}
                </p>
                <p className="flex items-start gap-2">
                  <MapPin size={15} className="mt-0.5 shrink-0" />
                  {acceso.nombreRecinto} ·{" "}
                  {acceso.etiquetaAsiento || "Acceso general"}
                </p>
              </div>
              {acceso.estado === "valido" &&
                acceso.entradaPendiente !== false && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {pendientes > 1 && extraerHorarioRango(acceso.horaEvento) && (
                        <button
                          type="button"
                          onClick={() => {
                            const rango = extraerHorarioRango(acceso.horaEvento);
                            if (!rango) return;
                            descargarCalendarioIcs(
                              `ticket-trade-${acceso.idFechaEvento}.ics`,
                              [{
                                uid: `boleto-${acceso.id}`,
                                titulo: acceso.tituloEvento,
                                actividad: acceso.nombreDia,
                                fecha: acceso.fechaEvento,
                                horaInicio: rango.inicio,
                                horaFin: rango.fin,
                                ubicacion: `${acceso.nombreRecinto} · ${acceso.etiquetaAsiento || "Acceso general"}`,
                                descripcion: `Titular: ${acceso.nombreUsuario} · Presenta tu QR en puerta 30 min antes.`,
                              }],
                            );
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold text-neutral-700 hover:border-[#7a132b] hover:text-[#7a132b] cursor-pointer"
                        >
                          <CalendarPlus size={15} aria-hidden="true" />
                          Agregar esta actividad (.ics)
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!!acceso.restriccionCancelacion}
                        onClick={() => alCancelar(acceso)}
                        className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:text-neutral-400"
                      >
                        Cancelar esta reservación
                      </button>
                    </div>
                    {acceso.restriccionCancelacion && (
                      <p className="text-xs leading-relaxed text-neutral-500">
                        {acceso.restriccionCancelacion}
                      </p>
                    )}
                  </>
                )}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
};
