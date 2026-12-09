import React, { useEffect, useRef, useState } from 'react';
import { useDatos } from '../../contextos/DatosContexto';
import { inicioEnMexico } from '../../dominio/solicitudes';
import { nombreActividad, mismoRecinto } from '../../dominio/actividades';
import type { ElementoFechaSolicitada } from '../../tipos';
import { useDisponibilidadRecintos } from '../../contextos/useDisponibilidadRecintos';
import { EstadoConsultaAgenda } from './EstadoConsultaAgenda';

const minutos = (hora:string) => Number(hora.slice(0,2))*60 + Number(hora.slice(3));
const hora = (valor:number) => `${String(Math.floor(valor/60)).padStart(2,'0')}:${String(valor%60).padStart(2,'0')}`;
export function AgendaHorarioRecinto({ actividad, otras, alElegir, idActividadExcluir }: {
  actividad: ElementoFechaSolicitada; otras: ElementoFechaSolicitada[];
  alElegir: (inicio:string,fin:string) => void;
  idActividadExcluir?: string;
}) {
  const { obtenerOcupacionesRecinto, verificarDisponibilidadRecinto, listaRecintos } = useDatos();
  const consulta = useDisponibilidadRecintos(actividad.fecha, idActividadExcluir);
  const [arrastre, setArrastre] = useState<{ ancla: number; actual: number } | null>(null);
  const arrastreRef = useRef<{ ancla: number; actual: number } | null>(null);
  const ignorarClickRef = useRef(false);
  const [errorRango, setErrorRango] = useState('');
  useEffect(() => {
    arrastreRef.current = null;
    setArrastre(null);
    setErrorRango('');
  }, [actividad.fecha, actividad.idRecinto]);
  useEffect(() => {
    const soltar = () => {
      if (!arrastreRef.current) return;
      arrastreRef.current = null;
      setArrastre(null);
      ignorarClickRef.current = true;
      window.setTimeout(() => { ignorarClickRef.current = false; }, 0);
    };
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
    return () => {
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
    };
  }, []);
  const ocupacionesBase = idActividadExcluir && consulta.remota
    ? consulta.agenda?.recintos.find(r => r.id === actividad.idRecinto)?.ocupaciones || []
    : obtenerOcupacionesRecinto(actividad.idRecinto, actividad.fecha).filter(
        o => !idActividadExcluir || (o.id !== idActividadExcluir && o.id !== `actividad-${idActividadExcluir}`),
      );
  const ocupaciones = [
    ...ocupacionesBase,
    ...otras.filter(a=>a.id!==actividad.id && a.fecha===actividad.fecha && mismoRecinto(listaRecintos,a.idRecinto,actividad.idRecinto))
      .map(a=>({horaInicio:a.horaInicio,horaFin:a.horaFin,titulo:nombreActividad(a),tipo:'evento' as const})),
  ];
  const propias = otras.filter(a=>a.id!==actividad.id && a.fecha===actividad.fecha && mismoRecinto(listaRecintos,a.idRecinto,actividad.idRecinto));
  const libreHasta = (inicio: number, fin: number) => consulta.estado === 'listo' &&
    !propias.some(a=>inicio<minutos(a.horaFin)+consulta.margen && fin>minutos(a.horaInicio)-consulta.margen) &&
    verificarDisponibilidadRecinto(actividad.idRecinto,actividad.fecha,hora(inicio),hora(fin),idActividadExcluir).disponible;
  const rangoArrastre = arrastre
    ? `${hora(Math.min(arrastre.ancla, arrastre.actual))}–${hora(Math.max(arrastre.ancla, arrastre.actual) + 30)}`
    : null;
  return <section className="overflow-hidden rounded-xl border border-neutral-200" aria-label="Agenda horaria del recinto">
    <div className="space-y-1 bg-neutral-50 px-4 py-3 text-sm"><strong className="block">{nombreActividad(actividad)} · {listaRecintos.find(r => r.id === actividad.idRecinto)?.nombre}</strong><p>{actividad.fecha} · Horario seleccionado: {actividad.horaInicio}–{actividad.horaFin}</p><p className="text-neutral-600" aria-live="polite">{rangoArrastre ? `Seleccionando: ${rangoArrastre}. Suelta para confirmar el horario` : 'Mantén presionado y arrastra sobre los bloques disponibles para elegir tu horario'}</p></div>
    {errorRango && <p role="alert" className="bg-rose-50 px-4 py-2 text-sm text-rose-900">{errorRango}</p>}
    <EstadoConsultaAgenda {...consulta}/>
    <div className="max-h-80 select-none overflow-y-auto overscroll-contain">
      {Array.from({length:28},(_,i)=>420+i*30).map(inicio=>{
        const h=hora(inicio), fin=hora(inicio+30);
        const coincidencias=ocupaciones.filter(o=>minutos(o.horaInicio)<inicio+30 && minutos(o.horaFin)>inicio);
        const ocupacion=coincidencias.find(o=>o.tipo!=='clase');
        const clase=coincidencias.find(o=>o.tipo==='clase');
        const pasado=inicioEnMexico(actividad.fecha,h)<=Date.now();
        const libre=!pasado&&libreHasta(inicio,inicio+30);
        const seleccionado=h>=actividad.horaInicio && h<actividad.horaFin;
        const iniciarArrastre = (e: React.PointerEvent<HTMLButtonElement>) => {
          if (!libre || e.button !== 0 || e.shiftKey) return;
          e.preventDefault();
          setErrorRango('');
          const nuevo = { ancla: inicio, actual: inicio };
          arrastreRef.current = nuevo;
          setArrastre(nuevo);
          alElegir(h, fin);
        };
        const extenderArrastre = () => {
          const activo = arrastreRef.current;
          if (!activo) return;
          const minInicio = Math.min(activo.ancla, inicio);
          const maxFin = Math.max(activo.ancla, inicio) + 30;
          if (!libreHasta(minInicio, maxFin)) {
            setErrorRango('El intervalo incluye un horario ocupado o su margen de separación.');
            return;
          }
          setErrorRango('');
          const actualizado = { ancla: activo.ancla, actual: inicio };
          arrastreRef.current = actualizado;
          setArrastre(actualizado);
          alElegir(hora(minInicio), hora(maxFin));
        };
        const elegirConTeclado = (e: React.MouseEvent<HTMLButtonElement>) => {
          if (!libre || ignorarClickRef.current) return;
          setErrorRango('');
          if (e.shiftKey && actividad.horaInicio) {
            const base = minutos(actividad.horaInicio);
            const minInicio = Math.min(base, inicio);
            const maxFin = Math.max(base, inicio) + 30;
            if (!libreHasta(minInicio, maxFin)) {
              setErrorRango('El intervalo incluye un horario ocupado o su margen de separación.');
              return;
            }
            alElegir(hora(minInicio), hora(maxFin));
            return;
          }
          alElegir(h, fin);
        };
        return <div key={h} className="grid grid-cols-[4.5rem_1fr] border-t border-neutral-100 text-sm"><span className="bg-neutral-50 px-3 py-2.5 font-medium text-neutral-500">{h}</span><button type="button" disabled={!libre} onPointerDown={iniciarArrastre} onPointerEnter={extenderArrastre} onClick={elegirConTeclado} aria-label={`${h}–${fin}, ${consulta.estado!=='listo'?'disponibilidad pendiente':libre?'elegir bloque':ocupacion?'ocupado':pasado?'horario pasado':'margen entre actividades'}${clase?', actividad interna informativa':''}`} aria-pressed={seleccionado} className={`min-h-10 px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#7a132b] ${!libre?'bg-neutral-100 text-neutral-500 cursor-not-allowed':seleccionado?'bg-[#7a132b]/15 font-semibold text-[#7a132b] cursor-grab active:cursor-grabbing':'bg-white text-neutral-600 hover:bg-emerald-50 hover:text-emerald-900 cursor-grab active:cursor-grabbing'}`}>{consulta.estado!=='listo'?'Disponibilidad por confirmar':ocupacion?`${ocupacion.horaInicio}–${ocupacion.horaFin} · ${ocupacion.titulo}`:pasado?'Horario pasado':!libre?'Margen de separación':seleccionado?'Tu horario propuesto':'Disponible'}{clase&&<span className="mt-1 block text-xs font-normal text-neutral-600">{clase.horaInicio}–{clase.horaFin} · Actividad interna (informativa)</span>}</button></div>;
      })}
    </div>
    <p className="border-t border-neutral-100 px-4 py-3 text-xs text-neutral-500">Cada bloque dura 30 minutos; mantén presionado y arrastra para seleccionar varias horas (o usa los campos de hora abajo). Las actividades internas son informativas y no impiden la selección. Se consideran ocupaciones, bloqueos y el margen de {consulta.margen} minutos. La selección no aparta el recinto.</p>
  </section>;
}
