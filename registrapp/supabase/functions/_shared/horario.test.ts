// Pruebas del cálculo de horarios del QR automático.
// Ejecutar con: deno test supabase/functions/_shared/horario.test.ts

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { aInstante, diaSemanaIso, horarioActivo, proximoInicio, type HorarioQr } from './horario.ts';

const Z = 'America/Santiago';

function horario(cambios: Partial<HorarioQr> = {}): HorarioQr {
  return {
    id: 'h1',
    nombre: 'Entrada',
    dias: [1, 2, 3, 4, 5],
    hora_inicio: '08:30',
    duracion_min: 60,
    tolerancia_min: 10,
    sede_id: null,
    activo: true,
    ...cambios
  };
}

Deno.test('aInstante: 08:30 en Santiago en verano (UTC-3) son las 11:30 UTC', () => {
  assertEquals(aInstante('2026-11-30', '08:30', Z).toISOString(), '2026-11-30T11:30:00.000Z');
});

Deno.test('aInstante: 08:30 en Santiago en invierno (UTC-4) son las 12:30 UTC', () => {
  assertEquals(aInstante('2026-07-06', '08:30', Z).toISOString(), '2026-07-06T12:30:00.000Z');
});

Deno.test('diaSemanaIso: 30-11-2026 es lunes (1) y 6-12-2026 es domingo (7)', () => {
  assertEquals(diaSemanaIso('2026-11-30'), 1);
  assertEquals(diaSemanaIso('2026-12-06'), 7);
});

Deno.test('horarioActivo: dentro de la ventana devuelve la jornada de hoy', () => {
  const ahora = new Date('2026-11-30T11:45:00Z'); // lunes 08:45 en Santiago
  const v = horarioActivo([horario()], ahora, Z);
  assert(v);
  assertEquals(v.ocurrencia, '2026-11-30');
  assertEquals(v.inicio.toISOString(), '2026-11-30T11:30:00.000Z');
  assertEquals(v.fin.toISOString(), '2026-11-30T12:30:00.000Z');
});

Deno.test('horarioActivo: antes, después, en un día no programado o inactivo no hay jornada', () => {
  assertEquals(horarioActivo([horario()], new Date('2026-11-30T11:29:00Z'), Z), null); // 08:29
  assertEquals(horarioActivo([horario()], new Date('2026-11-30T12:30:00Z'), Z), null); // 09:30 (fin exacto)
  assertEquals(horarioActivo([horario()], new Date('2026-12-06T11:45:00Z'), Z), null); // domingo
  assertEquals(horarioActivo([horario({ activo: false })], new Date('2026-11-30T11:45:00Z'), Z), null);
});

Deno.test('horarioActivo: una jornada nocturna que cruza la medianoche sigue activa al día siguiente', () => {
  const nocturno = horario({ dias: [1], hora_inicio: '22:00', duracion_min: 240 });
  const v = horarioActivo([nocturno], new Date('2026-12-01T03:30:00Z'), Z); // martes 00:30 en Santiago
  assert(v);
  assertEquals(v.ocurrencia, '2026-11-30'); // pertenece al lunes
});

Deno.test('horarioActivo: con dos horarios a la vez elige el que empezó primero', () => {
  const a = horario({ id: 'a', hora_inicio: '08:00', duracion_min: 120 });
  const b = horario({ id: 'b', hora_inicio: '08:30', duracion_min: 60 });
  assertEquals(horarioActivo([b, a], new Date('2026-11-30T11:45:00Z'), Z)?.horario.id, 'a');
});

Deno.test('proximoInicio: el viernes en la tarde, el próximo es el lunes a las 08:30', () => {
  const v = proximoInicio([horario()], new Date('2026-12-04T20:00:00Z'), Z); // viernes 17:00
  assert(v);
  assertEquals(v.ocurrencia, '2026-12-07');
  assertEquals(v.inicio.toISOString(), '2026-12-07T11:30:00.000Z');
});
