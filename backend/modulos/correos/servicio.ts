import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import type { PoolClient } from "pg";
import nodemailer, { type Transporter } from "nodemailer";
import { configuracionResend, enviarPorResend } from "./resend.js";
import { configuracionSmtp, esHostLocalSmtp } from "./configuracion.js";
import { modoBaseDatos, pool } from "../../bd/pool.js";
import { cifrar, descifrar, origenCorreo } from "./seguridad.js";
import { leerBoleto, generarPdfBoleto, generarQrBoleto } from "./boleto.js";
import { plantillaToken, plantillaBoleto, plantillaBoletoEspecial, plantillaAviso } from "./plantillas.js";
import { generarCalendarioIcs } from "../../../src/utilidades/calendarioIcs.js";

const SMTP_IDLE_TIMEOUT_MS = 25_000;
const SMTP_MAX_MESSAGES = 50;
const COMANDOS_PRE_DATA = new Set(["CONN", "EHLO", "HELO", "STARTTLS", "RSET", "MAIL FROM"]);
const CODIGOS_CONEXION = new Set(["ECONNECTION", "ESOCKET", "ETIMEDOUT", "ECONNRESET", "EPIPE"]);

export interface ContextoCorreo {
  encolados: number;
  clavePrioritaria?: string;
  precalentarSmtp: boolean;
}

const contextoCorreo = new AsyncLocalStorage<ContextoCorreo>();

export function conContextoCorreo<T>(operacion: () => T): T {
  return contextoCorreo.run({ encolados: 0, precalentarSmtp: false }, operacion);
}

export function contextoCorreoActual(): ContextoCorreo | undefined {
  return contextoCorreo.getStore();
}

export function marcarPrecalentamientoCorreo() {
  const ctx = contextoCorreo.getStore();
  if (ctx) ctx.precalentarSmtp = true;
}

export function esClavePrioritaria(clave: string) {
  return (
    clave.startsWith("reserva:") ||
    clave.startsWith("token:") ||
    clave.startsWith("reenvio:") ||
    clave.startsWith("especial:")
  );
}

function etiquetaClave(clave: string) {
  if (clave.startsWith("reserva:") || clave.startsWith("especial:")) return clave;
  if (clave.startsWith("reenvio:")) return clave.split(":").slice(0, 2).join(":");
  if (clave.startsWith("token:")) return "token";
  return clave.split(":")[0] || "correo";
}

function debeReutilizarPoolSmtp(host: string) {
  return !esHostLocalSmtp(host) || process.env.TT_CORREO_POOL_LOCAL === "1";
}

function huellaConfigSmtp(opciones: ReturnType<typeof configuracionSmtp>) {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        host: opciones.host,
        port: opciones.port,
        secure: opciones.secure,
        requireTLS: opciones.requireTLS,
        user: opciones.auth?.user || "",
        pass: opciones.auth?.pass || "",
        from: process.env.SMTP_FROM || "",
      }),
    )
    .digest("hex");
}

type PoolInternoSmtp = {
  _closed?: boolean;
  _connections?: Array<{ _connected?: boolean; _closed?: boolean }>;
  _createConnection?: () => {
    available: boolean;
    _closed?: boolean;
    connect: (cb: (err: unknown) => void) => void;
    close: () => void;
    _startIdleTimer?: () => void;
    emit: (evento: string) => void;
  };
};

let transportePoolCache: {
  huella: string;
  transporte: Transporter;
} | null = null;
let precalentamientoEnCurso: Promise<boolean> | null = null;

function poolInternoDe(transporte: Transporter): PoolInternoSmtp | undefined {
  return (transporte as unknown as { transporter?: PoolInternoSmtp }).transporter;
}

function tieneConexionLista(transporte: Transporter) {
  const interno = poolInternoDe(transporte);
  return Boolean(interno?._connections?.some((c) => c._connected && !c._closed));
}

function crearTransportePool(opciones: ReturnType<typeof configuracionSmtp>) {
  return nodemailer.createTransport({
    ...opciones,
    pool: true,
    maxConnections: 1,
    maxMessages: SMTP_MAX_MESSAGES,
    idleTimeout: SMTP_IDLE_TIMEOUT_MS,
    maxRequeues: 2,
  });
}

