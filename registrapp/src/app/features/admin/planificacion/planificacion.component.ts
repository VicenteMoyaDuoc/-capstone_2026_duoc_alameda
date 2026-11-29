import { Component, inject } from '@angular/core';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { PlanificacionClasesComponent } from '../../../shared/components/planificacion-clases/planificacion-clases.component';

@Component({
  selector: 'app-planificacion-admin',
  standalone: true,
  imports: [PlanificacionClasesComponent],
  templateUrl: './planificacion.component.html',
  styleUrl: './planificacion.component.scss'
})
export class PlanificacionAdminComponent {
  readonly terminologia = inject(TerminologiaService);
}
