import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';

/** Una clase elegible: un curso con una de sus asignaturas, o un departamento (sin asignatura). */
export interface OpcionSelectorClase {
  clave: string;
  grupoId: string;
  grupo: string;
  asignaturaId: string | null;
  /** Nombre de la asignatura; en un departamento, el nombre del departamento. */
  nombre: string;
}

/**
 * Elegir una clase en dos pasos: primero el curso y, dentro de él, la asignatura. Así la lista nunca mezcla
 * "todos los cursos x todas las asignaturas": el combo solo trae cursos y las asignaturas del curso van como
 * botones. Si hay un solo curso, o el curso tiene una sola asignatura, ese paso no se muestra.
 */
@Component({
  selector: 'app-selector-clase',
  standalone: true,
  imports: [FormsModule, SelectModule],
  templateUrl: './selector-clase.component.html',
  styleUrl: './selector-clase.component.scss'
})
export class SelectorClaseComponent {
  readonly opciones = input.required<OpcionSelectorClase[]>();
  /** Clave de la opción elegida. */
  readonly seleccion = model<string | null>(null);

  readonly etiquetaGrupo = input('Curso');
  readonly etiquetaAsignatura = input('Asignatura');
  readonly placeholderGrupo = input('Elige el curso');
  /** Prefijo de los id de los controles (debe ser distinto si hay dos selectores en la misma pantalla). */
  readonly idBase = input('selector-clase');

  readonly elegida = computed(() => this.opciones().find((o) => o.clave === this.seleccion()) ?? null);

  readonly grupos = computed(() => {
    const mapa = new Map<string, { id: string; nombre: string }>();
    for (const o of this.opciones()) if (!mapa.has(o.grupoId)) mapa.set(o.grupoId, { id: o.grupoId, nombre: o.grupo });
    return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  });

  readonly grupoElegido = computed(() => this.elegida()?.grupoId ?? (this.grupos().length === 1 ? this.grupos()[0].id : null));

  /** Las opciones del curso elegido, con "el curso completo" (sin asignatura) al final. */
  readonly delGrupo = computed(() =>
    this.opciones()
      .filter((o) => o.grupoId === this.grupoElegido())
      .sort((a, b) => Number(a.asignaturaId === null) - Number(b.asignaturaId === null) || a.nombre.localeCompare(b.nombre, 'es'))
  );

  /** Solo hay algo que elegir entre asignaturas si el curso tiene más de una. */
  readonly mostrarAsignaturas = computed(() => this.delGrupo().length > 1);

  /** Cuando no hay nada que elegir se muestra lo elegido como texto, para que se sepa de qué es la pantalla. */
  readonly resumenUnico = computed(() => {
    const unica = this.delGrupo().length === 1 ? this.delGrupo()[0] : null;
    if (!unica || this.grupos().length > 1) return null;
    return unica.asignaturaId ? `${unica.grupo} — ${unica.nombre}` : unica.grupo;
  });

  etiquetaDe(opcion: OpcionSelectorClase): string {
    return opcion.asignaturaId ? opcion.nombre : 'Todo el curso';
  }

  elegirGrupo(grupoId: string | null): void {
    if (!grupoId) return;
    const delNuevo = this.opciones().filter((o) => o.grupoId === grupoId);
    // se conserva la misma asignatura si el otro curso también la tiene (lo habitual al pasar de 4to A a 4to B)
    const actual = this.elegida();
    const igual = actual?.asignaturaId ? delNuevo.find((o) => o.nombre.trim().toLowerCase() === actual.nombre.trim().toLowerCase() && o.asignaturaId) : null;
    const primera = [...delNuevo].sort((a, b) => Number(a.asignaturaId === null) - Number(b.asignaturaId === null) || a.nombre.localeCompare(b.nombre, 'es'))[0];
    this.seleccion.set((igual ?? primera)?.clave ?? null);
  }

  elegirAsignatura(clave: string): void {
    this.seleccion.set(clave);
  }
}
