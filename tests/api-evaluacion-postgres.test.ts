import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { hashContrasena } from "../backend/comun/seguridad";
import { MISIONES_PRUEBA } from "../src/dominio/pruebasUsabilidad";

test("Evaluación PostgreSQL: actualiza el resumen y reserva los datos para Administración", {
  skip: !process.env.TT_API_PRUEBAS,
}, async t => {
  const { app } = await import("../backend/app");
  const { pool } = await import("../backend/bd/pool");
  const { rows: [bd] } = await pool.query("SELECT current_database() nombre");
  assert.match(bd.nombre, /^tt_pruebas_[a-f0-9]{16}$/);
  assert.equal(bd.nombre, process.env.TT_BD_DESECHABLE);

  const { rows: cuentas } = await pool.query(
    'SELECT id_cuenta, contrasena_hash FROM ticket_trade."Cuenta" WHERE id_cuenta IN (1001,1004)',
  );
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const direccion = server.address();
  assert.ok(direccion && typeof direccion !== "string");
  const origen = `http://127.0.0.1:${direccion.port}`;
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  t.after(async () => {
    try {
      await pool.query("DELETE FROM infra.evaluacion_usabilidad WHERE id_sesion=ANY($1)", [ids]);
    } finally {
      try {
        for (const cuenta of cuentas) {
          await pool.query(
            'UPDATE ticket_trade."Cuenta" SET contrasena_hash=$1 WHERE id_cuenta=$2',
            [cuenta.contrasena_hash, cuenta.id_cuenta],
          );
        }
      } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
        await pool.end();
      }
    }
  });
  const password = randomUUID() + "-Ab1!";
  await pool.query('UPDATE ticket_trade."Cuenta" SET contrasena_hash=$1 WHERE id_cuenta IN (1001,1004)', [
    await hashContrasena(password),
  ]);

  function pedir(ruta: string, cookie?: string, datos?: unknown, metodo = datos ? "POST" : "GET") {
    return fetch(origen + "/api" + ruta, {
      method: metodo,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(datos ? { "Content-Type": "application/json" } : {}) },
      body: datos ? JSON.stringify(datos) : undefined,
    });
  }
  async function entrar(id: number) {
    const respuesta = await pedir("/auth/login", undefined, { correo: `cuenta${id}@example.invalid`, password });
    assert.equal(respuesta.status, 200, await respuesta.clone().text());
    const cookie = respuesta.headers.get("set-cookie");
    assert.ok(cookie);
    return cookie.split(";")[0];
  }
  const [admin, estudiante] = await Promise.all([entrar(1001), entrar(1004)]);
  const resultados = "/pruebas/resultados";
  const sesiones = "/pruebas/sesiones";
  assert.equal((await pedir(resultados)).status, 401);
  assert.equal((await pedir(resultados, estudiante)).status, 403);
  assert.equal((await pedir(resultados + "?vista=observaciones", estudiante)).status, 403);
  assert.equal((await pedir(sesiones, estudiante)).status, 403);
  assert.equal((await pedir(sesiones + "/" + ids[0], estudiante, undefined, "DELETE")).status, 403);
  const inicial = await (await pedir(resultados, admin)).json();

  const mision = MISIONES_PRUEBA.find(m => m.paquete === "subdireccion")!;
  const base = {
    evaluador: "Teresa Álvarez",
    participante: "Participante de integración",
    paqueteId: "subdireccion",
    iniciadaEn: "2026-12-05T17:00:00.000Z",
    resultadosMisiones: { [mision.id]: { estado: "completada", segundos: 25 } },
    hallazgos: [{ misionId: mision.id, categoria: "sugerencia", severidad: "baja", nota: "Agregar un acceso directo a la bitácora." }],
    comentarioFinal: "La bitácora tendría que tener un acceso directo.",
  };
  const primera = { ...base, id: ids[0], estado: "completada", finalizadaEn: "2026-12-05T17:05:00.000Z" };
  const ultima = { ...base, evaluador: "  teresa alvarez  ", id: ids[1], estado: "completada", finalizadaEn: "2026-12-05T17:10:00.000Z" };
  for (const sesion of [primera, ultima, ultima]) {
    const respuesta = await pedir(sesiones, estudiante, sesion);
    assert.equal(respuesta.status, 200, await respuesta.clone().text());
  }
  assert.equal((await pedir(sesiones, estudiante, { ...ultima, hallazgos: [] })).status, 409);
  assert.equal((await pedir(sesiones, estudiante, { id: ids[2], descartar: true })).status, 200);
  assert.equal((await pedir(sesiones, estudiante, { ...ultima, id: ids[2], estado: "en_progreso" })).status, 409);

  const respuesta = await pedir(resultados, admin);
  assert.equal(respuesta.status, 200);
  assert.match(respuesta.headers.get("cache-control") || "", /no-store/);
  const cuerpo = await respuesta.text();
  const { datos: actual } = JSON.parse(cuerpo);
  assert.equal(actual.avance.completas, inicial.datos.avance.completas + 1);
  assert.equal(actual.avance.repeticiones, inicial.datos.avance.repeticiones + 1);
  assert.equal(actual.avance.enCurso, inicial.datos.avance.enCurso);
  assert.equal(actual.misiones.find((m: { id: string }) => m.id === mision.id).sinAyuda, 1);
  assert.deepEqual(actual.temas, [{ nombre: "Acceso a la bitácora", sesiones: 1 }]);
  assert.doesNotMatch(cuerpo, /Teresa|Participante de integración|Agregar un acceso directo/);
  const { datos } = await (await pedir(resultados + "?vista=observaciones", admin)).json();
  assert.ok(datos.observaciones.some((o: { nota: string }) => o.nota === "Agregar un acceso directo a la bitácora."));
});
