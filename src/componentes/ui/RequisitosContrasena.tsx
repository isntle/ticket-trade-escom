import React from "react";
import { CheckCircle2, Circle, XCircle } from "lucide-react";
import { evaluarRequisitosContrasena } from "../../utilidades/validaciones";

interface PropiedadesRequisitosContrasena {
  password: string;
  confirmacion?: string;
  mostrarCoincidencia?: boolean;
}

export const RequisitosContrasena: React.FC<PropiedadesRequisitosContrasena> = ({
  password,
  confirmacion,
  mostrarCoincidencia = false,
}) => {
  const estado = evaluarRequisitosContrasena(password);
  const haEscrito = password.length > 0;
  const items = [
    { clave: "longitud", texto: "Mínimo 8 caracteres", cumple: estado.longitud },
    { clave: "mayuscula", texto: "Una mayúscula (A–Z)", cumple: estado.mayuscula },
    { clave: "minuscula", texto: "Una minúscula (a–z)", cumple: estado.minuscula },
    { clave: "numero", texto: "Un número (0–9)", cumple: estado.numero },
  ];
  const haEscritoConfirmacion =
    mostrarCoincidencia && typeof confirmacion === "string" && confirmacion.length > 0;
  const coinciden = haEscritoConfirmacion && password === confirmacion;

  return (
    <div className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50/80 p-3">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
        Requisitos de contraseña
      </p>
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Requisitos de contraseña">
        {items.map((item) => {
          const claseTexto = item.cumple
            ? "text-emerald-800 font-medium"
            : haEscrito
              ? "text-rose-700"
              : "text-neutral-500";
          return (
            <li key={item.clave} className={`flex items-center gap-1.5 text-xs ${claseTexto}`}>
              {item.cumple ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : haEscrito ? (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
              ) : (
                <Circle className="h-3.5 w-3.5 shrink-0 text-neutral-400" aria-hidden="true" />
              )}
              <span>{item.texto}</span>
            </li>
          );
        })}
      </ul>
      {haEscritoConfirmacion && (
        <p
          role="status"
          className={`mt-2 flex items-center gap-1.5 border-t border-neutral-200 pt-2 text-xs font-medium ${
            coinciden ? "text-emerald-800" : "text-rose-700"
          }`}
        >
          {coinciden ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
          )}
          <span>{coinciden ? "Las contraseñas coinciden" : "Las contraseñas no coinciden"}</span>
        </p>
      )}
    </div>
  );
};
