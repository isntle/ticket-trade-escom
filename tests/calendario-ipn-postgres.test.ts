import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ejecutarSql } from '../backend/scripts/bd';
import { prepararConfiguracion, conservarPlazos, leerCalendario } from '../backend/modulos/organizacion/calendario';
import { vencimientoRevision } from '../src/dominio/calendarioRevision';

test('Calendario oficial IPN: migración repetible, vacaciones, festivos y plazos conservados', {skip: !process.env.TT_API_PRUEBAS}, async () => {
  const {pool} = await import('../backend/bd/pool');
  const c = await pool.connect();
  try {
    const nombre = (await c.query('SELECT current_database() nombre')).rows[0].nombre;
    assert.ok(/^tt_pruebas_[a-f0-9]{16}$/.test(nombre) && nombre === process.env.TT_BD_DESECHABLE);
    await c.query('BEGIN');
    await prepararConfiguracion(c);
    await conservarPlazos(c);
    const antes = (await c.query('SELECT * FROM infra.plazo_revision ORDER BY id_solicitud_evento,inicio_revision')).rows;
    // Aislar las claves del escenario sin tocar los expedientes que dejó el resto de la suite.
    await c.query(`UPDATE ticket_trade."PeriodoEscolar" SET clave='escenario-anterior-'||id_periodo_escolar
      WHERE clave IN ('PRUEBA_NO_CALENDARIO_IPN','27/1','27/2')`);
    const provisional = (await c.query(`INSERT INTO ticket_trade."PeriodoEscolar"(clave,inicio,fin)
      VALUES('PRUEBA_NO_CALENDARIO_IPN','2026-01-01','2027-12-31') RETURNING id_periodo_escolar`)).rows[0].id_periodo_escolar;
    await ejecutarSql(c, 'migraciones/20_calendario_ipn_2026_2027.sql');
    const periodo = (await c.query(`SELECT clave,to_char(inicio,'YYYY-MM-DD') inicio,to_char(fin,'YYYY-MM-DD') fin
      FROM ticket_trade."PeriodoEscolar" WHERE id_periodo_escolar=$1`, [provisional])).rows[0];
    assert.deepEqual(periodo, {clave:'27/1',inicio:'2026-08-24',fin:'2026-12-18'});
    const calendario = await leerCalendario(c);
    assert.equal(vencimientoRevision('2026-12-18T18:00:00-06:00',calendario),'2027-01-06T05:59:59.000Z');
    assert.equal(vencimientoRevision('2027-03-19T18:00:00-06:00',calendario),'2027-04-07T05:59:59.000Z');
    assert.equal(vencimientoRevision('2027-05-04T18:00:00-06:00',calendario),'2027-05-08T05:59:59.000Z');
    assert.deepEqual((await c.query('SELECT * FROM infra.plazo_revision ORDER BY id_solicitud_evento,inicio_revision')).rows,antes);
    await ejecutarSql(c, 'migraciones/20_calendario_ipn_2026_2027.sql');
    assert.equal((await c.query(`SELECT count(*)::int n FROM ticket_trade."PeriodoEscolar" WHERE clave IN ('27/1','27/2')`)).rows[0].n,2);
    await c.query('SAVEPOINT fechas_distintas');
    await c.query(`UPDATE ticket_trade."PeriodoEscolar" SET inicio='2026-08-26' WHERE clave='27/1'`);
    await assert.rejects(ejecutarSql(c,'migraciones/20_calendario_ipn_2026_2027.sql'),/no coinciden/);
    await c.query('ROLLBACK TO SAVEPOINT fechas_distintas');
  } finally {
    await c.query('ROLLBACK'); c.release(); await pool.end();
  }
});
