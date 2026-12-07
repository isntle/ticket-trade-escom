import type { BoletoDigital } from "../tipos/index.js";

const CLAVE_CACHE_BOLETOS = "ticket_trade_pases_offline_v1";

export interface CacheBoletosOffline {
  idUsuario: string;
  actualizadoEn: string;
  boletos: BoletoDigital[];
}

export function guardarBoletosOffline(
  idUsuario: string,
  boletos: readonly BoletoDigital[],
): void {
  if (!idUsuario) return;
  try {
    const vigentes = boletos.filter(
      (b) => b.idUsuario === idUsuario && b.estado === "valido",
    );
    const payload: CacheBoletosOffline = {
      idUsuario,
      actualizadoEn: new Date().toISOString(),
      boletos: vigentes,
    };
    localStorage.setItem(CLAVE_CACHE_BOLETOS, JSON.stringify(payload));
  } catch {
    // Almacenamiento lleno o restringido.
  }
}

export function leerBoletosOffline(idUsuario: string): CacheBoletosOffline | null {
  if (!idUsuario) return null;
  try {
    const crudo = localStorage.getItem(CLAVE_CACHE_BOLETOS);
    if (!crudo) return null;
    const datos = JSON.parse(crudo) as Partial<CacheBoletosOffline>;
    if (datos.idUsuario !== idUsuario || !Array.isArray(datos.boletos)) return null;
    return {
      idUsuario: datos.idUsuario,
      actualizadoEn: typeof datos.actualizadoEn === "string" ? datos.actualizadoEn : "",
      boletos: datos.boletos,
    };
  } catch {
    return null;
  }
}

export function limpiarBoletosOffline(): void {
  try {
    localStorage.removeItem(CLAVE_CACHE_BOLETOS);
  } catch {
    // Ignorar errores de almacenamiento.
  }
}
