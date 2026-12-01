import React from "react";
import { CheckCircle2, Circle } from "lucide-react";

export interface ElementoRequisitoInline {
  clave: string;
  texto: string;
  cumple: boolean;
  detalle?: string;
}

interface PropiedadesListaRequisitosInline {
  titulo: string;
  items: readonly ElementoRequisitoInline[];
}

export const ListaRequisitosInline: React.FC<PropiedadesListaRequisitosInline> = ({
  titulo,
  items,
}) => {
  const cumplidos = items.filter((item) => item.cumple).length;
  const todoListo = cumplidos === items.length && items.length > 0;

  return (
    <section
      aria-label={titulo}
      className={`rounded-2xl border p-4 transition-colors ${
        todoListo
          ? "border-emerald-200 bg-emerald-50/50"
          : "border-neutral-200 bg-neutral-50/80"
      }`}
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-neutral-600">
          {titulo}
        </p>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            todoListo
              ? "bg-emerald-100 text-emerald-800"
              : "bg-white text-neutral-600 ring-1 ring-neutral-200"
          }`}
        >
          {cumplidos} de {items.length} listo{cumplidos === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((item) => (
          <li
            key={item.clave}
            className={`flex items-start gap-2 text-xs leading-relaxed ${
              item.cumple ? "font-medium text-emerald-800" : "text-neutral-600"
            }`}
          >
            {item.cumple ? (
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
            ) : (
              <Circle
                className="mt-0.5 h-4 w-4 shrink-0 text-neutral-400"
                aria-hidden="true"
              />
            )}
            <span>
              {item.texto}
              {!item.cumple && item.detalle && (
                <span className="block text-[11px] text-neutral-500">
                  {item.detalle}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};
