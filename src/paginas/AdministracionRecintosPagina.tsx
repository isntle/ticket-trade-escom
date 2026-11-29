import { VentanaModal } from "../componentes/ui/VentanaModal";
import { fechaHoyMexico } from "../dominio/solicitudes";
import { GestionBloqueos } from "../componentes/recintos/GestionBloqueos";
import { BotonRegresar } from "../componentes/ui/BotonRegresar";
import { ConfiguracionCalendarioRevision } from '../componentes/recintos/CalendarioRevision';
import React, { useState } from 'react';
import { Building2, CalendarDays, Plus, Save } from 'lucide-react';
import { useDatos } from '../contextos/DatosContexto';
import { useAutenticacion } from '../contextos/AutenticacionContexto';
import { useNotificaciones } from '../contextos/NotificacionesContexto';
import type { OcupacionInterna, Recinto, TipoRecinto } from '../tipos';

export const AdministracionRecintosPagina: React.FC<{ modo: 'catalogo' | 'ocupaciones'; verBloqueos?: boolean; navigate: (ruta: string) => void }> = ({ modo, navigate, verBloqueos = false }) => {
  const { listaRecintos, listaOcupacionesInternas, guardarRecinto, cambiarEstadoRecinto, crearOcupacionInterna, cancelarOcupacionInterna, verificarDisponibilidadRecinto, agendaRemota } = useDatos();
  const { usuarioActual } = useAutenticacion();
  const { mostrarNotificacion } = useNotificaciones();
  const [recintoEditando, setRecintoEditando] = useState<Recinto | null>(null);
  const [guardandoEstado, setGuardandoEstado] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [idRecinto, setIdRecinto] = useState(listaRecintos.find((r) => r.activo !== false)?.id || '');
  const [fechaInicio, setFechaInicio] = useState(fechaHoyMexico());
  const [fechaFin, setFechaFin] = useState(fechaHoyMexico());
  const [horaInicio, setHoraInicio] = useState('09:00');
  const [horaFin, setHoraFin] = useState('12:00');

  const abrirEdicion = (recinto?: Recinto) => setRecintoEditando(recinto || {
    id: `rec-${Date.now().toString(36)}`, nombre: '', codigo: '', tipo: 'sala', capacidad: 1,
    ubicacion: '', indicaciones: '', equipamiento: [], descripcion: '', permiteEliminarAsientos: false, activo: true
  });

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recintoEditando?.nombre.trim() || !recintoEditando.codigo.trim() || recintoEditando.capacidad < 1) {
      mostrarNotificacion('Faltan datos del recinto', 'Escribe el nombre, el código y una capacidad de al menos una persona.', 'advertencia'); return;
    }
    if (listaRecintos.some((r) => r.id !== recintoEditando.id && r.codigo.trim().toLowerCase() === recintoEditando.codigo.trim().toLowerCase())) {
      mostrarNotificacion('Código duplicado', 'Cada recinto debe tener un código institucional único.', 'error'); return;
    }
    if (guardandoEstado) return;
    setGuardandoEstado(recintoEditando.id);
    const resultado = await guardarRecinto(recintoEditando);
    setGuardandoEstado(null);
    if (resultado && !resultado.exito) {
      mostrarNotificacion('No se pudo guardar el recinto', resultado.error || 'Revisa los datos del recinto.', 'error'); return;
    }
    setRecintoEditando(null);
    mostrarNotificacion('Catálogo actualizado', agendaRemota ? 'Los datos se guardaron para todas las cuentas.' : 'Los datos del recinto se guardaron en este navegador.', 'exito');
  };

  const cambiarEstado = async (recinto: Recinto) => {
    if (!cambiarEstadoRecinto || guardandoEstado) return;
    setGuardandoEstado(recinto.id);
    try {
      const resultado = await cambiarEstadoRecinto(recinto.id, recinto.activo === false, recinto.version ?? 0);
      if (!resultado.exito) {
        mostrarNotificacion('No se pudo guardar', resultado.error || 'Vuelve a consultar el recinto.', 'error');
        return;
      }
      mostrarNotificacion('Estado del recinto actualizado', resultado.advertencia ||
        (recinto.activo === false ? 'El recinto vuelve a aceptar solicitudes y reservas según su agenda.' :
        'El recinto queda fuera de nuevas solicitudes y reservas. Las reservas existentes se conservan.'), resultado.advertencia ? 'advertencia' : 'exito');
    } finally {
      setGuardandoEstado(null);
    }
  };

  const registrarOcupacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim() || !idRecinto || fechaFin < fechaInicio || (fechaInicio === fechaFin && horaFin <= horaInicio)) {
      mostrarNotificacion('Datos incompletos', 'Verifica el nombre, recinto y periodo de la ocupación.', 'advertencia'); return;
    }
    if (!agendaRemota) for (let dia = new Date(`${fechaInicio}T12:00:00`); dia <= new Date(`${fechaFin}T12:00:00`); dia.setDate(dia.getDate() + 1)) {
      const fecha = `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
      const disponibilidad = verificarDisponibilidadRecinto(idRecinto, fecha, horaInicio, horaFin);
      if (!disponibilidad.disponible) {
        mostrarNotificacion('Conflicto de agenda', disponibilidad.motivo || 'El recinto ya está ocupado en ese periodo.', 'error'); return;
      }
    }
    if (guardandoEstado) return;
    setGuardandoEstado('ocupacion');
    const resultado = await crearOcupacionInterna({ idRecinto, titulo: titulo.trim(), descripcion: descripcion.trim(), fechaInicio, fechaFin, horaInicio, horaFin, responsable: usuarioActual?.nombre || 'Administración' });
    setGuardandoEstado(null);
    if (resultado && 'exito' in resultado && !resultado.exito) {
      mostrarNotificacion('No se pudo registrar', resultado.error || 'Revisa los datos y el horario.', 'error'); return;
    }
    setTitulo(''); setDescripcion('');
    mostrarNotificacion('Ocupación registrada', 'La ocupación ya aparece en la agenda. Las clases se muestran como información del recinto.', 'exito');
  };

  if (!usuarioActual?.roles.includes('admin')) return <div className="mx-auto max-w-xl p-8 text-center"><h1 className="text-xl font-bold">Administración de recintos</h1><p className="mt-3 text-sm">El registro y modificación de recintos y actividades internas corresponde al Administrador.</p><button onClick={() => navigate('/recintos')} className="mt-5 rounded-xl border px-4 py-2 text-sm">Consultar catálogo de recintos</button></div>;

  return <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
    <BotonRegresar destino="Volver a Administración" alVolver={() => navigate("/admin")} />
    <header className="mb-5">
      <h1 className="text-2xl font-extrabold tracking-tight">{modo === "catalogo" ? "Administrar recintos" : "Actividades internas"}</h1>
    </header>
    {modo === "catalogo" && <nav aria-label="Administración de recintos" className="mb-6 flex flex-wrap gap-2 border-b border-neutral-200 pb-3">
      {[{ ruta: "/admin/recintos", texto: "Recintos y calendario", activo: !verBloqueos },
        { ruta: "/admin/recintos?tab=bloqueos", texto: "Bloqueos y mantenimiento", activo: verBloqueos }].map(item => (
        <button key={item.ruta} type="button" aria-current={item.activo ? "page" : undefined}
          onClick={() => { if (!item.activo) navigate(item.ruta); }}
          className={`rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7a132b] ${item.activo ? "bg-[#7a132b]/10 text-[#7a132b]" : "text-neutral-600 hover:bg-neutral-100"}`}>
          {item.texto}
        </button>
      ))}
    </nav>}
    {verBloqueos ? <GestionBloqueos navigate={navigate} /> : modo === 'catalogo' ? <><ConfiguracionCalendarioRevision/>
      {!agendaRemota && <div className="flex justify-end mb-4"><button onClick={() => abrirEdicion()} className="inline-flex items-center gap-2 rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-bold text-white"><Plus size={16}/>Agregar recinto</button></div>}
      <section className="grid gap-3 md:grid-cols-2">{listaRecintos.map((recinto) => <article key={recinto.id} className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex justify-between gap-3"><div className="flex gap-3"><Building2 className="mt-1 text-[#7a132b]"/><div><h2 className="font-bold">{recinto.nombre}</h2><p className="text-sm text-neutral-500">{recinto.codigo} · {recinto.tipo} · capacidad {recinto.capacidad}</p></div></div><span className={`h-fit rounded-full px-2 py-1 text-sm font-semibold ${recinto.activo === false ? 'bg-neutral-100 text-neutral-600' : 'bg-emerald-50 text-emerald-700'}`}>{recinto.activo === false ? 'Desactivado' : 'Activo'}</span></div>
        <p className="mt-3 text-sm text-neutral-600">{recinto.descripcion || recinto.ubicacion}</p>{agendaRemota && cambiarEstadoRecinto && <button type="button" disabled={guardandoEstado !== null} onClick={() => cambiarEstado(recinto)} className="mt-4 rounded-lg border px-3 py-2 text-sm font-bold hover:bg-neutral-50 disabled:opacity-50">{guardandoEstado === recinto.id ? 'Guardando…' : recinto.activo === false ? 'Activar recinto' : 'Desactivar recinto'}</button>}<button onClick={() => abrirEdicion(recinto)} className="mt-4 rounded-lg border px-3 py-2 text-sm font-bold hover:bg-neutral-50">Editar recinto</button>
      </article>)}</section>
      {recintoEditando && <VentanaModal estaAbierto={true} alCerrar={() => { if (!guardandoEstado) setRecintoEditando(null); }} titulo={listaRecintos.some(r => r.id === recintoEditando.id) ? 'Editar recinto' : 'Nuevo recinto'} anchoMaximo="2xl"><form onSubmit={guardar} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">{([['nombre','Nombre'],['codigo','Código']] as const).map(([key,label]) => <label key={key} className="text-sm font-semibold">{label}<input className="mt-1 w-full rounded-lg border p-2 text-sm" value={recintoEditando[key] as string} onChange={(e) => setRecintoEditando({...recintoEditando,[key]:e.target.value})}/></label>)}
          <label className="text-sm font-semibold">Tipo<select disabled={!!agendaRemota} className="mt-1 w-full rounded-lg border p-2 text-sm" value={recintoEditando.tipo} onChange={(e) => setRecintoEditando({...recintoEditando,tipo:e.target.value as TipoRecinto})}><option value="auditorio">Auditorio</option><option value="sala">Sala</option><option value="laboratorio">Laboratorio</option></select></label>
          <label className="text-sm font-semibold">Capacidad<input type="number" min="1" className="mt-1 w-full rounded-lg border p-2 text-sm" value={recintoEditando.capacidad} onChange={(e) => setRecintoEditando({...recintoEditando,capacidad:Number(e.target.value)})}/></label>
          {!agendaRemota && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={recintoEditando.activo !== false} onChange={(e) => setRecintoEditando({...recintoEditando,activo:e.target.checked})}/>Recinto activo</label>}
          <label className="text-sm font-semibold">Descripción<textarea className="mt-1 w-full rounded-lg border p-2" value={recintoEditando.descripcion || ''} onChange={e => setRecintoEditando({...recintoEditando,descripcion:e.target.value})}/></label>
          <label className="text-sm font-semibold">Ubicación<input className="mt-1 w-full rounded-lg border p-2" value={recintoEditando.ubicacion} onChange={e => setRecintoEditando({...recintoEditando,ubicacion:e.target.value})}/></label>
          <label className="text-sm font-semibold">Indicaciones<textarea className="mt-1 w-full rounded-lg border p-2" value={recintoEditando.indicaciones} onChange={e => setRecintoEditando({...recintoEditando,indicaciones:e.target.value})}/></label>
          <label className="text-sm font-semibold">Equipamiento, uno por línea<textarea className="mt-1 w-full rounded-lg border p-2" value={recintoEditando.equipamiento.join('\n')} onChange={e => setRecintoEditando({...recintoEditando,equipamiento:e.target.value.split('\n')})}/></label></div>
        <button disabled={!!guardandoEstado} className="inline-flex items-center gap-2 rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-bold text-white"><Save size={15}/>{guardandoEstado ? "Guardando recinto…" : "Guardar recinto"}</button></form></VentanaModal>}
    </> : <>
      <p className="mb-4 text-sm text-neutral-600">La ocupación se repite cada día del periodo indicado, salvo días inhábiles. Se muestra como información académica en la agenda.</p>
      <form onSubmit={registrarOcupacion} className="mb-7 grid gap-3 rounded-2xl border bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-semibold">Actividad<input className="mt-1 w-full rounded-lg border p-2 text-sm" value={titulo} onChange={(e)=>setTitulo(e.target.value)} required/></label>
        <label className="text-sm font-semibold">Recinto<select className="mt-1 w-full rounded-lg border p-2 text-sm" value={idRecinto} onChange={(e)=>setIdRecinto(e.target.value)}>{listaRecintos.filter((r)=>r.activo!==false).map((r)=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>
        <label className="text-sm font-semibold">Fecha inicial<input type="date" className="mt-1 w-full rounded-lg border p-2 text-sm" value={fechaInicio} onChange={(e)=>setFechaInicio(e.target.value)} required/></label><label className="text-sm font-semibold">Fecha final<input type="date" className="mt-1 w-full rounded-lg border p-2 text-sm" value={fechaFin} onChange={(e)=>setFechaFin(e.target.value)} required/></label>
        <label className="text-sm font-semibold">Hora de inicio<input type="time" className="mt-1 w-full rounded-lg border p-2 text-sm" value={horaInicio} onChange={(e)=>setHoraInicio(e.target.value)} required/></label><label className="text-sm font-semibold">Hora de término<input type="time" className="mt-1 w-full rounded-lg border p-2 text-sm" value={horaFin} onChange={(e)=>setHoraFin(e.target.value)} required/></label>
        <label className="text-sm font-semibold sm:col-span-2">Descripción<textarea className="mt-1 w-full rounded-lg border p-2 text-sm" value={descripcion} onChange={(e)=>setDescripcion(e.target.value)}/></label><button disabled={!!guardandoEstado} className="self-end rounded-xl bg-[#7a132b] px-4 py-2.5 text-sm font-bold text-white">Registrar ocupación</button>
      </form>
      <section className="space-y-3">{listaOcupacionesInternas.length ? listaOcupacionesInternas.map((o: OcupacionInterna)=><article key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"><div><h2 className="font-bold">{o.titulo}</h2><p className="text-sm text-neutral-600">{listaRecintos.find((r)=>r.id===o.idRecinto)?.nombre} · {o.fechaInicio}{o.fechaFin!==o.fechaInicio?` a ${o.fechaFin}`:''} · {o.horaInicio}–{o.horaFin}</p><p className="text-sm text-neutral-500">{o.descripcion} · Responsable: {o.responsable} · {o.estado}</p></div>{o.estado==='activa'&&<button disabled={!!guardandoEstado} onClick={async()=>{
        if (guardandoEstado) return;
        setGuardandoEstado(o.id);
        const resultado = await cancelarOcupacionInterna(o.id);
        setGuardandoEstado(null);
        mostrarNotificacion(resultado && !resultado.exito ? 'No se pudo cancelar' : 'Ocupación cancelada', resultado && !resultado.exito ? resultado.error || 'Vuelve a intentar.' : 'La agenda se actualizó.', resultado && !resultado.exito ? 'error' : 'exito');
      }} className="rounded-lg border px-3 py-2 text-sm font-bold text-rose-700">Cancelar ocupación</button>}</article>) : <p className="rounded-xl border border-dashed p-8 text-center text-sm text-neutral-500"><CalendarDays className="mx-auto mb-2"/>No hay ocupaciones internas registradas.</p>}</section>
    </>}
  </div>;
};
