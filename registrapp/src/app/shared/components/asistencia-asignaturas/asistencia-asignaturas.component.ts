import { Component, computed, inject, input } from '@angular/core';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import type { ResumenAsistenciaClase } from '../../../core/utils/asistencia-asignatura';
import { formatoPorcentaje, mensajeParaPersona, ordenarPorGravedad, type MensajeAsistencia } from '../../../core/utils/asistencia-presentacion';

interface TarjetaAsistencia {
  resumen: ResumenAsistenciaClase;
  mensaje: MensajeAsistencia;
  porcentajeTexto: string;
  /** Texto para lectores de pantalla de la barra de progreso. */
  descripcion: string;
}

/**
 * Una tarjeta por asignatura (o departamento) con el porcentaje de asistencia, el mínimo exigido y cuántas
 * faltas le quedan a la persona. Sirve para el alumno o empleado; las tarjetas van de lo más grave a lo más tranquilo.
 */
@Component({
  selector: 'app-asistencia-asignaturas',
  standalone: true,
  templateUrl: './asistencia-asignaturas.component.html',
  styleUrl: './asistencia-asignaturas.component.scss'
})
export class AsistenciaAsignaturasComponent {
  readonly terminologia = inject(TerminologiaService);

  readonly resumenes = input.required<ResumenAsistenciaClase[]>();
  /** Versión corta para la pantalla de inicio: sin la línea del semestre ni las notas. */
  readonly compacto = input(false);

  /** En empresas el mínimo se llama "meta". */
  readonly palabraMinimo = computed(() => (this.terminologia.esEducativa() ? 'Mínimo' : 'Meta'));

  readonly tarjetas = computed<TarjetaAsistencia[]>(() =>
    ordenarPorGravedad(this.resumenes()).map((resumen) => {
      const mensaje = mensajeParaPersona(resumen, { esEducativa: this.terminologia.esEducativa() });
      const porcentajeTexto = resumen.porcentaje === null ? '—' : formatoPorcentaje(resumen.porcentaje);
      const minimo = resumen.minimo !== null ? `, ${this.palabraMinimo().toLowerCase()} ${resumen.minimo} %` : '';
      return {
        resumen,
        mensaje,
        porcentajeTexto,
        descripcion: resumen.porcentaje === null ? 'Sin clases realizadas' : `${porcentajeTexto} % de asistencia${minimo}`
      };
    })
  );

  /** "clase" / "clases" (o jornada/jornadas) según la cantidad. */
  unidad(cantidad: number): string {
    return (cantidad === 1 ? this.terminologia.sesion() : this.terminologia.sesiones()).toLowerCase();
  }
}
