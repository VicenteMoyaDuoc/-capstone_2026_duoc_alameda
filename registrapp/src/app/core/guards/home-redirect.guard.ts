import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { esperarAuthListo } from './esperar-auth';
import { environment } from '../../../environments/environment';

export const homeRedirectGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // Demostración (Docker): al abrir la app se muestra la lista de accesos.
  if (environment.demo) return router.createUrlTree(['/login']);

  await esperarAuthListo(auth);

  if (auth.sinPerfil()) {
    return router.createUrlTree(['/onboarding/institucion']);
  }

  const usuario = auth.currentUser();

  if (!usuario) {
    return router.createUrlTree(['/login']);
  }

  return router.createUrlTree([auth.rutaSegunEstado(usuario)]);
};
