import { pedirRestriccion, resolverRestriccion } from "./restricciones.js";
import {routerAltas} from './altas.js';
import { validarPeriodosIdentidad } from "../../../src/dominio/periodosIdentidad.js";
import {presentacionCompartida,presentacionAutorizada,clavePresentacionValida,crearCookiePresentacion,nombreCookiePresentacion} from "./presentacion.js";
import { Router } from "express";
import { encolarAviso, registrarAvisoBandeja } from "../correos/avisos.js";
import { pool, conTransaccion } from "../../bd/pool.js";
import { origenSeguro, hashContrasena, huella } from "../../comun/seguridad.js";
import { fallo, ruta, texto, idEntero, demoHabilitada } from "../../comun/http.js";
import { exigirSesion, proyectarUsuario, proyectarUsuariosLote } from "./auth.js";
import { crearToken, consumirToken } from "./tokens.js";
import { comprobarArchivo } from "../archivos/rutas.js";
import { evaluarRequisitosContrasena } from "../../../src/utilidades/validaciones.js";

export const routerPerfil = Router();
routerPerfil.get(
  "/periodos",
  ruta(async (_req, res) => {
    const p = await pool.query(
      `SELECT clave id,to_char(inicio,'YYYY-MM-DD') inicio,to_char(fin,'YYYY-MM-DD') fin FROM ticket_trade."PeriodoEscolar" ORDER BY inicio`,
    );
    res.json({
      datos: p.rows.map((p) => ({
        ...p,
        fuente: "Calendario académico institucional",
      })),
    });
  }),
);
const limitado = new Map<string, number>();
routerPerfil.use((req, _res, next) =>
  req.method === "GET" ? next() : origenSeguro(req, _res, next),
);
routerPerfil.get(
  "/demo",
  ruta(async (req, res) => {
    const compartida=presentacionCompartida();
    if (compartida ? !presentacionAutorizada(req) : !demoHabilitada()) return void res.json({ datos: [] });
    const r =
      await pool.query(`SELECT id_cuenta::text id,concat_ws(' ',nombres,primer_apellido) nombre,correo,correo_confirmado_en IS NOT NULL AS "correoConfirmado" FROM ticket_trade."Cuenta"
    WHERE (id_cuenta BETWEEN 1001 AND 1007 AND (correo LIKE 'cuenta%@example.invalid' OR correo='ltorres.demo@alumno.ipn.mx' OR correo LIKE 'tickettradescom+%@gmail.com')) OR correo IN ('tickettradescom+docente-redes@gmail.com','tickettradescom+docente-software@gmail.com','tickettradescom+vinculacion@gmail.com') ORDER BY id_cuenta`);
    const proyectados = await proyectarUsuariosLote(r.rows.map((row) => row.id));
    res.set("Cache-Control","no-store").json({
      datos: proyectados.map((u) => ({...u,...(compartida?{password:process.env.TT_PRESENTACION_PASSWORD}:{})})),
    });
  }),
);
routerPerfil.post('/presentacion',ruta(async(req,res)=>{
  const ip='presentacion:'+req.ip;
  if((limitado.get(ip)||0)>Date.now()-2000)fallo('Espera antes de intentarlo de nuevo.',429);
  limitado.set(ip,Date.now());
  if(!clavePresentacionValida(req.body?.clave))fallo('La clave de presentación no es válida.',403);
  res.cookie(nombreCookiePresentacion,crearCookiePresentacion(),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:12*60*60*1000});
  res.set('Cache-Control','no-store').json({datos:{exito:true}});
}));
routerPerfil.post(
  "/confirmar-correo",
  ruta(async (req, res) => {
    const yaConfirmado = await conTransaccion(async (c) => {
      const tokenLimpio =
        typeof req.body?.token === "string" ? req.body.token.trim().toLowerCase() : "";
      if (/^[a-f0-9]{64}$/.test(tokenLimpio)) {
        const previo = await c.query(
          `SELECT c.correo_confirmado_en IS NOT NULL AS confirmado, c.contrasena_hash IS NULL AS sin_pass, ec.nombre AS estado
           FROM ticket_trade."TokenCuenta" t
           JOIN ticket_trade."Cuenta" c USING(id_cuenta)
           JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
           JOIN ticket_trade."PropositoTokenCuenta" p USING(id_proposito_token_cuenta)
           WHERE t.token_hash=$1 AND p.nombre='Confirmación de correo'
           LIMIT 1`,
          [huella(tokenLimpio)],
        );
        if (previo.rowCount && previo.rows[0].estado === "Desactivada") {
          fallo("Esta cuenta está desactivada. Contacta a Administración.", 403);
        }
        if (previo.rowCount && previo.rows[0].confirmado && !previo.rows[0].sin_pass) {
          return true;
        }
      }
      const t = await consumirToken(
        c,
        tokenLimpio,
        "Confirmación de correo",
      );
      const estadoCuenta = await c.query(
        `SELECT c.contrasena_hash IS NULL AS sin_pass, ec.nombre AS estado
         FROM ticket_trade."Cuenta" c
         JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
         WHERE c.id_cuenta=$1`,
        [t.id],
      );
      if (estadoCuenta.rows[0]?.estado === "Desactivada")
        fallo("Esta cuenta está desactivada. Contacta a Administración.", 403);
      if (estadoCuenta.rows[0]?.sin_pass)
        fallo('Esta cuenta necesita crear su contraseña. Abre el enlace de activación que envió Administración.',409);
      await c.query(
        `UPDATE ticket_trade."Cuenta" SET correo_confirmado_en=CURRENT_TIMESTAMP,
      id_estado_cuenta=CASE WHEN id_estado_cuenta=(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Pendiente de activación')
      THEN (SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre='Activa') ELSE id_estado_cuenta END WHERE id_cuenta=$1 AND lower(correo)=lower($2)`,
        [t.id, t.correo],
      );
      return false;
    });
    res.json({
      datos: {
        exito: true,
        mensaje: yaConfirmado
          ? "Tu correo ya estaba confirmado. Ya puedes iniciar sesión."
          : "Correo confirmado. Ya puedes iniciar sesión.",
      },
    });
  }),
);
for (const [camino, proposito] of [
  ["reenviar-confirmacion", "Confirmación de correo"],
  ["recuperacion", "Recuperación de contraseña"],
]) {
  routerPerfil.post(
    "/" + camino,
    ruta(async (req, res) => {
      const correo = texto(req.body?.correo, "el correo", 320).toLowerCase();
      const clave = `${req.ip}:${camino}:${correo}`;
      if ((limitado.get(clave) || 0) > Date.now() - 60000)
        fallo("Espera un minuto antes de solicitar otro código.", 429);
      if (limitado.size > 5000)
        for (const [k, v] of limitado)
          if (v < Date.now() - 3600000) limitado.delete(k);
      limitado.set(clave, Date.now());
      const codigoPrueba = await conTransaccion(async (c) => {
        const r = await c.query(
          `SELECT c.id_cuenta::text id FROM ticket_trade."Cuenta" c JOIN ticket_trade."EstadoCuenta" e USING(id_estado_cuenta)
        WHERE lower(c.correo)=$1 AND e.nombre<>'Desactivada' AND ($2='Confirmación de correo' AND c.correo_confirmado_en IS NULL AND c.contrasena_hash IS NOT NULL OR $2='Recuperación de contraseña' AND c.correo_confirmado_en IS NOT NULL)`,
          [correo, proposito],
        );
        return r.rowCount
          ? crearToken(c, r.rows[0].id, correo, proposito)
          : undefined;
      });
      res.json({
        datos: {
          exito: true,
          mensaje:
            "Si la cuenta cumple los requisitos, se generó un nuevo código.",
          codigoPrueba,
        },
      });
    }),
  );
}
routerPerfil.post(
  "/restablecer-password",
  ruta(async (req, res) => {
    const password = texto(req.body?.password, "la contraseña", 1024);
    const evalPass = evaluarRequisitosContrasena(password);
    if (!evalPass.valida) fallo(evalPass.mensajeFaltantes);
    const hash = await hashContrasena(password);
    await conTransaccion(async (c) => {
      const t = await consumirToken(
        c,
        req.body?.token,
        "Recuperación de contraseña",
      );
      const estadoRes = await c.query(
        `SELECT ec.nombre AS estado
         FROM ticket_trade."Cuenta" c
         JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
         WHERE c.id_cuenta=$1`,
        [t.id],
      );
      if (estadoRes.rows[0]?.estado === "Desactivada") {
        fallo("Esta cuenta está desactivada. Contacta a Administración.", 403);
      }
      await c.query(
        'UPDATE ticket_trade."Cuenta" SET contrasena_hash=$1 WHERE id_cuenta=$2',
        [hash, t.id],
      );
      await c.query("DELETE FROM infra.sesion_http WHERE id_cuenta=$1", [t.id]);
      await c.query("SAVEPOINT limpiar_intentos_login");
      try {
        await c.query("DELETE FROM infra.intento_login WHERE correo_hash=$1", [
          huella(t.correo.trim().toLowerCase()),
        ]);
        await c.query("RELEASE SAVEPOINT limpiar_intentos_login");
      } catch (e: any) {
        await c.query("ROLLBACK TO SAVEPOINT limpiar_intentos_login");
        if (e?.code !== "42P01" && e?.code !== "3F000") throw e;
      }
      await encolarAviso(
        c,
        t.id,
        "password-restablecida:" + huella(String(req.body.token)),
        "Tu contraseña fue actualizada",
        "Se completó el restablecimiento de tu contraseña y se cerraron las sesiones anteriores. Si no reconoces este cambio, recupera tu cuenta de inmediato.",
        "/recuperar-password",
      );
    });
    res.json({
      datos: {
        exito: true,
        mensaje: "Contraseña actualizada. Inicia sesión de nuevo.",
      },
    });
  }),
);
routerPerfil.get(
  "/usuarios",
  exigirSesion,
  ruta(async (_req, res) => {
    if (
      !res.locals.usuario.roles.some((r: string) =>
        ["admin", "subdireccion"].includes(r),
      )
    )
      fallo("No tienes permiso.", 403);
    const ids = await pool.query(
      'SELECT id_cuenta::text id FROM ticket_trade."Cuenta" ORDER BY id_cuenta',
    );
    res.json({
      datos: await proyectarUsuariosLote(ids.rows.map((r) => r.id), true),
    });
  }),
);
routerPerfil.post(
  "/usuarios/:id/estado",
  exigirSesion,
  ruta(async (req, res) => {
    const admin = res.locals.usuario;
    if (!admin.roles.includes("admin")) {
      fallo("Solo Administración puede modificar el estado de la cuenta.", 403);
    }
    const id = idEntero(req.params.id);
    if (String(id) === String(admin.id)) {
      fallo("No puedes suspender tu propia cuenta.", 400);
    }
    const b = req.body || {};
    const motivo = b.motivo ? texto(b.motivo, "el motivo", 500) : undefined;
    const resultado = await conTransaccion(async (c) => {
      const q = await c.query(
        `SELECT c.id_cuenta::text, ec.nombre AS estado, c.correo,
                c.correo_confirmado_en IS NOT NULL AS correo_confirmado,
                c.contrasena_hash IS NOT NULL AS tiene_pass
         FROM ticket_trade."Cuenta" c
         JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
         WHERE c.id_cuenta=$1 FOR UPDATE OF c`,
        [id],
      );
      if (!q.rowCount) fallo("Cuenta no encontrada.", 404);
      const cuentaActual = q.rows[0];
      if (typeof b.activo !== "boolean") fallo("Indica el estado que deseas guardar.");
      const nuevoActivo = b.activo;
      if (nuevoActivo && cuentaActual.estado === "Pendiente de activación") {
        fallo("Esta cuenta aún tiene confirmación o activación pendiente. Usa «Confirmar correo» o «Reenviar invitación».", 409);
      }
      const nuevoEstadoNombre = !nuevoActivo
        ? "Desactivada"
        : cuentaActual.correo_confirmado && cuentaActual.tiene_pass
          ? "Activa"
          : "Pendiente de activación";
      if (cuentaActual.estado === nuevoEstadoNombre) return { nuevoActivo };

      await c.query(
        `UPDATE ticket_trade."Cuenta"
         SET id_estado_cuenta=(SELECT id_estado_cuenta FROM ticket_trade."EstadoCuenta" WHERE nombre=$2)
         WHERE id_cuenta=$1`,
        [id, nuevoEstadoNombre],
      );

      if (!nuevoActivo) {
        // Efecto real: invalidar sesiones activas en la BD de inmediato
        await c.query("DELETE FROM infra.sesion_http WHERE id_cuenta=$1", [id]);
        if (motivo) {
          await encolarAviso(
            c,
            String(id),
            "cuenta-suspendida:" + Date.now(),
            "Tu cuenta fue suspendida",
            `Administración suspendió tu cuenta. Motivo: ${motivo}`,
            "/login",
          );
        }
      } else {
        await encolarAviso(
          c,
          String(id),
          "cuenta-reactivada:" + Date.now(),
          "Tu cuenta fue reactivada",
          "Administración ha reactivado tu cuenta. Ya puedes iniciar sesión nuevamente.",
          "/login",
        );
      }

      return { nuevoActivo, nuevoEstadoNombre };
    });

    res.json({
      datos: {
        exito: true,
        mensaje: resultado.nuevoActivo
          ? "Cuenta activada correctamente."
          : `Cuenta suspendida correctamente.${motivo ? ` Motivo: ${motivo}` : ""}`,
        estaActivo: resultado.nuevoActivo,
        usuario: await proyectarUsuario(String(id)),
      },
    });
  }),
);
routerPerfil.get("/jefaturas/catalogo", exigirSesion, ruta(async (_req, res) => {
  if (!res.locals.usuario.roles.includes("admin")) fallo("Solo Administración puede gestionar jefaturas.", 403);
  const [academias, otorgantes] = await Promise.all([
    pool.query(`SELECT a.id_academia::text id, a.nombre, j.id_cuenta_empleada::text titular
      FROM ticket_trade."Academia" a LEFT JOIN ticket_trade."JefaturaAcademia" j USING(id_academia)
      ORDER BY a.nombre`),
    pool.query(`SELECT id_cuenta::text id, concat_ws(' ', nombres, primer_apellido, segundo_apellido) nombre
      FROM ticket_trade."Cuenta" JOIN ticket_trade."TipoCuenta" USING(id_tipo_cuenta)
      JOIN ticket_trade."EstadoCuenta" USING(id_estado_cuenta)
      WHERE "TipoCuenta".nombre='Subdirección' AND "EstadoCuenta".nombre='Activa'
      ORDER BY id_cuenta`),
  ]);
  res.set("Cache-Control", "private, no-store").json({datos: {academias: academias.rows, otorgantes: otorgantes.rows}});
}));
routerPerfil.post(
  "/periodos",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario;
    if (!u.roles.includes("admin")) {
      fallo("No tienes permiso para configurar periodos escolares.", 403);
    }
    const b = req.body || {};
    if (!Array.isArray(b.periodos) || b.periodos.length > 100) fallo("Envía una lista de hasta 100 periodos.");
    const lista = b.periodos.map((p: any) => ({
      id: texto(p?.id, "la clave del periodo", 80), inicio: p?.inicio, fin: p?.fin, fuente: "PostgreSQL",
    }));
    if (lista.some((p: any) => typeof p.inicio !== "string" || typeof p.fin !== "string"))
      fallo("Indica las fechas del periodo.");
    const error = validarPeriodosIdentidad(lista);
    if (error) fallo(error);

    await conTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");

      const existentes = await c.query(`SELECT clave id,to_char(inicio,'YYYY-MM-DD') inicio,to_char(fin,'YYYY-MM-DD') fin
        FROM ticket_trade."PeriodoEscolar" ORDER BY inicio`);
      if (typeof b.versionEsperada === "string") {
        let anterior: unknown;
        try { anterior = JSON.parse(b.versionEsperada); }
        catch { fallo("Vuelve a consultar los periodos antes de guardar.", 409); }
        const firma = (p: any) => [p?.id, p?.inicio, p?.fin];
        if (!Array.isArray(anterior) ||
            JSON.stringify(anterior.map(firma)) !== JSON.stringify(existentes.rows.map(firma)))
          fallo("Los periodos cambiaron. Recárgalos antes de guardar.", 409);
      }
      if (existentes.rows.some(p => !lista.some((n: any) => n.id === p.id)))
        fallo("Conserva las claves de los periodos existentes.", 409);
      const conTramites = await c.query(
        `SELECT DISTINCT p.clave, to_char(p.inicio,'YYYY-MM-DD') inicio, to_char(p.fin,'YYYY-MM-DD') fin FROM ticket_trade."PeriodoEscolar" p
         JOIN ticket_trade."SolicitudVerificacion" s USING(id_periodo_escolar)`,
      );
      const clavesEntrantes = new Map(lista.map((p: any) => [p.id.trim(), p]));
      if (clavesEntrantes.size !== lista.length) fallo("Hay claves de periodo duplicadas.");
      for (const row of conTramites.rows) {
        const recibido = clavesEntrantes.get(row.clave) as { inicio: string; fin: string } | undefined;
        if (!recibido || recibido.inicio !== row.inicio || recibido.fin !== row.fin) {
          fallo(
            `Conserva los periodos que ya tienen trámites de verificación; añade el siguiente periodo sin alterar el historial (periodo: ${row.clave}).`,
            409,
          );
        }
      }

      for (const p of lista) {
        await c.query(
          `INSERT INTO ticket_trade."PeriodoEscolar" (clave, inicio, fin)
           VALUES ($1, $2, $3)
           ON CONFLICT (clave) DO UPDATE SET inicio = EXCLUDED.inicio, fin = EXCLUDED.fin`,
          [p.id.trim(), p.inicio, p.fin],
        );
      }
    });

    const actualizados = await pool.query(
      `SELECT clave id, to_char(inicio, 'YYYY-MM-DD') inicio, to_char(fin, 'YYYY-MM-DD') fin
       FROM ticket_trade."PeriodoEscolar" ORDER BY inicio`,
    );

    res.json({
      datos: {
        exito: true,
        mensaje: "Periodos escolares guardados correctamente.",
        periodos: actualizados.rows.map((p) => ({
          ...p,
          fuente: "Calendario académico institucional",
        })),
      },
    });
  }),
);
routerPerfil.post(
  "/usuarios/:id/jefatura",
  exigirSesion,
  ruta(async (req, res) => {
    const operador = res.locals.usuario;
    if (!operador.roles.includes("admin")) {
      fallo("No tienes permiso para gestionar jefaturas de academia.", 403);
    }
    const targetId = idEntero(req.params.id);
    const b = req.body || {};
    if (typeof b.valor !== "boolean") fallo("Indica si deseas asignar o retirar la jefatura.");
    const valor = b.valor;
    const motivo = b.motivo ? texto(b.motivo, "el motivo", 500) : "";

    await conTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");

      if (!valor) {
        // Retiro de jefatura
        const eliminada = await c.query(
          `DELETE FROM ticket_trade."JefaturaAcademia" WHERE id_cuenta_empleada=$1 RETURNING id_academia::text`,
          [targetId],
        );
        if (!eliminada.rowCount) {
          fallo("El docente no cuenta con una jefatura de academia activa.", 404);
        }
        await encolarAviso(
          c,
          String(targetId),
          "jefatura-retirada:" + Date.now(),
          "Retiro de Jefatura de Academia",
          `Se ha retirado tu nombramiento de jefatura de academia.${motivo ? ` Motivo: ${motivo}` : ""}`,
          "/perfil",
        );
      } else {
        // Alta de jefatura
        // 1. Validar que la cuenta objetivo exista, esté activa y sea empleado del IPN
        const cuentaTarget = await c.query(
          `SELECT c.id_cuenta::text, ec.nombre AS estado,
                  EXISTS(SELECT 1 FROM ticket_trade."EmpleadoIPN" WHERE id_cuenta = c.id_cuenta) AS es_empleado
           FROM ticket_trade."Cuenta" c
           JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
           WHERE c.id_cuenta = $1`,
          [targetId],
        );
        if (!cuentaTarget.rowCount) fallo("Cuenta no encontrada.", 404);
        if (cuentaTarget.rows[0].estado !== "Activa") {
          fallo("La cuenta debe estar activa para recibir una jefatura.", 422);
        }
        if (!cuentaTarget.rows[0].es_empleado) {
          fallo("La jefatura de academia solo puede asignarse a un docente o empleado del IPN.", 422);
        }

        // 2. Validar que tenga una Verificación sin retiro, ligada a SolicitudVerificacion aprobada y periodo vigente (Regla TT012)
        const verifRow = await c.query(
          `SELECT v.id_verificacion::text, v.retirada_en, p.clave, p.inicio, p.fin,
                  ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date BETWEEN p.inicio AND p.fin) AS periodo_vigente
           FROM ticket_trade."Verificacion" v
           JOIN ticket_trade."SolicitudVerificacion" s ON s.id_solicitud_verificacion = v.id_solicitud_verificacion_aprobada
           JOIN ticket_trade."PeriodoEscolar" p USING(id_periodo_escolar)
           WHERE s.id_cuenta = $1
           ORDER BY v.id_verificacion DESC LIMIT 1`,
          [targetId],
        );
        if (!verifRow.rowCount) {
          fallo("El docente no cuenta con una verificación documental aprobada.", 422);
        }
        if (verifRow.rows[0].retirada_en) {
          fallo("La verificación documental del docente fue retirada; no puede recibir jefatura de academia.", 422);
        }
        if (!verifRow.rows[0].periodo_vigente) {
          fallo("La verificación del docente corresponde a un periodo escolar no vigente.", 422);
        }

        const idOtorganteFinal = idEntero(b.idOtorgante);
        const otorgante = await c.query(`SELECT 1 FROM ticket_trade."Cuenta" c
          JOIN ticket_trade."TipoCuenta" tc USING(id_tipo_cuenta)
          JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
          WHERE c.id_cuenta=$1 AND tc.nombre='Subdirección' AND ec.nombre='Activa'`, [idOtorganteFinal]);
        if (!otorgante.rowCount) fallo("El otorgante debe ser una cuenta activa de Subdirección.");

        let idAcademiaFinal: string;
        if (b.nombreAcademia !== undefined) {
          const nombre = texto(b.nombreAcademia, "el nombre de la academia", 120);
          const existente = await c.query('SELECT 1 FROM ticket_trade."Academia" WHERE lower(nombre)=lower($1)', [nombre]);
          if (existente.rowCount) fallo("La academia ya existe. Selecciónala en el catálogo.", 409);
          const creada = await c.query('INSERT INTO ticket_trade."Academia"(nombre) VALUES($1) RETURNING id_academia::text id', [nombre]);
          idAcademiaFinal = creada.rows[0].id;
        } else {
          idAcademiaFinal = idEntero(b.idAcademia);
          const academia = await c.query('SELECT 1 FROM ticket_trade."Academia" WHERE id_academia=$1', [idAcademiaFinal]);
          if (!academia.rowCount) fallo("Academia no encontrada.", 404);
        }
        const nombramientos = await c.query(`SELECT id_academia::text academia, id_cuenta_empleada::text titular
          FROM ticket_trade."JefaturaAcademia" WHERE id_academia=$1 OR id_cuenta_empleada=$2`,
          [idAcademiaFinal, targetId]);
        if (nombramientos.rows.some(n => n.academia === idAcademiaFinal && n.titular === targetId)) return;
        if (nombramientos.rowCount) fallo("La academia o la persona ya tiene una jefatura. Retira primero el nombramiento vigente.", 409);
        await c.query(
          `INSERT INTO ticket_trade."JefaturaAcademia" (id_academia, id_cuenta_empleada, id_cuenta_otorgante)
           VALUES ($1, $2, $3)`,
          [idAcademiaFinal, targetId, idOtorganteFinal],
        );

        await encolarAviso(
          c,
          String(targetId),
          "jefatura-asignada:" + Date.now(),
          "Nombramiento de Jefatura de Academia",
          `Se te ha asignado la jefatura de academia.${motivo ? ` Motivo: ${motivo}` : ""}`,
          "/perfil",
        );
      }
    });

    res.json({
      datos: {
        exito: true,
        mensaje: valor
          ? "Jefatura de academia asignada correctamente."
          : "Jefatura de academia retirada correctamente.",
        tieneJefaturaAcademica: valor,
        usuario: await proyectarUsuario(String(targetId)),
      },
    });
  }),
);
routerPerfil.post(
  "/perfil",
  exigirSesion,
  ruta(async (req, res) => {
    const b = req.body || {},
      id = res.locals.usuario.id;
    let requiereNuevaVerificacion = false;
    await conTransaccion(async (c) => {
      const actual = (
        await c.query(
          `SELECT concat_ws(' ', c.nombres, c.primer_apellido, nullif(c.segundo_apellido, '')) AS nombre_actual,
                  rr.nombre AS rol_registro,
                  pi.nombre_entidad AS entidad_actual,
                  pi.cargo AS cargo_actual
             FROM ticket_trade."Cuenta" c
             LEFT JOIN ticket_trade."PerfilUsuario" pu USING(id_cuenta)
             LEFT JOIN ticket_trade."RolRegistro" rr USING(id_rol_registro)
             LEFT JOIN infra.perfil_interfaz pi USING(id_cuenta)
            WHERE c.id_cuenta = $1
            FOR UPDATE OF c`,
          [id],
        )
      ).rows[0];
      const norm = (v: unknown) =>
        typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() : "";

      let cambioIdentidad = false;
      if (b.nombre !== undefined) {
        const nombre = texto(b.nombre, "el nombre", 200);
        if (actual && norm(nombre) !== norm(actual.nombre_actual)) {
          cambioIdentidad = true;
        }
        const partes = nombre.split(/\s+/);
        if (partes.length < 2) {
          fallo("Captura tu nombre completo (nombre y al menos un apellido).", 422);
        }
        await c.query(
          'UPDATE ticket_trade."Cuenta" SET nombres=$1,primer_apellido=$2,segundo_apellido=$3 WHERE id_cuenta=$4',
          [
            partes.slice(0, -2).join(" ") || partes[0],
            partes.length > 2 ? partes.at(-2) : partes.at(-1),
            "",
            id,
          ],
        );
        if (partes.length > 2)
          await c.query(
            'UPDATE ticket_trade."Cuenta" SET segundo_apellido=$1 WHERE id_cuenta=$2',
            [partes.at(-1), id],
          );
      }
      if (actual?.rol_registro === "Externo") {
        if (
          typeof b.nombreOrganizacion === "string" &&
          norm(b.nombreOrganizacion) !== norm(actual.entidad_actual)
        ) {
          cambioIdentidad = true;
        }
        if (
          typeof b.puestoContacto === "string" &&
          norm(b.puestoContacto) !== norm(actual.cargo_actual)
        ) {
          cambioIdentidad = true;
        }
      }
      await c.query(
        `INSERT INTO infra.perfil_interfaz(id_cuenta,numero_empleado,nombre_entidad,cargo,telefono) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(id_cuenta) DO UPDATE SET numero_empleado=COALESCE(EXCLUDED.numero_empleado,infra.perfil_interfaz.numero_empleado),nombre_entidad=COALESCE(EXCLUDED.nombre_entidad,infra.perfil_interfaz.nombre_entidad),cargo=COALESCE(EXCLUDED.cargo,infra.perfil_interfaz.cargo),telefono=COALESCE(EXCLUDED.telefono,infra.perfil_interfaz.telefono)`,
        [
          id,
          ...[
            "numeroEmpleado",
            "nombreOrganizacion",
            "puestoContacto",
            "telefonoContacto",
          ].map((k) =>
            typeof b[k] === "string" ? b[k].trim().slice(0, 200) : null,
          ),
        ],
      );

      // Si una persona verificada cambia nombre o datos de representación, su verificación
      // pasa a nueva revisión documental conservando eventos aprobados y reservaciones.
      if (cambioIdentidad) {
        const vig = await c.query(
          `SELECT v.id_verificacion::text id_verificacion, s.resuelta_en
             FROM ticket_trade."Verificacion" v
             JOIN ticket_trade."SolicitudVerificacion" s
               ON s.id_solicitud_verificacion = v.id_solicitud_verificacion_aprobada
             JOIN ticket_trade."PeriodoEscolar" p USING(id_periodo_escolar)
            WHERE s.id_cuenta = $1
              AND v.retirada_en IS NULL
              AND ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date BETWEEN p.inicio AND p.fin)
            ORDER BY v.id_verificacion DESC
            LIMIT 1
            FOR UPDATE OF v`,
          [id],
        );
        if (vig.rowCount) {
          requiereNuevaVerificacion = true;
          await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");
          await c.query(
            `UPDATE ticket_trade."Verificacion"
                SET retirada_en = GREATEST(CURRENT_TIMESTAMP, $3::timestamptz),
                    id_cuenta_retiro = $2,
                    motivo_retiro = 'Actualización de datos de identidad en el perfil: requiere nueva verificación documental.'
              WHERE id_verificacion = $1`,
            [vig.rows[0].id_verificacion, id, vig.rows[0].resuelta_en],
          );
          await c.query(
            'DELETE FROM ticket_trade."JefaturaAcademia" WHERE id_cuenta_empleada = $1',
            [id],
          );
          await registrarAvisoBandeja(c, {
            destinatario: id,
            tipo: "verificacion_revalidar:" + vig.rows[0].id_verificacion,
            titulo: "Tu verificación requiere nueva revisión",
            mensaje:
              "Motivo: Actualizaste tus datos de identidad en tu perfil.\n" +
              "Siguiente paso: Tus eventos y reservaciones existentes se conservan; envía nuevamente tu expediente antes de solicitar nuevos eventos.",
            referencia: "/mi-expediente",
          });
          await encolarAviso(
            c,
            id,
            "verificacion-revalidar:" + vig.rows[0].id_verificacion,
            "Tu verificación requiere nueva revisión",
            "Actualizaste tus datos de identidad en tu perfil. Tus eventos y reservaciones existentes se conservan; envía tu expediente actualizado para volver a organizar eventos.",
            "/mi-expediente",
          );
        }
      }
    });
    res.json({
      datos: {
        exito: true,
        mensaje: requiereNuevaVerificacion
          ? "Perfil actualizado. Como cambiaste datos de identidad, deberás renovar tu verificación documental; tus eventos y reservaciones se conservan."
          : "Cambios de perfil guardados correctamente.",
        requiereNuevaVerificacion,
        usuario: await proyectarUsuario(id),
      },
    });
  }),
);

