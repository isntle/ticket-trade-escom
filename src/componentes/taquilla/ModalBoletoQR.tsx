import React, { useEffect, useState } from "react";
import { CalendarPlus, Maximize2, X } from "lucide-react";
import { useAutenticacion } from "../../contextos/AutenticacionContexto";
import { apiActiva } from "../../servicios/modoDatos";
import { cabecerasModo } from "../../servicios/http";
import { QRCodeSVG } from "qrcode.react";
import { VentanaModal } from "../ui/VentanaModal";
import { descargarCalendarioIcs, extraerHorarioRango } from "../../utilidades/calendarioIcs";
import type { BoletoDigital } from "../../tipos";

interface PropiedadesModalBoletoQR {
  boleto: (BoletoDigital & { nombreDia?: string }) | null;
  accesos?: Array<
    BoletoDigital & { nombreDia?: string; entradaPendiente?: boolean }
  >;
  alCerrar: () => void;
}
export const ModalBoletoQR: React.FC<PropiedadesModalBoletoQR> = ({
  boleto,
  accesos,
  alCerrar,
}) => {
  const [ocupado, setOcupado] = useState(false),
    [aviso, setAviso] = useState(""),
    [modoPuerta, setModoPuerta] = useState(false);
  const { usuarioActual } = useAutenticacion();

  useEffect(() => {
    if (!boleto) setModoPuerta(false);
  }, [boleto]);

  useEffect(() => {
    if (!modoPuerta) return;
    let sentinel: { release?: () => Promise<void> } | null = null;
    let cancelado = false;
    const wl = (navigator as Navigator & {
      wakeLock?: { request: (tipo: string) => Promise<{ release?: () => Promise<void> }> };
    }).wakeLock;
    if (wl?.request) {
      wl.request("screen")
        .then((s) => {
          if (cancelado) void s.release?.();
          else sentinel = s;
        })
        .catch(() => {});
    }
    const alTecla = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setModoPuerta(false);
    };
    window.addEventListener("keydown", alTecla);
    return () => {
      cancelado = true;
      window.removeEventListener("keydown", alTecla);
      void sentinel?.release?.().catch(() => {});
    };
  }, [modoPuerta]);

  if (!boleto) return null;
  const idPase = (boleto as BoletoDigital & { idPase?: string }).idPase;
  const propio = usuarioActual?.id === boleto.idUsuario;
  async function descargarPdf() {
    if (ocupado || !idPase) return;
    setOcupado(true);
    setAviso("");
    try {
      const res = await fetch("/api/taquilla/pases/" + idPase + "/pdf", {
        credentials: "same-origin", headers: cabecerasModo(),
      });
      if (!res.ok) {
        const e = await res.json();
        throw Error(e.error?.mensaje || "No se pudo descargar el boleto.");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = "boleto-tickettrade.pdf"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setAviso("PDF descargado. La validez se consulta en el servidor.");
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo descargar el boleto.");
    } finally { setOcupado(false); }
  }
  const actividades = accesos || [boleto];
  const vigente = actividades.some((a) =>
    "entradaPendiente" in a ? a.entradaPendiente : a.estado === "valido",
  );
  const eventosCalendario = actividades
    .filter((a) => ("entradaPendiente" in a ? a.entradaPendiente : a.estado === "valido"))
    .flatMap((a) => {
      const rango = extraerHorarioRango(a.horaEvento);
      if (!rango) return [];
      return [{
        uid: `boleto-${a.id}`,
        titulo: a.tituloEvento,
        actividad: a.nombreDia,
        fecha: a.fechaEvento,
        horaInicio: rango.inicio,
        horaFin: rango.fin,
        ubicacion: `${a.nombreRecinto} · ${a.etiquetaAsiento || "Acceso general"}`,
        descripcion: `Titular: ${a.nombreUsuario} · Código manual: ${a.codigoManual || a.codigoQr}`,
      }];
    });

  if (modoPuerta && vigente) {
    const proxima = actividades.find((a) =>
      "entradaPendiente" in a ? a.entradaPendiente : a.estado === "valido",
    ) || actividades[0];
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Modo puerta · Pase QR ampliado"
        className="fixed inset-0 z-[70] flex flex-col items-center justify-between bg-white p-6 text-neutral-950 overflow-y-auto"
      >
        <div className="flex w-full max-w-md items-center justify-between border-b border-neutral-200 pb-3">
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#7a132b]">
            Ticket Trade · Modo puerta
          </span>
          <button
            type="button"
            onClick={() => setModoPuerta(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-2 text-xs font-bold text-neutral-800 hover:bg-neutral-100 cursor-pointer"
          >
            <X size={15} aria-hidden="true" />
            Salir
          </button>
        </div>
        <div className="my-auto flex w-full max-w-md flex-col items-center py-6 text-center">
          <h2 className="text-2xl font-extrabold leading-tight text-neutral-950">
            {boleto.tituloEvento}
          </h2>
          <p className="mt-1 text-sm font-semibold text-neutral-700">
            {boleto.nombreUsuario}
          </p>
          {proxima && (
            <p className="mt-1 text-xs text-neutral-600">
              {proxima.nombreDia || "Actividad"} · {proxima.fechaEvento} · {proxima.horaEvento}
              <br />
              {proxima.nombreRecinto} · {proxima.etiquetaAsiento || "Acceso general"}
            </p>
          )}
          <div className="mt-6 rounded-3xl border-2 border-neutral-900 bg-white p-5 shadow-sm">
            <QRCodeSVG
              value={boleto.codigoQr}
              size={268}
              level="M"
              includeMargin
              title="Código QR ampliado para escaneo en puerta"
            />
          </div>
          <p className="mt-4 break-all font-mono text-xs font-bold tracking-wide text-[#7a132b]">
            {boleto.codigoManual || boleto.codigoQr}
          </p>
        </div>
        <p className="text-center text-xs text-neutral-500">
          Muestra esta pantalla al personal de acceso · Pantalla activa mientras esté abierta
        </p>
      </div>
    );
  }

  return (
    <VentanaModal estaAbierto alCerrar={alCerrar} titulo={vigente ? "Boleto del evento" : "Actividades del boleto"}>
      <div className="space-y-5">
        <div>
          <h3 className="text-xl font-bold">{boleto.tituloEvento}</h3>
          <p className="mt-1 text-sm text-neutral-500">
            Titular: {boleto.nombreUsuario}
          </p>
        </div>
        {vigente ? (
          <>
            <p className="text-sm text-neutral-600">
              El mismo QR permite consultar tus accesos en cada actividad.
              Usarlo en una no consume las demás.
            </p>
            <div className="mx-auto w-fit rounded-2xl border border-neutral-200 bg-white p-4">
              <QRCodeSVG
                value={boleto.codigoQr}
                size={192}
                level="M"
                includeMargin
                title="Código QR del evento"
              />
            </div>
            <div className="rounded-xl bg-neutral-50 p-3">
              <p className="text-xs font-semibold text-neutral-500">
                Identificador para captura manual
              </p>
              <p className="mt-1 break-all font-mono text-xs font-bold text-[#7a132b]">
                {boleto.codigoManual || boleto.codigoQr}
              </p>
            </div>
          </>
        ) : null}
        {vigente && propio && apiActiva && <p className="text-sm text-neutral-600">Al confirmar una reserva, el boleto actualizado se envía automáticamente al correo de tu cuenta.</p>}
        <ul className="space-y-3" aria-label="Actividades de este boleto">
          {actividades.map((a) => (
            <li
              key={a.id}
              className="rounded-xl border border-neutral-200 border-l-4 border-l-[#7a132b]/40 bg-neutral-50 p-4 text-sm"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <h4 className="font-semibold text-neutral-900">{a.nombreDia || "Actividad"}</h4>
                <span
                  className={
                    a.estado === "utilizado"
                      ? "rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-900"
                      : "rounded-full bg-white px-2.5 py-0.5 font-medium text-neutral-700 ring-1 ring-neutral-200"
                  }
                >
                  {a.estado === "valido"
                    ? "entradaPendiente" in a && a.entradaPendiente === false
                      ? "Actividad finalizada o no disponible"
                      : "Acceso pendiente"
                    : a.estado === "utilizado"
                      ? "Entrada registrada"
                      : "Acceso cancelado"}
                </span>
              </div>
              <p className="mt-2 text-neutral-600">
                {a.fechaEvento} · {a.horaEvento}
              </p>
              <p className="mt-1 text-neutral-600">
                {a.nombreRecinto} · {a.etiquetaAsiento || "Acceso general"}
              </p>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          {vigente && (
            <button
              type="button"
              onClick={() => setModoPuerta(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-3 text-sm font-semibold text-white hover:bg-neutral-800 cursor-pointer"
            >
              <Maximize2 size={16} aria-hidden="true" />
              Modo puerta
            </button>
          )}
          {eventosCalendario.length > 0 && (
            <button
              type="button"
              onClick={() => {
                descargarCalendarioIcs(
                  `ticket-trade-${boleto.idEvento}.ics`,
                  eventosCalendario,
                );
                setAviso("Archivo de calendario (.ics) descargado.");
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm font-semibold text-neutral-800 hover:border-[#7a132b] hover:text-[#7a132b] cursor-pointer"
            >
              <CalendarPlus size={16} aria-hidden="true" />
              Agregar al calendario (.ics)
            </button>
          )}
          {idPase && propio && apiActiva && (
            <button
              disabled={ocupado}
              className="rounded-xl bg-[#7a132b] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
              onClick={() => void descargarPdf()}
            >
              {ocupado ? "Descargando…" : "Descargar PDF"}
            </button>
          )}
        </div>
        {aviso && (
          <p role="status" className="text-sm">
            {aviso}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={alCerrar}
            className="rounded-xl border border-neutral-200 px-4 py-2.5 text-sm font-semibold"
          >
            Cerrar
          </button>
        </div>
      </div>
    </VentanaModal>
  );
};
export default ModalBoletoQR;
