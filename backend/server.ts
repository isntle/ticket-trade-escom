import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { app } from "./app";

const PORT = Number(process.env.PORT || 4000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rutaDist = path.resolve(__dirname, "..", "dist");
const rutaIndex = path.join(rutaDist, "index.html");

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

// Modo autónomo (Render / Railway / Docker / respaldo local): sirve el frontend compilado junto con la API.
if (fs.existsSync(rutaIndex)) {
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    next();
  });
  app.use(express.static(rutaDist, { index: false }));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(rutaIndex, (err) => {
      if (err && !res.headersSent) {
        res.status(404).end();
      }
    });
  });
}

app.listen(PORT, () => {
  console.log(` Servidor Ticket Trade escuchando en http://localhost:${PORT}`);
});

// Solo en servidor persistente; en serverless ejecutar correos:procesar con un scheduler.
if (process.env.TT_CORREO_ACTIVO === "1") {
  let ocupado = false;
  const ejecutar = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      const { procesarCorreos } = await import("./modulos/correos/servicio");
      await procesarCorreos();
    } catch {
      console.error(
        "No se pudo procesar la cola de correo. Revisa configuración y migraciones.",
      );
    } finally {
      ocupado = false;
    }
  };
  const reloj = setInterval(() => void ejecutar(), 15000);
  reloj.unref();
  void ejecutar();
}
