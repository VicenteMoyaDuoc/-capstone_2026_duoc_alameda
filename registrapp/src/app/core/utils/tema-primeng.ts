/**
 * Convierte el acento de una paleta en el tema de PrimeNG (botones, campos, selectores, etc.).
 *
 * PrimeNG resuelve sus colores al inicializarse, así que no basta con cambiar variables CSS:
 * hay que entregarle una escala primaria nueva (updatePreset). La escala se deriva del acento de la
 * paleta (--rp-accent en src/_paletas.scss), de modo que los colores se definen en un solo lugar.
 */

function aRgb(hex: string): [number, number, number] {
  const limpio = hex.trim().replace('#', '');
  const completo = limpio.length === 3 ? limpio.split('').map((c) => c + c).join('') : limpio;
  return [0, 2, 4].map((i) => parseInt(completo.slice(i, i + 2), 16)) as [number, number, number];
}

function aHex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
}

/** Mezcla `color` con `otro`; `porcentaje` es la parte de `color` (0 a 100). */
function mezclar(color: string, otro: string, porcentaje: number): string {
  const a = aRgb(color);
  const b = aRgb(otro);
  const k = porcentaje / 100;
  return aHex([a[0] * k + b[0] * (1 - k), a[1] * k + b[1] * (1 - k), a[2] * k + b[2] * (1 - k)]);
}

/** Escala primaria 50 a 950 a partir del acento (500). */
export function escalaPrimaria(acento: string): Record<string, string> {
  return {
    50: mezclar(acento, '#ffffff', 10),
    100: mezclar(acento, '#ffffff', 20),
    200: mezclar(acento, '#ffffff', 38),
    300: mezclar(acento, '#ffffff', 60),
    400: mezclar(acento, '#ffffff', 82),
    500: acento,
    600: mezclar(acento, '#000000', 86),
    700: mezclar(acento, '#000000', 72),
    800: mezclar(acento, '#000000', 58),
    900: mezclar(acento, '#000000', 44),
    950: mezclar(acento, '#000000', 28)
  };
}

/**
 * Ajustes del preset para una paleta:
 * - la escala primaria sale del acento;
 * - el texto de los botones principales usa la tinta del acento (contraste AA);
 * - el borde de foco y el texto de la opción elegida usan el acento fuerte, que se ve sobre fondo claro.
 */
export function presetDePaleta(acento: string, tintaAcento: string, acentoFuerte: string) {
  return {
    semantic: {
      primary: escalaPrimaria(acento),
      focusRing: { color: acentoFuerte },
      formField: { focusBorderColor: acentoFuerte },
      colorScheme: {
        light: {
          primary: {
            color: '{primary.500}',
            contrastColor: tintaAcento,
            hoverColor: '{primary.600}',
            activeColor: '{primary.700}'
          },
          highlight: {
            background: '{primary.50}',
            focusBackground: '{primary.100}',
            color: acentoFuerte,
            focusColor: acentoFuerte
          }
        }
      }
    }
  };
}
