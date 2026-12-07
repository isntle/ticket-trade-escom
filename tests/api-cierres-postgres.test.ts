import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import nodemailer from "nodemailer";
import { hashContrasena } from "../backend/comun/seguridad";

test(
  "Cierres PostgreSQL: bloqueo login 5 fallos, check-in organizador, cancelación 24h, revocación, correo especial+ics y bitácora",
  { skip: !process.env.TT_API_PRUEBAS },
  async (t) => {
    const { app } = await import("../backend/app");
    const { pool, conTransaccion } = await import("../backend/bd/pool");
    const bd = (await pool.query("SELECT current_database() n")).rows[0].n;
    assert.ok(
      /^tt_pruebas_[a-f0-9]{16}$/.test(bd) && bd === process.env.TT_BD_DESECHABLE,
      "Usa npm run test:postgres; esta prueba solo admite su base desechable.",
    );

    const originales = (
      await pool.query(
        'SELECT id_cuenta, contrasena_hash FROM ticket_trade."Cuenta" WHERE id_cuenta IN (1001,1002,1003,1004,1006)',
      )
    ).rows;
    const prevCorreoActivo = process.env.TT_CORREO_ACTIVO;
    const prevClaveCorreo = process.env.TT_CORREO_CLAVE;
    const prevFrom = process.env.SMTP_FROM;

    let actRestaurar: { id: string; fecha: unknown; hora_inicio: unknown; hora_fin: unknown } | null = null;
    let verifRestaurar: string | null = null;
    let idEspecialCreado: string | null = null;
    let idReservacionCreada: string | null = null;
    let idCompromisoEspecial: string | null = null;
    let idCompromisoReserva: string | null = null;

    const servidor = http.createServer(app);
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(servidor.address() as any).port}`;

    t.after(async () => {
      process.env.TT_CORREO_ACTIVO = prevCorreoActivo;
      process.env.TT_CORREO_CLAVE = prevClaveCorreo;
      process.env.SMTP_FROM = prevFrom;
      try {
        await conTransaccion(async (c) => {
          if (actRestaurar) {
            await c.query(
              'UPDATE ticket_trade."Actividad" SET fecha=$2, hora_inicio=$3, hora_fin=$4 WHERE id_actividad=$1',
              [actRestaurar.id, actRestaurar.fecha, actRestaurar.hora_inicio, actRestaurar.hora_fin],
            );
          }
          if (idReservacionCreada) {
            await c.query("DELETE FROM infra.correo_salida WHERE clave=$1", ["reserva:" + idReservacionCreada]);
            await c.query('DELETE FROM ticket_trade."EntradaOrdinaria" WHERE id_reservacion=$1', [idReservacionCreada]);
            await c.query('DELETE FROM ticket_trade."Reservacion" WHERE id_reservacion=$1', [idReservacionCreada]);
            await c.query(
              'DELETE FROM ticket_trade."BoletoEvento" b WHERE NOT EXISTS(SELECT 1 FROM ticket_trade."Reservacion" r WHERE r.id_boleto_evento=b.id_boleto_evento)',
            );
          }
          if (idCompromisoReserva) {
            await c.query('DELETE FROM ticket_trade."AsignacionAsiento" WHERE id_compromiso_cupo=$1', [idCompromisoReserva]);
            await c.query('DELETE FROM ticket_trade."Apartado" WHERE id_compromiso_cupo=$1', [idCompromisoReserva]);
            await c.query('DELETE FROM ticket_trade."CompromisoCupo" WHERE id_compromiso_cupo=$1', [idCompromisoReserva]);
          }
          if (idEspecialCreado) {
            await c.query("DELETE FROM infra.correo_salida WHERE clave=$1", ["especial:" + idEspecialCreado]);
            await c.query('DELETE FROM ticket_trade."EntradaEspecial" WHERE id_boleto_especial=$1', [idEspecialCreado]);
            await c.query('DELETE FROM ticket_trade."BoletoEspecial" WHERE id_boleto_especial=$1', [idEspecialCreado]);
          }
          if (idCompromisoEspecial) {
            await c.query('DELETE FROM ticket_trade."AsignacionAsiento" WHERE id_compromiso_cupo=$1', [idCompromisoEspecial]);
            await c.query('DELETE FROM ticket_trade."CompromisoCupo" WHERE id_compromiso_cupo=$1', [idCompromisoEspecial]);
          }
          if (verifRestaurar) {
            await c.query(
              'UPDATE ticket_trade."Verificacion" SET retirada_en=NULL, id_cuenta_retiro=NULL, motivo_retiro=NULL WHERE id_verificacion=$1',
              [verifRestaurar],
            );
            await c.query("DELETE FROM infra.correo_salida WHERE clave=$1", ["verificacion-revocada:" + verifRestaurar]);
            await c.query('DELETE FROM ticket_trade."Notificacion" WHERE tipo=$1', ["verificacion_revocada:" + verifRestaurar]);
          }
          await c.query("DELETE FROM infra.intento_login");
          for (const cuenta of originales) {
            await c.query(
              'UPDATE ticket_trade."Cuenta" SET contrasena_hash=$1 WHERE id_cuenta=$2',
              [cuenta.contrasena_hash, cuenta.id_cuenta],
            );
          }
        });
      } finally {
        await new Promise<void>((r) => servidor.close(() => r()));
        await pool.end();
      }
    });

    const clave = "Clave-Cierres-Test-2026!";
    const hash = await hashContrasena(clave);
    await pool.query(
      'UPDATE ticket_trade."Cuenta" SET contrasena_hash=$1 WHERE id_cuenta IN (1001,1002,1003,1004,1006)',
      [hash],
    );

    async function pedir(ruta: string, datos?: unknown, cookie?: string) {
      return fetch(base + ruta, {
        method: datos === undefined ? "GET" : "POST",
        headers: {
          ...(datos === undefined ? {} : { "Content-Type": "application/json" }),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: datos === undefined ? undefined : JSON.stringify(datos),
      });
    }

    async function entrar(id: number) {
      const r = await pedir("/api/auth/login", {
        correo: `cuenta${id}@example.invalid`,
        password: clave,
      });
      assert.equal(r.status, 200, await r.clone().text());
      return r.headers.get("set-cookie")!.split(";")[0];
    }

    // 1. Bloqueo temporal tras 5 intentos fallidos por cuenta (RF-18 / T03)
    const correoBloqueo = "cuenta-bloqueo-test@example.invalid";
    for (let i = 1; i <= 4; i++) {
      const r = await pedir("/api/auth/login", {
        correo: correoBloqueo,
        password: "mal-" + i,
      });
      assert.equal(r.status, 401, `Intento ${i} debe devolver 401`);
    }
    const quinto = await pedir("/api/auth/login", {
      correo: correoBloqueo,
      password: "mal-5",
    });
    assert.equal(quinto.status, 429);
    assert.equal((await quinto.json()).error.codigo, "CUENTA_BLOQUEADA_TEMPORAL");

    // 6to intento sigue bloqueado aunque envíe otra contraseña
    const sexto = await pedir("/api/auth/login", {
      correo: correoBloqueo,
      password: clave,
    });
    assert.equal(sexto.status, 429);

    // Otras cuentas no se ven afectadas
    const cookieAdmin = await entrar(1001);
    const cookieSub = await entrar(1002);
    const cookieOrg = await entrar(1003);
    const cookieAsistente = await entrar(1004);

    // 2. Bitácora institucional unificada (RF-02 / RF-03)
    assert.equal((await pedir("/api/estado/bitacora", undefined, cookieAsistente)).status, 403);
    const resBitacora = await pedir("/api/estado/bitacora?limite=50", undefined, cookieAdmin);
    assert.equal(resBitacora.status, 200);
    assert.ok(Array.isArray((await resBitacora.json()).datos));
    assert.equal((await pedir("/api/estado/bitacora?modulo=acceso", undefined, cookieSub)).status, 200);

    // 3. Emitir boleto especial y verificar que encola y genera correo con QR + .ics (RF-73)
    let actFutura = (
      await pool.query(
        `SELECT a.id_actividad::text id, a.id_evento::text evento, a.fecha, a.hora_inicio, a.hora_fin
           FROM ticket_trade."Actividad" a
           JOIN ticket_trade."Evento" e USING(id_evento)
           JOIN ticket_trade."EstadoEvento" ee USING(id_estado_evento)
           JOIN ticket_trade."EstadoActividad" ea USING(id_estado_actividad)
           JOIN ticket_trade."TipoAcceso" ta USING(id_tipo_acceso)
          WHERE e.id_cuenta_organizadora = 1003
            AND ee.nombre = 'Publicado'
            AND ea.nombre = 'Programada'
            AND ta.nombre = 'Reservación con lugar asignado'
            AND NOT EXISTS (
              SELECT 1 FROM ticket_trade."ItinerarioDia" it
               WHERE it.id_evento = a.id_evento AND it.fecha = a.fecha
            )
            AND NOT EXISTS (
              SELECT 1 FROM ticket_trade."Apartado" ap
              JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
              WHERE cp.id_actividad = a.id_actividad AND ap.id_cuenta = 1004
            )
            AND NOT EXISTS (
              SELECT 1 FROM ticket_trade."Reservacion" r
              JOIN ticket_trade."BoletoEvento" b USING(id_boleto_evento)
              JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo)
              WHERE cp.id_actividad = a.id_actividad AND b.id_cuenta = 1004
            )
          ORDER BY ((a.fecha + a.hora_inicio) AT TIME ZONE 'America/Mexico_City' > now() + interval '48 hours') DESC,
                   a.id_actividad ASC
          LIMIT 1`,
      )
    ).rows[0];
    assert.ok(actFutura, "Debe existir una actividad publicada del organizador 1003");
    actRestaurar = {
      id: actFutura.id,
      fecha: actFutura.fecha,
      hora_inicio: actFutura.hora_inicio,
      hora_fin: actFutura.hora_fin,
    };
    await pool.query(
      `UPDATE ticket_trade."Actividad"
          SET fecha = ((now() AT TIME ZONE 'America/Mexico_City')::date + 5)
        WHERE id_actividad = $1
          AND (fecha + hora_inicio) AT TIME ZONE 'America/Mexico_City' <= now() + interval '48 hours'`,
      [actFutura.id],
    );

    process.env.TT_CORREO_ACTIVO = "1";
    process.env.TT_CORREO_CLAVE = crypto.randomBytes(32).toString("base64");
    process.env.SMTP_FROM = "Ticket Trade <pruebas@example.invalid>";

    const emision = await pedir(
      "/api/taquilla/especiales",
      {
        idEvento: actFutura.evento,
        idFechaEvento: actFutura.id,
        tipo: "vip",
        cantidad: 1,
        nombreBase: "Ponente Magistral",
        correoDestino: "ponente@example.invalid",
      },
      cookieOrg,
    );
    assert.equal(emision.status, 201, await emision.clone().text());
    const datosEmision = (await emision.json()).datos;
    assert.equal(datosEmision.correosEncolados, 1);
    idEspecialCreado = datosEmision.ids[0];
    idCompromisoEspecial = (
      await pool.query(
        'SELECT id_compromiso_cupo::text id FROM ticket_trade."BoletoEspecial" WHERE id_boleto_especial=$1',
        [idEspecialCreado],
      )
    ).rows[0]?.id || null;

    const { procesarCorreos } = await import("../backend/modulos/correos/servicio");
    const smtpStream = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const enviados: string[] = [];
    await procesarCorreos(
      5,
      {
        sendMail: async (m: any) => {
          const info = await smtpStream.sendMail(m);
          enviados.push(Buffer.from(info.message as Buffer).toString("utf8"));
          return { accepted: [m.to], messageId: "esp-local-test" };
        },
      } as any,
      "especial:" + idEspecialCreado,
    );
    const mimeEspecial = enviados.find((s) => s.includes("ponente@example.invalid"));
    assert.ok(mimeEspecial, "Debe haberse enviado el correo del boleto especial");
    assert.match(mimeEspecial, /qr\.png/);
    assert.match(mimeEspecial, /evento-tickettrade\.ics/);

    // 4. Organizador puede hacer Check-in en su propio evento sin estar en StaffEvento (RF-22 / BR-50)
    // y el servidor limita 20 capturas manuales inexistentes/min (RF-83 / RNF-25)
    await pool.query(
      'DELETE FROM ticket_trade."StaffEvento" WHERE id_evento=$1 AND id_cuenta=1003',
      [actFutura.evento],
    );
    await pool.query(
      `UPDATE ticket_trade."Actividad"
          SET fecha = (now() AT TIME ZONE 'America/Mexico_City')::date,
              hora_inicio = GREATEST(time '07:00', LEAST(((now() + interval '5 minutes') AT TIME ZONE 'America/Mexico_City')::time, time '20:45')),
              hora_fin = LEAST(GREATEST(time '07:30', ((now() + interval '65 minutes') AT TIME ZONE 'America/Mexico_City')::time), time '21:00')
        WHERE id_actividad = $1`,
      [actFutura.id],
    );

    const codigoEspecial = datosEmision.boletos[0].codigoQr;
    const checkinOrg = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actFutura.id, codigo: codigoEspecial },
      cookieOrg,
    );
    assert.equal(checkinOrg.status, 200, await checkinOrg.clone().text());

    // 20 códigos manuales inexistentes -> el 21 debe devolver 429 LIMITE_CAPTURA_MANUAL
    for (let i = 0; i < 20; i++) {
      const r = await pedir(
        "/api/taquilla/checkin",
        {
          idActividad: actFutura.id,
          codigo: "AAAAAAAAAAAAAAAA",
          capturaManual: true,
        },
        cookieOrg,
      );
      assert.equal(r.status, 409);
    }
    const bloqueoManual = await pedir(
      "/api/taquilla/checkin",
      {
        idActividad: actFutura.id,
        codigo: "BBBBBBBBBBBBBBBB",
        capturaManual: true,
      },
      cookieOrg,
    );
    assert.equal(bloqueoManual.status, 429);
    assert.equal((await bloqueoManual.json()).error.codigo, "LIMITE_CAPTURA_MANUAL");

    // 5. Cancelación voluntaria con menos de 24h debe ser rechazada por el servidor (RF-72 / BR-41)
    // Despeja actividades sembradas en el mismo recinto/día de prueba para que el traslado a +2h no choque con TT020 a ninguna hora del día.
    await pool.query(
      `UPDATE ticket_trade."Actividad"
          SET id_estado_actividad = (SELECT id_estado_actividad FROM ticket_trade."EstadoActividad" WHERE nombre = 'Cancelada')
        WHERE id_actividad <> $1
          AND id_recinto = (SELECT id_recinto FROM ticket_trade."Actividad" WHERE id_actividad = $1)
          AND fecha IN ((now() AT TIME ZONE 'America/Mexico_City')::date, ((now() AT TIME ZONE 'America/Mexico_City')::date + 1))`,
      [actFutura.id],
    );
    await pool.query(
      `UPDATE ticket_trade."Actividad"
          SET fecha = CASE
                WHEN ((now() + interval '2 hours') AT TIME ZONE 'America/Mexico_City')::time BETWEEN time '07:00' AND time '19:30'
                  THEN (now() AT TIME ZONE 'America/Mexico_City')::date
                ELSE ((now() AT TIME ZONE 'America/Mexico_City')::date + 1)
              END,
              hora_inicio = CASE
                WHEN ((now() + interval '2 hours') AT TIME ZONE 'America/Mexico_City')::time BETWEEN time '07:00' AND time '19:30'
                  THEN ((now() + interval '2 hours') AT TIME ZONE 'America/Mexico_City')::time
                ELSE time '09:00'
              END,
              hora_fin = CASE
                WHEN ((now() + interval '2 hours') AT TIME ZONE 'America/Mexico_City')::time BETWEEN time '07:00' AND time '19:30'
                  THEN ((now() + interval '3 hours') AT TIME ZONE 'America/Mexico_City')::time
                ELSE time '10:00'
              END
        WHERE id_actividad = $1`,
      [actFutura.id],
    );
    const lugares = await (await pedir(`/api/taquilla/actividades/${actFutura.id}/lugares`, undefined, cookieAsistente)).json();
    const libre = lugares.datos.lugares.find((l: any) => !l.ocupado && !l.averiado && l.categoria === "Asistente");
    assert.ok(libre);
    const ap = await pedir(
      "/api/taquilla/apartados",
      { idActividad: actFutura.id, idLugar: libre.id },
      cookieAsistente,
    );
    assert.equal(ap.status, 201, await ap.clone().text());
    const idAp = (await ap.json()).datos.id;
    const conf = await pedir(`/api/taquilla/apartados/${idAp}/confirmacion`, {}, cookieAsistente);
    assert.equal(conf.status, 201, await conf.clone().text());
    idReservacionCreada = (await conf.json()).datos.id;
    idCompromisoReserva = (
      await pool.query(
        'SELECT id_compromiso_cupo::text id FROM ticket_trade."Reservacion" WHERE id_reservacion=$1',
        [idReservacionCreada],
      )
    ).rows[0]?.id || null;
    const cancelaTarde = await pedir(
      `/api/taquilla/reservaciones/${idReservacionCreada}/cancelacion`,
      {},
      cookieAsistente,
    );
    assert.equal(cancelaTarde.status, 409);
    assert.match((await cancelaTarde.json()).error.mensaje, /24 horas/);

    // 6. Revocación de verificación de identidad por Administración (RF-15 / CU-ID08)
    const verifAntes = (
      await pool.query(
        `SELECT v.id_verificacion::text id
           FROM ticket_trade."Verificacion" v
           JOIN ticket_trade."SolicitudVerificacion" s
             ON s.id_solicitud_verificacion = v.id_solicitud_verificacion_aprobada
          WHERE s.id_cuenta = 1003 AND v.retirada_en IS NULL
          LIMIT 1`,
      )
    ).rows[0];
    assert.ok(verifAntes, "Cuenta 1003 debe iniciar con verificación vigente");
    verifRestaurar = verifAntes.id;

    assert.equal(
      (await pedir("/api/auth/usuarios/1003/verificacion/revocacion", { motivo: "Intento no autorizado" }, cookieSub)).status,
      403,
    );
    const revocacion = await pedir(
      "/api/auth/usuarios/1003/verificacion/revocacion",
      { motivo: "Revocación de prueba por auditoría institucional" },
      cookieAdmin,
    );
    assert.equal(revocacion.status, 200, await revocacion.clone().text());

    const perfilRevocado = await (await pedir("/api/auth/yo", undefined, cookieOrg)).json();
    assert.equal(perfilRevocado.datos.usuario.esVerificado, false);
    assert.equal(perfilRevocado.datos.usuario.estadoExpediente, "revocado");

    // Verificar que la revocación quedó en la bitácora institucional
    const bitacoraVerif = await (await pedir("/api/estado/bitacora?modulo=verificacion", undefined, cookieAdmin)).json();
    assert.ok(
      bitacoraVerif.datos.some((r: any) => r.accion === "Verificación revocada"),
      "La revocación debe aparecer en la bitácora institucional",
    );

    // 7. Errores específicos en registro: dominio de correo separado de contraseña y regex de boleta
    const regDominioMal = await pedir("/api/auth/registro", {
      nombres: "Regina",
      primerApellido: "Juárez",
      correo: "regina@gmail.com",
      password: "Password2026",
      rol: "Estudiante",
      boleta: "2024630123",
    });
    assert.equal(regDominioMal.status, 422);
    const errDominio = (await regDominioMal.json()).error;
    assert.equal(errDominio.codigo, "DOMINIO_CORREO_INVALIDO");
    assert.match(errDominio.mensaje, /@alumno\.ipn\.mx/);

    const regBoletaInvalida = await pedir("/api/auth/registro", {
      nombres: "Regina",
      primerApellido: "Juárez",
      correo: "regina.boleta@alumno.ipn.mx",
      password: "Password2026",
      rol: "Estudiante",
      boleta: "5555555555",
    });
    assert.equal(regBoletaInvalida.status, 422);
    assert.equal((await regBoletaInvalida.json()).error.codigo, "BOLETA_INVALIDA");

    // 8. Público permitido (RF-62) validado en el backend al apartar lugar
    const { guardarPublicoPermitido } = await import("../backend/modulos/taquilla/publico");
    await guardarPublicoPermitido(pool, actFutura.evento, "estudiantes_ipn");
    try {
      const lugaresPub = await (await pedir(`/api/taquilla/actividades/${actFutura.id}/lugares`, undefined, cookieOrg)).json();
      const librePub = lugaresPub.datos.lugares.find((l: any) => !l.ocupado && !l.averiado && l.categoria === "Asistente");
      assert.ok(librePub);
      const bloqueoPublico = await pedir(
        "/api/taquilla/apartados",
        { idActividad: actFutura.id, idLugar: librePub.id },
        cookieOrg,
      );
      assert.equal(bloqueoPublico.status, 403);
      assert.equal((await bloqueoPublico.json()).error.codigo, "PUBLICO_NO_PERMITIDO");
    } finally {
      await guardarPublicoPermitido(pool, actFutura.evento, "todos");
    }

    // 9. Cambio de nombre en cuenta verificada marca verificación para nueva revisión (Punto 5)
    await pool.query(
      'UPDATE ticket_trade."Verificacion" SET retirada_en=NULL, id_cuenta_retiro=NULL, motivo_retiro=NULL WHERE id_verificacion=$1',
      [verifRestaurar],
    );
    const nombreAntes = (
      await pool.query(
        'SELECT nombres, primer_apellido, segundo_apellido FROM ticket_trade."Cuenta" WHERE id_cuenta=1003',
      )
    ).rows[0];
    try {
      const cambioPerfil = await pedir(
        "/api/auth/perfil",
        { nombre: "Organizador Renombrado Prueba" },
        cookieOrg,
      );
      assert.equal(cambioPerfil.status, 200, await cambioPerfil.clone().text());
      const datosCambio = (await cambioPerfil.json()).datos;
      assert.equal(datosCambio.requiereNuevaVerificacion, true);
      assert.equal(datosCambio.usuario.esVerificado, false);
    } finally {
      await pool.query(
        'UPDATE ticket_trade."Cuenta" SET nombres=$1, primer_apellido=$2, segundo_apellido=$3 WHERE id_cuenta=1003',
        [nombreAntes.nombres, nombreAntes.primer_apellido, nombreAntes.segundo_apellido],
      );
      await pool.query('DELETE FROM ticket_trade."Notificacion" WHERE tipo=$1', ["verificacion_revalidar:" + verifRestaurar]);
      await pool.query("DELETE FROM infra.correo_salida WHERE clave=$1", ["verificacion-revalidar:" + verifRestaurar]);
    }
  },
);
