import { consultarRestriccionesLote } from "./restricciones.js";
import { crearToken } from "./tokens.js";
import { boletaIdentidadValida } from "../../../src/dominio/identidad.js";
import { evaluarRequisitosContrasena } from "../../../src/utilidades/validaciones.js";
// Validación de dominio recuperada del registro de Regina; comparación exacta.
const validarDominioIdentidad = (correo: string, afiliacion: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) &&
  (afiliacion === "externo" ||
    correo.toLowerCase().split("@")[1] ===
      (afiliacion === "alumno" ? "alumno.ipn.mx" : "ipn.mx"));
import { Router, type RequestHandler } from "express";
import crypto from "node:crypto";
import {
  pool,
  conTransaccion,
  tokenPeticion,
  nombreCookieSesion,
} from "../../bd/pool.js";
import {
  hashContrasena,
  verificarContrasena,
  huella,
  origenSeguro,
} from "../../comun/seguridad.js";
export { hashContrasena, verificarContrasena } from "../../comun/seguridad.js";
export const routerAuth = Router();
const idValido = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[1-9][0-9]{0,18}$/.test(id) &&
  BigInt(id) <= 9223372036854775807n;
const proyectarDocumentoExpediente = (d: any) => ({
  ...d.metadatos,
  id: d.id,
  nombre: d.nombre,
  tamano: d.tamano,
  tipo: d.metadatos?.tipo === 'horario' ? 'horario' :
    (
      {
        "Constancia de estudios": "constancia",
        "Comprobante de adscripción": "adscripcion",
        "Acreditación de existencia de la entidad": "existencia",
        "Acreditación de representación": "representacion",
      } as any
    )[d.tipo] || "constancia",
  fechaEmision: d.metadatos?.fechaEmision || "",
});