routerPerfil.post(
  "/expediente",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario,
      b = req.body || {};
    if (!u.correoConfirmado) fallo("Confirma primero tu correo.", 403);
    if (u.esVerificado) fallo("Tu verificación sigue vigente. Podrás renovarla cuando corresponda.",409);
    if (u.roles.includes("admin") || u.roles.includes("subdireccion"))
      fallo("Las cuentas especiales no requieren expediente.");
    if (
      !Array.isArray(b.documentos) ||
      b.documentos.length < 1 ||
      b.documentos.length > 2
    )
      fallo("Adjunta uno o dos PDF según tu perfil.");
    const motivo = texto(b.motivoSolicitud, "el motivo de la verificación");
    const id = await conTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");
      const periodo = await c.query(
        `SELECT id_periodo_escolar FROM ticket_trade."PeriodoEscolar" WHERE (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date BETWEEN inicio AND fin ORDER BY inicio DESC LIMIT 1`,
      );
      if (!periodo.rowCount)
        fallo("No hay periodo escolar vigente. Solicita su configuración.");
      const idPeriodo = periodo.rows[0].id_periodo_escolar;
      const pendiente = await c.query(
        `SELECT 1 FROM ticket_trade."SolicitudVerificacion" s JOIN ticket_trade."EstadoSolicitudVerificacion" es USING(id_estado_solicitud_verificacion) WHERE s.id_cuenta=$1 AND es.nombre='Pendiente de revisión'`,
        [u.id],
      );
      if (pendiente.rowCount)
        fallo("Ya tienes una solicitud pendiente de revisión.", 409);
      const intentos = await c.query(
        'SELECT count(*)::int n FROM ticket_trade."SolicitudVerificacion" WHERE id_cuenta=$1 AND id_periodo_escolar=$2',
        [u.id, idPeriodo],
      );
      if (intentos.rows[0].n >= 3)
        fallo("Alcanzaste los tres envíos permitidos en este periodo.", 409);
      const tipos: Record<string, number> = {
        constancia: 1,
        horario: 1,
        adscripcion: 2,
        existencia: 3,
        representacion: 4,
      };
      const requeridos =
        u.afiliacion === "alumno"
          ? [b.documentos[0]?.tipo === "horario" ? "horario" : "constancia"]
          : u.afiliacion === "externo"
            ? ["existencia", "representacion"]
            : ["adscripcion"];
      if (
        b.documentos.length !== requeridos.length ||
        requeridos.some((t) => !b.documentos.some((d: any) => d?.tipo === t))
      )
        fallo("Faltan los documentos requeridos para tu perfil.");
      const s = await c.query(
        `INSERT INTO ticket_trade."SolicitudVerificacion"(id_cuenta,id_periodo_escolar,motivo_solicitud,enviada_en,id_estado_solicitud_verificacion)
      VALUES($1,$2,$3,CURRENT_TIMESTAMP,(SELECT id_estado_solicitud_verificacion FROM ticket_trade."EstadoSolicitudVerificacion" WHERE nombre='Pendiente de revisión')) RETURNING id_solicitud_verificacion::text id`,
        [u.id, idPeriodo, motivo],
      );
      const id = s.rows[0].id;
      const perfil =
        (
          await c.query(
            "SELECT numero_empleado,nombre_entidad,cargo FROM infra.perfil_interfaz WHERE id_cuenta=$1",
            [u.id],
          )
        ).rows[0] || {};
      if (u.afiliacion === "externo") {
        const nombreEntidad = texto(
          b.nombreEntidad || perfil.nombre_entidad,
          "la entidad",
        );
        const cargo = texto(b.cargo || perfil.cargo, "el cargo");
        await c.query(
          'INSERT INTO ticket_trade."DatosVerificacionExterno" VALUES($1,$2,$3)',
          [id, nombreEntidad, cargo],
        );
        await c.query(
          `INSERT INTO infra.perfil_interfaz(id_cuenta,nombre_entidad,cargo) VALUES($1,$2,$3)
      ON CONFLICT(id_cuenta) DO UPDATE SET nombre_entidad=EXCLUDED.nombre_entidad,cargo=EXCLUDED.cargo`,
          [u.id, nombreEntidad, cargo],
        );
      } else if (u.afiliacion !== "alumno") {
        const numeroEmpleado = texto(
          b.numeroEmpleado || perfil.numero_empleado,
          "el número de empleado",
          100,
        );
        await c.query(
          'INSERT INTO ticket_trade."DatosVerificacionEmpleado" VALUES($1,$2)',
          [id, numeroEmpleado],
        );
        await c.query(
          `INSERT INTO infra.perfil_interfaz(id_cuenta,numero_empleado) VALUES($1,$2)
      ON CONFLICT(id_cuenta) DO UPDATE SET numero_empleado=EXCLUDED.numero_empleado`,
          [u.id, numeroEmpleado],
        );
      }
      for (const d of b.documentos) {
        await comprobarArchivo(c, d.id, u.id, ["application/pdf"]);
        await c.query(
          "UPDATE infra.archivo_contenido SET metadatos=$1::jsonb WHERE id_archivo=$2",
          [
            JSON.stringify({
              tipo: d.tipo,
              fechaEmision: d.fechaEmision,
              vigenteHasta: d.vigenteHasta,
              periodo: d.periodo,
              periodoActual: d.periodoActual,
            }),
            d.id,
          ],
        );
        await c.query(
          'INSERT INTO ticket_trade."DocumentoVerificacion"(id_solicitud_verificacion,id_tipo_documento_verificacion,id_archivo) VALUES($1,$2,$3)',
          [id, tipos[d.tipo], d.id],
        );
      }
      await encolarAviso(
        c,
        u.id,
        "expediente-recibido:" + id,
        "Recibimos tu solicitud de verificación",
        "Tu expediente está pendiente de revisión por Subdirección. Recibirlo no implica su aprobación.",
        "/mi-expediente",
      );
      return id;
    });
    res
      .status(201)
      .json({ datos: { id, usuario: await proyectarUsuario(u.id) } });
  }),
);
routerPerfil.post(
  "/expedientes/:id/resolucion",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario,
      b = req.body || {},
      id = idEntero(req.params.id);
    if (!u.roles.includes("subdireccion"))
      fallo("Solo Subdirección puede revisar expedientes.", 403);
    if (!["Aprobada", "Rechazada", "Requiere corrección"].includes(b.decision))
      fallo("Decisión inválida.");
    const motivo = texto(b.motivo, "el motivo de la resolución").replace(/^(?:\[CORRECCION\]\s*)+/g, "").trim();
    if(!motivo)fallo("Escribe el motivo de la resolución.");
    await conTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");
      const s = await c.query(
        `SELECT s.id_cuenta::text titular FROM ticket_trade."SolicitudVerificacion" s JOIN ticket_trade."EstadoSolicitudVerificacion" es USING(id_estado_solicitud_verificacion)
      JOIN ticket_trade."PeriodoEscolar" p USING(id_periodo_escolar) WHERE s.id_solicitud_verificacion=$1 AND es.nombre='Pendiente de revisión' AND (CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date BETWEEN p.inicio AND p.fin FOR UPDATE OF s`,
        [id],
      );
      if (!s.rowCount) fallo("El expediente cambió o su periodo terminó.", 409);
      if (s.rows[0].titular === u.id)
        fallo("No puedes revisar tu propio expediente.", 403);
      const correccion = b.decision === "Requiere corrección";
      await c.query(
        `UPDATE ticket_trade."SolicitudVerificacion" SET id_estado_solicitud_verificacion=(SELECT id_estado_solicitud_verificacion FROM ticket_trade."EstadoSolicitudVerificacion" WHERE nombre=$2),
      resuelta_en=CURRENT_TIMESTAMP,id_cuenta_resolutora=$3,motivo_resolucion=$4 WHERE id_solicitud_verificacion=$1`,
        [
          id,
          correccion ? "Rechazada" : b.decision,
          u.id,
          correccion ? "[CORRECCION] " + motivo : motivo,
        ],
      );
      if (b.decision === "Aprobada")
        await c.query(
          'INSERT INTO ticket_trade."Verificacion"(id_solicitud_verificacion_aprobada) VALUES($1)',
          [id],
        );
      // Los documentos resueltos se conservan para el historial y la revisión.
      const tituloBandeja =
        b.decision === "Requiere corrección"
          ? "Tu expediente requiere corrección"
          : b.decision === "Aprobada"
            ? "Tu expediente fue aprobado"
            : "Tu expediente fue rechazado";
      const siguientePaso =
        b.decision === "Aprobada"
          ? "Ya puedes registrar solicitudes de eventos."
          : b.decision === "Requiere corrección"
            ? "Corrige los documentos observados y vuelve a enviar tu expediente."
            : "Revisa el motivo y verifica tus intentos disponibles en el periodo.";
      await registrarAvisoBandeja(c, {
        destinatario: s.rows[0].titular,
        tipo: "expediente_resolucion:" + id,
        titulo: tituloBandeja,
        mensaje: `Motivo: ${motivo}\nSiguiente paso: ${siguientePaso}`,
        referencia: "/mi-expediente",
      });
      await encolarAviso(
        c,
        s.rows[0].titular,
        "expediente-resuelto:" + id,
        b.decision === "Requiere corrección" ? "Tu expediente requiere corrección" : "Tu verificación fue " +
          (b.decision === "Aprobada" ? "aprobada" : "rechazada"),
        "Subdirección resolvió tu solicitud. Motivo: " + motivo,
        "/mi-expediente",
      );
    });
    res.json({ datos: { exito: true } });
  }),
);

