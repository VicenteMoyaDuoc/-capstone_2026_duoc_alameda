import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { SelectorClaseComponent, type OpcionSelectorClase } from './selector-clase.component';

const op = (grupoId: string, grupo: string, asignaturaId: string | null, nombre: string): OpcionSelectorClase => ({
  clave: `${grupoId}:${asignaturaId ?? ''}`,
  grupoId,
  grupo,
  asignaturaId,
  nombre
});

function crear(opciones: OpcionSelectorClase[], seleccion: string | null) {
  TestBed.configureTestingModule({ imports: [SelectorClaseComponent], providers: [provideNoopAnimations()] });
  const fixture = TestBed.createComponent(SelectorClaseComponent);
  fixture.componentRef.setInput('opciones', opciones);
  fixture.componentRef.setInput('seleccion', seleccion);
  fixture.detectChanges();
  return fixture.componentInstance;
}

describe('SelectorClaseComponent', () => {
  const opciones = [
    op('a', '4to A', 'mat', 'Matemática'),
    op('a', '4to A', 'len', 'Lenguaje'),
    op('a', '4to A', null, '4to A'),
    op('b', '4to B', 'mat', 'Matemática'),
    op('b', '4to B', 'his', 'Historia')
  ];

  it('el combo trae solo los cursos, sin repetirlos por asignatura', () => {
    const c = crear(opciones, 'a:mat');
    expect(c.grupos().map((g) => g.nombre)).toEqual(['4to A', '4to B']);
  });

  it('las asignaturas son las del curso elegido, y "todo el curso" va al final', () => {
    const c = crear(opciones, 'a:mat');
    expect(c.delGrupo().map((o) => c.etiquetaDe(o))).toEqual(['Lenguaje', 'Matemática', 'Todo el curso']);
    expect(c.mostrarAsignaturas()).toBe(true);
  });

  it('al cambiar de curso se queda con la misma asignatura si el otro curso la tiene', () => {
    const c = crear(opciones, 'a:mat');
    c.elegirGrupo('b');
    expect(c.seleccion()).toBe('b:mat');
  });

  it('si el otro curso no la tiene, elige la primera asignatura', () => {
    const c = crear(opciones, 'a:len');
    c.elegirGrupo('b');
    expect(c.seleccion()).toBe('b:his');
  });

  it('con un solo curso y una sola asignatura no hay nada que elegir', () => {
    const c = crear([op('a', '4to A', 'mat', 'Matemática')], 'a:mat');
    expect(c.resumenUnico()).toBe('4to A — Matemática');
  });

  it('un departamento (sin asignatura) se elige solo con el combo', () => {
    const c = crear([op('x', 'Ventas', null, 'Ventas'), op('y', 'Soporte', null, 'Soporte')], 'x:');
    expect(c.grupos().length).toBe(2);
    expect(c.mostrarAsignaturas()).toBe(false);
  });
});