function obtenerTransporteSmtpPool() {
  const opciones = configuracionSmtp();
  const reutilizable = debeReutilizarPoolSmtp(opciones.host);
  if (!reutilizable) {
    return { transporte: crearTransportePool(opciones), reutilizable: false };
  }
  const huella = huellaConfigSmtp(opciones);
  if (
    transportePoolCache &&
    transportePoolCache.huella === huella &&
    !poolInternoDe(transportePoolCache.transporte)?._closed
  ) {
    return { transporte: transportePoolCache.transporte, reutilizable: true };
  }
  cerrarTransporteCorreo();
  const transporte = crearTransportePool(opciones);
  transportePoolCache = { huella, transporte };
  return { transporte, reutilizable: true };
}

export function cerrarTransporteCorreo() {
  if (transportePoolCache) {
    transportePoolCache.transporte.close();
    transportePoolCache = null;
  }
  precalentamientoEnCurso = null;
}

export async function precalentarTransporteCorreo(): Promise<boolean> {
  if (!correoHabilitado() || configuracionResend()) return false;
  let obtenido: ReturnType<typeof obtenerTransporteSmtpPool>;
  try {
    obtenido = obtenerTransporteSmtpPool();
  } catch {
    return false;
  }
  if (!obtenido.reutilizable) return false;
  const interno = poolInternoDe(obtenido.transporte);
  if (!interno || interno._closed) return false;
  if (interno._connections?.some((c) => !c._closed)) return true;
  if (precalentamientoEnCurso) return precalentamientoEnCurso;
  if (typeof interno._createConnection !== "function") return false;

  const promesa = new Promise<boolean>((resolve) => {
    try {
      const recurso = interno._createConnection!();
      recurso.available = false;
      recurso.connect((err: unknown) => {
        if (err || recurso._closed || interno._closed) {
          recurso.close();
          resolve(false);
          return;
        }
        recurso.available = true;
        recurso._startIdleTimer?.();
        recurso.emit("available");
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  }).finally(() => {
    if (precalentamientoEnCurso === promesa) precalentamientoEnCurso = null;
  });
  precalentamientoEnCurso = promesa;
  return promesa;
}

function esDesconexionPreData(e: any) {
  return (
    !e?.responseCode &&
    typeof e?.command === "string" &&
    COMANDOS_PRE_DATA.has(e.command) &&
    CODIGOS_CONEXION.has(String(e?.code || ""))
  );
}

export function correoHabilitado() {
  return process.env.TT_CORREO_ACTIVO === "1" && modoBaseDatos() !== "demo";
}

export async function encolarCorreo(
  c: PoolClient,
  cuenta: string,
  clave: string,
  contenido: { tipo: string; idPase?: string; [clave: string]: unknown },
) {
  if (!correoHabilitado()) return false;
  origenCorreo();
  const r = await c.query(
    `INSERT INTO infra.correo_salida(id,clave,id_cuenta,contenido,id_pase,creada_en,actualizada_en)
     VALUES($1,$2,$3,$4,$5,clock_timestamp(),clock_timestamp())
     ON CONFLICT(clave) DO NOTHING
     RETURNING 1`,
    [
      crypto.randomUUID(),
      clave,
      cuenta,
      cifrar(contenido),
      contenido.idPase || null,
    ],
  );
  const ctx = contextoCorreo.getStore();
  if (ctx) {
    if (r.rowCount) {
      ctx.encolados++;
      if (esClavePrioritaria(clave)) ctx.clavePrioritaria = clave;
      else if (!ctx.clavePrioritaria) ctx.clavePrioritaria = clave;
    } else {
      // Si ya existía la clave pero sigue pendiente, asegurar despacho inmediato sin duplicar el conteo de nuevos encolados.
      if (!ctx.clavePrioritaria) ctx.clavePrioritaria = clave;
    }
  }
  return true;
}

export function transporteCorreo() {
  return nodemailer.createTransport(configuracionSmtp());
}

export async function procesarCorreos(
  limite = 10,
  transporte?: Pick<ReturnType<typeof transporteCorreo>, "sendMail">,
  clavePrioritaria?: string,
) {
  if (!correoHabilitado()) return { procesados: 0 };
  if (transporte) return enviarLote(limite, transporte, clavePrioritaria, undefined, false);
  const resend = configuracionResend();
  if (resend) return enviarLote(limite, undefined, clavePrioritaria, resend, false);
  const { transporte: lote, reutilizable } = obtenerTransporteSmtpPool();
  try {
    return await enviarLote(limite, lote, clavePrioritaria, undefined, reutilizable);
  } finally {
    if (!reutilizable) lote.close();
  }
}

async function reclamarTrabajo(clavePrioritaria?: string) {
  const limiteDiario = Number(process.env.TT_CORREO_LIMITE_DIARIO || 450);
  if (!Number.isInteger(limiteDiario) || limiteDiario < 1)
    throw Error("TT_CORREO_LIMITE_DIARIO inválido.");
  // Reserva el 20 % final de la cuota diaria para reservas, tokens y reenvíos.
  const limiteAvisos =
    limiteDiario >= 20 ? Math.floor(limiteDiario * 0.8) : limiteDiario;
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await cliente.query("SELECT pg_advisory_xact_lock(14920261113::bigint)");
    const { rows } = await cliente.query(
      `WITH cuota AS (
         SELECT coalesce(sum(intentos),0)::int AS usados
         FROM infra.correo_salida
         WHERE actualizada_en >= date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City'
       ),
       candidato AS (
         SELECT s.id
         FROM infra.correo_salida s, cuota
         WHERE s.estado = 'pendiente'
           AND s.siguiente_en <= clock_timestamp()
           AND cuota.usados < $2
           AND (
             cuota.usados < $3
             OR s.clave = $1
             OR s.clave LIKE 'token:%'
             OR s.clave LIKE 'reserva:%'
             OR s.clave LIKE 'reenvio:%'
             OR s.clave LIKE 'especial:%'
           )
         ORDER BY CASE
           WHEN s.clave = $1 THEN 0
           WHEN s.clave LIKE 'token:%' OR s.clave LIKE 'reserva:%' OR s.clave LIKE 'reenvio:%' OR s.clave LIKE 'especial:%' THEN 1
           ELSE 2
         END, s.creada_en, s.id
         FOR UPDATE OF s SKIP LOCKED
         LIMIT 1
       ),
       actualizado AS (
         UPDATE infra.correo_salida s
         SET estado = 'enviando',
             intentos = s.intentos + 1,
             actualizada_en = clock_timestamp()
         FROM candidato
         WHERE s.id = candidato.id
         RETURNING s.*
       )
       SELECT a.*,
         EXISTS(
           SELECT 1
           FROM infra.correo_salida o, cuota
           WHERE o.estado = 'pendiente'
             AND o.siguiente_en <= clock_timestamp()
             AND o.id <> a.id
             AND (cuota.usados + 1) < $2
             AND (
               (cuota.usados + 1) < $3
               OR o.clave LIKE 'token:%'
               OR o.clave LIKE 'reserva:%'
               OR o.clave LIKE 'reenvio:%'
               OR o.clave LIKE 'especial:%'
             )
         ) AS hay_mas
       FROM actualizado a`,
      [clavePrioritaria ?? null, limiteDiario, limiteAvisos],
    );
    await cliente.query("COMMIT");
    return rows[0] || null;
  } catch (error) {
    await cliente.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    cliente.release();
  }
}

async function enviarLote(
  limite: number,
  smtpInicial: Pick<ReturnType<typeof transporteCorreo>, "sendMail"> | undefined,
  clavePrioritaria?: string,
  resend?: NonNullable<ReturnType<typeof configuracionResend>>,
  reutilizable = false,
) {
  const limiteTiempo = Date.now() + 40000;
  let procesados = 0;
  let smtp = smtpInicial;
  for (let i = 0; i < limite && Date.now() < limiteTiempo; i++) {
    const inicioReclamo = Date.now();
    const job = await reclamarTrabajo(i === 0 ? clavePrioritaria : undefined);
    if (!job) break;
    const reclamoMs = Date.now() - inicioReclamo;
    const inicioPreparacion = Date.now();
    const hayMas = Boolean(job.hay_mas);
    let enviado = false;
    let qrMs = 0;

    // Si la conexión SMTP reutilizable está fría, inicia el saludo/TLS en paralelo
    // mientras consultamos PostgreSQL y generamos el QR.
    const reutilizoConexionAntes =
      reutilizable && smtp ? tieneConexionLista(smtp as unknown as Transporter) : false;
    if (reutilizable && !resend && !reutilizoConexionAntes) {
      void precalentarTransporteCorreo();
    }

    try {
      const d = descifrar(job.contenido);
      let to: string,
        subject: string,
        text: string,
        html: string,
        attachments: { filename: string; content: Buffer | Uint8Array; contentType: string; cid?: string }[] = [];
      if (d.tipo === "token") {
        if (typeof d.token !== "string" || !d.token) {
          await finalizar(job.id, "omitido", "TOKEN_NO_VIGENTE");
          if (!hayMas) break;
          continue;
        }
        const filaToken = (
          await pool.query(
            `SELECT concat_ws(' ', c.nombres, c.primer_apellido) AS nombre
             FROM ticket_trade."TokenCuenta" t
             JOIN ticket_trade."Cuenta" c ON c.id_cuenta = $2
             WHERE t.token_hash = $1 AND t.utilizado_en IS NULL AND t.vence_en > now()
             LIMIT 1`,
            [crypto.createHash("sha256").update(d.token).digest("hex"), job.id_cuenta],
          )
        ).rows[0];
        if (!filaToken) {
          await finalizar(job.id, "omitido", "TOKEN_NO_VIGENTE");
          if (!hayMas) break;
          continue;
        }
        to = d.correo;
        const u = new URL(
          d.activacion === true ? '/activar-cuenta' : d.proposito === "Recuperación de contraseña"
            ? "/recuperar-password"
            : "/confirmar-correo",
          origenCorreo(),
        );
        u.searchParams.set("token", d.token);
        u.searchParams.set("correo", to);
        if (modoBaseDatos() === "demo") u.searchParams.set("demo", "1");
        const nombre = filaToken.nombre || "tu cuenta";
        ({ subject, text, html } = plantillaToken(
          nombre,
          d.proposito === "Recuperación de contraseña",
          u.href,
          d.activacion === true,
        ));
      } else if (d.tipo === "boleto") {
        const b = await leerBoleto(pool, d.idPase, job.id_cuenta);
        const inicioQr = Date.now();
        const archivo = d.pdfAdjunto === false ? null : await generarPdfBoleto(b);
        const png = archivo?.png ?? await generarQrBoleto(b.qr);
        qrMs = Date.now() - inicioQr;
        to = b.correo;
        const urlBoletos = new URL("/mis-reservaciones", origenCorreo()).href;
        ({ subject, text, html } = plantillaBoleto(
          b,
          urlBoletos,
          archivo !== null,
        ));
        const icsBoleto = generarCalendarioIcs(
          b.actividades
            .filter((act) => act.estado !== "cancelado")
            .map((act, idx) => ({
              uid: `pase-${b.id}-${idx}`,
              titulo: b.titulo,
              actividad: act.nombre,
              fecha: act.fecha,
              horaInicio: act.inicio,
              horaFin: act.fin,
              ubicacion: `${act.recinto} · ${act.lugar}`,
              descripcion: `Pase Ticket Trade (${b.id}) · Titular: ${b.titular}`,
              url: urlBoletos,
            })),
        );
        attachments = [
          ...(archivo ? [{
            filename: "boleto-tickettrade.pdf",
            content: archivo.pdf,
            contentType: "application/pdf",
          }] : []),
          {
            filename: "qr.png",
            content: png,
            contentType: "image/png",
            cid: "qr-tickettrade",
          },
          ...(icsBoleto ? [{
            filename: "evento-tickettrade.ics",
            content: Buffer.from(icsBoleto, "utf8"),
            contentType: "text/calendar; charset=utf-8; method=PUBLISH",
          }] : []),
        ];
      } else if (d.tipo === "boleto_especial") {
        const esp = (
          await pool.query(
            `SELECT b.id_boleto_especial::text id,
                    b.codigo_qr qr,
                    b.codigo_manual,
                    b.invalidado_en,
                    e.titulo titulo_evento,
                    a.nombre actividad,
                    to_char(a.fecha, 'YYYY-MM-DD') fecha,
                    to_char(a.hora_inicio, 'HH24:MI') inicio,
                    to_char(a.hora_fin, 'HH24:MI') fin,
                    rec.nombre recinto,
                    coalesce(lr.codigo, 'Lugar asignado') lugar,
                    bed.tipo_especial,
                    bed.nombre_titular,
                    bed.correo_destino
               FROM ticket_trade."BoletoEspecial" b
               JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
               JOIN ticket_trade."Actividad" a USING(id_actividad)
               JOIN ticket_trade."Evento" e USING(id_evento)
               JOIN ticket_trade."Recinto" rec ON rec.id_recinto = a.id_recinto
               LEFT JOIN ticket_trade."AsignacionAsiento" aa USING(id_compromiso_cupo)
               LEFT JOIN ticket_trade."LugarActividad" la USING(id_lugar_actividad)
               LEFT JOIN ticket_trade."LugarRecinto" lr USING(id_lugar_recinto)
               JOIN infra.boleto_especial_detalle bed USING(id_boleto_especial)
              WHERE b.id_boleto_especial = $1`,
            [d.idBoletoEspecial],
          )
        ).rows[0];
        if (!esp || esp.invalidado_en) {
          await finalizar(job.id, "omitido", "BOLETO_ESPECIAL_NO_VIGENTE");
          if (!hayMas) break;
          continue;
        }
        if (typeof esp.correo_destino !== "string" || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(esp.correo_destino)) {
          throw Error("Correo de boleto especial inválido.");
        }
        const inicioQr = Date.now();
        const png = await generarQrBoleto(esp.qr);
        qrMs = Date.now() - inicioQr;
        to = esp.correo_destino;
        const tipoEtiqueta =
          esp.tipo_especial === "organizador"
            ? "Organizador"
            : esp.tipo_especial === "staff"
              ? "Staff"
              : "VIP / Invitado";
        const urlCartelera = new URL("/eventos", origenCorreo()).href;
        ({ subject, text, html } = plantillaBoletoEspecial(
          {
            titular: esp.nombre_titular || "Invitado especial",
            tipoEtiqueta,
            tituloEvento: esp.titulo_evento,
            actividad: esp.actividad,
            fecha: esp.fecha,
            inicio: esp.inicio,
            fin: esp.fin,
            recinto: esp.recinto,
            lugar: esp.lugar,
            codigoManual: esp.codigo_manual,
          },
          urlCartelera,
        ));
        const icsEsp = generarCalendarioIcs([
          {
            uid: `especial-${esp.id}`,
            titulo: esp.titulo_evento,
            actividad: esp.actividad,
            fecha: esp.fecha,
            horaInicio: esp.inicio,
            horaFin: esp.fin,
            ubicacion: `${esp.recinto} · ${esp.lugar}`,
            descripcion: `Acreditación especial (${tipoEtiqueta}) · Titular: ${esp.nombre_titular} · Código manual: ${esp.codigo_manual}`,
            url: urlCartelera,
          },
        ]);
        attachments = [
          {
            filename: "qr.png",
            content: png,
            contentType: "image/png",
            cid: "qr-tickettrade",
          },
          ...(icsEsp ? [{
            filename: "evento-tickettrade.ics",
            content: Buffer.from(icsEsp, "utf8"),
            contentType: "text/calendar; charset=utf-8; method=PUBLISH",
          }] : []),
        ];
      } else if (d.tipo === "aviso" || d.tipo === "aviso_invitado") {
        const u = (
          await pool.query(
            `SELECT correo,correo_confirmado_en,concat_ws(' ',nombres,primer_apellido) nombre
             FROM ticket_trade."Cuenta" WHERE id_cuenta=$1`,
            [job.id_cuenta],
          )
        ).rows[0];
        if (!u || (d.tipo === "aviso" && !u.correo_confirmado_en)) {
          await finalizar(job.id, "omitido", "CORREO_NO_CONFIRMADO");
          if (!hayMas) break;
          continue;
        }
        if (
          typeof d.ruta !== "string" ||
          !d.ruta.startsWith("/") ||
          d.ruta.startsWith("//") ||
          d.ruta.includes("\\")
        )
          throw Error("Ruta inválida");
        if (d.tipo === 'aviso_invitado' && (typeof d.correo !== 'string' || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(d.correo))) throw Error('Correo del invitado inválido.');
        to = d.tipo === 'aviso_invitado' ? d.correo : u.correo;
        ({ subject, text, html } = plantillaAviso(
          d.tipo === 'aviso_invitado' ? d.nombre || 'invitado' : u.nombre,
          d.titulo,
          d.detalle,
          new URL(d.ruta, origenCorreo()).href,
        ));
      } else throw Error("Tipo inválido");

      const inicioEnvio = Date.now();
      const mensaje = { to, subject, text, html, attachments };
      let referenciaProveedor: string | undefined;
      if (resend) {
        referenciaProveedor = await enviarPorResend(resend, job.id, mensaje);
      } else {
        const opcionesCorreo = {
          from: process.env.SMTP_FROM,
          ...mensaje,
          attachments: attachments.map((adjunto) => ({
            ...adjunto,
            content: Buffer.from(adjunto.content),
          })),
          messageId: `<tt.${job.id}@${(/@([^<>\s]+)>?$/.exec(process.env.SMTP_FROM || "")?.[1] || "localhost").toLowerCase()}>`,
          headers: { "Auto-Submitted": "auto-generated" },
          disableFileAccess: true,
          disableUrlAccess: true,
        };
        const enviarSmtp = async (t: Pick<ReturnType<typeof transporteCorreo>, "sendMail">) => {
          const r = await t.sendMail(opcionesCorreo);
          if (!r.accepted?.length)
            throw Object.assign(Error("No aceptado"), { responseCode: 550 });
          return r.messageId;
        };
        try {
          referenciaProveedor = await enviarSmtp(smtp!);
        } catch (errSmtp: any) {
          // Si una conexión reutilizada o precalentada cayó antes de DATA,
          // no se transmitió ningún byte del mensaje: reconectar una sola vez.
          if (reutilizable && esDesconexionPreData(errSmtp)) {
            cerrarTransporteCorreo();
            const nuevoTransporte = obtenerTransporteSmtpPool().transporte;
            smtp = nuevoTransporte;
            referenciaProveedor = await enviarSmtp(nuevoTransporte);
          } else {
            throw errSmtp;
          }
        }
      }
      enviado = true;
      const envioMs = Date.now() - inicioEnvio;
      const inicioGuardado = Date.now();
      try {
        await finalizarAceptado(job.id, referenciaProveedor);
      } catch {
        // Gmail ya aceptó el correo: nunca revertir a pendiente ni sobreescribir
        // a incierto sin referencia; la fila queda en 'enviando' evitando duplicados.
        console.error(
          "Correo aceptado por el proveedor pero no se pudo guardar en PostgreSQL",
          {
            transporte: resend ? "resend" : "smtp",
            tipo: d.tipo,
            idTrabajo: job.id,
            referencia: etiquetaClave(job.clave),
            messageId: referenciaProveedor,
          },
        );
        procesados++;
        if (!hayMas) break;
        continue;
      }
      const finGuardado = Date.now();
      const creadaMs = new Date(job.creada_en).getTime();
      console.info("Correo aceptado por el proveedor", {
        transporte: resend ? "resend" : "smtp",
        tipo: d.tipo,
        idTrabajo: job.id,
        referencia: etiquetaClave(job.clave),
        messageId: referenciaProveedor,
        intentos: job.intentos,
        reutilizoConexion: reutilizoConexionAntes,
        esperaMs: Math.max(0, inicioEnvio - creadaMs),
        colaMs: Math.max(0, inicioReclamo - creadaMs),
        reclamoMs,
        preparacionMs: inicioEnvio - inicioPreparacion,
        qrMs,
        envioMs,
        guardadoMs: finGuardado - inicioGuardado,
        totalMs: Math.max(0, finGuardado - creadaMs),
      });
    } catch (e: any) {
      // SMTP no garantiza idempotencia: timeout/caída tras DATA puede haber entregado.
      const temporal =
        !enviado &&
        (esDesconexionPreData(e) ||
          CODIGOS_CONEXION.has(String(e?.code || "")) ||
          (Number(e?.responseCode) >= 400 && Number(e?.responseCode) < 500));
      const definitivo = !enviado && Number(e?.responseCode) >= 500;
      await pool.query(
        `UPDATE infra.correo_salida
         SET estado=$2,codigo_resultado=$3,siguiente_en=clock_timestamp()+$4::interval,actualizada_en=clock_timestamp()
         WHERE id=$1`,
        [
          job.id,
          temporal && job.intentos < 4
            ? "pendiente"
            : definitivo || temporal
              ? "fallido"
              : "incierto",
          temporal
            ? (resend ? "API_TEMPORAL" : "SMTP_TEMPORAL")
            : definitivo
              ? (resend ? "API_RECHAZADO" : "SMTP_RECHAZADO")
              : "REVISAR_ENTREGA",
          temporal && job.intentos < 4 ? "45 seconds" : "5 minutes",
        ],
      );
    }
    procesados++;
    if (!hayMas) break;
  }
  return { procesados };
}

async function finalizarAceptado(id: string, referencia?: string) {
  let ultimoError: unknown;
  for (const esperaMs of [0, 150, 400]) {
    if (esperaMs > 0) await new Promise((r) => setTimeout(r, esperaMs));
    try {
      await finalizar(id, "aceptado", undefined, referencia);
      return;
    } catch (error) {
      ultimoError = error;
    }
  }
  throw ultimoError;
}

async function finalizar(
  id: string,
  estado: string,
  codigo?: string,
  referencia?: string,
) {
  await pool.query(
    `UPDATE infra.correo_salida
     SET estado=$2,codigo_resultado=$3,referencia_proveedor=$4,actualizada_en=clock_timestamp()
     WHERE id=$1`,
    [id, estado, codigo || null, referencia || null],
  );
}
