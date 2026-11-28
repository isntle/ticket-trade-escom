import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";

test(
  "TICKTRADE-188 PostgreSQL: reserva a control de acceso (QR válido, repetido, otra actividad, código manual, retiro de Staff) y regresión de concurrencia 164",
  { skip: !process.env.TT_API_PRUEBAS },
  async (t) => {
    process.env.TT_CORREO_ACTIVO = "1";
    process.env.TT_CORREO_CLAVE = crypto.randomBytes(32).toString("base64");

    const { app } = await import("../backend/app");
    const { pool, conTransaccion } = await import("../backend/bd/pool");
    const bd = (await pool.query("SELECT current_database() n")).rows[0].n;
    assert.ok(
      /^tt_pruebas_[a-f0-9]{16}$/.test(bd) && bd === process.env.TT_BD_DESECHABLE,
      "Ejecuta npm run test:postgres.",
    );

    const servidor = http.createServer(app);
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(servidor.address() as import("node:net").AddressInfo).port}`;
    t.after(async () => {
      await new Promise<void>((r) => servidor.close(() => r()));
      await pool.end();
    });

    async function pedir(
      ruta: string,
      cuerpo?: unknown,
      cookie?: string,
      headersExtra: Record<string, string> = {},
    ) {
      return fetch(base + ruta, {
        method: cuerpo === undefined ? "GET" : "POST",
        headers: {
          Connection: "close",
          ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headersExtra,
        },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      });
    }

    async function ok<T = any>(r: Response, estado = 200): Promise<T> {
      assert.equal(r.status, estado, await r.clone().text());
      return (await r.json()).datos;
    }

    async function entrar(correo: string, password = "Password123!") {
      const r = await pedir("/api/auth/login", { correo, password });
      const datos = await ok<{ usuario: any }>(r);
      return {
        cookie: r.headers.get("set-cookie")!.split(";")[0],
        usuario: datos.usuario,
      };
    }

    const admin = await entrar("cuenta1001@example.invalid");
    const sub = await entrar("cuenta1002@example.invalid");
    const organizador = await entrar("cuenta1003@example.invalid");
    const asistente1 = await entrar("cuenta1004@example.invalid");
    const asistente2 = await entrar("cuenta1005@example.invalid");
    const staff = await entrar("cuenta1006@example.invalid");

    // Verificar que asistente2 tenga correo confirmado para participar en pruebas de taquilla.
    await pool.query(
      'UPDATE ticket_trade."Cuenta" SET correo_confirmado_en=COALESCE(correo_confirmado_en, CURRENT_TIMESTAMP) WHERE id_cuenta=$1',
      [asistente2.usuario.id],
    );

    const cartel = (
      await pool.query(
        `SELECT id_archivo::text id FROM ticket_trade."Archivo" WHERE clave_almacenamiento LIKE '/imagenes/eventos/%' ORDER BY id_archivo LIMIT 1`,
      )
    ).rows[0]?.id;
    assert.ok(cartel, "La base de pruebas requiere al menos un cartel de demostración.");

    // Crear recintos aislados para la suite 188 (evita cruces con bloqueos o actividades de otras suites)
    const recintos188 = await conTransaccion(async (c) => {
      const auditorio = (
        await c.query(
          `INSERT INTO ticket_trade."Recinto"(nombre, descripcion, id_tipo_recinto, numero_salon, aforo_maximo)
           VALUES ('Auditorio 188', 'Fixture aislada TICKTRADE-188',
             (SELECT id_tipo_recinto FROM ticket_trade."TipoRecinto" WHERE nombre='Auditorio'),
             'AUD-188', 20)
           RETURNING id_recinto::text id`,
        )
      ).rows[0].id;
      for (let i = 1; i <= 6; i++) {
        await c.query(
          `INSERT INTO ticket_trade."LugarRecinto"(id_recinto, id_tipo_lugar, codigo, fila, posicion_x, posicion_y)
           VALUES ($1, (SELECT id_tipo_lugar FROM ticket_trade."TipoLugar" WHERE nombre='Butaca'), $2, 'A', $3, 1)`,
          [auditorio, `A${i}`, i],
        );
      }
      const sala = (
        await c.query(
          `INSERT INTO ticket_trade."Recinto"(nombre, descripcion, id_tipo_recinto, numero_salon, aforo_maximo)
           VALUES ('Sala 188', 'Fixture aislada TICKTRADE-188',
             (SELECT id_tipo_recinto FROM ticket_trade."TipoRecinto" WHERE nombre='Sala 14'),
             'SALA-188', 20)
           RETURNING id_recinto::text id`,
        )
      ).rows[0].id;
      return { auditorio, sala };
    });

    // Crear un evento público con 3 actividades futuras:
    // - actAsiento: modalidad controlado (aforo 5, con mapa de asientos)
    // - actGeneral: modalidad registro (aforo 1, para probar carrera por el último cupo general de la 164)
    // - actNoReservada: modalidad controlado (para probar QR/manual de otra actividad del mismo evento)
    const solPrincipal = await ok(
      await pedir(
        "/api/organizacion/solicitudes",
        {
          tituloEvento: "Validación 188: Reserva a Control de Acceso",
          descripcionEvento: "Evento de regresión end-to-end para TICKTRADE-188 y TICKTRADE-164.",
          categoria: "Conferencia",
          visibilidad: "publico",
          correoContacto: organizador.usuario.correo,
          telefonoContacto: "5557296000",
          idArchivoCartel: cartel,
          enviar: true,
          fechasSolicitadas: [
            {
              nombreActividad: "Sesión principal con mapa",
              fecha: "2099-06-15",
              horaInicio: "10:00",
              horaFin: "12:00",
              idRecinto: recintos188.auditorio,
              modalidadAsistencia: "controlado",
              asistenciaEstimada: 5,
            },
            {
              nombreActividad: "Taller de cupo general",
              fecha: "2099-06-15",
              horaInicio: "13:00",
              horaFin: "15:00",
              idRecinto: recintos188.sala,
              modalidadAsistencia: "registro",
              asistenciaEstimada: 1,
            },
            {
              nombreActividad: "Mesa paralela no reservada",
              fecha: "2099-06-15",
              horaInicio: "16:00",
              horaFin: "18:00",
              idRecinto: recintos188.auditorio,
              modalidadAsistencia: "controlado",
              asistenciaEstimada: 5,
            },
          ],
        },
        organizador.cookie,
      ),
      201,
    );
    await ok(
      await pedir(
        `/api/organizacion/solicitudes/${solPrincipal.id}/resolucion`,
        { decision: "Aprobada", version: 1 },
        sub.cookie,
      ),
    );

    // Crear un segundo evento (privado) para probar enlace privado (regresión 164) y QR de otro evento (188)
    const solOtroEvento = await ok(
      await pedir(
        "/api/organizacion/solicitudes",
        {
          tituloEvento: "Evento Privado 188: Otro Evento",
          descripcionEvento: "Evento privado aislado para validar enlace privado y pase de otro evento.",
          categoria: "Conferencia",
          visibilidad: "privado",
          correoContacto: organizador.usuario.correo,
          telefonoContacto: "5557296000",
          idArchivoCartel: cartel,
          enviar: true,
          fechasSolicitadas: [
            {
              nombreActividad: "Sesión privada aislada",
              fecha: "2099-06-16",
              horaInicio: "10:00",
              horaFin: "12:00",
              idRecinto: recintos188.sala,
              modalidadAsistencia: "registro",
              asistenciaEstimada: 2,
            },
          ],
        },
        organizador.cookie,
      ),
      201,
    );
    await ok(
      await pedir(
        `/api/organizacion/solicitudes/${solOtroEvento.id}/resolucion`,
        { decision: "Aprobada", version: 1 },
        sub.cookie,
      ),
    );

    const estadoOrg = await ok(await pedir("/api/estado", undefined, organizador.cookie));
    const evtPrincipal = estadoOrg.listaEventos.find((e: any) => e.id === solPrincipal.idEvento);
    const evtPrivado = estadoOrg.listaEventos.find((e: any) => e.id === solOtroEvento.idEvento);
    assert.ok(evtPrincipal && evtPrivado);
    const actAsiento = evtPrincipal.fechas.find((f: any) => f.nombreActividad === "Sesión principal con mapa").id;
    const actGeneral = evtPrincipal.fechas.find((f: any) => f.nombreActividad === "Taller de cupo general").id;
    const actNoReservada = evtPrincipal.fechas.find((f: any) => f.nombreActividad === "Mesa paralela no reservada").id;
    const actOtroEvento = evtPrivado.fechas[0].id;

    // -------------------------------------------------------------------------
    // 1. REGRESIÓN TICKTRADE-164: concurrencia de asiento, cupo general,
    //    disponibilidad en vivo, vencimiento de apartado, idempotencia y enlace privado
    // -------------------------------------------------------------------------
    const lugares = await ok(await pedir(`/api/taquilla/actividades/${actAsiento}/lugares`));
    assert.ok(lugares.lugares.length >= 3);
    const lugar0 = lugares.lugares[0].id;
    const lugar1 = lugares.lugares[1].id;
    const lugar2 = lugares.lugares[2].id;

    // 1a. Carrera concurrente por el mismo asiento
    const carreraAsiento = await Promise.all([
      pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugar0 }, asistente1.cookie),
      pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugar0 }, asistente2.cookie),
    ]);
    assert.deepEqual(carreraAsiento.map((r) => r.status).sort(), [201, 409]);
    const falloAsiento = await carreraAsiento.find((r) => r.status === 409)!.json();
    assert.equal(falloAsiento.error.codigo, "LUGAR_OCUPADO");

    const idxGanadorAsiento = carreraAsiento[0].status === 201 ? 0 : 1;
    const ganadorAsiento = idxGanadorAsiento === 0 ? asistente1 : asistente2;
    const perdedorAsiento = idxGanadorAsiento === 0 ? asistente2 : asistente1;
    const apartadoAsiento = await ok<{ id: string; vence: string }>(carreraAsiento[idxGanadorAsiento], 201);

    // Disponibilidad en vivo refleja apartado temporal
    const dispDuranteApartado = await ok(
      await pedir(`/api/taquilla/actividades/${actAsiento}/disponibilidad`, undefined, perdedorAsiento.cookie),
    );
    assert.deepEqual(dispDuranteApartado.apartados, [lugar0]);
    assert.deepEqual(dispDuranteApartado.ocupados, []);
    assert.equal(dispDuranteApartado.disponibles, 4);

    // Repetir el mismo apartado recupera el mismo ID (idempotencia 200)
    const apartadoRecuperado = await ok(
      await pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugar0 }, ganadorAsiento.cookie),
      200,
    );
    assert.equal(apartadoRecuperado.id, apartadoAsiento.id);
    assert.equal(apartadoRecuperado.recuperado, true);

    // Otra cuenta no puede confirmar un apartado ajeno
    assert.equal(
      (await pedir(`/api/taquilla/apartados/${apartadoAsiento.id}/confirmacion`, {}, perdedorAsiento.cookie)).status,
      409,
    );

    // Confirmar apartado + repetir confirmación (respuesta perdida) sin duplicar reserva ni correo
    const reserva1 = await ok<{ id: string; idPase: string }>(
      await pedir(`/api/taquilla/apartados/${apartadoAsiento.id}/confirmacion`, {}, ganadorAsiento.cookie),
      201,
    );
    const reserva1Rep = await ok<{ id: string; idPase: string; recuperado: boolean }>(
      await pedir(`/api/taquilla/apartados/${apartadoAsiento.id}/confirmacion`, {}, ganadorAsiento.cookie),
      200,
    );
    assert.deepEqual(reserva1Rep, { id: reserva1.id, idPase: reserva1.idPase, recuperado: true });
    assert.equal(
      (await pool.query("SELECT 1 FROM infra.correo_salida WHERE clave=$1", ["reserva:" + reserva1.id])).rowCount,
      1,
    );

    // Disponibilidad pasa de apartados -> ocupados
    const dispTrasConfirmar = await ok(
      await pedir(`/api/taquilla/actividades/${actAsiento}/disponibilidad`, undefined, perdedorAsiento.cookie),
    );
    assert.deepEqual(dispTrasConfirmar.apartados, []);
    assert.deepEqual(dispTrasConfirmar.ocupados, [lugar0]);
    assert.equal(dispTrasConfirmar.disponibles, 4);

    // Apartado temporal vencido se libera inmediatamente en disponibilidad y no puede confirmarse
    const apartadoVencible = await ok<{ id: string }>(
      await pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugar1 }, perdedorAsiento.cookie),
      201,
    );
    await pool.query(
      `UPDATE ticket_trade."Apartado" SET creado_en=clock_timestamp()-interval '3 minutes' WHERE id_compromiso_cupo=$1`,
      [apartadoVencible.id],
    );
    const dispTrasVencer = await ok(
      await pedir(`/api/taquilla/actividades/${actAsiento}/disponibilidad`, undefined, ganadorAsiento.cookie),
    );
    assert.deepEqual(dispTrasVencer.apartados, []);
    assert.deepEqual(dispTrasVencer.ocupados, [lugar0]);
    assert.equal(dispTrasVencer.disponibles, 4);
    assert.equal(
      (await pedir(`/api/taquilla/apartados/${apartadoVencible.id}/confirmacion`, {}, perdedorAsiento.cookie)).status,
      409,
    );

    // Ahora perdedorAsiento reserva y confirma lugar1 (para probar código manual)
    const ap2 = await ok<{ id: string }>(
      await pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugar1 }, perdedorAsiento.cookie),
      201,
    );
    const reserva2 = await ok<{ id: string; idPase: string }>(
      await pedir(`/api/taquilla/apartados/${ap2.id}/confirmacion`, {}, perdedorAsiento.cookie),
      201,
    );

    // 1b. Carrera concurrente por el último cupo general (aforo = 1)
    const carreraGeneral = await Promise.all([
      pedir("/api/taquilla/apartados", { idActividad: actGeneral }, ganadorAsiento.cookie),
      pedir("/api/taquilla/apartados", { idActividad: actGeneral }, perdedorAsiento.cookie),
    ]);
    assert.deepEqual(carreraGeneral.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await carreraGeneral.find((r) => r.status === 409)!.json()).error.codigo, "CUPO_AGOTADO");
    const ganadorGeneral = carreraGeneral[0].status === 201 ? ganadorAsiento : perdedorAsiento;
    const apGeneral = await ok<{ id: string }>(carreraGeneral.find((r) => r.status === 201)!, 201);
    const reservaGeneral = await ok<{ id: string; idPase: string }>(
      await pedir(`/api/taquilla/apartados/${apGeneral.id}/confirmacion`, {}, ganadorGeneral.cookie),
      201,
    );

    // 1c. Enlace privado: disponibilidad rechaza enlace revocado (404) y permite con enlace renovado
    const enlace = await ok<{ token: string }>(
      await pedir(`/api/organizacion/eventos/${evtPrivado.id}/enlace-privado`, undefined, organizador.cookie),
    );
    const enlaceRenovado = await ok<{ token: string }>(
      await pedir(`/api/organizacion/eventos/${evtPrivado.id}/enlace-privado/renovacion`, {}, organizador.cookie),
    );
    assert.equal(
      (
        await pedir(`/api/taquilla/actividades/${actOtroEvento}/disponibilidad`, undefined, undefined, {
          "X-TicketTrade-Enlace": enlace.token,
        })
      ).status,
      404,
      "Un enlace privado revocado no puede consultar disponibilidad",
    );
    const apOtroEvento = await ok<{ id: string }>(
      await pedir(
        "/api/taquilla/apartados",
        { idActividad: actOtroEvento, token: enlaceRenovado.token },
        ganadorAsiento.cookie,
      ),
      201,
    );
    const reservaOtroEvento = await ok<{ id: string }>(
      await pedir(
        `/api/taquilla/apartados/${apOtroEvento.id}/confirmacion`,
        { token: enlaceRenovado.token },
        ganadorAsiento.cookie,
      ),
      201,
    );

    // Emitir 2 boletos especiales (uno para entrada manual y uno invalidado) antes de entrar a ventana de acceso
    const emisionEsp = await ok<{ boletos: any[] }>(
      await pedir(
        "/api/taquilla/especiales",
        {
          idEvento: evtPrincipal.id,
          idFechaEvento: actAsiento,
          tipo: "vip",
          cantidad: 2,
          nombreBase: "Invitado 188",
          correoDestino: "vip188@alumno.ipn.mx",
          claveIdempotencia: "esp-188-" + actAsiento,
        },
        organizador.cookie,
      ),
      201,
    );
    const [espValido, espInvalidado] = emisionEsp.boletos;
    assert.match(espValido.codigoManual, /^[A-F0-9]{16}$/);
    await ok(
      await pedir(
        `/api/taquilla/especiales/${espInvalidado.id}/invalidacion`,
        { motivo: "Prueba de boleto especial invalidado en 188" },
        organizador.cookie,
      ),
    );

    // -------------------------------------------------------------------------
    // 2. PREPARACIÓN DE STAFF Y VERIFICACIÓN DE PRIVACIDAD DE CÓDIGOS EN /api/estado
    // -------------------------------------------------------------------------
    // Invitar y aceptar a Staff (1006) en evtPrincipal, luego asignarlo vía API real
    await conTransaccion(async (c) => {
      await c.query(
        `INSERT INTO ticket_trade."InvitacionStaff"(id_evento, id_cuenta_invitada, id_estado_invitacion_staff, enviada_en)
         VALUES ($1, $2, (SELECT id_estado_invitacion_staff FROM ticket_trade."EstadoInvitacionStaff" WHERE nombre='Aceptada'), CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING`,
        [evtPrincipal.id, staff.usuario.id],
      );
    });
    await ok(
      await pedir(`/api/auth/staff/${evtPrincipal.id}/${staff.usuario.id}`, { asociar: true }, organizador.cookie),
    );

    // Leer códigos desde la sesión de cada titular (el titular SÍ ve su codigoQr y codigoManual)
    const boletosGanador = await ok<any[]>(await pedir("/api/taquilla/mis-boletos", undefined, ganadorAsiento.cookie));
    const boleto1 = boletosGanador.find((b) => b.id_reservacion === reserva1.id);
    const boletoOtroEvento = boletosGanador.find((b) => b.id_reservacion === reservaOtroEvento.id);
    assert.ok(boleto1?.codigo_qr && boleto1?.codigo_manual);
    assert.ok(boletoOtroEvento?.codigo_qr);

    const boletosPerdedor = await ok<any[]>(await pedir("/api/taquilla/mis-boletos", undefined, perdedorAsiento.cookie));
    const boleto2 = boletosPerdedor.find((b) => b.id_reservacion === reserva2.id);
    assert.ok(boleto2?.codigo_qr && boleto2?.codigo_manual);

    const boletosGanadorGeneral = await ok<any[]>(
      await pedir("/api/taquilla/mis-boletos", undefined, ganadorGeneral.cookie),
    );
    const boletoGeneral = boletosGanadorGeneral.find((b) => b.id_reservacion === reservaGeneral.id);
    assert.ok(boletoGeneral?.codigo_qr && boletoGeneral?.codigo_manual);

    // En modo normal (sin cabecera demo), /api/estado NO debe exponer codigoQr ni codigoManual a terceros (Staff)
    const estadoStaffNormal = await ok(await pedir("/api/estado", undefined, staff.cookie));
    const boleto1ParaStaff = estadoStaffNormal.listaBoletos.find((b: any) => b.idReservacion === reserva1.id);
    assert.ok(boleto1ParaStaff, "Staff asignado consulta los boletos del evento");
    assert.equal(boleto1ParaStaff.codigoQr, "", "Fuera de demo no expone codigoQr a terceros");
    assert.equal(boleto1ParaStaff.codigoManual, undefined, "Fuera de demo tampoco expone codigoManual a terceros");

    // El titular SÍ recibe su codigoQr y codigoManual en /api/estado
    const estadoTitular = await ok(await pedir("/api/estado", undefined, ganadorAsiento.cookie));
    const boleto1Titular = estadoTitular.listaBoletos.find((b: any) => b.idReservacion === reserva1.id);
    assert.equal(boleto1Titular.codigoQr, boleto1.codigo_qr);
    assert.equal(boleto1Titular.codigoManual, boleto1.codigo_manual);

    // -------------------------------------------------------------------------
    // 3. CONTROL DE ACCESO (TICKTRADE-188): QR válido, repetido, otra actividad,
    //    código manual y retiro de Staff
    // -------------------------------------------------------------------------
    const instanteDentroVentana = (
      await pool.query(
        `SELECT (DATE '2099-06-15' + time '10:15') AT TIME ZONE 'America/Mexico_City' instante`,
      )
    ).rows[0].instante;
    const reloj = t.mock.method(Date, "now", () => new Date(instanteDentroVentana).getTime());

    // 3a. QR válido (Staff asignado)
    const ingresoQrValido = await ok(
      await pedir(
        "/api/taquilla/checkin",
        { idActividad: actAsiento, codigo: boleto1.codigo_qr },
        staff.cookie,
      ),
    );
    assert.equal(ingresoQrValido.exito, true);
    assert.equal(ingresoQrValido.idReservacion, reserva1.id);
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int n FROM ticket_trade."EntradaOrdinaria" WHERE id_reservacion=$1 AND id_cuenta_operadora=$2',
          [reserva1.id, staff.usuario.id],
        )
      ).rows[0].n,
      1,
    );

    // 3b. QR repetido -> 409 y no duplica entrada
    const qrRepetido = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actAsiento, codigo: boleto1.codigo_qr },
      staff.cookie,
    );
    assert.equal(qrRepetido.status, 409);
    assert.match((await qrRepetido.json()).error.mensaje, /ya fue utilizado/i);
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int n FROM ticket_trade."EntradaOrdinaria" WHERE id_reservacion=$1',
          [reserva1.id],
        )
      ).rows[0].n,
      1,
    );

    // 3c. QR de otra actividad:
    //  - Pase del otro evento escaneado en actAsiento -> 409 sin filtrar datos del otro evento
    const qrOtroEvento = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actAsiento, codigo: boletoOtroEvento.codigo_qr },
      staff.cookie,
    );
    assert.equal(qrOtroEvento.status, 409);
    const cuerpoOtroEvento = await qrOtroEvento.json();
    assert.match(cuerpoOtroEvento.error.mensaje, /no tiene una reservación para esta actividad/i);
    assert.doesNotMatch(JSON.stringify(cuerpoOtroEvento), /Evento Privado 188/);

    //  - Pase válido de actAsiento escaneado en actNoReservada (ventana de 16:00-18:00)
    const instanteTarde = (
      await pool.query(
        `SELECT (DATE '2099-06-15' + time '16:15') AT TIME ZONE 'America/Mexico_City' instante`,
      )
    ).rows[0].instante;
    reloj.mock.mockImplementation(() => new Date(instanteTarde).getTime());
    const qrOtraActividad = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actNoReservada, codigo: boleto1.codigo_qr },
      staff.cookie,
    );
    assert.equal(qrOtraActividad.status, 409);
    assert.match((await qrOtraActividad.json()).error.mensaje, /no tiene una reservación para esta actividad/i);

    // Volver al horario de actAsiento (10:15)
    reloj.mock.mockImplementation(() => new Date(instanteDentroVentana).getTime());

    // 3d. Código manual (ordinario con guiones/minúsculas, repetido, otra actividad, inexistente, y especial)
    const manualConGuiones = boleto2.codigo_manual
      .toLowerCase()
      .replace(/(.{4})(?=.)/g, "$1-");
    const ingresoManual = await ok(
      await pedir(
        "/api/taquilla/checkin",
        { idActividad: actAsiento, codigo: manualConGuiones },
        staff.cookie,
      ),
    );
    assert.equal(ingresoManual.exito, true);
    assert.equal(ingresoManual.idReservacion, reserva2.id);

    // Repetir el mismo código manual (ahora sin guiones) -> 409
    const manualRepetido = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actAsiento, codigo: boleto2.codigo_manual },
      staff.cookie,
    );
    assert.equal(manualRepetido.status, 409);
    assert.match((await manualRepetido.json()).error.mensaje, /ya fue utilizado/i);

    // Código manual inexistente -> 409
    const manualInexistente = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actAsiento, codigo: "0000000000000000" },
      staff.cookie,
    );
    assert.equal(manualInexistente.status, 409);
    assert.match((await manualInexistente.json()).error.mensaje, /no corresponde a un boleto/i);

    // Código manual de boleto especial válido + repetido + invalidado
    const ingresoEspManual = await ok(
      await pedir(
        "/api/taquilla/checkin",
        { idActividad: actAsiento, codigo: espValido.codigoManual },
        staff.cookie,
      ),
    );
    assert.equal(ingresoEspManual.exito, true);
    assert.equal(String(ingresoEspManual.idBoletoEspecial), espValido.id.replace("boleto-esp-", ""));

    assert.equal(
      (
        await pedir(
          "/api/taquilla/checkin",
          { idActividad: actAsiento, codigo: espValido.codigoManual },
          staff.cookie,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await pedir(
          "/api/taquilla/checkin",
          { idActividad: actAsiento, codigo: espInvalidado.codigoManual },
          staff.cookie,
        )
      ).status,
      409,
    );

    // Verificar límite exacto de cierre (Date.now() === fin -> 409, consistente con frontend)
    const instanteCierreExacto = (
      await pool.query(
        `SELECT (DATE '2099-06-15' + time '12:00') AT TIME ZONE 'America/Mexico_City' instante`,
      )
    ).rows[0].instante;
    reloj.mock.mockImplementation(() => new Date(instanteCierreExacto).getTime());
    const enCierreExacto = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actAsiento, codigo: boleto1.codigo_qr },
      staff.cookie,
    );
    assert.equal(enCierreExacto.status, 409);
    assert.match((await enCierreExacto.json()).error.mensaje, /30 minutos antes/i);

    // 3e. Concurrencia en check-in (QR y código manual simultáneos para actGeneral -> solo [200, 409])
    const instanteGeneral = (
      await pool.query(
        `SELECT (DATE '2099-06-15' + time '13:15') AT TIME ZONE 'America/Mexico_City' instante`,
      )
    ).rows[0].instante;
    reloj.mock.mockImplementation(() => new Date(instanteGeneral).getTime());

    // Antes de consumir actGeneral, validar RETIRO DE STAFF en vivo
    const operacionAntes = await ok<any[]>(
      await pedir(`/api/taquilla/operacion?idEvento=${evtPrincipal.id}`, undefined, staff.cookie),
    );
    assert.ok(operacionAntes.length >= 1, "Staff asignado consulta la operación del evento");

    // Retirar permiso de Staff al operador 1006
    await ok(
      await pedir(
        `/api/auth/staff/${evtPrincipal.id}/${staff.usuario.id}`,
        { asociar: false },
        organizador.cookie,
      ),
    );

    // Inmediatamente después del retiro:
    // 1. /api/auth/yo ya no incluye el evento
    const yoSinStaff = (await ok(await pedir("/api/auth/yo", undefined, staff.cookie))).usuario;
    assert.ok(!yoSinStaff.eventosAsignadosStaff.includes(evtPrincipal.id));

    // 2. /api/taquilla/operacion ya no devuelve el evento retirado
    const operacionDespues = await ok<any[]>(
      await pedir(`/api/taquilla/operacion?idEvento=${evtPrincipal.id}`, undefined, staff.cookie),
    );
    assert.equal(operacionDespues.length, 0, "Staff retirado deja de ver la operación del evento");

    // 3. El siguiente check-in del Staff retirado es rechazado con 403 y NO consume el boleto
    const checkinTrasRetiro = await pedir(
      "/api/taquilla/checkin",
      { idActividad: actGeneral, codigo: boletoGeneral.codigo_qr },
      staff.cookie,
    );
    assert.equal(checkinTrasRetiro.status, 403);
    assert.match((await checkinTrasRetiro.json()).error.mensaje, /personal asignado/i);
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int n FROM ticket_trade."EntradaOrdinaria" WHERE id_reservacion=$1',
          [reservaGeneral.id],
        )
      ).rows[0].n,
      0,
      "El rechazo 403 tras retiro de Staff no debe consumir el boleto",
    );

    // 4. Dos lecturas simultáneas por Admin (QR y código manual a la vez) sobre ese boleto intacto: exactamente [200, 409]
    const carreraCheckIn = await Promise.all([
      pedir("/api/taquilla/checkin", { idActividad: actGeneral, codigo: boletoGeneral.codigo_qr }, admin.cookie),
      pedir("/api/taquilla/checkin", { idActividad: actGeneral, codigo: boletoGeneral.codigo_manual }, admin.cookie),
    ]);
    assert.deepEqual(
      carreraCheckIn.map((r) => r.status).sort(),
      [200, 409],
      "Dos lecturas concurrentes (QR + manual) del mismo boleto producen un único ingreso",
    );
    assert.equal(
      (
        await pool.query(
          'SELECT count(*)::int n FROM ticket_trade."EntradaOrdinaria" WHERE id_reservacion=$1',
          [reservaGeneral.id],
        )
      ).rows[0].n,
      1,
    );

    // Limpiar mock del reloj explícitamente
    reloj.mock.restore();
    // El lugar asignado al boleto especial VIP vigente sigue protegido (409),
    // mientras que el lugar liberado al invalidar el otro especial vuelve a estar disponible (201)
    assert.equal(
      (await pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugar2 }, admin.cookie)).status,
      409,
    );
    const lugarLibre = lugares.lugares[3].id;
    const apFinal = await ok<{ id: string }>(
      await pedir("/api/taquilla/apartados", { idActividad: actAsiento, idLugar: lugarLibre }, admin.cookie),
      201,
    );
    assert.ok(apFinal.id);
  },
);
