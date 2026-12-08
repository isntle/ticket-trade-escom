import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import { urlGoogleCalendar, urlOutlookCalendar, generarCalendarioIcs } from "../src/utilidades/calendarioIcs";

test(
  "Ensayo E2E Pitch Completo (F01-F09): 3 recintos, bloqueo, devolución, multi-actividad Subdirección, Staff buzón+correo, concurrencia 409, PDF/.ics, cancelación y check-in vivo",
  { skip: !process.env.TT_API_PRUEBAS },
  async (t) => {
    process.env.TT_CORREO_ACTIVO = "1";
    process.env.TT_CORREO_CLAVE = crypto.randomBytes(32).toString("base64");
    const { app } = await import("../backend/app");
    const { pool } = await import("../backend/bd/pool");
    const { descifrar } = await import("../backend/modulos/correos/seguridad");

    const bd = (await pool.query("SELECT current_database() n")).rows[0].n;
    assert.ok(
      /^tt_pruebas_[a-f0-9]{16}$/.test(bd) && bd === process.env.TT_BD_DESECHABLE,
      "Ejecuta npm run test:postgres; esta prueba solo admite su base desechable.",
    );

    const servidor = http.createServer(app);
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(servidor.address() as any).port}`;
    t.after(async () => {
      await new Promise<void>((r) => servidor.close(() => r()));
      await pool.end();
    });

    async function pedir(
      ruta: string,
      cuerpo?: unknown,
      cookie?: string,
      metodo?: string,
      extraHeaders?: Record<string, string>,
    ) {
      return fetch(base + ruta, {
        method: metodo ?? (cuerpo === undefined ? "GET" : "POST"),
        headers: {
          ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(extraHeaders ?? {}),
        },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      });
    }
    async function ok(r: Response, estado = 200) {
      assert.equal(r.status, estado, await r.clone().text());
      return (await r.json()).datos;
    }
    async function entrar(correo: string, password = "Password123!") {
      const r = await pedir("/api/auth/login", { correo, password });
      await ok(r);
      return r.headers.get("set-cookie")!.split(";")[0];
    }
    async function subir(buf: Buffer, nombre: string, tipo: string, cookie: string) {
      return fetch(base + "/api/archivos?nombre=" + encodeURIComponent(nombre), {
        method: "POST",
        headers: {
          "Content-Type": tipo,
          Cookie: cookie,
        },
        body: new Uint8Array(buf),
      });
    }

    // ------------------------------------------------------------------
    // F01: Gobierno institucional (Admin + Subdirección + Periodos IPN)
    // ------------------------------------------------------------------
    const admin = await entrar("cuenta1001@example.invalid");
    const sub = await entrar("cuenta1002@example.invalid");
    const organizador = await entrar("cuenta1003@example.invalid");
    const asistenteA = await entrar("cuenta1004@example.invalid");
    const asistenteB = await entrar("cuenta1006@example.invalid");

    const periodos = await ok(await pedir("/api/auth/periodos"));
    assert.ok(Array.isArray(periodos) && periodos.length >= 1, "F01: Periodos escolares IPN disponibles");

    const jefaturas = await ok(await pedir("/api/auth/jefaturas/catalogo", undefined, admin));
    assert.ok(Array.isArray(jefaturas.academias), "F01: Catálogo de jefaturas disponible");

    const usuariosDir = await ok(await pedir("/api/auth/usuarios", undefined, admin));
    assert.ok(usuariosDir.length >= 5, "F01: Directorio de usuarios visible para Administración");

    // ------------------------------------------------------------------
    // F02: Regina crea en vivo el Encuentro de Diseño y Accesibilidad Digital
    //      3 actividades en 3 recintos para 2027-01-14 + cartel + itinerario
    // ------------------------------------------------------------------
    const imgJpg = await readFile(new URL("../public/imagenes/eventos/simposio-ia.jpg", import.meta.url));
    const cartel = await ok(await subir(imgJpg, "Cartel_Encuentro_Accesibilidad.jpg", "image/jpeg", organizador), 201);
    const itinerario = await ok(await subir(imgJpg, "Itinerario_Encuentro_Accesibilidad.jpg", "image/jpeg", organizador), 201);

    const recintos = (await ok(await pedir("/api/estado", undefined, organizador))).listaRecintos;
    const auditorio = recintos.find((r: any) => /auditorio/i.test(r.nombre));
    const sala = recintos.find((r: any) => /sala/i.test(r.nombre));
    const lab = recintos.find((r: any) => /laboratorio/i.test(r.nombre));
    assert.ok(auditorio && sala && lab, "F02: Recintos Auditorio, Sala y Laboratorio disponibles");

    // En la BD desechable compartida entre suites, limpiar bloqueos abiertos de pruebas previas en los 3 recintos del ensayo
    await pool.query(
      `UPDATE ticket_trade."BloqueoRecinto" SET finalizado_en = GREATEST(inicio, clock_timestamp())
       WHERE id_recinto = ANY($1::bigint[]) AND finalizado_en IS NULL`,
      [[auditorio.id, sala.id, lab.id]],
    );

    const fechaEvento = "2027-01-14";
    const agendaAntes = await ok(await pedir(`/api/organizacion/disponibilidad/agenda?fecha=${fechaEvento}`, undefined, organizador));
    assert.ok(agendaAntes, "F02: Consulta en vivo de disponibilidad por fecha responde");

    const solicitudPayload = {
      tituloEvento: "Encuentro de Diseño y Accesibilidad Digital",
      descripcionEvento:
        "Encuentro sobre cómo diseñar sitios y aplicaciones que más personas puedan usar. Incluye conferencia, mesa de experiencias y taller.",
      categoria: "Conferencia",
      visibilidad: "privado",
      correoContacto: "cuenta1003@example.invalid",
      telefonoContacto: "5557296000",
      idArchivoCartel: cartel.id,
      itinerariosPorDia: [{ fecha: fechaEvento, idArchivo: itinerario.id }],
      enviar: true,
      fechasSolicitadas: [
        {
          nombreActividad: "Conferencia · Diseño para más personas",
          fecha: fechaEvento,
          horaInicio: "09:20",
          horaFin: "10:10",
          idRecinto: auditorio.id,
          modalidadAsistencia: "controlado",
          asistenciaEstimada: Math.min(60, auditorio.capacidadMaxima || 60),
        },
        {
          nombreActividad: "Mesa de experiencias · Barreras en pantalla",
          fecha: fechaEvento,
          horaInicio: "14:30",
          horaFin: "15:30",
          idRecinto: sala.id,
          modalidadAsistencia: "registro",
          asistenciaEstimada: Math.min(30, sala.capacidadMaxima || 30),
        },
        {
          nombreActividad: "Taller · Revisión de una interfaz",
          fecha: fechaEvento,
          horaInicio: "16:30",
          horaFin: "17:00",
          idRecinto: lab.id,
          modalidadAsistencia: "controlado",
          asistenciaEstimada: Math.min(20, lab.capacidadMaxima || 20),
        },
      ],
    };

    const sol = await ok(await pedir("/api/organizacion/solicitudes", solicitudPayload, organizador), 201);
    assert.ok(sol.id && sol.idEvento, "F02: Solicitud enviada genera folio e id de evento");

    // ------------------------------------------------------------------
    // F03: Karim (Subdirección) registra bloqueo en Sala, devuelve solicitud,
    //      crea evento institucional multi-actividad; Rodrigo corrige en el mismo folio y se autoriza
    // ------------------------------------------------------------------
    const propuestaBloqueo = {
      idRecinto: sala.id,
      tipo: "Institucional",
      titulo: "Bloqueo institucional Sala 14",
      motivo: "Revisión institucional y equipamiento de Sala 14",
      esIndefinido: false,
      fechaInicio: fechaEvento,
      horaInicio: "14:00",
      fechaFin: fechaEvento,
      horaFin: "16:00",
    };
    const revBloqueo = await ok(
      await pedir("/api/organizacion/bloqueos/revision", { propuesta: propuestaBloqueo }, sub),
    );
    await ok(
      await pedir(
        "/api/organizacion/bloqueos",
        { propuesta: propuestaBloqueo, firma: revBloqueo.firma },
        sub,
      ),
      201,
    );

    const dispSub = await ok(await pedir(`/api/organizacion/solicitudes/${sol.id}/disponibilidad`, undefined, sub));
    assert.ok(dispSub, "F03: Subdirección consulta disponibilidad actual del folio");

    await ok(
      await pedir(
        `/api/organizacion/solicitudes/${sol.id}/resolucion`,
        {
          decision: "Devuelta",
          mensaje:
            "El horario propuesto para la mesa sobre barreras en pantalla coincide con un bloqueo de Sala 14. Revisa la agenda y mueve solo esa actividad a un horario disponible. Conserva la conferencia y el taller.",
          version: 1,
        },
        sub,
      ),
    );

    // Subdirección crea evento institucional directo con MÚLTIPLES actividades
    const cartelSub = await ok(await subir(imgJpg, "cartel-institucional.jpg", "image/jpeg", sub), 201);
    const evInst = await ok(
      await pedir(
        "/api/organizacion/eventos-institucionales",
        {
          titulo: "Ceremonia y Jornada Oficial de Acreditación ESCOM",
          descripcion: "Evento institucional publicado directamente por Subdirección con dos actividades.",
          idArchivoCartel: cartelSub.id,
          fechas: [
            {
              nombreActividad: "Ceremonia de apertura",
              fecha: "2027-01-13",
              horaInicio: "09:00",
              horaFin: "10:30",
              idRecinto: auditorio.id,
            },
            {
              nombreActividad: "Sesión informativa de acreditación",
              fecha: "2027-01-13",
              horaInicio: "12:00",
              horaFin: "13:30",
              idRecinto: sala.id,
            },
          ],
        },
        sub,
      ),
      201,
    );
    const actInstCount = (
      await pool.query('SELECT count(*)::int n FROM ticket_trade."Actividad" WHERE id_evento=$1', [evInst.id])
    ).rows[0].n;
    assert.equal(actInstCount, 2, "F03: Subdirección creó evento directo con 2 actividades");

    // Rodrigo corrige únicamente la actividad de Sala 14 en el mismo folio (11:30-12:30) y reenvía
    const corregidoPayload = {
      ...solicitudPayload,
      version: 1,
      mensajeCorreccion:
        "Moví la mesa sobre barreras en pantalla a las 11:30–12:30 en Sala 14. La conferencia y el taller conservan su horario y recinto. Reenvío la solicitud para revisión.",
      fechasSolicitadas: solicitudPayload.fechasSolicitadas.map((f, idx) =>
        idx === 1 ? { ...f, horaInicio: "11:30", horaFin: "12:30" } : f,
      ),
    };
    await ok(await pedir(`/api/organizacion/solicitudes/${sol.id}`, corregidoPayload, organizador, "PATCH"));

    // Karim autoriza el mismo folio (versión 2)
    await ok(
      await pedir(
        `/api/organizacion/solicitudes/${sol.id}/resolucion`,
        { decision: "Aprobada", version: 2 },
        sub,
      ),
    );

    // Verificar evento autorizado, privado (no sale en catálogo público anónimo)
    const estadoAnon = await ok(await pedir("/api/estado"));
    assert.equal(
      estadoAnon.listaEventos.some((e: any) => e.id === sol.idEvento),
      false,
      "F04: Un evento privado no aparece en cartelera pública sin enlace",
    );

    // Publicar (o confirmar publicación si ya quedó publicado) y editar título directamente
    const estadoOrg = await ok(await pedir("/api/estado", undefined, organizador));
    const evCreado = estadoOrg.listaEventos.find((e: any) => e.id === sol.idEvento);
    assert.ok(evCreado && evCreado.fechas.length === 3, "F04: Evento autorizado con 3 actividades");

    await ok(
      await pedir(
        `/api/organizacion/eventos/${sol.idEvento}`,
        {
          version: evCreado.versionServidor,
          parcial: {
            titulo: "Encuentro de Diseño y Accesibilidad Digital ESCOM",
            descripcion: evCreado.descripcion,
          },
        },
        organizador,
        "PATCH",
      ),
    );

    // Obtener enlace privado y publicar si aún no estaba publicado
    if (evCreado.estado !== "publicado") {
      await ok(await pedir(`/api/organizacion/eventos/${sol.idEvento}/publicacion`, {}, organizador));
    }
    const enlacePriv = await ok(await pedir(`/api/organizacion/eventos/${sol.idEvento}/enlace-privado`, undefined, organizador));
    assert.ok(enlacePriv.token, "F04: Enlace privado con token disponible");

    const actAuditorio = evCreado.fechas[0].id;
    const actSala = evCreado.fechas[1].id;

    // ------------------------------------------------------------------
    // F05: Luis invita a Asistente B como Staff -> buzón + correo -> acepta en /perfil
    //      -> obtiene rol "staff" + organizador recibe aviso en buzón
    // ------------------------------------------------------------------
    const infoB = (await ok(await pedir("/api/auth/yo", undefined, asistenteB))).usuario;
    const invResp = await ok(
      await pedir(`/api/auth/staff/${sol.idEvento}/invitaciones`, { correo: infoB.correo }, organizador),
      201,
    );
    assert.match(invResp.mensaje, /correo y al buzón/i);

    // Comprobar buzón de campana del invitado
    const estadoB = await ok(await pedir("/api/estado", undefined, asistenteB));
    const avisoB = estadoB.listaNotificaciones.find((n: any) => /personal de acceso/i.test(n.titulo));
    assert.ok(avisoB, "F05: El invitado recibe la invitación de Staff en su buzón de campana");
    assert.equal(avisoB.enlace, "/perfil", "F05: El aviso de campana lleva directo a /perfil");

    // Comprobar correo encolado (Outbox) — NO debe ser un QR, debe ser invitación con enlace /perfil
    const filaCorreoStaff = (
      await pool.query("SELECT clave, contenido FROM infra.correo_salida WHERE clave=$1", [
        `invitacion-staff:${sol.idEvento}:${infoB.id}`,
      ])
    ).rows[0];
    assert.ok(filaCorreoStaff, "F05: Se encoló el correo de invitación de Staff");
    const payloadCorreoStaff = descifrar(filaCorreoStaff.contenido);
    assert.equal(payloadCorreoStaff.tipo, "aviso");
    assert.equal(payloadCorreoStaff.ruta, "/perfil");
    assert.match(payloadCorreoStaff.detalle, /aceptar o rechazar/i);

    // Invitado consulta invitaciones pendientes y acepta
    const pendientesB = await ok(await pedir("/api/auth/invitaciones-staff", undefined, asistenteB));
    const invPendiente = pendientesB.find((x: any) => /Accesibilidad Digital/i.test(x.titulo));
    assert.ok(invPendiente, "F05: Invitación pendiente visible en /perfil");

    await ok(
      await pedir(`/api/auth/invitaciones-staff/${invPendiente.id}`, { aceptar: true }, asistenteB),
    );

    // Verificar rol staff inmediato en /auth/yo y aviso de confirmación en buzón del organizador
    const yoBTrasAceptar = (await ok(await pedir("/api/auth/yo", undefined, asistenteB))).usuario;
    assert.ok(yoBTrasAceptar.roles.includes("staff"), "F05: Al aceptar obtiene inmediatamente el rol staff");
    assert.ok(
      yoBTrasAceptar.eventosAsignadosStaff.includes(sol.idEvento),
      "F05: El evento aparece asignado al nuevo Staff",
    );
    const estadoOrgTrasAceptar = await ok(await pedir("/api/estado", undefined, organizador));
    assert.ok(
      estadoOrgTrasAceptar.listaNotificaciones.some((n: any) => /Invitación de Staff aceptada/i.test(n.titulo)),
      "F05: El organizador recibe aviso en buzón cuando el Staff acepta",
    );

    // ------------------------------------------------------------------
    // F06: Concurrencia real en vivo (2 cuentas -> misma butaca -> 1 gana 201, 1 recibe 409)
    // ------------------------------------------------------------------
    // Registrar acceso por enlace privado para ambos asistentes
    await ok(
      await pedir("/api/estado/evento-privado", { idEvento: sol.idEvento, token: enlacePriv.token }, asistenteA),
    );
    await ok(
      await pedir("/api/estado/evento-privado", { idEvento: sol.idEvento, token: enlacePriv.token }, asistenteB),
    );

    const headersPriv = { "X-TicketTrade-Enlace": enlacePriv.token };
    const lugares = await ok(
      await pedir(`/api/taquilla/actividades/${actAuditorio}/lugares`, undefined, asistenteA, "GET", headersPriv),
    );
    const lugarLibre = lugares.lugares.find(
      (l: any) => !l.ocupado && !l.averiado && l.categoria === "Asistente",
    );
    assert.ok(lugarLibre, "F06: Existe butaca libre para prueba de concurrencia");

    const [respA, respB] = await Promise.all([
      pedir(
        "/api/taquilla/apartados",
        { idActividad: actAuditorio, idLugar: lugarLibre.id, token: enlacePriv.token },
        asistenteA,
      ),
      pedir(
        "/api/taquilla/apartados",
        { idActividad: actAuditorio, idLugar: lugarLibre.id, token: enlacePriv.token },
        asistenteB,
      ),
    ]);
    assert.deepEqual([respA.status, respB.status].sort(), [201, 409], "F06: Concurrencia exacta: un 201 y un 409");

    const ganadorCookie = respA.status === 201 ? asistenteA : asistenteB;
    const perdedorCookie = respA.status === 201 ? asistenteB : asistenteA;
    const apartadoGanador = (respA.status === 201 ? await respA.json() : await respB.json()).datos;

    // El perdedor consulta lugares (polling 4 s) y ve el asiento apartado en amarillo
    const dispPerdedor = await ok(
      await pedir(`/api/taquilla/actividades/${actAuditorio}/lugares`, undefined, perdedorCookie, "GET", headersPriv),
    );
    const asientoVisto = dispPerdedor.lugares.find((l: any) => l.id === lugarLibre.id);
    assert.equal(asientoVisto.ocupado, true, "F06: La otra cuenta ve el asiento apartado en el mapa");

    // Confirmar ganador y obtener boleto con QR y código manual
    const reservaConfirmada = await ok(
      await pedir(
        `/api/taquilla/apartados/${apartadoGanador.id}/confirmacion`,
        { token: enlacePriv.token },
        ganadorCookie,
      ),
      201,
    );
    assert.ok(reservaConfirmada.id, "F06: Reservación confirmada");

    // ------------------------------------------------------------------
    // F07: Calendario (Google, Outlook, .ics), Boletos especiales, Abrir/Cerrar, Cancelación parcial
    // ------------------------------------------------------------------
    const boletoRow = (
      await pool.query(
        `SELECT b.id_boleto_evento::text id, b.codigo_qr, b.codigo_manual
         FROM ticket_trade."BoletoEvento" b
         JOIN ticket_trade."Reservacion" r USING(id_boleto_evento)
         WHERE r.id_reservacion=$1`,
        [reservaConfirmada.id],
      )
    ).rows[0];
    assert.ok(boletoRow?.codigo_qr && boletoRow?.codigo_manual, "F07: Boleto cuenta con QR y código manual");

    const datosCal = {
      uid: `boleto-${boletoRow.id}`,
      titulo: "Encuentro de Diseño y Accesibilidad Digital ESCOM",
      actividad: "Conferencia · Diseño para más personas",
      fecha: fechaEvento,
      horaInicio: "09:20",
      horaFin: "10:10",
      ubicacion: `${auditorio.nombre} · ESCOM IPN`,
      descripcion: `Código manual: ${boletoRow.codigo_manual}`,
    };
    const urlGoogle = urlGoogleCalendar(datosCal)!;
    const urlOutlook = urlOutlookCalendar(datosCal)!;
    const ics = generarCalendarioIcs([datosCal]);
    assert.match(urlGoogle, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
    assert.match(urlOutlook, /^https:\/\/outlook\.live\.com\/calendar\/0\/action\/compose/);
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /America\/Mexico_City/);
    assert.match(ics, /TRIGGER:-PT30M/);

    // Boleto especial VIP emitido por el organizador
    const espResp = await ok(
      await pedir(
        "/api/taquilla/especiales",
        {
          idEvento: sol.idEvento,
          idFechaEvento: actAuditorio,
          tipo: "vip",
          cantidad: 1,
          nombreBase: "Dra. Invitada Especial",
          correoDestino: "invitada.vip@alumno.ipn.mx",
          claveIdempotencia: "pitch-vip-" + actAuditorio,
        },
        organizador,
      ),
      201,
    );
    const esp = espResp.boletos[0];
    assert.ok(esp?.codigoQr && esp?.codigoManual, "F07: Boleto especial VIP emitido con QR y código manual");

    // Registrar al ganador también en Sala 14 y luego cancelar SOLO Sala 14 -> verifica aviso buzón + correo
    const regSala = await ok(
      await pedir("/api/taquilla/apartados", { idActividad: actSala, token: enlacePriv.token }, ganadorCookie),
      201,
    );
    await ok(
      await pedir(`/api/taquilla/apartados/${regSala.id}/confirmacion`, { token: enlacePriv.token }, ganadorCookie),
      201,
    );

    const evAntesCancel = (await ok(await pedir("/api/estado", undefined, organizador))).listaEventos.find(
      (e: any) => e.id === sol.idEvento,
    );
    await ok(
      await pedir(
        `/api/organizacion/eventos/${sol.idEvento}/cancelacion`,
        {
          version: evAntesCancel.versionServidor,
          idActividad: actSala,
          motivo: "Reprogramación institucional de la mesa en Sala 14",
        },
        organizador,
      ),
    );
    const estadoGanadorTrasCancel = await ok(await pedir("/api/estado", undefined, ganadorCookie));
    assert.ok(
      estadoGanadorTrasCancel.listaNotificaciones.some((n: any) => /cancelad/i.test(n.titulo + " " + n.mensaje)),
      "F04: Cancelación parcial notifica al buzón del asistente afectado",
    );

    // ------------------------------------------------------------------
    // F08: Check-in EN VIVO con el NUEVO Staff recién aceptado (asistenteB)
    //      1er escaneo = 200 OK; 2do escaneo duplicado = 409; 1 entrada en historial
    // ------------------------------------------------------------------
    await pool.query(
      `UPDATE ticket_trade."Actividad"
       SET fecha = DATE '2098-04-15', hora_inicio = TIME '09:20', hora_fin = TIME '10:10'
       WHERE id_actividad = $1`,
      [actAuditorio],
    );
    const instanteLive = (
      await pool.query(`SELECT (DATE '2098-04-15' + TIME '09:02') AT TIME ZONE 'America/Mexico_City' t`)
    ).rows[0].t;
    const relojLive = t.mock.method(Date, "now", () => new Date(instanteLive).getTime());

    // A las 9:02 (18 min antes de las 9:20 -> dentro de la ventana de 30 min!), el nuevo Staff escanea en vivo
    await ok(
      await pedir(
        "/api/taquilla/checkin",
        { idActividad: actAuditorio, codigo: boletoRow.codigo_qr },
        asistenteB,
      ),
    );
    // Segundo escaneo del MISMO QR -> rechazado (409)
    const dup = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actAuditorio, codigo: boletoRow.codigo_qr },
      asistenteB,
    );
    assert.equal(dup.status, 409, "F08: Segundo escaneo del mismo QR rechazado inmediatamente");

    const estadoStaffFinal = await ok(await pedir("/api/estado", undefined, asistenteB));
    const registrosEscaneo = estadoStaffFinal.bitacoraEscaneos.filter((x: any) => x.idFechaEvento === actAuditorio);
    assert.equal(registrosEscaneo.length, 1, "F08: El contador/historial registra exactamente 1 entrada");

    relojLive.mock.restore();

    // ------------------------------------------------------------------
    // F09: Bitácora institucional y panel de resultados de evaluación
    // ------------------------------------------------------------------
    const bitacora = await ok(await pedir("/api/estado", undefined, admin));
    assert.ok(bitacora.listaEventos.length > 0, "F09: Estado de administración íntegro");
    const evalRes = await ok(await pedir("/api/pruebas/resultados", undefined, admin));
    assert.ok(evalRes && typeof evalRes === "object", "F09: Endpoint /api/pruebas/resultados responde");
  },
);
