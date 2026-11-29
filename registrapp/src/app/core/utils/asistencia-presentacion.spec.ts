import type { BloqueHorario } from '../models/models';
import { resumirUnidad, type ContextoAsistencia } from './asistencia-asignatura';
import {
  contarEstados,
  formatoPorcentaje,
  fraseConteo,
  mensajeParaPersona,
  ordenarPorGravedad,
  requierenAtencion,
  resumirAlumnos,
  textoFaltasDisponibles,
  traerTodo
} from './asistencia-presentacion';

function bloque(dia: number): BloqueHorario {
  return { id: `b${dia}`, institucion_id: 'i', grupo_id: 'g', asignatura_id: 'mat', dia_semana: dia, hora_inicio: '08:00:00', hora_fin: '09:30:00', sala: null, fecha: null, created_at: '' };
}

// 2 clases por semana x 18 semanas = 36; con 70 % se pueden faltar 10.
const ctx: ContextoAsistencia = {
  bloques: [bloque(1), bloque(3)],
  periodo: { fecha_inicio: '2026-08-10', semanas: 18 },
  diasNoLectivos: [],
  minimoInstitucion: 70
};
const unidad = { grupoId: 'g', asignaturaId: 'mat', nombre: 'Matemática' };

function filas(usuario: string, nombre: string, presentes: number, faltas: number) {
  return [...Array(presentes).fill('puntual'), ...Array(faltas).fill('ausente')].map((estado, i) => ({
    usuario_id: usuario,
    nombre_completo: nombre,
    estado: estado as 'puntual' | 'ausente',
    fecha: '2026-09-10',
    sesion_id: `s${i}`
  }));
}

const resumen = (presentes: number, faltas: number, c: ContextoAsistencia = ctx) => resumirUnidad(unidad, filas('u', 'U', presentes, faltas), c);
const persona = { esEducativa: true };

describe('asistencia-presentacion', () => {
  it('formatea el porcentaje con coma', () => {
    expect(formatoPorcentaje(87.5)).toBe('87,5');
    expect(formatoPorcentaje(100)).toBe('100');
  });

  describe('mensajeParaPersona', () => {
    it('al día: cuántas veces puede faltar', () => {
      expect(mensajeParaPersona(resumen(14, 2), persona).detalle).toBe('Puedes faltar 8 veces más y seguir sobre el 70\u00a0%.');
    });

    it('en riesgo: singular, plural y sin margen', () => {
      expect(mensajeParaPersona(resumen(10, 9), persona).detalle).toBe('Cuidado: solo puedes faltar 1 vez más para no bajar del 70\u00a0%.');
      expect(mensajeParaPersona(resumen(10, 8), persona).detalle).toBe('Cuidado: solo puedes faltar 2 veces más para no bajar del 70\u00a0%.');
      expect(mensajeParaPersona(resumen(10, 10), persona).detalle).toContain('no puedes faltar más');
    });

    it('bajo el mínimo: explica que ya no se alcanza y el máximo posible', () => {
      const m = mensajeParaPersona(resumen(10, 11), persona);
      expect(m.etiqueta).toBe('Bajo el mínimo');
      expect(m.detalle).toBe('Ya no alcanzas el 70\u00a0% aunque asistas a todas las clases que quedan (máximo posible: 69,4\u00a0%).');
    });

    it('sin clases aún: dice cuántas faltas caben en el semestre', () => {
      expect(mensajeParaPersona(resumirUnidad(unidad, [], ctx), persona).detalle).toBe('Todavía no hay clases realizadas. En el semestre puedes faltar hasta 10 veces.');
    });

    it('sin mínimo: solo el porcentaje, sin mensaje', () => {
      const m = mensajeParaPersona(resumen(5, 5, { ...ctx, minimoInstitucion: null }), persona);
      expect(m.detalle).toBe('');
      expect(m.nota).toBeNull();
    });

    it('sin semestre configurado: nota tranquila según el tipo de institución', () => {
      const sinSemestre = resumen(9, 1, { ...ctx, periodo: null });
      expect(mensajeParaPersona(sinSemestre, persona).nota).toBe('El colegio aún no configura el semestre, por eso no se puede calcular cuántas faltas te quedan.');
      expect(mensajeParaPersona(sinSemestre, { esEducativa: false }).nota).toContain('La empresa');
    });
  });

  it('textoFaltasDisponibles resume en tercera persona', () => {
    expect(textoFaltasDisponibles(resumen(14, 2))).toBe('Puede faltar 8 más');
    expect(textoFaltasDisponibles(resumen(10, 10))).toBe('No puede faltar más');
    expect(textoFaltasDisponibles(resumen(10, 11))).toBe('Ya no alcanza el 70\u00a0%');
  });

  it('ordena lo más grave primero y señala lo que requiere atención', () => {
    const bien = { ...resumen(14, 2), nombre: 'Arte' };
    const riesgo = { ...resumen(10, 9), nombre: 'Biología' };
    const bajo = { ...resumen(10, 11), nombre: 'Zoología' };
    expect(ordenarPorGravedad([bien, riesgo, bajo]).map((r) => r.nombre)).toEqual(['Zoología', 'Biología', 'Arte']);
    expect(requierenAtencion([bien, riesgo, bajo]).map((r) => r.nombre)).toEqual(['Zoología', 'Biología']);
  });

  describe('resumirAlumnos', () => {
    const todas = [...filas('a', 'Ana', 14, 2), ...filas('b', 'Beto', 10, 11), ...filas('c', 'Caro', 10, 9), ...filas('d', 'Dani', 9, 1)];
    const alumnos = resumirAlumnos(todas, unidad, ctx);

    it('un resumen por alumno: por gravedad y, a igual gravedad, menor porcentaje primero', () => {
      expect(alumnos.map((a) => a.nombreCompleto)).toEqual(['Beto', 'Caro', 'Ana', 'Dani']);
      expect(alumnos[0].resumen.estado).toBe('bajo_minimo');
      expect(alumnos[1].resumen.estado).toBe('riesgo');
    });

    it('cuenta los estados y arma la frase', () => {
      const conteo = contarEstados(alumnos);
      expect(conteo).toEqual({ total: 4, bajoMinimo: 1, riesgo: 1 });
      expect(fraseConteo(conteo, 'alumnos')).toBe('1 de 4 alumnos bajo el mínimo · 1 en riesgo');
      expect(fraseConteo({ total: 4, bajoMinimo: 0, riesgo: 0 }, 'alumnos')).toBe('Nadie bajo el mínimo');
      expect(fraseConteo({ total: 0, bajoMinimo: 0, riesgo: 0 }, 'empleados')).toBe('Todavía no hay empleados con clases registradas.');
    });
  });

  it('traerTodo sigue pidiendo páginas hasta que llega una incompleta', async () => {
    const pedidos: number[] = [];
    const datos = Array.from({ length: 25 }, (_, i) => i);
    const todo = await traerTodo((desde, hasta) => {
      pedidos.push(desde);
      return Promise.resolve({ data: datos.slice(desde, hasta + 1), error: null });
    }, 10);
    expect(todo.length).toBe(25);
    expect(pedidos).toEqual([0, 10, 20]);
  });

  it('traerTodo propaga el error', async () => {
    await expectAsync(traerTodo(() => Promise.resolve({ data: null, error: new Error('falló') }))).toBeRejected();
  });
});
