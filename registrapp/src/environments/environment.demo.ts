/**
 * Versión de demostración (la que construye el Docker): datos ficticios en memoria, sin cuentas y sin
 * conectarse a Supabase. No lleva ninguna clave. El mapa usa la imagen satelital de respaldo.
 */
export const environment = {
  production: false,
  demo: true,
  devRolFalso: null as 'administrador' | 'responsable' | 'miembro' | null,
  googleMapsApiKey: '',
  supabaseUrl: 'http://demo.invalid',
  supabaseKey: 'demo'
};
