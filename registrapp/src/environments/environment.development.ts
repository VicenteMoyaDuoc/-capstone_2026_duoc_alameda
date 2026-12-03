export const environment = {
  production: false,
  /** true solo en la versión de demostración (Docker): datos ficticios, sin cuentas. */
  demo: false,
  /**
   * Solo para trabajar el front sin credenciales: simula una sesión con este rol.
   * Las consultas a Supabase seguirán devolviendo vacío (RLS exige sesión real).
   * Pon null para volver al login normal.
   */
  devRolFalso: null as 'administrador' | 'responsable' | 'miembro' | null,
  /**
   * Clave de Google Maps JavaScript API (restringida por dominio). Si queda vacía, el mapa usa OpenStreetMap.
   */
  googleMapsApiKey: 'AIzaSyDqb0MuaGCdQYu1a16LMA56taDmGG_8nBo',
  supabaseUrl: 'https://glhpkcqbbefkpxacwgsy.supabase.co',
  supabaseKey: 'sb_publishable_C9uOe-q18hO6SrJ_RfmN1A_8SUk5HoD'
};
