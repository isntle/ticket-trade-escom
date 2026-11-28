import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import type { BoletoDigital } from "../src/tipos";
import {
  accesoDelPase,
  agruparPasesEvento,
  normalizarCodigoBoleto,
} from "../src/dominio/pasesEvento";
import { ModalBoletoQR } from "../src/componentes/taquilla/ModalBoletoQR";
import { ContextoAutenticacion } from "../src/contextos/almacenes";

const QR_ORDINARIO = "a1b2c3d4".repeat(8);
const MANUAL_ORDINARIO = "F0E1D2C3B4A59687";

const boletoBase: BoletoDigital = {
  id: "boleto-101",
  idReservacion: "101",
  idEvento: "evt-188",
  idFechaEvento: "act-1",
  idUsuario: "usr-asistente",
  nombreUsuario: "Diego Castillo Rivera",
  correoUsuario: "diego@alumno.ipn.mx",
  tituloEvento: "Jornada de Sistemas ESCOM",
  fechaEvento: "2030-05-10",
  horaEvento: "10:00 - 12:00",
  nombreRecinto: "Auditorio ESCOM",
  etiquetaAsiento: "A-1",
  codigoQr: QR_ORDINARIO,
  codigoManual: MANUAL_ORDINARIO,
  estado: "valido",
  fechaEmision: "2030-05-01T12:00:00Z",
};

test("normalizarCodigoBoleto limpia espacios y guiones de códigos manuales 4x4 sin alterar códigos QR", () => {
  assert.equal(normalizarCodigoBoleto("  f0e1-d2c3-b4a5-9687  "), MANUAL_ORDINARIO);
  assert.equal(normalizarCodigoBoleto("F0E1 D2C3 B4A5 9687"), MANUAL_ORDINARIO);
  assert.equal(normalizarCodigoBoleto("  " + QR_ORDINARIO + " "), QR_ORDINARIO);
  const qrEspecial = "TT-" + "A1B2C3D4".repeat(4);
  assert.equal(normalizarCodigoBoleto(" " + qrEspecial + " "), qrEspecial);
});

test("agruparPasesEvento conserva codigoManual y accesoDelPase resuelve tanto QR como código manual", () => {
  const actividad2: BoletoDigital = {
    ...boletoBase,
    id: "boleto-102",
    idReservacion: "102",
    idFechaEvento: "act-2",
    etiquetaAsiento: undefined,
  };
  const pases = agruparPasesEvento([boletoBase, actividad2]);
  assert.equal(pases.length, 1);
  assert.equal(pases[0].codigoQr, QR_ORDINARIO);
  assert.equal(pases[0].codigoManual, MANUAL_ORDINARIO);

  assert.equal(
    accesoDelPase([boletoBase, actividad2], MANUAL_ORDINARIO, "evt-188", "act-1")?.id,
    "boleto-101",
  );
  assert.equal(
    accesoDelPase([boletoBase, actividad2], "f0e1-d2c3-b4a5-9687", "evt-188", "act-2")?.id,
    "boleto-102",
  );
  assert.equal(
    accesoDelPase([boletoBase, actividad2], MANUAL_ORDINARIO, "evt-188", "act-otra"),
    undefined,
  );
});

test("ModalBoletoQR muestra explícitamente el código manual de 16 caracteres junto al QR cuando existe", () => {
  const authMock = { usuarioActual: { id: "usr-asistente" } } as any;
  const htmlConManual = renderToString(
    React.createElement(
      ContextoAutenticacion.Provider,
      { value: authMock },
      React.createElement(ModalBoletoQR, {
        boleto: { ...boletoBase, nombreDia: "Conferencia de apertura" },
        accesos: [{ ...boletoBase, nombreDia: "Conferencia de apertura", entradaPendiente: true }],
        alCerrar: () => {},
      }),
    ),
  );
  assert.match(htmlConManual, /Código para captura manual \(16 caracteres\)/);
  assert.ok(htmlConManual.includes(MANUAL_ORDINARIO));
  assert.ok(htmlConManual.includes(QR_ORDINARIO));

  const sinManual = { ...boletoBase, codigoManual: undefined };
  const htmlSinManual = renderToString(
    React.createElement(
      ContextoAutenticacion.Provider,
      { value: authMock },
      React.createElement(ModalBoletoQR, {
        boleto: { ...sinManual, nombreDia: "Conferencia de apertura" },
        accesos: [{ ...sinManual, nombreDia: "Conferencia de apertura", entradaPendiente: true }],
        alCerrar: () => {},
      }),
    ),
  );
  assert.match(htmlSinManual, /Identificador para captura manual/);
  assert.ok(htmlSinManual.includes(QR_ORDINARIO));
});
