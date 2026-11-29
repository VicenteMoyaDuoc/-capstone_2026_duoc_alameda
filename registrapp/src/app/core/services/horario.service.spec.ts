import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';
import { HorarioService } from './horario.service';

type Fila = Record<string, unknown>;

/** Cliente falso: cada tabla es un arreglo; soporta select, in, eq, order y limit. */
function crearSupabaseFake(tablas: Record<string, Fila[]>, errorEn?: string) {
  const consulta = (tabla: string) => {
    let filas = [...(tablas[tabla] ?? [])];
    const q: Record<string, unknown> = {
      select: () => q,
      in: (col: string, valores: unknown[]) => {
        filas = filas.filter((f) => valores.includes(f[col]));
        return q;
      },
      eq: (col: string, valor: unknown) => {
        filas = filas.filter((f) => f[col] === valor);
        return q;
      },
      order: () => q,
      then: (alExito: (r: unknown) => unknown) =>
        Promise.resolve(errorEn === tabla ? { data: null, error: { message: 'boom', code: '42P01' } } : { data: filas, error: null }).then(alExito)
    };
    return q;
  };
  return { client: { from: consulta } };
}

function bloque(id: string, extra: Fila): Fila {
  return {
    id,
    institucion_id: 'i',
    grupo_id: 'g1',
    asignatura_id: 'a1',
    dia_semana: 1,
    hora_inicio: '08:00:00',
    hora_fin: '09:30:00',
    sala: null,
    fecha: null,
    created_at: '',
    ...extra
  };
}

function servicio(tablas: Record<string, Fila[]>, errorEn?: string): HorarioService {
  TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: crearSupabaseFake(tablas, errorEn) }] });
  return TestBed.inject(HorarioService);
}

describe('HorarioService', () => {
  const grupos = [
    { id: 'g1', nombre: '4to Medio A', responsable_id: null, activo: true },
    { id: 'g2', nombre: '4to Medio B', responsable_id: null, activo: true },
    { id: 'g3', nombre: 'Curso archivado', responsable_id: null, activo: false }
  ];
  const asignaturas = [
    { id: 'a1', nombre: 'Matemática', responsable_id: 'u1', activo: true, grupo_id: 'g1' },
    { id: 'a2', nombre: 'Matemática', responsable_id: 'u1', activo: true, grupo_id: 'g2' },
    { id: 'a3', nombre: 'Física', responsable_id: 'u1', activo: false, grupo_id: 'g1' },
    { id: 'a4', nombre: 'Lenguaje', responsable_id: null, activo: true, grupo_id: 'g3' }
  ];
  const usuarios = [{ id: 'u1', nombre_completo: 'Marta Soto' }];

  it('resuelve nombres de curso, asignatura y profesor, y ordena por día y hora', async () => {
    const s = servicio({
      bloques_horario: [
        bloque('b2', { grupo_id: 'g2', asignatura_id: 'a2', dia_semana: 3, hora_inicio: '10:00:00' }),
        bloque('b1', { dia_semana: 1, sala: '102' })
      ],
      grupos,
      asignaturas,
      usuarios
    });

    const resultado = await s.cargar();

    expect(resultado.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(resultado[0]).toEqual(jasmine.objectContaining({ grupo: '4to Medio A', asignatura: 'Matemática', responsable: 'Marta Soto', responsable_id: 'u1', sala: '102' }));
    expect(resultado[1].grupo).toBe('4to Medio B');
  });

  it('la misma asignatura en varios cursos queda como bloques distintos de la misma persona', async () => {
    const s = servicio({
      bloques_horario: [bloque('b1', {}), bloque('b2', { grupo_id: 'g2', asignatura_id: 'a2', dia_semana: 2 })],
      grupos,
      asignaturas,
      usuarios
    });

    const resultado = await s.cargar();

    expect(resultado.every((b) => b.asignatura === 'Matemática' && b.responsable_id === 'u1')).toBeTrue();
    expect(new Set(resultado.map((b) => b.grupo)).size).toBe(2);
  });

  it('no muestra bloques de cursos ni asignaturas archivados', async () => {
    const s = servicio({
      bloques_horario: [bloque('ok', {}), bloque('fisica-archivada', { asignatura_id: 'a3' }), bloque('curso-archivado', { grupo_id: 'g3', asignatura_id: 'a4' })],
      grupos,
      asignaturas,
      usuarios
    });

    expect((await s.cargar()).map((b) => b.id)).toEqual(['ok']);
  });

  it('en una empresa el responsable sale del departamento', async () => {
    const s = servicio({
      bloques_horario: [bloque('j1', { asignatura_id: null })],
      grupos: [{ id: 'g1', nombre: 'Ventas', responsable_id: 'u1', activo: true }],
      asignaturas: [],
      usuarios
    });

    const [jornada] = await s.cargar();

    expect(jornada.asignatura).toBeNull();
    expect(jornada.responsable).toBe('Marta Soto');
  });

  it('sin bloques devuelve una lista vacía', async () => {
    expect(await servicio({ bloques_horario: [], grupos, asignaturas, usuarios }).cargar()).toEqual([]);
  });

  it('un error de la base de datos llega como un error con mensaje para el usuario', async () => {
    const s = servicio({ bloques_horario: [] }, 'bloques_horario');
    await expectAsync(s.cargar()).toBeRejected();
  });
});