routerPerfil.post(
  "/usuarios/:id/verificacion/revocacion",
  exigirSesion,
  ruta(async (req, res) => {
    const u = res.locals.usuario;
    const titular = idEntero(req.params.id);
    if (!u.roles.includes("admin"))
      fallo("Solo Administración puede revocar una verificación.", 403);
    if (titular === u.id)
      fallo("No puedes revocar tu propia verificación.", 403);
    const motivo = texto(req.body?.motivo, "el motivo de revocación", 500);
    await conTransaccion(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(744220261107::bigint)");
      const vig = await c.query(
        `SELECT v.id_verificacion::text id_verificacion, s.resuelta_en
           FROM ticket_trade."Verificacion" v
           JOIN ticket_trade."SolicitudVerificacion" s
             ON s.id_solicitud_verificacion = v.id_solicitud_verificacion_aprobada
           JOIN ticket_trade."PeriodoEscolar" p USING(id_periodo_escolar)
          WHERE s.id_cuenta = $1
            AND v.retirada_en IS NULL
            AND ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Mexico_City')::date BETWEEN p.inicio AND p.fin)
          ORDER BY v.id_verificacion DESC
          LIMIT 1
          FOR UPDATE OF v`,
        [titular],
      );
      if (!vig.rowCount) {
        fallo("La cuenta no tiene una verificación vigente para revocar.", 409);
      }
      await c.query(
        `UPDATE ticket_trade."Verificacion"
            SET retirada_en = GREATEST(CURRENT_TIMESTAMP, $4::timestamptz),
                id_cuenta_retiro = $2,
                motivo_retiro = $3
          WHERE id_verificacion = $1`,
        [vig.rows[0].id_verificacion, u.id, motivo, vig.rows[0].resuelta_en],
      );
      // TT012: perder verificación retira la jefatura de academia si existía.
      await c.query(
        'DELETE FROM ticket_trade."JefaturaAcademia" WHERE id_cuenta_empleada = $1',
        [titular],
      );
      // Cancela solicitudes de evento aún abiertas sin afectar eventos ya aprobados o publicados.
      await c.query(
        `UPDATE ticket_trade."SolicitudEvento" s
            SET id_estado_solicitud_evento = (
                  SELECT id_estado_solicitud_evento
                    FROM ticket_trade."EstadoSolicitudEvento"
                   WHERE nombre = 'Cancelada'
                ),
                version_edicion = s.version_edicion + 1
           FROM ticket_trade."Evento" e, ticket_trade."EstadoSolicitudEvento" es
          WHERE e.id_evento = s.id_evento
            AND es.id_estado_solicitud_evento = s.id_estado_solicitud_evento
            AND e.id_cuenta_organizadora = $1
            AND es.nombre IN ('Borrador', 'En revisión', 'Requiere corrección')`,
        [titular],
      );
      await registrarAvisoBandeja(c, {
        destinatario: titular,
        tipo: "verificacion_revocada:" + vig.rows[0].id_verificacion,
        titulo: "Tu verificación como organizador fue revocada",
        mensaje: `Motivo: ${motivo}\nSiguiente paso: Tus eventos aprobados y reservaciones existentes se conservan; consulta tu expediente para conocer tu estado actual.`,
        referencia: "/mi-expediente",
      });
      await encolarAviso(
        c,
        titular,
        "verificacion-revocada:" + vig.rows[0].id_verificacion,
        "Tu verificación como organizador fue revocada",
        `Administración revocó tu verificación documental. Motivo: ${motivo}. Los eventos ya aprobados y reservaciones existentes se conservan.`,
        "/mi-expediente",
      );
    });
    res.json({ datos: { exito: true, mensaje: "Verificación revocada correctamente." } });
  }),
);

