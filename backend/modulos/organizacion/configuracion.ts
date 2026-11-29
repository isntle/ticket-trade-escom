import { routerGestionRecintos } from "./gestionRecintos.js";
import { Router } from 'express';
import { ruta, idEntero, fallo } from '../../comun/http.js';
import { conConfiguracion, guardarCalendario, leerCalendario } from './calendario.js';
import { cancelarBloqueoServidor, guardarBloqueoServidor, revisarBloqueoServidor } from './bloqueos.js';

/** Se monta después de exigirSesion y origenSeguro del router de Organización. */
export const routerConfiguracionRecintos = Router();
routerConfiguracionRecintos.use(routerGestionRecintos);
routerConfiguracionRecintos.get('/calendario', ruta(async (_req, res) => {
  const datos = await conConfiguracion(leerCalendario);
  res.set('Cache-Control', 'no-store').json({ datos });
}));
routerConfiguracionRecintos.put('/calendario', ruta(async (req, res) => {
  if (!res.locals.usuario.roles.includes('admin')) fallo('Solo Administración configura el calendario hábil.', 403);
  const datos = await conConfiguracion(c => guardarCalendario(c, res.locals.usuario, req.body));
  res.set('Cache-Control', 'no-store').json({ datos });
}));
routerConfiguracionRecintos.post('/bloqueos/revision', ruta(async (req, res) => {
  const id = req.body?.id === undefined ? undefined : idEntero(req.body.id);
  const datos = await conConfiguracion(async c => {
    const { p: _propuesta, ...revision } = await revisarBloqueoServidor(c, res.locals.usuario, req.body?.propuesta, id);
    return revision;
  });
  res.set('Cache-Control', 'no-store').json({ datos });
}));
routerConfiguracionRecintos.post('/bloqueos', ruta(async (req, res) => {
  const datos = await conConfiguracion(c => guardarBloqueoServidor(c, res.locals.usuario, req.body));
  res.status(201).set('Cache-Control', 'no-store').json({ datos });
}));
routerConfiguracionRecintos.patch('/bloqueos/:id', ruta(async (req, res) => {
  const id = idEntero(req.params.id);
  const datos = await conConfiguracion(c => guardarBloqueoServidor(c, res.locals.usuario, req.body, id));
  res.set('Cache-Control', 'no-store').json({ datos });
}));
routerConfiguracionRecintos.post('/bloqueos/:id/cancelacion', ruta(async (req, res) => {
  const id = idEntero(req.params.id);
  const datos = await conConfiguracion(c => cancelarBloqueoServidor(c, res.locals.usuario, id, req.body || {}));
  res.set('Cache-Control', 'no-store').json({ datos });
}));

routerConfiguracionRecintos.put('/recintos/:id/estado', ruta(async (req, res) => {
  if (!res.locals.usuario.roles.includes('admin')) fallo('Solo Administración puede activar o desactivar recintos.', 403);
  const id = idEntero(req.params.id);
  if (typeof req.body?.activo !== 'boolean' || !Number.isInteger(req.body?.version) || req.body.version < 0)
    fallo('Revisa el estado y vuelve a consultar el recinto.');
  const datos = await conConfiguracion(async c => {
    const recinto = await c.query('SELECT 1 FROM ticket_trade."Recinto" WHERE id_recinto=$1', [id]);
    if (!recinto.rowCount) fallo('El recinto no existe.', 404);
    const actual = await c.query('SELECT version FROM infra.estado_recinto WHERE id_recinto=$1', [id]);
    if ((actual.rows[0]?.version ?? 0) !== req.body.version)
      fallo('Otra persona modificó el recinto. Actualiza la página antes de continuar.', 409);
    await c.query(`INSERT INTO infra.estado_recinto(id_recinto,activo,id_cuenta)
      VALUES($1,$2,$3) ON CONFLICT(id_recinto) DO UPDATE SET activo=excluded.activo,
      id_cuenta=excluded.id_cuenta,actualizado_en=now(),version=infra.estado_recinto.version+1`,
      [id, req.body.activo, res.locals.usuario.id]);
    return { exito: true };
  });
  res.set('Cache-Control','no-store').json({ datos });
}));
