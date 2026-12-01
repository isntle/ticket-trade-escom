const CLAVE_SONIDO_CHECKIN = "ticket_trade_checkin_sonido";

export function leerPreferenciaSonidoCheckin(): boolean {
  try {
    const valor = localStorage.getItem(CLAVE_SONIDO_CHECKIN);
    return valor !== "0";
  } catch {
    return true;
  }
}

export function guardarPreferenciaSonidoCheckin(activo: boolean): void {
  try {
    localStorage.setItem(CLAVE_SONIDO_CHECKIN, activo ? "1" : "0");
  } catch {
    // Preferencia opcional; no debe interrumpir el lector.
  }
}

let contextoAudio: AudioContext | null = null;

function obtenerContextoAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!contextoAudio) {
    contextoAudio = new Ctor();
  }
  if (contextoAudio.state === "suspended") {
    void contextoAudio.resume().catch(() => {});
  }
  return contextoAudio;
}

function tocarTono(
  ctx: AudioContext,
  frecuencia: number,
  inicioSeg: number,
  duracionSeg: number,
  tipo: OscillatorType,
  gananciaPico: number,
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = tipo;
  osc.frequency.setValueAtTime(frecuencia, inicioSeg);
  gain.gain.setValueAtTime(0.0001, inicioSeg);
  gain.gain.exponentialRampToValueAtTime(gananciaPico, inicioSeg + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, inicioSeg + duracionSeg);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(inicioSeg);
  osc.stop(inicioSeg + duracionSeg + 0.02);
}

export type TipoFeedbackCheckin = "exito" | "rechazo" | "pendiente";

export function reproducirFeedbackCheckin(
  tipo: TipoFeedbackCheckin,
  conSonido: boolean,
): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      if (tipo === "exito") navigator.vibrate(60);
      else if (tipo === "rechazo") navigator.vibrate([90, 60, 90]);
      else navigator.vibrate(40);
    }
  } catch {
    // Vibración no soportada o bloqueada.
  }

  if (!conSonido) return;
  try {
    const ctx = obtenerContextoAudio();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    if (tipo === "exito") {
      tocarTono(ctx, 880, t0, 0.08, "sine", 0.14);
      tocarTono(ctx, 1318.5, t0 + 0.085, 0.11, "sine", 0.16);
    } else if (tipo === "rechazo") {
      tocarTono(ctx, 240, t0, 0.1, "triangle", 0.18);
      tocarTono(ctx, 180, t0 + 0.11, 0.13, "triangle", 0.18);
    } else {
      tocarTono(ctx, 523.25, t0, 0.09, "sine", 0.12);
    }
  } catch {
    // El audio es complementario; nunca debe interrumpir la validación.
  }
}
