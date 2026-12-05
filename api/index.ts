import { waitUntil } from "@vercel/functions";
import type { IncomingMessage, ServerResponse } from "node:http";
import { app } from "../backend/app.js";
import {
  conContextoCorreo,
  contextoCorreoActual,
  precalentarTransporteCorreo,
  procesarCorreos,
} from "../backend/modulos/correos/servicio.js";

const INTERVALO_BARRIDO_MS = 60_000;
let ultimoBarridoMs = 0;

function esLecturaPrecalentamiento(req: IncomingMessage) {
  if (req.method !== "GET" || typeof req.url !== "string") return false;
  return (
    /^\/api\/taquilla\/actividades\/[1-9]\d*\/disponibilidad(?:$|\?)/.test(req.url) ||
    /^\/api\/auth\/(?:sesion|periodos)(?:$|\?)/.test(req.url) ||
    /^\/api\/estado(?:$|\?|\/)/.test(req.url)
  );
}

function puedeGenerarCorreos(req: IncomingMessage) {
  if (
    req.method === "POST" ||
    req.method === "PATCH" ||
    req.method === "PUT" ||
    req.method === "DELETE"
  ) {
    return true;
  }
  return esLecturaPrecalentamiento(req);
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const demoAislada =
    req.headers["x-tickettrade-demo"] === "1" &&
    process.env.TT_DEMO_COMPARTIDA !== "1";
  if (
    puedeGenerarCorreos(req) &&
    !demoAislada &&
    process.env.TT_CORREO_ACTIVO === "1"
  ) {
    return conContextoCorreo(() => {
      const ctx = contextoCorreoActual()!;
      // Vercel registra la tarea antes de finalizar la respuesta. El envío comienza
      // después del commit y sigue en segundo plano, sin alargar la reserva.
      waitUntil(
        new Promise<void>((resolver) => {
          res.once("close", () => {
            if (!res.writableFinished) resolver();
          });
          res.once("finish", () => {
            if (res.statusCode < 200 || res.statusCode >= 300) {
              resolver();
              return;
            }
            const locales = (
              res as ServerResponse & {
                locals?: {
                  avisosCancelacion?: number;
                  claveCorreoPrioritaria?: string;
                };
              }
            ).locals;
            const clavePrioritaria =
              locales?.claveCorreoPrioritaria || ctx.clavePrioritaria;
            const encolados = Math.max(
              ctx.encolados,
              Number(locales?.avisosCancelacion) || 0,
            );
            const debeProcesar = encolados > 0 || Boolean(clavePrioritaria);
            if (debeProcesar) {
              ultimoBarridoMs = Date.now();
              const limite = Math.max(5, Math.min(80, encolados));
              resolver(
                procesarCorreos(limite, undefined, clavePrioritaria).then(
                  () => {},
                  () => {
                    console.error(
                      "No se pudo completar el procesamiento de correo. La cola permanece en PostgreSQL.",
                    );
                  },
                ),
              );
              return;
            }
            if (ctx.precalentarSmtp || esLecturaPrecalentamiento(req)) {
              resolver(precalentarTransporteCorreo().then(() => {}, () => {}));
              return;
            }
            if (
              req.method !== "GET" &&
              Date.now() - ultimoBarridoMs >= INTERVALO_BARRIDO_MS
            ) {
              ultimoBarridoMs = Date.now();
              resolver(
                procesarCorreos(5).then(
                  () => {},
                  () => {
                    console.error(
                      "No se pudo completar el procesamiento de correo. La cola permanece en PostgreSQL.",
                    );
                  },
                ),
              );
              return;
            }
            resolver();
          });
        }),
      );
      return app(req, res);
    });
  }
  return app(req, res);
}