async function comprobarGestionStaff(c: Pick<typeof pool, "query">, actor: { id: string; roles: string[] }, evento: string) {
  const { rows: [fila] } = await c.query(
    'SELECT id_cuenta_organizadora::text titular FROM ticket_trade."Evento" WHERE id_evento=$1',
    [evento],
  );
  if (!fila) fallo("Evento no encontrado.", 404);
  if (!actor.roles.includes("admin") && !(actor.roles.includes("organizador") && fila.titular === actor.id))
    fallo("Solo Administración o el organizador responsable puede gestionar el personal de acceso.", 403);
}

const inicioStaff = `SELECT min((a.fecha+a.hora_inicio) AT TIME ZONE 'America/Mexico_City') inicio FROM ticket_trade."Actividad" a JOIN ticket_trade."EstadoActividad" ea USING(id_estado_actividad) WHERE a.id_evento=$1 AND ea.nombre<>'Cancelada'`;
routerPerfil.post('/staff/:evento/invitaciones', exigirSesion, ruta(async(req,res)=>{
  const evento=idEntero(req.params.evento), actor=res.locals.usuario;
  const correo=texto(req.body?.correo,'el correo',320).toLowerCase();
  await conTransaccion(async c=>{
    await comprobarGestionStaff(c,actor,evento);
    const ev=(await c.query('SELECT id_evento,titulo FROM ticket_trade."Evento" WHERE id_evento=$1 FOR UPDATE',[evento])).rows[0];
    const tituloEvento=ev?.titulo||'un evento';
    const inicio=(await c.query(inicioStaff,[evento])).rows[0]?.inicio;
    const publicado=(await c.query(`SELECT 1 FROM ticket_trade."Evento" e JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento) WHERE e.id_evento=$1 AND ee.nombre='Publicado'`,[evento])).rowCount;
    if(!publicado||!inicio||new Date(inicio).getTime()<=Date.now()) fallo('Invita al personal antes del inicio de un evento publicado.',409);
    const cuenta=(await c.query(`SELECT c.id_cuenta::text id FROM ticket_trade."Cuenta" c JOIN ticket_trade."PerfilUsuario" p USING(id_cuenta) JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta) WHERE lower(c.correo)=$1 AND ec.nombre='Activa' AND c.correo_confirmado_en IS NOT NULL`,[correo])).rows[0];
    if(!cuenta) fallo('No se encontró una cuenta activa con ese correo confirmado.',422);
    const previa=(await c.query(`SELECT ei.nombre estado FROM ticket_trade."InvitacionStaff" i JOIN ticket_trade."EstadoInvitacionStaff" ei USING(id_estado_invitacion_staff) WHERE i.id_evento=$1 AND i.id_cuenta_invitada=$2 ORDER BY i.id_invitacion_staff DESC LIMIT 1`,[evento,cuenta.id])).rows[0];
    if(previa) fallo(previa.estado==='Aceptada'?'Esta persona ya aceptó; puedes asignarle el permiso en la lista.':'Esta persona ya recibió una invitación para este evento. Estado: '+previa.estado+'.',409);
    await c.query(`INSERT INTO ticket_trade."InvitacionStaff"(id_evento,id_cuenta_invitada,id_estado_invitacion_staff,enviada_en) VALUES($1,$2,(SELECT id_estado_invitacion_staff FROM ticket_trade."EstadoInvitacionStaff" WHERE nombre='Pendiente'),clock_timestamp())`,[evento,cuenta.id]);
    const claveAviso='invitacion-staff:'+evento+':'+cuenta.id;
    const detalleAviso=`Te invitaron como personal de acceso para «${tituloEvento}». Entra a Mi perfil para aceptar o rechazar la invitación.`;
    await registrarAvisoBandeja(c,{destinatario:cuenta.id,tipo:claveAviso,titulo:'Invitación como personal de acceso',mensaje:detalleAviso,referencia:'/perfil'});
    await encolarAviso(c,cuenta.id,claveAviso,'Invitación como personal de acceso',detalleAviso,'/perfil');
  });
  res.status(201).json({datos:{mensaje:'Invitación enviada por correo y al buzón de Ticket Trade. La persona puede aceptarla desde Mi perfil.'}});
}));
routerPerfil.get('/invitaciones-staff',exigirSesion,ruta(async(_req,res)=>{
  const r=await pool.query(`SELECT i.id_invitacion_staff::text id,e.titulo FROM ticket_trade."InvitacionStaff" i JOIN ticket_trade."EstadoInvitacionStaff" ei USING(id_estado_invitacion_staff) JOIN ticket_trade."Evento" e USING(id_evento) JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento) WHERE i.id_cuenta_invitada=$1 AND ei.nombre='Pendiente' AND ee.nombre='Publicado' AND (SELECT min((a.fecha+a.hora_inicio) AT TIME ZONE 'America/Mexico_City') FROM ticket_trade."Actividad" a JOIN ticket_trade."EstadoActividad" ea USING(id_estado_actividad) WHERE a.id_evento=e.id_evento AND ea.nombre<>'Cancelada')>clock_timestamp() ORDER BY i.enviada_en DESC`,[res.locals.usuario.id]);
  res.set('Cache-Control','no-store').json({datos:r.rows});
}));
routerPerfil.post('/invitaciones-staff/:id',exigirSesion,ruta(async(req,res)=>{
  const id=idEntero(req.params.id), u=res.locals.usuario;
  if(typeof req.body?.aceptar!=='boolean') fallo('Elige aceptar o rechazar la invitación.');
  await conTransaccion(async c=>{
    const i=(await c.query(`SELECT i.id_evento::text evento,e.titulo,e.id_cuenta_organizadora::text organizador,ei.nombre estado,ee.nombre evento_estado FROM ticket_trade."InvitacionStaff" i JOIN ticket_trade."EstadoInvitacionStaff" ei USING(id_estado_invitacion_staff) JOIN ticket_trade."Evento" e USING(id_evento) JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento) WHERE i.id_invitacion_staff=$1 AND i.id_cuenta_invitada=$2 FOR UPDATE OF i,e`,[id,u.id])).rows[0];
    if(!i) fallo('Invitación no encontrada.',404);
    const inicio=(await c.query(inicioStaff,[i.evento])).rows[0]?.inicio;
    if(i.estado!=='Pendiente'||i.evento_estado!=='Publicado'||!inicio||new Date(inicio).getTime()<=Date.now()) fallo('Esta invitación ya no está disponible.',409);
    if(!u.correoConfirmado) fallo('Confirma tu correo antes de responder.',403);
    await c.query(`UPDATE ticket_trade."InvitacionStaff" SET id_estado_invitacion_staff=(SELECT id_estado_invitacion_staff FROM ticket_trade."EstadoInvitacionStaff" WHERE nombre=$2) WHERE id_invitacion_staff=$1`,[id,req.body.aceptar?'Aceptada':'Rechazada']);
    if(req.body.aceptar) await c.query(`INSERT INTO ticket_trade."StaffEvento"(id_evento,id_cuenta) VALUES($1,$2) ON CONFLICT DO NOTHING`,[i.evento,u.id]);
    if(i.organizador && i.organizador!==u.id){
      const accion=req.body.aceptar?'aceptó':'rechazó';
      await registrarAvisoBandeja(c,{destinatario:i.organizador,tipo:`invitacion-staff-respuesta:${id}`,titulo:req.body.aceptar?'Invitación de Staff aceptada':'Invitación de Staff rechazada',mensaje:`${u.nombre} ${accion} la invitación como personal de acceso para «${i.titulo||'tu evento'}».`,referencia:'/organizador/staff'});
    }
  });
  res.json({datos:{mensaje:req.body.aceptar?'Invitación aceptada. Ya tienes habilitado Control de acceso para este evento.':'Invitación rechazada.'}});
}));