export async function proyectarUsuariosLote(ids: readonly string[], incluirPeticiones = false) {
  const validos = ids.filter(idValido);
  if (!validos.length) return [];
  const unicos = [...new Set(validos)];

  const [cuentasRes, expedienteRes, perfilesRes, restriccionesMap] = await Promise.all([
    pool.query(
      `SELECT c.id_cuenta::text AS id,concat_ws(' ',c.nombres,c.primer_apellido,nullif(c.segundo_apellido,'')) AS nombre,c.correo,
   tc.nombre AS tipo,ec.nombre AS estado,rr.nombre AS afiliacion,c.correo_confirmado_en,e.boleta,m.rfc,(c.contrasena_hash IS NULL AND ec.nombre='Pendiente de activación') invitacion_pendiente,
   EXISTS(SELECT 1 FROM ticket_trade.v_verificaciones_vigentes v WHERE v.id_cuenta=c.id_cuenta) AS verificado,
   ARRAY(SELECT se.id_evento::text FROM ticket_trade."StaffEvento" se WHERE se.id_cuenta=c.id_cuenta) AS eventos,
   EXISTS(SELECT 1 FROM ticket_trade."JefaturaAcademia" j WHERE j.id_cuenta_empleada=c.id_cuenta) AS jefatura
   FROM ticket_trade."Cuenta" c JOIN ticket_trade."TipoCuenta" tc USING(id_tipo_cuenta) JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
   LEFT JOIN ticket_trade."PerfilUsuario" p USING(id_cuenta) LEFT JOIN ticket_trade."RolRegistro" rr USING(id_rol_registro)
   LEFT JOIN ticket_trade."Estudiante" e USING(id_cuenta) LEFT JOIN ticket_trade."EmpleadoIPN" m USING(id_cuenta) WHERE c.id_cuenta=ANY($1::bigint[])`,
      [unicos],
    ),
    pool.query(
      `SELECT s.id_cuenta::text cuenta, s.id_solicitud_verificacion::text id,s.motivo_solicitud,s.motivo_resolucion,es.nombre estado,
      s.enviada_en,s.resuelta_en,concat_ws(' ',rc.nombres,rc.primer_apellido) resolutora,
      d.numero_empleado,x.nombre_entidad,x.cargo_o_relacion,
      v.retirada_en,v.motivo_retiro,concat_ws(' ',vr.nombres,vr.primer_apellido) revocadora
      FROM ticket_trade."SolicitudVerificacion" s
      JOIN ticket_trade."EstadoSolicitudVerificacion" es USING(id_estado_solicitud_verificacion)
      LEFT JOIN ticket_trade."Cuenta" rc ON rc.id_cuenta=s.id_cuenta_resolutora
      LEFT JOIN ticket_trade."DatosVerificacionEmpleado" d USING(id_solicitud_verificacion)
      LEFT JOIN ticket_trade."DatosVerificacionExterno" x USING(id_solicitud_verificacion)
      LEFT JOIN ticket_trade."Verificacion" v ON v.id_solicitud_verificacion_aprobada=s.id_solicitud_verificacion
      LEFT JOIN ticket_trade."Cuenta" vr ON vr.id_cuenta=v.id_cuenta_retiro
      WHERE s.id_cuenta=ANY($1::bigint[]) ORDER BY s.id_solicitud_verificacion DESC`,
      [unicos],
    ),
    pool.query("SELECT id_cuenta::text cuenta, * FROM infra.perfil_interfaz WHERE id_cuenta=ANY($1::bigint[])", [unicos]),
    consultarRestriccionesLote(unicos, incluirPeticiones),
  ]);

  const idsSolicitudes = expedienteRes.rows.map((s) => s.id);
  const archivosHistoricos = idsSolicitudes.length
    ? (
        await pool.query(
          `SELECT d.id_solicitud_verificacion::text solicitud,a.id_archivo::text id,a.nombre,a.tamano_bytes tamano,td.nombre tipo,b.metadatos
    FROM ticket_trade."DocumentoVerificacion" d JOIN ticket_trade."Archivo" a USING(id_archivo)
    JOIN ticket_trade."TipoDocumentoVerificacion" td USING(id_tipo_documento_verificacion) LEFT JOIN infra.archivo_contenido b USING(id_archivo) WHERE d.id_solicitud_verificacion=ANY($1::bigint[])`,
          [idsSolicitudes],
        )
      ).rows
    : [];

  const cuentasPorId = new Map(cuentasRes.rows.map((r) => [r.id, r]));
  const solicitudesPorCuenta = new Map<string, any[]>();
  for (const s of expedienteRes.rows) {
    const lista = solicitudesPorCuenta.get(s.cuenta) || [];
    lista.push(s);
    solicitudesPorCuenta.set(s.cuenta, lista);
  }
  const archivosPorSolicitud = new Map<string, any[]>();
  for (const a of archivosHistoricos) {
    const lista = archivosPorSolicitud.get(a.solicitud) || [];
    lista.push(a);
    archivosPorSolicitud.set(a.solicitud, lista);
  }
  const perfilesPorCuenta = new Map(perfilesRes.rows.map((p) => [p.cuenta, p]));

  const proyectarFila = (r: any) => {
    const solicitudes = solicitudesPorCuenta.get(r.id) || [];
    const ex = solicitudes[0];
    const esCorreccion = ex?.motivo_resolucion?.startsWith("[CORRECCION] ");
    const documentos = ex?.estado === "Rechazada" ? [] : (ex ? archivosPorSolicitud.get(ex.id) || [] : []);
    const perfil = perfilesPorCuenta.get(r.id) || {};
    const restriccion = restriccionesMap.get(r.id) || {
      restriccionSolicitudesDesde: undefined,
      restriccionSolicitudesHasta: undefined,
      motivoRestriccion: undefined,
      peticionesRestriccion: undefined,
    };
    const roles: string[] = ["asistente"];
    if (r.tipo === "Administrador") roles.unshift("admin");
    if (r.tipo === "Subdirección") roles.unshift("subdireccion");
    if (r.verificado) roles.push("organizador");
    if (r.eventos.length) roles.push("staff");
    return {
      id: r.id,
      ...restriccion,
      estadoExpediente: r.verificado
        ? "aprobado"
        : ex?.estado === "Pendiente de revisión"
          ? "en_revision"
          : esCorreccion
            ? "requiere_correccion"
            : ex?.retirada_en
              ? "revocado"
              : ex?.estado === "Rechazada"
                ? "rechazado"
                : "sin_enviar",
      idSolicitudVerificacion: ex?.id,
      versionIdentidad: solicitudes.length,
      historialExpediente: solicitudes.flatMap((s) => {
        const docsSol = archivosPorSolicitud.get(s.id) || [];
        const base = {
          estado: s.estado === "Pendiente de revisión"
            ? "en_revision"
            : s.motivo_resolucion?.startsWith("[CORRECCION] ")
              ? "requiere_correccion"
              : s.estado === "Aprobada"
                ? "aprobado"
                : "rechazado",
          motivo: s.motivo_resolucion?.replace(/^\[CORRECCION\] /, "") || s.motivo_solicitud,
          responsable: s.resolutora || "",
          fecha: new Date(s.enviada_en).toISOString(),
          documentos: docsSol.map((d) => d.nombre),
          archivos: docsSol.map(proyectarDocumentoExpediente),
          envio: true,
        };
        if (s.retirada_en) {
          return [
            {
              estado: "revocado",
              motivo: s.motivo_retiro || "Verificación revocada por Administración.",
              responsable: s.revocadora || "Administración",
              fecha: new Date(s.retirada_en).toISOString(),
              documentos: [],
              archivos: [],
              envio: false,
            },
            base,
          ];
        }
        return [base];
      }),
      motivoExpediente: ex?.retirada_en
        ? ex.motivo_retiro
        : ex?.motivo_resolucion?.replace(/^\[CORRECCION\] /, ""),
      motivoSolicitudVerificacion: ex?.motivo_solicitud,
      numeroEmpleado: perfil.numero_empleado || ex?.numero_empleado,
      nombreOrganizacion: perfil.nombre_entidad || ex?.nombre_entidad,
      puestoContacto: perfil.cargo || ex?.cargo_o_relacion,
      telefonoContacto: perfil.telefono,
      archivosExpediente: documentos.map(proyectarDocumentoExpediente),
      nombre: r.nombre,
      correo: r.correo,
      afiliacion:
        r.tipo !== "Común"
          ? "administrativo"
          : r.afiliacion === "Estudiante"
            ? "alumno"
            : r.afiliacion === "Empleado del IPN"
              ? "profesor"
              : "externo",
      roles,
      rolActivo: roles[0],
      estaActivo: r.estado === "Activa",
      estaDesactivada: r.estado === "Desactivada",
      correoConfirmado: !!r.correo_confirmado_en,
      invitacionPendiente: !!r.invitacion_pendiente,
      esVerificado: r.verificado,
      boleta: r.boleta || undefined,
      rfc: r.rfc || undefined,
      eventosAsignadosStaff: r.eventos,
      tieneJefaturaAcademica: Boolean(r.jefatura),
      puedeAutoaprobar: false,
    };
  };

  return validos
    .map((id) => cuentasPorId.get(id))
    .filter(Boolean)
    .map(proyectarFila);
}

