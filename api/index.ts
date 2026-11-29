import { waitUntil } from "@vercel/functions";
import type { IncomingMessage, ServerResponse } from "node:http";
import { app } from "../backend/app.js";
import { procesarCorreos } from "../backend/modulos/correos/servicio.js";

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const demoAislada = req.headers["x-tickettrade-demo"] === "1" && process.env.TT_DEMO_COMPARTIDA !== "1";
  if (req.method === "POST" && !demoAislada && process.env.TT_CORREO_ACTIVO === "1") {
    // Vercel registra la tarea antes de finalizar la respuesta. El envío comienza
    // después del commit y sigue en segundo plano, sin alargar la reserva.
    waitUntil(new Promise<void>((resolver) => {
      res.once("close", () => {
        if (!res.writableFinished) resolver();
      });
      res.once("finish", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          resolver();
          return;
        }
        const locales = (res as ServerResponse & { locals?: { avisosCancelacion?: number; claveCorreoPrioritaria?: string } }).locals;
        const limite = Math.max(5, Math.min(80, Number(locales?.avisosCancelacion) || 0));
        resolver(procesarCorreos(limite, undefined, locales?.claveCorreoPrioritaria)
          .then(() => {}, () => {
            console.error("No se pudo completar el procesamiento de correo. La cola permanece en PostgreSQL.");
          }));
      });
    }));
  }
  return app(req, res);
}