routerPerfil.get("/staff/:evento", exigirSesion, ruta(async (req, res) => {
  const evento = idEntero(req.params.evento);
  await comprobarGestionStaff(pool, res.locals.usuario, evento);
  const { rows } = await pool.query(
    `SELECT c.id_cuenta::text id, concat_ws(' ', c.nombres,c.primer_apellido,c.segundo_apellido) nombre,
       c.correo, e.nombre='Activa' "estaActivo", c.correo_confirmado_en IS NOT NULL "correoConfirmado",
       CASE WHEN s.id_cuenta IS NULL THEN ARRAY[]::text[] ELSE ARRAY[$1::text] END "eventosAsignadosStaff"
     FROM ticket_trade."Cuenta" c JOIN ticket_trade."EstadoCuenta" e USING (id_estado_cuenta)
     LEFT JOIN ticket_trade."StaffEvento" s ON s.id_cuenta=c.id_cuenta AND s.id_evento=$1
     WHERE s.id_cuenta IS NOT NULL OR (e.nombre='Activa' AND c.correo_confirmado_en IS NOT NULL AND EXISTS (
       SELECT 1 FROM ticket_trade."InvitacionStaff" i JOIN ticket_trade."EstadoInvitacionStaff" ei USING (id_estado_invitacion_staff)
       WHERE i.id_evento=$1 AND i.id_cuenta_invitada=c.id_cuenta AND ei.nombre='Aceptada'
     )) ORDER BY nombre, id`,
    [evento],
  );
  res.json({ datos: rows });
}));

