import test from "node:test";
import assert from "node:assert/strict";
import writeXlsxFile from "write-excel-file/node";
import {
  extraerHorarioRango,
  generarCalendarioIcs,
} from "../src/utilidades/calendarioIcs.ts";
import {
  filasResumenTaquillaExcel,
  protegerValorFormulaCsv,
} from "../src/utilidades/exportarParticipantesCsv.ts";
import { plantillaBoletoEspecial } from "../backend/modulos/correos/plantillas.ts";
import { esClavePrioritaria } from "../backend/modulos/correos/servicio.ts";
import { boletaIdentidadValida } from "../src/dominio/identidad.ts";
import { evaluarRequisitosContrasena } from "../src/utilidades/validaciones.ts";
import { usuarioCumplePublicoPermitido } from "../backend/modulos/taquilla/publico.ts";

test("generarCalendarioIcs produce un archivo RFC 5545 válido con zona de México y alarma", () => {
  const ics = generarCalendarioIcs(
    [
      {
        uid: "pase-101-0",
        titulo: "Congreso IA, ESCOM; 2026",
        actividad: "Conferencia inaugural",
        fecha: "2026-11-20",
        horaInicio: "10:00",
        horaFin: "12:00",
        ubicacion: "Auditorio ESCOM · A-12",
        descripcion: "Titular: Ana López\nPresenta tu QR.",
        url: "https://tickettradescom.vercel.app/mis-reservaciones",
      },
    ],
    new Date("2026-11-01T15:00:00Z"),
  );

  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /TZID:America\/Mexico_City/);
  assert.match(ics, /DTSTART;TZID=America\/Mexico_City:20261120T100000/);
  assert.match(ics, /DTEND;TZID=America\/Mexico_City:20261120T120000/);
  assert.match(ics, /SUMMARY:Congreso IA\\, ESCOM\\; 2026 · Conferencia inaugural/);
  assert.match(ics, /TRIGGER:-PT30M/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});

test("extraerHorarioRango interpreta formatos usados en taquilla", () => {
  assert.deepEqual(extraerHorarioRango("09:00 - 11:30"), { inicio: "09:00", fin: "11:30" });
  assert.deepEqual(extraerHorarioRango("14:00–16:00 h"), { inicio: "14:00", fin: "16:00" });
  assert.deepEqual(extraerHorarioRango("10:00 a 12:00"), { inicio: "10:00", fin: "12:00" });
  assert.equal(extraerHorarioRango("Sin horario"), null);
});

test("filasResumenTaquillaExcel calcula porcentajes, totales y protege fórmulas en Excel de 2 hojas", async () => {
  const filas = filasResumenTaquillaExcel("=Simposio ESCOM", [
    {
      actividad: "=Apertura",
      fechaHorario: "2026-11-20 09:00–11:00",
      recinto: "Auditorio",
      aforo: 100,
      reservaciones: 60,
      especiales: 10,
      disponibles: 30,
      asistencias: 56,
    },
    {
      actividad: "Taller práctico",
      fechaHorario: "2026-11-20 12:00–14:00",
      recinto: "Laboratorio 1",
      aforo: 50,
      reservaciones: 20,
      especiales: 10,
      disponibles: 20,
      asistencias: 24,
    },
  ]);

  assert.equal(filas[0][1], "'=Simposio ESCOM");
  assert.equal(filas[4][0], "'=Apertura");
  assert.equal(filas[4][8], "70%");
  assert.equal(filas[4][9], "80%");
  const totales = filas[filas.length - 1];
  assert.equal(totales[0], "Totales");
  assert.equal(totales[3], 150);
  assert.equal(totales[4], 80);
  assert.equal(totales[5], 20);
  assert.equal(totales[6], 50);
  assert.equal(totales[7], 80);
  assert.equal(totales[8], "67%");
  assert.equal(totales[9], "80%");

  const hojaResumen = filas.map((fila) =>
    fila.map((celda) =>
      typeof celda === "number"
        ? { value: celda, type: Number }
        : { value: String(celda) },
    ),
  );
  const hojaParticipantes = [
    [{ value: "Participante", fontWeight: "bold" as const }],
    [{ value: protegerValorFormulaCsv("+Juan Pérez") }],
  ];
  const buffer = await writeXlsxFile([
    { sheet: "Resumen", data: hojaResumen },
    { sheet: "Participantes", data: hojaParticipantes },
  ]).toBuffer();
  assert.equal(buffer.slice(0, 2).toString(), "PK");
  assert.ok(buffer.length > 1500);
});

