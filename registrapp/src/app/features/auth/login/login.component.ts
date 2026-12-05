import { Component, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { AuthService } from '../../../core/services/auth.service';
import { hayTokenPendiente } from '../../../core/utils/asistir-pendiente';
import { glosaDe } from '../../../core/errores/catalogo-errores';
import { PaletaService } from '../../../core/services/paleta.service';
import { environment } from '../../../../environments/environment';
import { AccesoDemoComponent } from './acceso-demo/acceso-demo.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, InputTextModule, PasswordModule, ButtonModule, MessageModule, AccesoDemoComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent {
  readonly paleta = inject(PaletaService);
  /** Versión de demostración (Docker): lista de accesos en lugar de correo y contraseña. */
  readonly esDemo = environment.demo;
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required]
  });

  async iniciarSesion(): Promise<void> {
    if (this.form.invalid || this.cargando()) {
      this.form.markAllAsTouched();
      return;
    }

    this.cargando.set(true);
    this.error.set(null);

    const { email, password } = this.form.getRawValue();

    try {
      const usuario = await this.auth.login(email, password);

      if (!usuario) {
        await this.router.navigateByUrl('/onboarding/institucion');
        return;
      }

      if (!usuario.debe_cambiar_password && hayTokenPendiente()) {
        await this.router.navigateByUrl('/asistir');
        return;
      }

      await this.router.navigateByUrl(this.auth.rutaSegunEstado(usuario));
    } catch (err) {
      // Solo la glosa del catálogo: nunca el mensaje técnico del servidor.
      this.error.set(glosaDe(err, 'AUTH_CREDENCIALES'));
    } finally {
      this.cargando.set(false);
    }
  }
}