export async function proyectarUsuario(id: string, incluirPeticiones = false) {
  if (!idValido(id)) return null;
  return (await proyectarUsuariosLote([id], incluirPeticiones))[0] ?? null;
}
const SESION_INACTIVIDAD_MIN = 60;
const SESION_ABSOLUTA_HORAS = 12;
const LOGIN_MAX_FALLOS = 5;
const LOGIN_VENTANA_MIN = 15;
const LOGIN_BLOQUEO_MIN = 15;

const SQL_INFRA_INTENTO_LOGIN = `
CREATE SCHEMA IF NOT EXISTS infra;
CREATE TABLE IF NOT EXISTS infra.intento_login (
  correo_hash text PRIMARY KEY,
  fallos integer NOT NULL DEFAULT 0,
  ventana_inicio timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  bloqueado_hasta timestamptz
);
`;

async function ejecutarConTablaIntentos<T>(operacion: () => Promise<T>): Promise<T> {
  try {
    return await operacion();
  } catch (e: any) {
    if (e?.code === "42P01" || e?.code === "3F000") {
      await pool.query(SQL_INFRA_INTENTO_LOGIN);
      return await operacion();
    }
    throw e;
  }
}

export async function usuarioSesion(token: unknown) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = huella(token);
  const { rows } = await pool.query(
    `SELECT id_cuenta::text AS id,
            (vence_en < LEAST(creada_en + interval '${SESION_ABSOLUTA_HORAS} hours', CURRENT_TIMESTAMP + interval '55 minutes')) AS renovar
       FROM infra.sesion_http
      WHERE token_hash=$1
        AND vence_en > CURRENT_TIMESTAMP
        AND creada_en + interval '${SESION_ABSOLUTA_HORAS} hours' > CURRENT_TIMESTAMP`,
    [hash],
  );
  if (!rows[0]) return null;
  if (rows[0].renovar) {
    await pool.query(
      `UPDATE infra.sesion_http
          SET vence_en = LEAST(creada_en + interval '${SESION_ABSOLUTA_HORAS} hours', CURRENT_TIMESTAMP + interval '${SESION_INACTIVIDAD_MIN} minutes')
        WHERE token_hash=$1`,
      [hash],
    ).catch(() => {});
  }
  const u = await proyectarUsuario(rows[0].id);
  return u?.estaActivo ? u : null;
}
export const exigirSesion: RequestHandler = async (req, res, next) => {
  try {
    const u = await usuarioSesion(tokenPeticion(req));
    if (!u) {
      res.status(401).json({
        error: { codigo: "NO_AUTENTICADO", mensaje: "Inicia sesión." },
      });
      return;
    }
    res.locals.usuario = u;
    next();
  } catch (e) {
    next(e);
  }
};
export const cookies = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
};
const intentos = new Map<string, { desde: number; cantidad: number }>();
routerAuth.post("/login", origenSeguro, async (req, res, next) => {
  const ahora = Date.now(),
    ip = req.ip || "local";
  const contador = intentos.get(ip);
  if (contador && ahora - contador.desde < 60000 && contador.cantidad >= 120) {
    res.status(429).json({
      error: {
        codigo: "DEMASIADOS_INTENTOS",
        mensaje: "Espera un minuto antes de intentar de nuevo.",
      },
    });
    return;
  }
  if (intentos.size > 10000)
    for (const [clave, v] of intentos)
      if (ahora - v.desde >= 60000) intentos.delete(clave);
  intentos.set(ip, {
    desde: contador && ahora - contador.desde < 60000 ? contador.desde : ahora,
    cantidad:
      contador && ahora - contador.desde < 60000 ? contador.cantidad + 1 : 1,
  });
  const { correo, password } = req.body || {};
  if (
    typeof correo !== "string" ||
    correo.length > 320 ||
    typeof password !== "string" ||
    !password ||
    password.length > 1024
  ) {
    res.status(400).json({
      error: {
        codigo: "DATOS_INVALIDOS",
        mensaje: "Revisa correo y contraseña.",
      },
    });
    return;
  }
  try {
    const correoNormalizado = correo.trim().toLowerCase();
    const correoHash = huella(correoNormalizado);
    const bloqueoActual = await ejecutarConTablaIntentos(() =>
      pool.query(
        `SELECT bloqueado_hasta
           FROM infra.intento_login
          WHERE correo_hash=$1 AND bloqueado_hasta > CURRENT_TIMESTAMP`,
        [correoHash],
      ),
    );
    if (bloqueoActual.rows[0]) {
      const minutos = Math.max(
        1,
        Math.ceil((new Date(bloqueoActual.rows[0].bloqueado_hasta).getTime() - Date.now()) / 60000),
      );
      res.status(429).json({
        error: {
          codigo: "CUENTA_BLOQUEADA_TEMPORAL",
          mensaje: `Demasiados intentos fallidos para esta cuenta. Intenta nuevamente en ${minutos} ${minutos === 1 ? "minuto" : "minutos"}.`,
        },
      });
      return;
    }

    const { rows } = await pool.query(
      'SELECT id_cuenta::text AS id,contrasena_hash FROM ticket_trade."Cuenta" WHERE lower(correo)=lower($1)',
      [correo.trim()],
    );
    if (
      !rows[0] ||
      !(await verificarContrasena(password, rows[0].contrasena_hash))
    ) {
      const registroFallo = await ejecutarConTablaIntentos(() =>
        pool.query(
          `INSERT INTO infra.intento_login(correo_hash, fallos, ventana_inicio, bloqueado_hasta)
           VALUES($1, 1, CURRENT_TIMESTAMP, NULL)
           ON CONFLICT (correo_hash) DO UPDATE SET
             fallos = CASE
               WHEN infra.intento_login.ventana_inicio < CURRENT_TIMESTAMP - interval '${LOGIN_VENTANA_MIN} minutes'
                 THEN 1
               ELSE infra.intento_login.fallos + 1
             END,
             ventana_inicio = CASE
               WHEN infra.intento_login.ventana_inicio < CURRENT_TIMESTAMP - interval '${LOGIN_VENTANA_MIN} minutes'
                 THEN CURRENT_TIMESTAMP
               ELSE infra.intento_login.ventana_inicio
             END,
             bloqueado_hasta = CASE
               WHEN (CASE
                 WHEN infra.intento_login.ventana_inicio < CURRENT_TIMESTAMP - interval '${LOGIN_VENTANA_MIN} minutes'
                   THEN 1
                 ELSE infra.intento_login.fallos + 1
               END) >= ${LOGIN_MAX_FALLOS}
                 THEN CURRENT_TIMESTAMP + interval '${LOGIN_BLOQUEO_MIN} minutes'
               ELSE NULL
             END
           RETURNING fallos, bloqueado_hasta`,
          [correoHash],
        ),
      );
      if (registroFallo.rows[0]?.bloqueado_hasta) {
        res.status(429).json({
          error: {
            codigo: "CUENTA_BLOQUEADA_TEMPORAL",
            mensaje: `Se alcanzó el límite de ${LOGIN_MAX_FALLOS} intentos fallidos. Intenta nuevamente en ${LOGIN_BLOQUEO_MIN} minutos.`,
          },
        });
        return;
      }
      res.status(401).json({
        error: {
          codigo: "CREDENCIALES_INVALIDAS",
          mensaje: "Correo o contraseña incorrectos.",
        },
      });
      return;
    }
    const usuario = await proyectarUsuario(rows[0].id);
    if (!usuario?.estaActivo) {
      res.status(403).json({
        error: {
          codigo: "CUENTA_INACTIVA",
          mensaje: "La cuenta no está activa.",
        },
      });
      return;
    }
    await ejecutarConTablaIntentos(() =>
      pool.query("DELETE FROM infra.intento_login WHERE correo_hash=$1", [correoHash]),
    );
    const token = crypto.randomBytes(32).toString("hex");
    await conTransaccion(async (c) => {
      if (typeof tokenPeticion(req) === "string")
        await c.query("DELETE FROM infra.sesion_http WHERE token_hash=$1", [
          huella(tokenPeticion(req)),
        ]);
      await c.query(
        `INSERT INTO infra.sesion_http(token_hash,id_cuenta,vence_en) VALUES($1,$2,CURRENT_TIMESTAMP+interval '${SESION_INACTIVIDAD_MIN} minutes')`,
        [huella(token), usuario.id],
      );
    });
    res.cookie(nombreCookieSesion(), token, {
      ...cookies,
      maxAge: SESION_ABSOLUTA_HORAS * 3600000,
    });
    res.json({ datos: { usuario } });
  } catch (e) {
    next(e);
  }
});
routerAuth.get("/sesion", async (req, res, next) => {
  try {
    const usuario = await usuarioSesion(tokenPeticion(req));
    res.set("Cache-Control", "no-store").json({ datos: { usuario: usuario ?? null } });
  } catch (e) {
    next(e);
  }
});
routerAuth.get("/yo", exigirSesion, (_req, res) => {
  res.json({ datos: { usuario: res.locals.usuario } });
});
routerAuth.post("/logout", origenSeguro, async (req, res, next) => {
  try {
    if (typeof tokenPeticion(req) === "string")
      await pool.query("DELETE FROM infra.sesion_http WHERE token_hash=$1", [
        huella(tokenPeticion(req)),
      ]);
    res.clearCookie(nombreCookieSesion(), cookies);
    res.json({ datos: { exito: true } });
  } catch (e) {
    next(e);
  }
});
routerAuth.post("/registro", origenSeguro, async (req, res, next) => {
  const b = req.body || {};
  const roles = ["Estudiante", "Externo", "Empleado del IPN"];
  const afiliacion =
    b.rol === "Estudiante"
      ? "alumno"
      : b.rol === "Empleado del IPN"
        ? "profesor"
        : "externo";
  const rechazar = (codigo: string, mensaje: string) => {
    res.status(422).json({ error: { codigo, mensaje } });
  };
  if (
    typeof b.nombres !== "string" ||
    !b.nombres.trim() ||
    typeof b.primerApellido !== "string" ||
    !b.primerApellido.trim()
  ) {
    rechazar("DATOS_INVALIDOS", "Ingresa tu nombre y primer apellido.");
    return;
  }
  if (typeof b.rol !== "string" || !roles.includes(b.rol)) {
    rechazar("DATOS_INVALIDOS", "Selecciona un perfil válido (Estudiante, Empleado del IPN o Externo).");
    return;
  }
  if (typeof b.correo !== "string" || !b.correo.trim() || b.correo.length > 320) {
    rechazar("CORREO_INVALIDO", "Ingresa un correo electrónico válido.");
    return;
  }
  const correoLimpio = b.correo.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoLimpio)) {
    rechazar("CORREO_INVALIDO", "El formato del correo electrónico no es válido (ejemplo: usuario@dominio.com).");
    return;
  }
  if (!validarDominioIdentidad(correoLimpio, afiliacion)) {
    rechazar(
      "DOMINIO_CORREO_INVALIDO",
      b.rol === "Estudiante"
        ? "Para estudiantes, el correo debe terminar exactamente en @alumno.ipn.mx."
        : "Para empleados del IPN, el correo debe terminar exactamente en @ipn.mx.",
    );
    return;
  }
  if (typeof b.password !== "string" || !b.password || b.password.length > 1024) {
    rechazar("CONTRASENA_INVALIDA", "Captura una contraseña válida.");
    return;
  }
  const evalPass = evaluarRequisitosContrasena(b.password);
  if (!evalPass.valida) {
    rechazar("CONTRASENA_INVALIDA", evalPass.mensajeFaltantes);
    return;
  }
  if (
    b.rol === "Estudiante" &&
    (typeof b.boleta !== "string" || !boletaIdentidadValida(b.boleta))
  ) {
    rechazar(
      "BOLETA_INVALIDA",
      "La boleta debe tener 10 dígitos empezando con el año de ingreso (ej. 2024630123) o prefijo PE/PP seguido de 8 dígitos.",
    );
    return;
  }
  if (
    b.rol === "Empleado del IPN" &&
    (typeof b.rfc !== "string" ||
      !/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/i.test(b.rfc.trim()))
  ) {
    rechazar(
      "RFC_REQUERIDO",
      "Captura un RFC válido de 12 o 13 caracteres (ejemplo: ABCD900101XYZ).",
    );
    return;
  }
  try {
    const hash = await hashContrasena(b.password);
    const id = await conTransaccion(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO ticket_trade."Cuenta"(nombres,primer_apellido,segundo_apellido,correo,contrasena_hash,id_tipo_cuenta,id_estado_cuenta) VALUES($1,$2,$3,$4,$5,(SELECT id_tipo_cuenta FROM ticket_trade."TipoCuenta" WHERE nombre='Común'),(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Pendiente de activación')) RETURNING id_cuenta::text AS id`,
        [
          b.nombres.trim(),
          b.primerApellido.trim(),
          typeof b.segundoApellido === "string" ? b.segundoApellido.trim() : "",
          b.correo.trim().toLowerCase(),
          hash,
        ],
      );
      const id = rows[0].id;
      await c.query(
        'INSERT INTO ticket_trade."PerfilUsuario" VALUES($1,(SELECT id_rol_registro FROM ticket_trade."RolRegistro" WHERE nombre=$2))',
        [id, b.rol],
      );
      if (b.rol === "Estudiante")
        await c.query('INSERT INTO ticket_trade."Estudiante" VALUES($1,$2)', [
          id,
          b.boleta.trim().toUpperCase(),
        ]);
      if (b.rol === "Empleado del IPN")
        await c.query('INSERT INTO ticket_trade."EmpleadoIPN" VALUES($1,$2)', [
          id,
          b.rfc.trim().toUpperCase(),
        ]);
      if (b.rol === "Externo") {
        const nombreEntidad =
          typeof b.nombreOrganizacion === "string" && b.nombreOrganizacion.trim()
            ? b.nombreOrganizacion.trim().slice(0, 200)
            : null;
        const cargo =
          typeof b.puestoContacto === "string" && b.puestoContacto.trim()
            ? b.puestoContacto.trim().slice(0, 150)
            : null;
        if (nombreEntidad || cargo) {
          await c.query(
            `INSERT INTO infra.perfil_interfaz(id_cuenta,nombre_entidad,cargo) VALUES($1,$2,$3)
             ON CONFLICT(id_cuenta) DO UPDATE SET
               nombre_entidad=COALESCE(EXCLUDED.nombre_entidad,infra.perfil_interfaz.nombre_entidad),
               cargo=COALESCE(EXCLUDED.cargo,infra.perfil_interfaz.cargo)`,
            [id, nombreEntidad, cargo],
          );
        }
      }
      return {
        id,
        codigoPrueba: await crearToken(
          c,
          id,
          b.correo.trim().toLowerCase(),
          "Confirmación de correo",
        ),
      };
    });
    res.status(201).json({ datos: { ...id, correoConfirmado: false } });
  } catch (e) {
    next(e);
  }
});
