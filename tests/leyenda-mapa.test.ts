import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { ESTADOS_LUGAR, estadosLeyenda, nombreEstado } from "../src/componentes/asientos/leyendaMapa";
import { MapaAsientos } from "../src/componentes/asientos/MapaAsientos";
import type { ConfiguracionAsiento } from "../src/tipos";

const lugar = (id: string, numero: number, extra: Partial<ConfiguracionAsiento> = {}) =>
  ({ id, fila: "B", numero, etiqueta: id, categoria: "asistente", estaBloqueado: false, ...extra }) as ConfiguracionAsiento;

const lugares: ConfiguracionAsiento[] = [
  lugar("B1", 1),
  lugar("B2", 2, { categoria: "vip" }),
  lugar("B3", 3, { categoria: "staff" }),
  lugar("B4", 4, { estaBloqueado: true }),
  lugar("B5", 5),
  lugar("B6", 6),
];

/** Nombres de la leyenda, en orden, tal como se ven. */
const leyenda = (html: string) =>
  [...(html.match(/aria-label="Simbología del mapa"[\s\S]*?<\/ul>/)?.[0] ?? "").matchAll(/<\/span><span[^>]*>([^<]+)<\/span><\/li>/g)].map((m) => m[1]);

/** Clases del botón del lugar con ese texto de ayuda. */
const clasesLugar = (html: string, titulo: string) =>
  html.match(new RegExp(`<button[^>]*title="${titulo}"[^>]*class="([^"]+)"`))?.[1]
  ?? html.match(new RegExp(`<button[^>]*class="([^"]+)"[^>]*title="${titulo}"`))?.[1]
  ?? html.match(new RegExp(`<div[^>]*title="${titulo}"[^>]*class="([^"]+)"`))?.[1] ?? "";

test("cada estado tiene un solo nombre y un solo color en todas las vistas", () => {
  const nombres = Object.values(ESTADOS_LUGAR).map((e) => e.nombre);
  assert.equal(new Set(nombres).size, nombres.length);
  const fondos = Object.values(ESTADOS_LUGAR).map((e) => e.colores.split(" ").find((c) => c.startsWith("bg-")));
  assert.equal(new Set(fondos).size, fondos.length, "dos estados comparten color de fondo");
  // «Ocupado» ya no comparte el gris de «Bloqueado» y «Apartado» ya no comparte el ámbar de VIP.
  assert.notEqual(ESTADOS_LUGAR.ocupado.colores, ESTADOS_LUGAR.bloqueado.colores);
  assert.notEqual(ESTADOS_LUGAR.apartado.colores, ESTADOS_LUGAR.vip.colores);
});

test("las tres vistas usan los mismos nombres en la leyenda", () => {
  const reserva = renderToString(React.createElement(MapaAsientos, {
    asientos: lugares, tipoRecinto: "auditorio", modo: "asistente", idsAsientosReservados: ["B5"], idsAsientosApartados: ["B6"],
  }));
  const edicion = renderToString(React.createElement(MapaAsientos, { asientos: lugares, tipoRecinto: "laboratorio", modo: "editor" }));
  const ocupacion = renderToString(React.createElement(MapaAsientos, {
    asientos: lugares, tipoRecinto: "auditorio", modo: "ocupacion", idsAsientosReservados: ["B5"], idsAsientosCheckIn: ["B6"],
  }));
  assert.deepEqual(leyenda(reserva), ["Disponible", "Tu selección", "Apartado (2 min)", "★ VIP", "Uso interno", "Ocupado", "Bloqueado"]);
  assert.deepEqual(leyenda(edicion), ["Disponible", "★ VIP", "Comité / Docente", "Staff técnico", "Bloqueado"]);
  assert.deepEqual(leyenda(ocupacion), ["Disponible", "Ocupado", "Presente en sala", "Bloqueado"]);
});

test("el color de cada lugar coincide con su muestra en la leyenda", () => {
  const reserva = renderToString(React.createElement(MapaAsientos, {
    asientos: lugares, tipoRecinto: "auditorio", modo: "asistente", idsAsientosReservados: ["B5"], idsAsientosApartados: ["B6"],
  }));
  const tiene = (clases: string, estado: keyof typeof ESTADOS_LUGAR) =>
    ESTADOS_LUGAR[estado].colores.split(" ").every((c) => clases.split(" ").includes(c));
  assert.ok(tiene(clasesLugar(reserva, "B1 — Disponible"), "disponible"));
  assert.ok(tiene(clasesLugar(reserva, "B2 — ★ VIP"), "vip"));
  assert.ok(tiene(clasesLugar(reserva, "B3 — Uso interno \\(no disponible para reserva\\)"), "interno"));
  assert.ok(tiene(clasesLugar(reserva, "B4 — Bloqueado \\(mantenimiento o logística\\)"), "bloqueado"));
  assert.ok(tiene(clasesLugar(reserva, "B5 — Ocupado por otra persona"), "ocupado"));
  assert.ok(tiene(clasesLugar(reserva, "B6 — Apartado \\(2 min\\)"), "apartado"));

  const edicion = renderToString(React.createElement(MapaAsientos, { asientos: lugares, tipoRecinto: "laboratorio", modo: "editor" }));
  assert.ok(tiene(clasesLugar(edicion, "B2 — ★ VIP"), "vip"));
  assert.ok(tiene(clasesLugar(edicion, "B3 — Staff técnico"), "staff"));

  const ocupacion = renderToString(React.createElement(MapaAsientos, {
    asientos: lugares, tipoRecinto: "auditorio", modo: "ocupacion", idsAsientosReservados: ["B5"], idsAsientosCheckIn: ["B6"],
  }));
  assert.ok(tiene(clasesLugar(ocupacion, "B5 — Ocupado \\(boleto emitido, aún sin ingreso\\)"), "ocupado"));
  assert.ok(tiene(clasesLugar(ocupacion, "B6 — Presente en sala"), "presente"));
});

test("opciones para el editor remoto: sin Comité / Docente y con Ocupado", () => {
  assert.deepEqual(
    estadosLeyenda("editor", { ocultarOrganizador: true, mostrarOcupado: true }).map(nombreEstado),
    ["Disponible", "★ VIP", "Staff técnico", "Ocupado", "Bloqueado"],
  );
  assert.ok(estadosLeyenda("editor", { esSalaModular: true }).includes("suprimido"));
  assert.ok(!estadosLeyenda("editor", { esAuditorio: true }).includes("organizador"));
});

test("en el editor, los lugares con reserva se ven como «Ocupado» y no como «Bloqueado»", () => {
  const html = renderToString(React.createElement(MapaAsientos, {
    asientos: lugares.map((l) => (l.id === "B5" ? { ...l, estaBloqueado: true } : l)),
    tipoRecinto: "laboratorio", modo: "editor", idsAsientosReservados: ["B5"],
    motivosNoEditables: new Map([["B5", "Tiene un apartado o una reserva"]]),
  }));
  assert.deepEqual(leyenda(html), ["Disponible", "★ VIP", "Comité / Docente", "Staff técnico", "Ocupado", "Bloqueado"]);
  const clases = clasesLugar(html, "B5 — Tiene un apartado o una reserva");
  assert.ok(ESTADOS_LUGAR.ocupado.colores.split(" ").every((c) => clases.split(" ").includes(c)));
  assert.ok(!clases.includes("line-through"));
});