routerPerfil.post("/staff/:evento/:cuenta", exigirSesion, ruta(async (req, res) => {
  const evento = idEntero(req.params.evento);
  const cuenta = idEntero(req.params.cuenta);
  const asociar = req.body?.asociar;
  if (typeof asociar !== "boolean") fallo("Indica si deseas asignar o retirar el permiso.", 422);
  await conTransaccion(async c => {
    await comprobarGestionStaff(c, res.locals.usuario, evento);
    if (!asociar) {
      await c.query('DELETE FROM ticket_trade."StaffEvento" WHERE id_evento=$1 AND id_cuenta=$2', [evento, cuenta]);
      return;
    }
    const resultado = await c.query(
      `INSERT INTO ticket_trade."StaffEvento"(id_evento,id_cuenta)
       SELECT i.id_evento,i.id_cuenta_invitada FROM ticket_trade."InvitacionStaff" i
       JOIN ticket_trade."EstadoInvitacionStaff" ei USING(id_estado_invitacion_staff)
       JOIN ticket_trade."PerfilUsuario" p ON p.id_cuenta=i.id_cuenta_invitada
       JOIN ticket_trade."Cuenta" c USING(id_cuenta)
       JOIN ticket_trade."EstadoCuenta" ec USING(id_estado_cuenta)
       WHERE i.id_evento=$1 AND i.id_cuenta_invitada=$2 AND ei.nombre='Aceptada'
         AND ec.nombre='Activa' AND c.correo_confirmado_en IS NOT NULL
       LIMIT 1 ON CONFLICT DO NOTHING`,
      [evento, cuenta],
    );
    if (!resultado.rowCount && !(await c.query(
      'SELECT 1 FROM ticket_trade."StaffEvento" WHERE id_evento=$1 AND id_cuenta=$2', [evento, cuenta],
    )).rowCount) fallo("Se requiere una cuenta activa con correo confirmado e invitación aceptada para este evento.", 409);
  });
  res.json({ datos: { mensaje: asociar ? "Permiso de acceso asignado." : "Permiso de acceso retirado." } });
}));

routerPerfil.post("/usuarios/:id/restricciones/peticiones", exigirSesion, ruta(async (req, res) => {
  await pedirRestriccion(res.locals.usuario, idEntero(req.params.id), req.body || {});
  res.json({ datos: { mensaje: "Petición enviada a Administración." } });
}));

routerPerfil.post("/usuarios/:id/restricciones/resolucion", exigirSesion, ruta(async (req, res) => {
  await resolverRestriccion(res.locals.usuario, idEntero(req.params.id), req.body || {});
  res.json({ datos: { mensaje: "Decisión de restricción guardada." } });
}));
routerPerfil.use(routerAltas);
