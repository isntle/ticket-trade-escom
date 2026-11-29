import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import nodemailer from "nodemailer";
test(
  "Correo PostgreSQL: rollback, cola cifrada, workers concurrentes y MIME PDF sin envío externo",
  { skip: !process.env.TT_API_PRUEBAS },
  async (t) => {
    const { pool, conTransaccion } = await import("../backend/bd/pool");
    const db = (await pool.query("SELECT current_database() nombre")).rows[0]
      .nombre;
    assert.equal(db, process.env.TT_BD_DESECHABLE);
    assert.match(String(db), /^tt_pruebas_/);
    t.after(() => pool.end());
    process.env.TT_CORREO_ACTIVO = "1";
    process.env.TT_CORREO_TRANSPORTE = "smtp";
    process.env.TT_CORREO_CLAVE = crypto.randomBytes(32).toString("base64");
    process.env.SMTP_FROM = "Ticket Trade <pruebas@example.invalid>";
    const { encolarCorreo, procesarCorreos } =
      await import("../backend/modulos/correos/servicio");
    const { crearToken } = await import("../backend/modulos/identidad/tokens");
    const id = (
      await pool.query(
        'SELECT id_cuenta::text id FROM ticket_trade."PerfilUsuario" ORDER BY id_cuenta LIMIT 1',
      )
    ).rows[0].id;
    await assert.rejects(
      conTransaccion(async (c) => {
        await encolarCorreo(c, id, "rollback", { tipo: "token" });
        throw Error("rollback");
      }),
    );
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM infra.correo_salida WHERE clave='rollback'",
        )
      ).rowCount,
      0,
    );
    await conTransaccion((c) =>
      encolarCorreo(c, id, "aviso-anterior-prioridad", { tipo: "aviso" }),
    );
    await pool.query(
      "UPDATE infra.correo_salida SET creada_en=now()-interval '1 minute' WHERE clave='aviso-anterior-prioridad'",
    );
    process.env.TT_MOSTRAR_CODIGOS = "0";
    const token = await conTransaccion((c) =>
      crearToken(c, id, "destino@example.invalid", "Confirmación de correo"),
    );
    assert.equal(token, undefined);
    const row = (await pool.query("SELECT contenido FROM infra.correo_salida WHERE clave LIKE 'token:%'"))
      .rows[0];
    assert.ok(!row.contenido.includes("destino"));
    const mensajes: Buffer[] = [];
    const smtp = nodemailer.createTransport({
      streamTransport: true,
      buffer: true,
    });
    const simulado = {
      sendMail: async (d: any) => {
        const x = await smtp.sendMail(d);
        mensajes.push(x.message as Buffer);
        return { accepted: [d.to], messageId: x.messageId };
      },
    };
    await procesarCorreos(1, simulado as any);
    assert.equal(mensajes.length, 1);
    assert.match(mensajes[0].toString(), /Confirma/);
    assert.equal(
      (await pool.query("SELECT estado FROM infra.correo_salida WHERE clave='aviso-anterior-prioridad'")).rows[0].estado,
      "pendiente",
    );
    await pool.query("DELETE FROM infra.correo_salida WHERE clave='aviso-anterior-prioridad'");
    await conTransaccion((c) =>
      crearToken(c, id, "destino@example.invalid", "Confirmación de correo"),
    );
    await Promise.all([
      procesarCorreos(10, simulado as any),
      procesarCorreos(10, simulado as any),
    ]);
    assert.equal(mensajes.length, 2);
    assert.equal(
      (await pool.query("SELECT count(*)::int n FROM infra.correo_salida WHERE estado='aceptado'")).rows[0].n,
      2,
    );
    await conTransaccion((c) =>
      encolarCorreo(c, id, "ambiguo", {
        tipo: "token",
        token: "bad",
        correo: "a@example.invalid",
      }),
    );
    // Token inexistente se omite, nunca se entrega.
    await procesarCorreos(10, simulado as any);
    assert.equal(mensajes.length, 2);

    // Un pase existente con una reserva alimenta el mismo PDF y el mismo QR.
    const pase = await conTransaccion(async (c) => {
      await c.query(
        'UPDATE ticket_trade."Cuenta" SET correo_confirmado_en=now() WHERE id_cuenta=$1',
        [id],
      );
      const actividades = (
        await c.query(
          `SELECT a.id_actividad::text id,a.id_evento::text evento,l.id_lugar_actividad::text lugar FROM ticket_trade."Actividad" a JOIN ticket_trade."LugarActividad" l USING(id_actividad) WHERE NOT EXISTS(SELECT 1 FROM ticket_trade."AsignacionAsiento" aa JOIN ticket_trade."CompromisoCupo" cp USING(id_compromiso_cupo) JOIN ticket_trade."EstadoCompromisoCupo" ec USING(id_estado_compromiso_cupo) WHERE aa.id_lugar_actividad=l.id_lugar_actividad AND ec.nombre='Activo') ORDER BY a.id_evento,a.id_actividad,l.id_lugar_actividad LIMIT 1`,
        )
      ).rows;
      const a = actividades[0];
      const b = (
        await c.query(
          'INSERT INTO ticket_trade."BoletoEvento"(id_cuenta,id_evento,codigo_qr,codigo_manual) VALUES($1,$2,$3,$4) RETURNING id_boleto_evento::text id',
          [id, a.evento, "f".repeat(64), "ABCDEF1234567890"],
        )
      ).rows[0];
      const cupo = (
        await c.query(
          `INSERT INTO ticket_trade."CompromisoCupo"(id_actividad,id_estado_compromiso_cupo) VALUES($1,(SELECT id_estado_compromiso_cupo FROM ticket_trade."EstadoCompromisoCupo" WHERE nombre='Activo')) RETURNING id_compromiso_cupo::text id`,
          [a.id],
        )
      ).rows[0];
      await c.query(
        'INSERT INTO ticket_trade."AsignacionAsiento"(id_compromiso_cupo,id_lugar_actividad) VALUES($1,$2)',
        [cupo.id, a.lugar],
      );
      await c.query(
        `INSERT INTO ticket_trade."Reservacion"(id_boleto_evento,id_compromiso_cupo,confirmada_en,id_estado_reservacion) VALUES($1,$2,now(),(SELECT id_estado_reservacion FROM ticket_trade."EstadoReservacion" WHERE nombre='Confirmada'))`,
        [b.id, cupo.id],
      );
      await encolarCorreo(c, id, "boleto-test", {
        tipo: "boleto",
        idPase: b.id,
      });
      return b.id;
    });
    await procesarCorreos(10, simulado as any);
    assert.equal(mensajes.length, 3);
    assert.match(mensajes[2].toString(), /application\/pdf/);
    assert.match(mensajes[2].toString(), /qr-tickettrade/);
    const { leerBoleto } = await import("../backend/modulos/correos/boleto");
    assert.equal(
      (await conTransaccion((c) => leerBoleto(c, pase, id))).qr,
      "f".repeat(64),
    );
    await assert.rejects(conTransaccion((c) => leerBoleto(c, pase, "999999")));
    await conTransaccion(async (c) => {
      await encolarCorreo(c, id, "token:pendiente-antes-del-boleto", { tipo: "token" });
      await encolarCorreo(c, id, "reserva:prioridad", { tipo: "boleto", idPase: pase, pdfAdjunto: false });
    });
    const bandejaRapida: string[] = [];
    await procesarCorreos(1, {
      sendMail: async (d: Parameters<typeof simulado.sendMail>[0]) => {
        const x = await smtp.sendMail(d);
        bandejaRapida.push(x.message.toString());
        return { accepted: [d.to], messageId: x.messageId };
      },
    } as any, "reserva:prioridad");
    assert.equal(bandejaRapida.length, 1);
    assert.match(bandejaRapida[0], /qr-tickettrade/);
    assert.doesNotMatch(bandejaRapida[0], /application\/pdf/);
    const tokenPendiente = await pool.query(
      "SELECT estado FROM infra.correo_salida WHERE clave='token:pendiente-antes-del-boleto'",
    );
    assert.equal(tokenPendiente.rows[0].estado, "pendiente");
    await pool.query("DELETE FROM infra.correo_salida WHERE clave='token:pendiente-antes-del-boleto'");

    // Un timeout no se reintenta automáticamente: puede haberse entregado.
    await conTransaccion((c) =>
      encolarCorreo(c, id, "incierto-test", { tipo: "boleto", idPase: pase }),
    );
    await procesarCorreos(10, {
      sendMail: async () => {
        throw Error("timeout");
      },
    } as any);
    assert.equal(
      (
        await pool.query(
          "SELECT estado FROM infra.correo_salida WHERE clave='incierto-test'",
        )
      ).rows[0].estado,
      "incierto",
    );
    await procesarCorreos(10, simulado as any);
    assert.equal(mensajes.length, 3);

    // SMTP local real: prueba del transporte por socket, sin destinatarios externos.
    const net = await import("node:net");
    let recibido = "";
    const servidor = net.createServer((socket) => {
      socket.write("220 localhost ESMTP\r\n");
      let resto = "",
        data = false,
        contenido = "";
      socket.on("data", (trozo) => {
        resto += trozo.toString();
        let pos: number;
        while ((pos = resto.indexOf("\r\n")) >= 0) {
          const l = resto.slice(0, pos);
          resto = resto.slice(pos + 2);
          if (data) {
            if (l === ".") {
              recibido = contenido;
              data = false;
              socket.write("250 aceptado\r\n");
            } else contenido += l + "\r\n";
          } else if (l.startsWith("EHLO")) socket.write("250 localhost\r\n");
          else if (l === "DATA") {
            data = true;
            socket.write("354 datos\r\n");
          } else if (l === "QUIT") {
            socket.end("221 adios\r\n");
          } else socket.write("250 OK\r\n");
        }
      });
    });
    await new Promise<void>((resolve) =>
      servidor.listen(0, "127.0.0.1", resolve),
    );
    t.after(
      () => new Promise<void>((resolve) => servidor.close(() => resolve())),
    );
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String((servidor.address() as any).port);
    process.env.SMTP_SECURE = "0";
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    await conTransaccion((c) =>
      encolarCorreo(c, id, "smtp-local", { tipo: "boleto", idPase: pase }),
    );
    await procesarCorreos();
    assert.match(recibido, /application\/pdf/);
    assert.match(recibido, /qr-tickettrade/);
    assert.equal(
      (
        await pool.query(
          "SELECT estado FROM infra.correo_salida WHERE clave='smtp-local'",
        )
      ).rows[0].estado,
      "aceptado",
    );

    const { encolarAviso } = await import("../backend/modulos/correos/avisos");
    await conTransaccion(async (c) => {
      await encolarAviso(
        c,
        id,
        "aviso-unico",
        "Tu verificación fue aprobada",
        "Datos <privados>",
        "/mi-expediente",
      );
      await encolarAviso(
        c,
        id,
        "aviso-unico",
        "Tu verificación fue aprobada",
        "Datos <privados>",
        "/mi-expediente",
      );
    });
    assert.equal(
      (
        await pool.query(
          "SELECT 1 FROM infra.correo_salida WHERE clave='aviso-unico'",
        )
      ).rowCount,
      1,
    );
    await procesarCorreos(10, simulado as any);
    assert.equal(mensajes.length, 4);
    process.env.TT_CORREO_LIMITE_DIARIO = "1";
    await conTransaccion((c) =>
      encolarAviso(
        c,
        id,
        "aviso-cuota",
        "Actualización",
        "Consulta tu cuenta",
        "/perfil",
      ),
    );
    assert.equal((await procesarCorreos(10, simulado as any)).procesados, 0);
    assert.equal(
      (
        await pool.query(
          "SELECT estado FROM infra.correo_salida WHERE clave='aviso-cuota'",
        )
      ).rows[0].estado,
      "pendiente",
    );

    // Regresión 1: contexto de petición registra clave prioritaria y no cuenta duplicados.
    const {
      conContextoCorreo,
      contextoCorreoActual,
      precalentarTransporteCorreo,
      cerrarTransporteCorreo,
    } = await import("../backend/modulos/correos/servicio");
    t.after(() => {
      cerrarTransporteCorreo();
      delete process.env.TT_CORREO_POOL_LOCAL;
      delete process.env.TT_CORREO_LIMITE_DIARIO;
    });
    const ctxReserva = await conContextoCorreo(async () => {
      await conTransaccion(async (c) => {
        await encolarCorreo(c, id, "reserva:ctx-1", {
          tipo: "boleto",
          idPase: pase,
          pdfAdjunto: false,
        });
        await encolarCorreo(c, id, "reserva:ctx-1", {
          tipo: "boleto",
          idPase: pase,
          pdfAdjunto: false,
        });
      });
      return contextoCorreoActual();
    });
    assert.equal(ctxReserva?.encolados, 1);
    assert.equal(ctxReserva?.clavePrioritaria, "reserva:ctx-1");
    await pool.query("DELETE FROM infra.correo_salida WHERE clave='reserva:ctx-1'");

    // Regresión 2: reenvío de boleto recibe prioridad sobre avisos previos y conserva el 20 % final de cuota.
    process.env.TT_CORREO_LIMITE_DIARIO = "20";
    await pool.query("DELETE FROM infra.correo_salida");
    await pool.query(
      `INSERT INTO infra.correo_salida(id,clave,id_cuenta,contenido,estado,intentos,creada_en,actualizada_en)
       VALUES($1,'aviso-previo-consumo',$2,'{}','aceptado',16,now()-interval '10 minutes',now())`,
      [crypto.randomUUID(), id],
    );
    await conTransaccion(async (c) => {
      await encolarAviso(
        c,
        id,
        "aviso-bloqueado-por-reserva-cuota",
        "Aviso normal",
        "Detalle",
        "/perfil",
      );
      await encolarCorreo(c, id, "reenvio:" + pase + ":prioridad", {
        tipo: "boleto",
        idPase: pase,
        pdfAdjunto: false,
      });
    });
    const enviadosReservaCuota: string[] = [];
    const resCuota = await procesarCorreos(10, {
      sendMail: async (d: any) => {
        enviadosReservaCuota.push(d.subject);
        return { accepted: [d.to], messageId: d.messageId };
      },
    } as any);
    assert.equal(resCuota.procesados, 1);
    assert.equal(enviadosReservaCuota.length, 1);
    assert.match(enviadosReservaCuota[0], /Tu boleto/);
    assert.equal(
      (
        await pool.query(
          "SELECT estado FROM infra.correo_salida WHERE clave='aviso-bloqueado-por-reserva-cuota'",
        )
      ).rows[0].estado,
      "pendiente",
    );
    await pool.query("DELETE FROM infra.correo_salida");
    process.env.TT_CORREO_LIMITE_DIARIO = "80";

    // Regresión 3: reutilización de conexión SMTP precalentada y recuperación ante desconexión idle antes de DATA.
    let conexionesPool = 0;
    let mensajesPool = 0;
    const socketsActivos = new Set<import("node:net").Socket>();
    const servidorPool = net.createServer((socket) => {
      conexionesPool++;
      socketsActivos.add(socket);
      socket.on("close", () => socketsActivos.delete(socket));
      socket.write("220 localhost ESMTP\r\n");
      let resto = "",
        data = false;
      socket.on("data", (trozo) => {
        resto += trozo.toString();
        let pos: number;
        while ((pos = resto.indexOf("\r\n")) >= 0) {
          const l = resto.slice(0, pos);
          resto = resto.slice(pos + 2);
          if (data) {
            if (l === ".") {
              data = false;
              mensajesPool++;
              socket.write("250 2.0.0 OK\r\n");
            }
          } else if (l.startsWith("EHLO")) socket.write("250 localhost\r\n");
          else if (l === "DATA") {
            data = true;
            socket.write("354 datos\r\n");
          } else if (l === "QUIT") {
            socket.end("221 adios\r\n");
          } else socket.write("250 OK\r\n");
        }
      });
    });
    await new Promise<void>((resolve) =>
      servidorPool.listen(0, "127.0.0.1", resolve),
    );
    t.after(async () => {
      cerrarTransporteCorreo();
      for (const s of socketsActivos) s.destroy();
      await new Promise<void>((resolve) => servidorPool.close(() => resolve()));
    });
    process.env.SMTP_HOST = "127.0.0.1";
    process.env.SMTP_PORT = String((servidorPool.address() as any).port);
    process.env.SMTP_SECURE = "0";
    process.env.TT_CORREO_POOL_LOCAL = "1";
    assert.equal(await precalentarTransporteCorreo(), true);
    assert.equal(conexionesPool, 1);

    await conTransaccion((c) =>
      encolarCorreo(c, id, "reserva:pool-1", {
        tipo: "boleto",
        idPase: pase,
        pdfAdjunto: false,
      }),
    );
    await procesarCorreos(5, undefined, "reserva:pool-1");
    await conTransaccion((c) =>
      encolarCorreo(c, id, "reserva:pool-2", {
        tipo: "boleto",
        idPase: pase,
        pdfAdjunto: false,
      }),
    );
    await procesarCorreos(5, undefined, "reserva:pool-2");
    assert.equal(conexionesPool, 1);
    assert.equal(mensajesPool, 2);

    // El servidor cierra el socket ocioso antes del tercer correo: debe reconectar sin duplicados.
    for (const s of socketsActivos) s.destroy();
    await new Promise((r) => setTimeout(r, 30));
    await conTransaccion((c) =>
      encolarCorreo(c, id, "reserva:pool-3", {
        tipo: "boleto",
        idPase: pase,
        pdfAdjunto: false,
      }),
    );
    await procesarCorreos(5, undefined, "reserva:pool-3");
    assert.equal(conexionesPool, 2);
    assert.equal(mensajesPool, 3);
    assert.equal(
      (
        await pool.query(
          "SELECT estado FROM infra.correo_salida WHERE clave='reserva:pool-3'",
        )
      ).rows[0].estado,
      "aceptado",
    );
    cerrarTransporteCorreo();
    delete process.env.TT_CORREO_POOL_LOCAL;

    // Regresión 4: fallo en PostgreSQL después de que SMTP ya aceptó.
    // 4a) Fallo transitorio: reintenta guardar 'aceptado' y conserva referencia_proveedor.
    await conTransaccion((c) =>
      encolarCorreo(c, id, "reserva:post-aceptado-transitorio", {
        tipo: "boleto",
        idPase: pase,
        pdfAdjunto: false,
      }),
    );
    const pgMod = await import("pg");
    const origPoolQuery = pgMod.default.Pool.prototype.query as any;
    let fallosPendientes = 1;
    (pgMod.default.Pool.prototype as any).query = function (...args: any[]) {
      if (
        fallosPendientes > 0 &&
        typeof args[0] === "string" &&
        args[0].includes("SET estado=$2,codigo_resultado=$3,referencia_proveedor=$4")
      ) {
        fallosPendientes--;
        return Promise.reject(new Error("Fallo transitorio de BD"));
      }
      return origPoolQuery.apply(this, args);
    };
    try {
      await procesarCorreos(5, {
        sendMail: async (d: any) => ({
          accepted: [d.to],
          messageId: d.messageId,
        }),
      } as any);
    } finally {
      (pgMod.default.Pool.prototype as any).query = origPoolQuery;
    }
    const filaTransitoria = (
      await pool.query(
        "SELECT estado, referencia_proveedor FROM infra.correo_salida WHERE clave='reserva:post-aceptado-transitorio'",
      )
    ).rows[0];
    assert.equal(filaTransitoria.estado, "aceptado");
    assert.match(String(filaTransitoria.referencia_proveedor), /^<tt\./);

    // 4b) Fallo persistente al guardar tras aceptación: nunca revierte a pendiente ni reenvía duplicado.
    await conTransaccion((c) =>
      encolarCorreo(c, id, "reserva:post-aceptado-persistente", {
        tipo: "boleto",
        idPase: pase,
        pdfAdjunto: false,
      }),
    );
    let enviosPostAceptado = 0;
    (pgMod.default.Pool.prototype as any).query = function (...args: any[]) {
      if (
        typeof args[0] === "string" &&
        args[0].includes("SET estado=$2,codigo_resultado=$3,referencia_proveedor=$4")
      ) {
        return Promise.reject(new Error("BD caída tras aceptación"));
      }
      return origPoolQuery.apply(this, args);
    };
    try {
      await procesarCorreos(5, {
        sendMail: async (d: any) => {
          enviosPostAceptado++;
          return { accepted: [d.to], messageId: d.messageId };
        },
      } as any);
    } finally {
      (pgMod.default.Pool.prototype as any).query = origPoolQuery;
    }
    assert.equal(enviosPostAceptado, 1);
    assert.equal(
      (
        await pool.query(
          "SELECT estado FROM infra.correo_salida WHERE clave='reserva:post-aceptado-persistente'",
        )
      ).rows[0].estado,
      "enviando",
    );
    // Una segunda corrida jamás debe reenviar el correo que Gmail ya aceptó.
    await procesarCorreos(5, {
      sendMail: async (d: any) => {
        enviosPostAceptado++;
        return { accepted: [d.to], messageId: d.messageId };
      },
    } as any);
    assert.equal(enviosPostAceptado, 1);
  },
);
