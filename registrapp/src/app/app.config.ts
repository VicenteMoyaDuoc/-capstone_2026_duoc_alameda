import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import { MessageService } from 'primeng/api';
import { ConfirmationService } from 'primeng/api';
import Aura from '@primeng/themes/aura';
import { definePreset } from '@primeng/themes';

import { routes } from './app.routes';
import { presetDePaleta } from './core/utils/tema-primeng';

// Preset inicial: paleta Lima. PaletaService lo actualiza con la paleta de la institución al iniciar sesión.
const RegistrappPreset = definePreset(Aura, {
  semantic: {
    borderRadius: { none: '0', xs: '2px', sm: '2px', md: '2px', lg: '2px', xl: '2px' },
    ...presetDePaleta('#c6f135', '#16171c', '#3f7d1c').semantic
  }
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: RegistrappPreset,
        options: {
          darkModeSelector: false
        }
      }
    }),
    MessageService,
    ConfirmationService
  ]
};
