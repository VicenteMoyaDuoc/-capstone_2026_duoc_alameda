import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { PaletaService } from './core/services/paleta.service';
import { environment } from '../environments/environment';
import { cargarInfoDemo } from './core/utils/origen-qr';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ToastModule, ConfirmDialogModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  /** La cinta no se muestra en la propia pantalla de accesos. */
  readonly esDemo = environment.demo && location.pathname !== '/login' && location.pathname !== '/';

  // se crea al iniciar la app para aplicar la paleta de la institución desde la pantalla de inicio de sesión
  constructor() {
    inject(PaletaService);
    void cargarInfoDemo();
  }
}
