import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { TerminologiaService } from '../../../core/services/terminologia.service';
import { SolicitudesService } from '../../../core/services/solicitudes.service';
import { PaletaService } from '../../../core/services/paleta.service';
import { actualizacionAutomatica } from '../../../core/utils/actualizacion-automatica';

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './admin-layout.component.html',
  styleUrl: './admin-layout.component.scss'
})
export class AdminLayoutComponent {
  readonly paleta = inject(PaletaService);
  readonly auth = inject(AuthService);
  readonly terminologia = inject(TerminologiaService);
  readonly solicitudes = inject(SolicitudesService);
  readonly menuAbierto = signal(false);

  /** La insignia roja de solicitudes pendientes se actualiza sola. */
  private readonly autoPendientes = actualizacionAutomatica(() => this.solicitudes.actualizarPendientes(), 30_000);

  constructor() {
    this.solicitudes.actualizarPendientes();
  }

  iniciales(nombreCompleto: string): string {
    return nombreCompleto
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((parte) => parte[0]?.toUpperCase())
      .join('');
  }

  abrirMenu(): void {
    this.menuAbierto.set(true);
  }

  cerrarMenu(): void {
    this.menuAbierto.set(false);
  }
}