test("plantillaBoletoEspecial genera correo con QR inline, código manual y escape HTML", () => {
  const m = plantillaBoletoEspecial(
    {
      titular: "Dra. <Elena> Ruiz",
      tipoEtiqueta: "VIP / Invitado",
      tituloEvento: "Foro ESCOM",
      actividad: "Ponencia magistral",
      fecha: "2026-11-20",
      inicio: "10:00",
      fin: "11:30",
      recinto: "Auditorio",
      lugar: "V-01",
      codigoManual: "ABCD1234EFGH5678",
    },
    "https://tickettradescom.vercel.app/eventos",
  );
  assert.match(m.subject, /VIP \/ Invitado/);
  assert.match(m.html, /cid:qr-tickettrade/);
  assert.match(m.html, /ABCD1234EFGH5678/);
  assert.match(m.html, /&lt;Elena&gt;/);
  assert.match(m.text, /\.ics/);
  assert.equal(esClavePrioritaria("especial:42"), true);
});

test("boletaIdentidadValida rechaza secuencias inválidas como 5555555555 y acepta boletas IPN reales", () => {
  assert.equal(boletaIdentidadValida("5555555555"), false);
  assert.equal(boletaIdentidadValida("0000000000"), false);
  assert.equal(boletaIdentidadValida("1234567890"), false);
  assert.equal(boletaIdentidadValida("PE00000000"), false);
  assert.equal(boletaIdentidadValida("2024630123"), true);
  assert.equal(boletaIdentidadValida("1999630001"), true);
  assert.equal(boletaIdentidadValida("PE12345678"), true);
  assert.equal(boletaIdentidadValida("PP87654321"), true);
});

test("evaluarRequisitosContrasena detalla exactamente los requisitos faltantes", () => {
  const debil = evaluarRequisitosContrasena("abc");
  assert.equal(debil.valida, false);
  assert.equal(debil.longitud, false);
  assert.equal(debil.mayuscula, false);
  assert.equal(debil.minuscula, true);
  assert.equal(debil.numero, false);
  assert.match(debil.mensajeFaltantes, /al menos 8 caracteres/);
  assert.match(debil.mensajeFaltantes, /una letra mayúscula/);
  assert.match(debil.mensajeFaltantes, /un número/);
  assert.equal(evaluarRequisitosContrasena("Segura2026").valida, true);
});

test("usuarioCumplePublicoPermitido aplica elegibilidad RF-62 (todos, ipn, estudiantes_ipn)", () => {
  assert.equal(usuarioCumplePublicoPermitido("todos", { afiliacion: "externo" }), true);
  assert.equal(usuarioCumplePublicoPermitido("ipn", { afiliacion: "externo" }), false);
  assert.equal(usuarioCumplePublicoPermitido("ipn", { afiliacion: "alumno" }), true);
  assert.equal(usuarioCumplePublicoPermitido("ipn", { afiliacion: "profesor" }), true);
  assert.equal(usuarioCumplePublicoPermitido("estudiantes_ipn", { afiliacion: "alumno" }), true);
  assert.equal(usuarioCumplePublicoPermitido("estudiantes_ipn", { afiliacion: "profesor" }), false);
  assert.equal(usuarioCumplePublicoPermitido("estudiantes_ipn", { afiliacion: "externo" }), false);
});
