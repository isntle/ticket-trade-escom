import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinoTrasLogin, rutaPermitidaParaRoles } from '../src/dominio/navegacion';

test('destinoTrasLogin respeta rutas autorizadas y evita caer en pantallas restringidas tras login', () => {
  assert.equal(destinoTrasLogin('/pruebas/panel', ['asistente']), '/eventos');
  assert.equal(destinoTrasLogin('/pruebas/resultados', ['asistente']), '/eventos');
  assert.equal(destinoTrasLogin('/admin', ['asistente']), '/eventos');
  assert.equal(destinoTrasLogin('/admin/usuarios', ['organizador']), '/organizador');
  assert.equal(destinoTrasLogin('/subdireccion?tab=solicitudes', ['asistente']), '/eventos');
  assert.equal(destinoTrasLogin('/staff/checkin', ['asistente']), '/eventos');
  assert.equal(destinoTrasLogin('/staff/historial', ['staff']), '/staff/checkin');

  assert.equal(destinoTrasLogin('/admin', ['admin']), '/admin');
  assert.equal(destinoTrasLogin('/pruebas/panel', ['admin']), '/pruebas/panel');
  assert.equal(destinoTrasLogin('/organizador/solicitudes/nueva', ['asistente']), '/organizador/solicitudes/nueva');
  assert.equal(destinoTrasLogin('/eventos/1057', ['asistente']), '/eventos/1057');

  assert.equal(rutaPermitidaParaRoles('/pruebas/panel', ['asistente']), false);
  assert.equal(rutaPermitidaParaRoles('/pruebas/panel', ['admin']), true);
  assert.equal(rutaPermitidaParaRoles('/organizador/solicitudes/12', ['asistente']), true);
});
