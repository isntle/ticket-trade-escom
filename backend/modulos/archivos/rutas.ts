import { Router, raw } from "express";
import crypto from "node:crypto";
import { conTransaccion, pool, tokenPeticion } from "../../bd/pool.js";
import { exigirSesion, usuarioSesion } from "../identidad/auth.js";
import { origenSeguro } from "../../comun/seguridad.js";
import { fallo, idEntero, ruta, texto } from "../../comun/http.js";

export const routerArchivos = Router();
routerArchivos.post(
  "/",
  exigirSesion,
  origenSeguro,
  raw({ type: ["application/pdf", "image/jpeg", "image/png"], limit: "10mb" }),
  ruta(async (req, res) => {
    const nombre = texto(req.query.nombre, "el nombre del archivo", 200);
    const bytes = req.body;
    const mime = req.get("content-type")?.split(";")[0];
    if (!Buffer.isBuffer(bytes) || !bytes.length)
      fallo("Selecciona un archivo válido.");
    if (mime === "application/pdf") {
      const contenido = bytes.toString("latin1");
      // Se permite /Encrypt porque constancias y horarios del SAES/IPN traen permisos de solo lectura sin requerir contraseña para abrir.
      if (
        !/\.pdf$/i.test(nombre) ||
        !contenido.slice(0, 1024).includes("%PDF-") ||
        !contenido.includes("%%EOF") ||
        /\/(JavaScript|JS|Launch|EmbeddedFiles)\b/.test(contenido)
      )
        fallo("Usa un PDF válido, sin acciones ni adjuntos incrustados.");
    } else {
      if (bytes.length > 5 * 1024 * 1024)
        fallo("El cartel admite hasta 5 MiB.");
      if (
        !(
          mime === "image/png" &&
          /\.png$/i.test(nombre) &&
          bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ) &&
        !(
          mime === "image/jpeg" &&
          /\.jpe?g$/i.test(nombre) &&
          bytes[0] === 255 &&
          bytes[1] === 216 &&
          bytes[2] === 255
        )
      )
        fallo("El cartel debe ser un archivo JPEG o PNG válido.");
    }
    const id = await conTransaccion(async (c) => {
      const r = await c.query(
        `INSERT INTO ticket_trade."Archivo"(clave_almacenamiento,nombre,id_tipo_mime,tamano_bytes)
      VALUES($1,$2,(SELECT id_tipo_mime FROM ticket_trade."TipoMime" WHERE nombre=$3),$4) RETURNING id_archivo::text id`,
        ["privado/" + crypto.randomUUID(), nombre, mime, bytes.length],
      );
      await c.query(
        "INSERT INTO infra.archivo_contenido(id_archivo,id_cuenta_propietaria,contenido) VALUES($1,$2,$3)",
        [r.rows[0].id, res.locals.usuario.id, bytes],
      );
      return r.rows[0].id;
    });
    res.status(201).json({
      datos: { id, nombre, tamano: bytes.length, url: `/api/archivos/${id}` },
    });
  }),
);

routerArchivos.get(
  "/eventos/:evento/:id",
  ruta(async (req, res) => {
    const evento = idEntero(req.params.evento);
    const id = idEntero(req.params.id);
    const token = req.get("X-TicketTrade-Enlace");
    res.set("Cache-Control", "private, no-store");
    if (!token || token.length > 256) fallo("Archivo no disponible.", 404);
    const { rows: [archivo] } = await pool.query(
      `SELECT a.nombre, a.clave_almacenamiento, m.nombre mime, b.contenido
       FROM ticket_trade."Evento" e
       JOIN ticket_trade."EstadoEvento" ee USING (id_estado_evento)
       JOIN ticket_trade."VisibilidadEvento" v USING (id_visibilidad_evento)
       JOIN ticket_trade."Archivo" a ON a.id_archivo = $2
       JOIN ticket_trade."TipoMime" m USING (id_tipo_mime)
       LEFT JOIN infra.archivo_contenido b ON b.id_archivo = a.id_archivo
       WHERE e.id_evento = $1 AND ee.nombre = 'Publicado' AND v.nombre = 'Privado'
         AND e.token_enlace_privado = $3
         AND m.nombre IN ('image/jpeg', 'image/png')
         AND (a.id_archivo = e.id_archivo_cartel OR EXISTS (
           SELECT 1 FROM ticket_trade."ItinerarioDia" i
           WHERE i.id_evento = e.id_evento AND i.id_archivo = a.id_archivo
         ))
         AND (b.metadatos->>'tipo') IS DISTINCT FROM 'respaldo_solicitud'
         AND NOT EXISTS (
           SELECT 1 FROM ticket_trade."DocumentoVerificacion" d WHERE d.id_archivo = a.id_archivo
         )`,
      [evento, id, token],
    );
    if (!archivo) fallo("Archivo no disponible.", 404);
    if (!archivo.contenido && archivo.clave_almacenamiento?.startsWith("/imagenes/eventos/")) {
      return res.redirect(302, archivo.clave_almacenamiento);
    }
    if (!archivo.contenido) fallo("Archivo no disponible.", 404);
    enviarArchivo(res, archivo);
  }),
);

