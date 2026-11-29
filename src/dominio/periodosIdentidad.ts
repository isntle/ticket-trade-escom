import type { Usuario } from "../tipos/index.js";

export interface PeriodoIdentidad {
  id: string;
  inicio: string;
  fin: string;
  fuente: string;
}
export const CLAVE_PERIODOS_IDENTIDAD = "tt_periodos_identidad_v1";
// Calendario escolarizado 2026–2027 del IPN; no se extrapolan ciclos futuros.
export const PERIODOS_IPN_2026_2027: PeriodoIdentidad[] = [
  {
    id: "27/1",
    inicio: "2026-08-24",
    fin: "2026-12-18",
    fuente: "IPN, calendario escolarizado 2026–2027: https://www.ipn.mx/assets/files/website/docs/inicio/calendarioipn-escolarizada.pdf",
  },
  {
    id: "27/2",
    inicio: "2027-01-25",
    fin: "2027-06-22",
    fuente: "IPN, calendario escolarizado 2026–2027: https://www.ipn.mx/assets/files/website/docs/inicio/calendarioipn-escolarizada.pdf",
  },
];
export function validarPeriodosIdentidad(
  periodos: PeriodoIdentidad[],
): string | undefined {
  const ordenados = [...periodos].sort((a, b) =>
    a.inicio.localeCompare(b.inicio),
  );
  if (!ordenados.length) return "Registra al menos un periodo académico.";
  for (let i = 0; i < ordenados.length; i++) {
    const p = ordenados[i];
    if (
      typeof p.id !== "string" ||
      typeof p.fuente !== "string" ||
      !p.id.trim() ||
      !p.fuente.trim() ||
      ![p.inicio, p.fin].every(
        (d) =>
          typeof d === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(d) &&
          Number.isFinite(Date.parse(d + "T12:00:00Z")) &&
          new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d,
      ) ||
      p.fin < p.inicio
    )
      return "Revisa el nombre, las fechas y la referencia del calendario.";
    if (
      ordenados.some((otro, j) => j !== i && otro.id === p.id) ||
      (i > 0 && p.inicio <= ordenados[i - 1].fin)
    )
      return "Los periodos no deben duplicarse ni traslaparse.";
  }
}
export function leerPeriodosIdentidad(): PeriodoIdentidad[] {
  try {
    const guardado = localStorage.getItem(CLAVE_PERIODOS_IDENTIDAD);
    if (guardado === null)
      return PERIODOS_IPN_2026_2027.map((p) => ({ ...p }));
    const p = JSON.parse(guardado);
    return Array.isArray(p) && !validarPeriodosIdentidad(p) ? p : [];
  } catch {
    return [];
  }
}
export function periodoIdentidadActual(
  periodos: PeriodoIdentidad[],
  ahora = Date.now(),
) {
  return periodos.find(
    (p) =>
      Date.parse(p.inicio + "T00:00:00-06:00") <= ahora &&
      ahora <= Date.parse(p.fin + "T23:59:59.999-06:00"),
  );
}
export function rechazosPeriodo(cuenta: Usuario, periodo: PeriodoIdentidad) {
  return (cuenta.historialExpediente || []).filter(
    (h) =>
      h.estado === "rechazado" &&
      Date.parse(h.fecha) >= Date.parse(periodo.inicio + "T00:00:00-06:00") &&
      Date.parse(h.fecha) <= Date.parse(periodo.fin + "T23:59:59.999-06:00"),
  ).length;
}
export function intentosPeriodo(cuenta: Usuario, periodo: PeriodoIdentidad) {
  return (cuenta.historialExpediente || []).filter(
    (h) =>
      (h.envio === true || (h.envio === undefined && h.estado === "en_revision")) &&
      Date.parse(h.fecha) >= Date.parse(periodo.inicio + "T00:00:00-06:00") &&
      Date.parse(h.fecha) <= Date.parse(periodo.fin + "T23:59:59.999-06:00"),
  ).length;
}
export function impedimentoVerificacion(
  cuenta: Usuario,
  periodos: PeriodoIdentidad[],
  ahora = Date.now(),
): string | undefined {
  if (
    cuenta.verificacionSilenciadaHasta &&
    Date.parse(cuenta.verificacionSilenciadaHasta + "T23:59:59-06:00") >= ahora
  )
    return (
      "Los nuevos envíos de verificación están suspendidos hasta " +
      cuenta.verificacionSilenciadaHasta +
      ". " +
      (cuenta.motivoSilencioVerificacion || "")
    );
  const periodo = periodoIdentidadActual(periodos, ahora);
  if (!periodo) {
    const siguiente = [...periodos]
      .filter(p => Date.parse(p.inicio + "T00:00:00-06:00") > ahora)
      .sort((a, b) => a.inicio.localeCompare(b.inicio))[0];
    if (siguiente) {
      const fecha = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "America/Mexico_City" })
        .format(new Date(siguiente.inicio + "T12:00:00-06:00"));
      return `No hay un periodo escolar activo. Podrás enviar tu expediente a partir del ${fecha}, cuando comienza el periodo ${siguiente.id}.`;
    }
    return "No hay un periodo escolar activo. Administración debe configurar el siguiente calendario para recibir expedientes.";
  }
  if (rechazosPeriodo(cuenta, periodo) >= 3)
    return (
      "Tuviste tres rechazos en el periodo " +
      periodo.id +
      ". Podrás solicitar la verificación en el siguiente periodo. Tu inicio de sesión sigue habilitado."
    );
  if (intentosPeriodo(cuenta, periodo) >= 3)
    return (
      "Alcanzaste los tres envíos permitidos en el periodo " +
      periodo.id +
      ". Podrás solicitar la verificación en el siguiente periodo. Tu inicio de sesión sigue habilitado."
    );
}
