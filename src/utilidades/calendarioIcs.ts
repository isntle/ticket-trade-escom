export interface EventoCalendarioIcs {
  uid: string;
  titulo: string;
  actividad?: string;
  fecha: string; // YYYY-MM-DD
  horaInicio: string; // HH:MM
  horaFin: string; // HH:MM
  ubicacion: string;
  descripcion?: string;
  url?: string;
}

const ZONA_INSTITUCIONAL = "America/Mexico_City";

const BLOQUE_VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${ZONA_INSTITUCIONAL}`,
  "X-LIC-LOCATION:America/Mexico_City",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0600",
  "TZOFFSETTO:-0600",
  "TZNAME:CST",
  "DTSTART:19700101T000000",
  "END:STANDARD",
  "END:VTIMEZONE",
].join("\r\n");

function escaparTextoIcs(valor: string): string {
  return valor
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function plegarLineaIcs(linea: string): string {
  if (linea.length <= 74) return linea;
  const partes: string[] = [];
  let cursor = 0;
  while (cursor < linea.length) {
    const limite = cursor === 0 ? 74 : 73;
    partes.push((cursor === 0 ? "" : " ") + linea.slice(cursor, cursor + limite));
    cursor += limite;
  }
  return partes.join("\r\n");
}

function formatearFechaHoraLocalIcs(fecha: string, hora: string): string | null {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  const h = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  if (!f || !h) return null;
  const hh = h[1].padStart(2, "0");
  return `${f[1]}${f[2]}${f[3]}T${hh}${h[2]}00`;
}

function formatearStampUtcIcs(fecha = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${fecha.getUTCFullYear()}${p(fecha.getUTCMonth() + 1)}${p(fecha.getUTCDate())}` +
    `T${p(fecha.getUTCHours())}${p(fecha.getUTCMinutes())}${p(fecha.getUTCSeconds())}Z`
  );
}

export function extraerHorarioRango(horario: string): { inicio: string; fin: string } | null {
  const texto = horario || "";
  const coincidencia = /(\d{1,2}:\d{2})\s*(?:[-–—]|a)\s*(\d{1,2}:\d{2})/i.exec(texto);
  const norm = (h: string) => {
    const [hh, mm] = h.split(":");
    return `${hh.padStart(2, "0")}:${mm}`;
  };
  if (coincidencia) {
    return { inicio: norm(coincidencia[1]), fin: norm(coincidencia[2]) };
  }
  const unica = /(\d{1,2}):(\d{2})/.exec(texto);
  if (unica) {
    const h = Number(unica[1]);
    const finH = Math.min(23, h + 1);
    return {
      inicio: `${String(h).padStart(2, "0")}:${unica[2]}`,
      fin: `${String(finH).padStart(2, "0")}:${unica[2]}`,
    };
  }
  return null;
}

export function urlGoogleCalendar(item: EventoCalendarioIcs): string | null {
  const dtStart = formatearFechaHoraLocalIcs(item.fecha, item.horaInicio);
  const dtEnd = formatearFechaHoraLocalIcs(item.fecha, item.horaFin);
  if (!dtStart || !dtEnd) return null;
  const resumen =
    item.actividad && item.actividad !== item.titulo
      ? `${item.titulo} · ${item.actividad}`
      : item.titulo;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: resumen,
    dates: `${dtStart}/${dtEnd}`,
    ctz: ZONA_INSTITUCIONAL,
    location: item.ubicacion || "ESCOM IPN",
    details: [item.descripcion, item.url].filter(Boolean).join("\n\n"),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function urlOutlookCalendar(item: EventoCalendarioIcs): string | null {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(item.fecha.trim());
  const hi = /^(\d{1,2}):(\d{2})/.exec(item.horaInicio.trim());
  const hf = /^(\d{1,2}):(\d{2})/.exec(item.horaFin.trim());
  if (!f || !hi || !hf) return null;
  const startdt = `${f[1]}-${f[2]}-${f[3]}T${hi[1].padStart(2, "0")}:${hi[2]}:00`;
  const enddt = `${f[1]}-${f[2]}-${f[3]}T${hf[1].padStart(2, "0")}:${hf[2]}:00`;
  const resumen =
    item.actividad && item.actividad !== item.titulo
      ? `${item.titulo} · ${item.actividad}`
      : item.titulo;
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: resumen,
    startdt,
    enddt,
    location: item.ubicacion || "ESCOM IPN",
    body: [item.descripcion, item.url].filter(Boolean).join("\n\n"),
  });
  return `https://outlook.live.com/calendar/0/action/compose?${params.toString()}`;
}

export function generarCalendarioIcs(
  eventos: readonly EventoCalendarioIcs[],
  instante = new Date(),
): string {
  const stamp = formatearStampUtcIcs(instante);
  const bloques: string[] = [];

  for (const item of eventos) {
    const dtStart = formatearFechaHoraLocalIcs(item.fecha, item.horaInicio);
    const dtEnd = formatearFechaHoraLocalIcs(item.fecha, item.horaFin);
    if (!dtStart || !dtEnd) continue;

    const resumen = item.actividad && item.actividad !== item.titulo
      ? `${item.titulo} · ${item.actividad}`
      : item.titulo;
    const uidSeguro = item.uid.replace(/[^a-zA-Z0-9._-]/g, "-") + "@tickettrade.escom.ipn.mx";

    const lineas = [
      "BEGIN:VEVENT",
      `UID:${uidSeguro}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${ZONA_INSTITUCIONAL}:${dtStart}`,
      `DTEND;TZID=${ZONA_INSTITUCIONAL}:${dtEnd}`,
      `SUMMARY:${escaparTextoIcs(resumen)}`,
      `LOCATION:${escaparTextoIcs(item.ubicacion || "ESCOM IPN")}`,
      ...(item.descripcion ? [`DESCRIPTION:${escaparTextoIcs(item.descripcion)}`] : []),
      ...(item.url ? [`URL:${item.url}`] : []),
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escaparTextoIcs(`Acceso abre 30 min antes: ${resumen}`)}`,
      "END:VALARM",
      "END:VEVENT",
    ];
    bloques.push(lineas.map(plegarLineaIcs).join("\r\n"));
  }

  if (!bloques.length) return "";

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ticket Trade ESCOM IPN//Boletaje Digital//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    BLOQUE_VTIMEZONE,
    ...bloques,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function descargarCalendarioIcs(
  nombreArchivo: string,
  eventos: readonly EventoCalendarioIcs[],
): boolean {
  const contenido = generarCalendarioIcs(eventos);
  if (!contenido || typeof document === "undefined") return false;
  const archivo = new Blob([contenido], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombreArchivo.endsWith(".ics") ? nombreArchivo : `${nombreArchivo}.ics`;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