function enviarArchivo(res: import("express").Response, archivo: {
  mime: string; nombre: string; contenido: Buffer;
}) {
  res.set({
    "Content-Type": archivo.mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "sandbox",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(archivo.nombre)}`,
  });
  res.send(archivo.contenido);
}

routerArchivos.get(
  "/:id",
  ruta(async (req, res) => {
    const id = idEntero(req.params.id);
    const { rows } = await pool.query(
      `SELECT a.nombre, a.clave_almacenamiento, m.nombre mime, b.contenido, b.id_cuenta_propietaria::text propietario,
      EXISTS(SELECT 1 FROM ticket_trade."Evento" e JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento)
        JOIN ticket_trade."VisibilidadEvento" v USING(id_visibilidad_evento) WHERE (e.id_archivo_cartel=a.id_archivo OR EXISTS(SELECT 1 FROM ticket_trade."ItinerarioDia" i WHERE i.id_evento=e.id_evento AND i.id_archivo=a.id_archivo)) AND ee.nombre='Publicado' AND v.nombre='Público') publico
      FROM ticket_trade."Archivo" a JOIN ticket_trade."TipoMime" m USING(id_tipo_mime)
      LEFT JOIN infra.archivo_contenido b USING(id_archivo) WHERE a.id_archivo=$1`,
      [id],
    );
    const a = rows[0];
    if (!a) fallo("Archivo no disponible.", 404);
    const u = await usuarioSesion(tokenPeticion(req));
    const revisor = u?.roles.some((r) => ["admin", "subdireccion"].includes(r));
    // Un revisor solo puede abrir documentos efectivamente enviados a revisión o autorizados.
    const enviado =
      revisor &&
      (
        await pool.query(
          `SELECT 1 FROM ticket_trade."DocumentoVerificacion" WHERE id_archivo=$1
           UNION
           SELECT 1 FROM ticket_trade."Evento" e
           LEFT JOIN ticket_trade."SolicitudEvento" s USING(id_evento)
           WHERE (e.id_archivo_cartel=$1 OR EXISTS(SELECT 1 FROM ticket_trade."ItinerarioDia" i WHERE i.id_evento=e.id_evento AND i.id_archivo=$1))
             AND (s.envio_inicial IS NOT NULL OR s.id_estado_solicitud_evento NOT IN (SELECT id_estado_solicitud_evento FROM ticket_trade."EstadoSolicitudEvento" WHERE nombre='Borrador') OR e.id_estado_evento IN (SELECT id_estado_evento FROM ticket_trade."EstadoEvento" WHERE nombre IN ('Publicado', 'Autorizado')))
           UNION
           SELECT 1 FROM infra.archivo_contenido ac
           JOIN ticket_trade."SolicitudEvento" s ON s.id_solicitud_evento::text = ac.metadatos->>'id_solicitud_evento'
           WHERE ac.id_archivo=$1 AND (s.envio_inicial IS NOT NULL OR s.id_estado_solicitud_evento NOT IN (SELECT id_estado_solicitud_evento FROM ticket_trade."EstadoSolicitudEvento" WHERE nombre='Borrador'))`,
          [id],
        )
      ).rowCount;
    const titular =
      u &&
      (
        await pool.query(
          `SELECT 1 FROM ticket_trade."DocumentoVerificacion" d JOIN ticket_trade."SolicitudVerificacion" s USING(id_solicitud_verificacion) WHERE d.id_archivo=$1 AND s.id_cuenta=$2
           UNION
           SELECT 1 FROM ticket_trade."Evento" e WHERE (e.id_archivo_cartel=$1 OR EXISTS(SELECT 1 FROM ticket_trade."ItinerarioDia" i WHERE i.id_evento=e.id_evento AND i.id_archivo=$1)) AND e.id_cuenta_organizadora=$2
           UNION
           SELECT 1 FROM ticket_trade."Evento" e
           JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento)
           WHERE ee.nombre='Publicado'
             AND (e.id_archivo_cartel=$1 OR EXISTS(SELECT 1 FROM ticket_trade."ItinerarioDia" i WHERE i.id_evento=e.id_evento AND i.id_archivo=$1))
             AND (
               EXISTS(SELECT 1 FROM ticket_trade."StaffEvento" se WHERE se.id_evento=e.id_evento AND se.id_cuenta=$2)
               OR EXISTS(SELECT 1 FROM ticket_trade."BoletoEvento" be JOIN ticket_trade."Reservacion" r USING(id_boleto_evento) JOIN ticket_trade."EstadoReservacion" er USING(id_estado_reservacion) WHERE be.id_evento=e.id_evento AND be.id_cuenta=$2 AND er.nombre='Confirmada')
             )
           UNION
           SELECT 1 FROM infra.archivo_contenido ac WHERE ac.id_archivo=$1 AND ac.id_cuenta_propietaria=$2`,
          [id, u.id],
        )
      ).rowCount;
    if (!a.publico && u?.id !== a.propietario && !enviado && !titular)
      fallo("No tienes permiso para abrir este archivo.", 403);

    if (!a.contenido && a.clave_almacenamiento?.startsWith("/imagenes/eventos/")) {
      return res.redirect(302, a.clave_almacenamiento);
    }
    if (!a.contenido) fallo("Archivo no disponible.", 404);

    enviarArchivo(res, a);
  }),
);

export async function comprobarArchivo(
  c: import("pg").PoolClient,
  id: unknown,
  propietario: string,
  mime: string[],
) {
  const r = await c.query(
    `SELECT 1 FROM ticket_trade."Archivo" a JOIN ticket_trade."TipoMime" m USING(id_tipo_mime)
    JOIN infra.archivo_contenido b USING(id_archivo) WHERE a.id_archivo=$1 AND b.id_cuenta_propietaria=$2 AND m.nombre=ANY($3::text[])`,
    [idEntero(id), propietario, mime],
  );
  if (!r.rowCount) fallo("Adjunta un archivo propio del formato requerido.");
}
