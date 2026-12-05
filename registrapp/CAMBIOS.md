# Registro de cambios — registrApp

Resumen de todo lo que se hizo en el proyecto durante este trabajo (noviembre de 2026).
Para conectar la app a Supabase, ver [`CONECTAR-SUPABASE.md`](CONECTAR-SUPABASE.md).

---

## 1. Base de datos y Supabase

Se creó un proyecto de Supabase nuevo (`prueba-registrApp`) y se dejó la app apuntando a él en
desarrollo.

| Archivo | Qué es |
|---|---|
| [`supabase/setup_nuevo_proyecto.sql`](supabase/setup_nuevo_proyecto.sql) | **Nuevo.** Un solo script con todo el esquema: tablas base, RLS, funciones de seguridad, realtime, vistas de reportes y asignaturas, más la migración de reportes por asignatura. Para un proyecto vacío |
| [`supabase/setup_admin.sql`](supabase/setup_admin.sql) | **Nuevo.** Crea la institución de prueba y deja a un usuario de Auth como administrador |
| [`supabase/setup_usuarios_demo.sql`](supabase/setup_usuarios_demo.sql) | **Nuevo.** Crea usuarios de ejemplo (profesor o jefe de área y 4 alumnos o empleados), un curso o departamento, asignaturas y 10 clases con asistencias, para ver todos los perfiles con datos |
| [`supabase/migrations/20261112_09_reportes_por_asignatura.sql`](supabase/migrations/20261112_09_reportes_por_asignatura.sql) | **Nuevo.** Agrega la asignatura a `v_asistencia_detalle` y crea `v_resumen_asignatura` |
| [`src/environments/environment.development.ts`](src/environments/environment.development.ts) | URL y clave del proyecto nuevo. Se agregó `devRolFalso` |
| [`src/environments/environment.ts`](src/environments/environment.ts) | Se agregó `devRolFalso: null`. **La URL sigue apuntando al proyecto original** |

## 2. Herramientas para diseñar sin credenciales

- **Sesión simulada + datos ficticios** en [`src/app/core/dev/`](src/app/core/dev/):
  - [`dev-datos.ts`](src/app/core/dev/dev-datos.ts): institución, 3 cursos, 8 asignaturas, profesores, alumnos, sesiones y asistencias de ejemplo.
  - [`supabase-fake.ts`](src/app/core/dev/supabase-fake.ts): cliente de Supabase falso, en memoria.
- Se activa con `localStorage.setItem('devRolFalso','administrador')` en la consola del navegador (también `'responsable'` o `'miembro'`), o con `devRolFalso` en `environment.development.ts`. **Nunca se activa en producción.**
- Para ver la app como **empresa**: `localStorage.setItem('devTipo','corporativa')` y recargar (departamentos, empleados y jornadas, sin asignaturas). Para volver: `localStorage.removeItem('devTipo')`.
- Cambios mínimos en [`auth.service.ts`](src/app/core/services/auth.service.ts) y [`supabase.service.ts`](src/app/core/services/supabase.service.ts) para usarlo.

## 3. Dashboard rediseñado

[`src/app/features/admin/dashboard/`](src/app/features/admin/dashboard/)

- Widgets en grilla de 12 columnas: asistencia (30 días) con barra contra la meta de 85 %, cuatro indicadores, **gráfico de línea** (tendencia diaria), **barra de distribución** puntual/tardanza/ausente con tabla, **barras verticales** por día de la semana, **barras apiladas** por curso y tabla de cursos.
- Responsivo según el ancho del propio panel; en móvil los indicadores van de a dos y los gráficos se apilan.
- Gráficos en SVG/CSS puro: no se agregó ninguna librería.
- Accesible: etiquetas con texto además del color, tablas ocultas para lectores de pantalla, foco por teclado en los gráficos.

## 4. Estilo cuadrado y profesional en todo el panel

- [`styles.scss`](src/styles.scss): radios de 2 px, sin sombras, clases reutilizables `.panel`, `.panel-cab` y `.panel-cuerpo`, títulos unificados. Ajustes de PrimeNG (paginador cuadrado, pestañas sobrias, tablas sin partir texto y con scroll propio).
- [`app.config.ts`](src/app/app.config.ts): el tema de PrimeNG usa bordes de 2 px.
- **Menú lateral** ([`admin-layout`](src/app/features/admin/admin-layout/)): cuadrado, de orilla a orilla, 232 px de ancho, tarjeta de usuario al pie sin recuadro redondeado.
- **Institución**: pasó de una tarjeta a dos paneles (Datos generales y Configuración de asistencia) de igual altura; el botón Guardar subió al encabezado.
- **Asistencia en vivo y Reportes**: se quitaron los márgenes propios que los desalineaban; los filtros van en una barra con borde y se apilan en móvil.
- **Cursos y Usuarios**: solo recibieron el estilo cuadrado; mantienen su estructura de lista con tabla.
- Se subió el límite de estilos por componente en [`angular.json`](angular.json) (de 3/5 kB a 8/12 kB).

## 5. Marca: logo e imágenes

- **Logo QR** como SVG limpio (basado en el diseño original, solo el QR): [`logo-qr-claro.svg`](public/logo-qr-claro.svg) para fondos claros y [`logo-qr-oscuro.svg`](public/logo-qr-oscuro.svg) para el menú lateral.
- **Favicon** nuevo: [`favicon.svg`](public/favicon.svg) (se mantiene `favicon.ico` de respaldo). Se enlaza en [`index.html`](src/index.html).
- El logo reemplaza al ícono genérico en el menú lateral, el login y el registro.


## 6. Login

[`src/app/features/auth/login/`](src/app/features/auth/login/)

- **Pantalla dividida** en escritorio: a la izquierda la foto del salón con el QR proyectado y una mano escaneándolo, con el logo encima; a la derecha el formulario.
- En móvil y tablet angosta (menos de 820 px) desaparece la foto: queda una cabecera oscura con la marca y el formulario. Probado hasta 280 px de ancho.
- La lógica del login no cambió.
- Las pantallas de **registro, recuperar y restablecer contraseña** conservan su diseño anterior.

## 6.5 Pantallas del alumno y del profesor

[`src/app/features/miembro/`](src/app/features/miembro/) y el marco compartido
[`marco-movil`](src/app/shared/components/marco-movil/), pensadas para el teléfono.

- **Marco común:** cabecera oscura con la marca, el avatar y el botón de salir, saludo dentro de la cabecera y **barra de navegación inferior** (Inicio, Escanear, Historial).
- **Inicio:** "Hola, {nombre}", curso, tarjeta **Tu asistencia** (porcentaje, barra contra la meta de 85 % y presentes, tardanzas y ausencias), botón principal verde "Escanear código QR" y los últimos registros con su estado.
- **Historial:** resumen de cuatro cifras, filtros (Todos, A tiempo, Tardanzas, Ausencias) y la lista con una barra de color por estado y la asignatura de cada clase.
- **Escanear:** tres pasos claros, botón "Abrir cámara" y un visor con esquinas verdes al escanear. La lógica de la cámara no cambió.
- El estilo es cuadrado, como el resto de la app. Las clases `.m-tarjeta` y `.m-pastilla` quedaron en [`styles.scss`](src/styles.scss).
- **Panel del profesor** ([`responsable/panel`](src/app/features/responsable/panel/)): mismo marco y estilo (cabecera oscura con "Hola, {nombre}", tarjetas cuadradas, botón "Iniciar clase" a todo el ancho, QR en tarjeta, últimas clases con pastillas de color). Se agregó una pestaña **Solicitudes**.
- El marco ([`marco-movil`](src/app/shared/components/marco-movil/)) acepta las pestañas como parámetro, así que sirve para ambos roles.

## 6.6 Solicitudes y mensajes (profesor → administrador)

**El administrador puede crear todo directamente:** cursos (*Cursos*), asignaturas (dentro de cada
curso → *Nueva asignatura*), usuarios (*Usuarios → Nuevo usuario*, que necesita la función
`crear-usuario` publicada) y la configuración de la institución.

**El profesor no crea asignaturas por su cuenta: las solicita. Y además puede escribirle al administrador.**
Siempre se elige el **curso** (o departamento), porque un profesor puede dar clases en varios: el selector
muestra todos los suyos.

| Tipo | Qué envía el profesor | Qué hace el administrador |
|---|---|---|
| **Nueva asignatura** (solo instituciones educativas) | Curso + nombre de la asignatura | **Aprueba** (la asignatura se crea sola en ese curso, con el profesor como responsable) o **rechaza**, con un comentario opcional |
| **Mensaje al administrador** (educativas y empresas) | Curso + asunto + mensaje (hasta 600 caracteres) | **Responde** con un texto |

- **Profesor:** `/responsable/solicitudes` (pestaña *Solicitudes*). Abajo, en *Mis solicitudes*, ve el estado de cada una (Pendiente, Aprobada, Rechazada o Respondida) y, debajo, la **respuesta del administrador**. Puede cancelar las pendientes.
- **Administrador:** `/admin/solicitudes` (menú *Solicitudes*, con insignia roja con las pendientes). **La respuesta se escribe justo debajo de cada solicitud**: una caja de texto con "Responder" (mensajes) o "Rechazar / Aprobar" (asignaturas). Pestañas *Pendientes* y *Resueltas*, donde queda guardada cada respuesta.
- Las empresas solo envían mensajes (no tienen asignaturas).
- Base de datos: migraciones [`20261112_10_solicitudes_asignatura.sql`](supabase/migrations/20261112_10_solicitudes_asignatura.sql) y [`20261112_11_solicitudes_consultas.sql`](supabase/migrations/20261112_11_solicitudes_consultas.sql) (tabla `solicitudes` con RLS; funciones `resolver_solicitud()` y `responder_solicitud()`, que solo ejecuta un administrador).
- Código: [`solicitudes.service.ts`](src/app/core/services/solicitudes.service.ts), [`admin/solicitudes`](src/app/features/admin/solicitudes/) y [`responsable/solicitudes`](src/app/features/responsable/solicitudes/).

## 6.7 Catálogo de errores (glosas) e inicio de sesión idempotente

Detalle completo en [`CATALOGO-ERRORES.md`](CATALOGO-ERRORES.md).

- **Catálogo central** ([`catalogo-errores.ts`](src/app/core/errores/catalogo-errores.ts)): 28 códigos internos, cada uno con su glosa en lenguaje claro, categoría y si es reintentable. **El usuario solo ve la glosa:** los mensajes técnicos de Supabase, PostgreSQL, la red o las Edge Functions se clasifican y quedan solo en la consola.
- Se aplicó a todas las pantallas que mostraban el mensaje del servidor tal cual: login, Dashboard, Cursos y asignaturas, Institución, Reportes, Usuarios, onboarding y Solicitudes (profesor y administrador), y a los servicios `administracion`, `reportes` y `solicitudes`.
- **Login con glosas propias:** contraseña incorrecta, correo sin confirmar, cuenta bloqueada, cuenta desactivada, sin conexión, servicio no disponible y demasiados intentos. Un error de configuración (clave de API) no se le explica al usuario.
- **Login idempotente:** doble clic o Enter repetido hacen una sola llamada; repetir un inicio de sesión exitoso en 3 s no crea otra sesión; un intento fallido no se guarda; credenciales distintas nunca se mezclan; y tras 5 contraseñas incorrectas seguidas el formulario se bloquea 30 s.
- **Pruebas automáticas** (53 en total, todas pasan): clasificación de errores, que ninguna glosa contenga jerga técnica, y el comportamiento idempotente del login. Se corrigió además una prueba que ya fallaba antes (simulaba "sin perfil" con un error sin el código `PGRST116`).
- **Logo en la pestaña del navegador:** el ícono de Angular salía porque el navegador prefería el `favicon.ico` original. Se reemplazó por el logo QR (`favicon.ico` con 3 tamaños, `favicon.svg`, `apple-touch-icon.png`).

## 6.8 Verificación de ubicación (sede Alameda de Duoc UC)

Al registrar la asistencia con el QR se puede exigir que la persona esté en el lugar. Dos modos, elegibles en **Institución → Verificación de ubicación** (además de "Desactivada"):

| Modo | Qué exige | Centro del círculo | Radio por defecto |
|---|---|---|---|
| **Proximidad** | Estar en la sede (el recinto) | Las coordenadas de la sede | 300 m |
| **Exacta** | Estar en el mismo lugar (sala u oficina) | Donde estaba el profesor o jefe de área al iniciar | 40 m |

- **Sede Alameda precargada:** Av. España 8, Santiago (-33.4489437, -70.6700844, de OpenStreetMap). El botón "Usar sede Alameda" las carga; "Usar mi ubicación actual" toma el GPS (conviene hacerlo parado en la entrada). El script [`setup_geolocalizacion_alameda.sql`](supabase/setup_geolocalizacion_alameda.sql) deja la institución en modo proximidad con esas coordenadas.
- **La validación la hace el servidor** (Edge Function `registrar-asistencia`), no el navegador. La regla se copia a cada clase al iniciarla: cambiar la configuración no altera clases ya abiertas (hay que cerrarlas e iniciar una nueva).
- **Proximidad** perdona el error del GPS (hasta 100 m). **Exacta** no lo perdona y rechaza una señal con más de 35 m de error ("acércate a una ventana e intenta de nuevo"). En exacta, quien inicia la clase debe tener el GPS activo y estar dentro de la sede.
- **Solo se pide permiso de ubicación cuando la clase lo exige**: la app intenta sin GPS y, si el servidor responde `UBICACION_REQUERIDA`, lee el GPS (esperando hasta 12 s en exacta para que se afine) y repite. En instituciones que no lo usan, el navegador nunca pregunta.
- **Privacidad:** de cada asistencia solo se guarda la distancia al punto y la precisión del GPS; **no se guardan las coordenadas de la persona**.
- **Textos para colegio y empresa:** los mensajes del servidor son neutros ("Estás lejos del lugar donde se inició el registro", "Para iniciar el registro de asistencia debes estar en la sede") y el panel de Institución usa la terminología de la cuenta (alumno/empleado, profesor/jefe de área, clase/jornada).
- Si la sede o el modo no están configurados, **no se bloquea a nadie**. Si la migración 12 no se ha ejecutado, la pantalla Institución avisa y sigue guardando el resto de los datos.
- Base de datos: [`20261114_12_geolocalizacion.sql`](supabase/migrations/20261114_12_geolocalizacion.sql). Código: [`geo.ts`](supabase/functions/_shared/geo.ts) (+ `geo.test.ts`, 18 pruebas), [`ubicacion.service.ts`](src/app/core/services/ubicacion.service.ts), [`asistencia.service.ts`](src/app/core/services/asistencia.service.ts) y la pantalla [`instituciones`](src/app/features/admin/instituciones/).
- **Limitación:** se puede simular la posición con apps de GPS falso y un navegador no puede detectarlo. Esta verificación reduce el fraude, no lo elimina; el QR que rota cada pocos segundos cubre el resto. Solo funciona en HTTPS (o localhost).

### Mapa (Google Maps con respaldo satelital)
Componente [`mapa-ubicacion`](src/app/shared/mapa-ubicacion/mapa-ubicacion.component.ts).
- **Abre siempre en vista satélite** (con nombres de calles) en todas las pantallas: Institución del administrador y resultado de la asistencia, en cuentas de colegio y de empresa. El botón «Mapa» cambia a las calles.
- **Google Maps JavaScript API** si `googleMapsApiKey` está en `src/environments/environment*.ts`. Con la clave vacía, o si Google la rechaza (por ejemplo, en un dominio no autorizado como el túnel de pruebas), usa **Leaflet** con la imagen satelital de Esri y los nombres de lugares encima: el mapa nunca queda en blanco ni pierde la vista satélite.
- **Administrador:** ve la sede con su círculo; un clic en el mapa mueve la sede y el radio se redibuja al cambiarlo.
- **Quien registra asistencia** ve, tanto si queda **dentro** como **fuera** del rango: la etiqueta «Estás dentro/fuera del rango», la zona permitida con su círculo, un punto verde «Tú», una línea amarilla hasta el centro y la distancia ("Estás a 127 m del centro de la sede; permitido: 300 m"). Fuera del radio no se registra.
- **También en modo exacta:** el mapa muestra el «Lugar del registro» (donde se inició la clase) con su radio de 40 m. Es el mismo punto para todos los presentes.
- El servidor envía la zona y la distancia con `datosGeoRespuesta` (en `geo.ts`), en ambos modos.
- **Clave de Google:** en Google Cloud Console (proyecto con facturación activa) se habilita "Maps JavaScript API", se crea una clave y se restringe a **Sitios web** (`http://localhost:4200/*` y el dominio publicado) y a esa API. La clave queda visible en el navegador: la restricción es obligatoria y conviene una alerta de presupuesto.
- **Probar sin servidor (modo desarrollo):** con `localStorage.setItem('devRolFalso','miembro')` el cliente de prueba simula `registrar-asistencia` con el mismo `geo.ts`. `localStorage.setItem('devTipo','corporativa')` cambia a empresa y `localStorage.setItem('devGeoModo','exacta')` cambia el modo. Abre `/asistir#t=DEMO` y cambia el GPS en DevTools → Sensors → Location.

## 6.9 Asistencia manual (profesor o administrador)
- **Quién:** el profesor o jefe de área a cargo de la clase, o un administrador. En la lista de asistencia (pantalla del profesor y «Asistencia en vivo» del administrador) cada ausente tiene **«Marcar presente»**.
- **Cómo:** se elige si llegó a tiempo o tarde y se indica el **motivo** (obligatorio, de 3 a 300 caracteres, con atajos: sin batería, falla del GPS, falla de la cámara, sin internet, llegó con justificación). La fila queda con la etiqueta **«Manual»** y el motivo al pasar el mouse.
- **Seguridad:** lo hace la función de base de datos `registrar_asistencia_manual` (migración [`20261130_17_asistencia_manual.sql`](supabase/migrations/20261130_17_asistencia_manual.sql)). Valida que quien marca esté a cargo de la clase, que la persona sea de ese curso o departamento, que no esté ya registrada y que haya motivo. Guarda quién la marcó (`registrada_por`) y el motivo (`motivo_manual`), y deja un evento `asistencia_manual` en la auditoría. Un alumno no puede marcarse a sí mismo. Usuarios sin sesión no pueden llamarla.
- Sirve durante la clase y también después, para corregir.
- Probado: en la base real (dentro de una transacción que se deshizo, sin dejar datos) y en el navegador, en escritorio y celular. 3 pruebas unitarias nuevas en [`asistencia.service.spec.ts`](src/app/core/services/asistencia.service.spec.ts).

## 6.10 Servidor publicado y pruebas con datos reales (30-11-2026)
- **Proyecto en uso para localhost:** `prueba-registrApp` (`glhpkcqbbefkpxacwgsy`), configurado en [`environment.development.ts`](src/environments/environment.development.ts).
- **Base actualizada** con [`actualizar_base.sql`](supabase/actualizar_base.sql): junta las migraciones 09 a 12, 17 y 18 en una transacción y se puede volver a ejecutar sin riesgo (cada migración revisa lo que ya existe). Las migraciones 13 a 16 (paletas, horarios de clases, calendario académico y carga masiva, ver [`CAMBIOS-HORARIOS-Y-CALENDARIO.md`](CAMBIOS-HORARIOS-Y-CALENDARIO.md)) se ejecutan aparte, una vez y en orden. Se conservaron la institución y los usuarios que había. [`setup_nuevo_proyecto.sql`](supabase/setup_nuevo_proyecto.sql) también incluye todas las migraciones (hasta la 18), para proyectos nuevos.
- **Verificación de ubicación activada** en «Colegio Demo Registrapp»: modo proximidad con la sede Alameda (300 m).
- **Las 6 Edge Functions publicadas** con [`publicar-funciones.ps1`](supabase/publicar-funciones.ps1) (`.\supabase\publicar-funciones.ps1 -Proyecto <ref>`). El script crea `QR_SIGNING_SECRET` si no existe (no lo cambia si ya está, porque invalidaría los QR activos) y puede fijar `APP_URL`. Usa la herramienta oficial `supabase@3.4.0` con `--agent no` para iniciar sesión desde la terminal de VS Code.
- **Probar con el celular:** el celular necesita HTTPS para la cámara y la ubicación, y un QR que apunte a una dirección que pueda abrir (no `localhost`). Se usa un **túnel temporal de Cloudflare** (`cloudflared tunnel --url http://localhost:4200`, con `ng serve --disable-host-check`) y se fija `APP_URL` con la dirección del túnel para que las funciones acepten esas llamadas. El profesor debe abrir la app **por la dirección del túnel**: el escáner solo acepta QR de la misma dirección donde está abierta la app ("Este código QR no corresponde a Registrapp").
- **Cuentas:** los alumnos y profesores no se registran solos. Los crea el administrador en **Usuarios** (uno por uno o con carga masiva CSV/Excel), la app muestra una contraseña temporal una sola vez y la persona debe cambiarla al primer ingreso. **/registro** es solo para quien crea una institución nueva (queda como administrador). Cuentas de prueba: ver [`setup_usuarios_demo.sql`](supabase/setup_usuarios_demo.sql).
- **Vercel preparado, sin publicar:** [`vercel.json`](vercel.json) y [`.vercelignore`](.vercelignore) dejan lista la publicación de la app; por ahora se prueba solo en localhost.

## 6.11 Sedes con nombre y dirección (colegios y empresas)
- Cada institución tiene **una o varias sedes**, cada una con **nombre, dirección, punto en el mapa y radio** (tabla `sedes`, migración [`20261130_18_sedes_y_horarios_qr.sql`](supabase/migrations/20261130_18_sedes_y_horarios_qr.sql)). En **Institución → Verificación de ubicación → Sedes** se agregan, editan, desactivan o eliminan ([`sedes.component`](src/app/features/admin/instituciones/sedes/)).
- **Agregar una sede:** se escribe la dirección y «Buscar» la ubica con el buscador de OpenStreetMap (Nominatim; primero en Chile y luego en todo el mundo). Si hay varias coincidencias se elige una; el punto se ajusta con un clic en el mapa satelital, o con «Usar mi ubicación actual». Cada sede tiene su radio (50 a 5000 m).
- **Empresas sin nada de Duoc:** la empresa ve solo sus sedes (por ejemplo «Casa matriz · Las Condes»). En colegios se ofrece el atajo «Agregar Duoc UC · Sede Alameda».
- **Proximidad con varias sedes:** basta con estar en cualquiera de las sedes activas. Si se rechaza, el mensaje y el mapa nombran la sede más cercana ("Estás a 13453 m de Sucursal Santiago Centro"). Al registrar, el mapa muestra la sede usada con su nombre.
- **Modo exacta:** quien inicia la clase debe estar en alguna de las sedes.
- La sede que había antes (columnas `sede_lat`/`sede_lng` de `instituciones`) se migró como primera sede: «Duoc UC · Sede Alameda». Esas columnas quedan sin uso.
- Servidor: `geo.ts` evalúa varias zonas (`evaluarEnZonas`) y cada clase guarda sus zonas en `sesiones_asistencia.geo_zonas`.

## 6.12 QR automático por horario (solo empresas)
- **Menú «QR automático»** (solo en cuentas de empresa, [`horarios-qr.component`](src/app/features/admin/horarios-qr/)):
  - **Horarios:** nombre, días de la semana, hora de inicio, duración, tolerancia y sede (o cualquier sede activa). Se pueden pausar, editar o eliminar.
  - **Pantallas de la entrada:** se crea una pantalla con un nombre y la app entrega su **enlace secreto una sola vez** (en la base solo queda el hash de la clave). Se puede desactivar o eliminar si el enlace se pierde.
- **Pantalla QR** (`/pantalla`, [`pantalla.component`](src/app/features/pantalla/)): se abre una vez en una tablet o TV con el enlace y queda funcionando sola, **sin iniciar sesión**. A la hora programada muestra el QR grande (que rota solo), el nombre del horario y hasta qué hora está abierto; fuera de horario indica cuándo empieza el próximo. Mantiene la pantalla encendida, tiene botón de pantalla completa y se reconecta sola si se corta internet.
- **Un solo QR para toda la empresa:** el QR apunta al horario y al día (QR de horario, `v2` en [`qr.ts`](supabase/functions/_shared/qr.ts)). Al abrirse el horario, la función [`pantalla-qr`](supabase/functions/pantalla-qr/index.ts) crea una jornada por departamento (una sola vez por día) y `registrar-asistencia` registra a cada empleado en la de su propio departamento. Puntual o tardanza se calcula desde la hora programada.
- **Ubicación:** si la verificación está activa, la jornada exige estar en la sede del horario (o en cualquier sede activa). En modo exacta también se usa la sede, porque no hay un jefe cuya posición fije el centro.
- **Horarios:** se calculan en hora de Chile (`America/Santiago`), con cambio de horario de verano/invierno y jornadas que cruzan la medianoche ([`horario.ts`](supabase/functions/_shared/horario.ts)).
- **Seguridad:** la pantalla no tiene sesión de usuario (por eso `pantalla-qr` va con `verify_jwt = false`); se identifica con su clave, y solo funciona si la pantalla está activa y la institución es una empresa. La clave nunca llega al navegador del administrador después de crearla.
- **Probado:** 8 pruebas de horarios, 4 nuevas del QR de horario y 4 de varias sedes; en el navegador (colegio y empresa, sedes, horarios, pantalla, empleado cerca y lejos); y contra el servidor real con una empresa temporal que se borró al terminar (abrió una sola jornada por departamento, con la regla de la sede, aunque la pantalla llamó dos veces).

## 7. Reportes por asignatura y nuevas vistas

[`src/app/features/admin/reportes/`](src/app/features/admin/reportes/)

- **Filtro de Asignatura** (se filtra según el curso elegido). Solo aparece en cuentas educativas.
- **Cuatro vistas, elegibles con un selector** ("Vista"), que **cambian según el tipo de cuenta**. La última elegida se recuerda en el navegador.

  | Cuenta educativa | Cuenta de empresa |
  |---|---|
  | **Resumen**: cifras generales, ranking por asignatura y asistencia por día | **Resumen**: cifras generales, ranking por departamento y asistencia por día |
  | **Por asignatura**: cada curso con su fila de total y debajo sus asignaturas | **Por departamento**: tabla por departamento |
  | **Por alumno**: cada alumno contra cada asignatura, con su % y el total | **Por empleado**: tabla por empleado |
  | **Detalle**: con la columna Asignatura | **Detalle**: sin columna de asignatura |

  Los textos también cambian (Curso/Departamento, Alumno/Empleado, Clase/Jornada). Se pasó de seis
  pestañas a cuatro vistas: la antigua "Por curso" quedó dentro de "Por asignatura" como fila de
  total de cada curso, y "Persona × asignatura" es ahora "Por alumno".
- **Exportación a Excel y PDF** ([`exportacion.service.ts`](src/app/core/services/exportacion.service.ts)): en cuentas educativas incluye el filtro de asignatura, un resumen por asignatura y la columna Asignatura; en empresas se omiten.
- Cálculos nuevos en [`metricas-asistencia.ts`](src/app/core/utils/metricas-asistencia.ts): `agruparPorAsignatura`, `matrizPersonaAsignatura`, `serieDiaria`. El filtro se envía en [`reportes.service.ts`](src/app/core/services/reportes.service.ts).

## 8. Docker (versión de demostración)
- Para que cualquiera pueda levantar y ver la app: `cd registrapp/docker`, `docker compose up --build` y abrir **http://localhost:8080**. **Guía paso a paso:** [`docker/README.md`](docker/README.md).
- Todo está en la carpeta [`docker/`](docker/): `Dockerfile` (compila con Node 22 y sirve con nginx), `docker-compose.yml`, `Dockerfile.dockerignore`, `nginx.conf` y la guía.
- **Pantalla de inicio de la demostración** ([`acceso-demo`](src/app/features/auth/login/acceso-demo/)): el mismo diseño del login, sin correo ni contraseña, con una sola tarjeta: pestañas **Empresa** (por defecto) / **Colegio** y la lista de accesos con la persona ficticia y cómo obtiene su acceso en la app real. Reemplaza la portada anterior de tarjetas. La cinta «cambiar de acceso» y cerrar sesión vuelven a la lista.
- Es una **demostración**: configuración de compilación `demo` ([`environment.demo.ts`](src/environments/environment.demo.ts)), datos ficticios en memoria, sin cuentas, sin conexión a Supabase y **sin claves** en la imagen. El cliente de demostración ahora simula también el QR del profesor.
- **Corrección:** en la compilación optimizada el mapa de respaldo (Leaflet) fallaba (`i.map is not a function`); ya funciona en [`mapa-ubicacion.component.ts`](src/app/shared/mapa-ubicacion/mapa-ubicacion.component.ts).
- `xlsx` quedó fijado en la versión 0.20.3 (antes apuntaba a "latest", lo que rompería la instalación al publicarse una versión nueva).

## 9. Actualización automática por AJAX (sin recargar la página)
La app ya obtenía los datos con peticiones asíncronas (AJAX, vía `fetch` del cliente de Supabase). Ahora las pantallas de datos además **se vuelven a consultar solas**:

| Pantalla | Cada cuánto |
|---|---|
| Admin · Dashboard | 30 s |
| Admin · Reportes (incluye «Mínimo de asistencia») | 60 s, con los mismos filtros |
| Admin · Solicitudes y la insignia del menú | 30 s |
| Admin · Asistencia en vivo (clases nuevas del día; cada lista ya era en tiempo real) | 30 s |
| Profesor · Solicitudes | 30 s |
| Profesor · Asistencia de sus cursos | 60 s |
| Alumno · Inicio e historial | 30 s |

- También consultan al volver a la pestaña y al recuperar la conexión; **no** consultan con la pestaña oculta ni sin internet, y se detienen al salir de la pantalla.
- Sin parpadeos: se mantienen los filtros y lo que se esté escribiendo. Si una consulta falla, se conservan los datos y se avisa.
- Cada pantalla muestra «Se actualiza solo · actualizado hace…» (con botón «Actualizar»).
- Código: [`actualizacion-automatica.ts`](src/app/core/utils/actualizacion-automatica.ts) (+ 5 pruebas) y [`estado-actualizacion`](src/app/shared/components/estado-actualizacion/).
- Las pantallas de formularios (Usuarios, Cursos, Institución, Horarios) no se refrescan solas, para no pisar lo que se está editando. En la demostración de Docker no hay peticiones de red porque los datos son simulados en memoria.

## 10. Demostración en red local: celulares escaneando el QR (Docker)

**Importante sobre el QR:** levantada solo en `localhost` (`docker compose up`), la demostración muestra un QR que **no funciona desde un celular**, porque `localhost` apunta al propio teléfono y además falta HTTPS para la cámara y la ubicación. **Para el día de la demostración se utilizará una red local (LAN):** computador y celulares en la misma red, levantando con `powershell -File .\levantar-lan.ps1` desde `registrapp\docker`. En ese modo el QR lleva la IP del computador y se puede escanear. Probado con celulares simulados; falta probarlo con un teléfono físico.

- **Datos compartidos entre dispositivos:** un servidor pequeño ([`servidor-demo.mjs`](docker/servidor-demo.mjs), contenedor `sincroniza`) reparte los cambios; la app los consulta por AJAX cada 3 s ([`sincronizacion-demo.ts`](src/app/core/dev/sincronizacion-demo.ts), 4 pruebas). Sin ese servidor, la app funciona como antes.
- **HTTPS en la red local** (puerto 8443) con certificado creado al arrancar, y [`levantar-lan.ps1`](docker/levantar-lan.ps1) que detecta la IP del computador. El QR apunta a esa dirección aunque el computador use `localhost`.
- **Al escanear** se elige el nombre de la persona y se registra su asistencia real en la demostración: QR con vencimiento, curso correcto, «ya registraste», a tiempo o tardanza y ubicación ([`asistencia-demo.ts`](src/app/core/dev/asistencia-demo.ts)). Aparece sola en la lista del profesor y en la vista del administrador.
- Correcciones: volver a escanear en la misma pestaña ahora funciona; la carga masiva de usuarios en empresas acepta la columna «departamento» además de «curso».
- Guía para el día: [`docker/README.md`](docker/README.md#5-cómo-hacemos-la-demostración-con-celulares).
- **Probado en el Docker:** 25 acciones de las secciones (carga masiva de usuarios y de horarios, exportes Excel y PDF, calendario, planificación, solicitudes, sedes, QR automático…) y el flujo computador + celulares simulados leyendo el QR de la pantalla. Falta probarlo con un teléfono físico.


## 11. Revisión final y correcciones (versión de entrega)
Revisión completa del repositorio antes de la entrega, con la demostración corriendo en local y las pruebas automáticas:

- **Pruebas:** 300 del frontend y 41 de las Edge Functions (Deno, con verificación de tipos); todas pasan.
- **Corrección:** al abrir **Admin → Reportes** sin elegir curso o departamento aparecía el error `NG0600` en la consola (el reporte de alumnos bajo el mínimo escribía una señal dentro de un `effect` sin permitirlo). Ya no ocurre ([`alumnos-bajo-minimo.component.ts`](src/app/features/admin/reportes/alumnos-bajo-minimo.component.ts)).
- **Corrección:** la prueba `geo.test.ts` no pasaba la verificación de tipos de Deno porque su valor de referencia no incluía `geo_zonas`; ahora está tipado como `GeoDeSesion`.
- **Limpieza:** la expresión que quita la marca BOM al leer un CSV usa el escape `﻿` en vez del carácter invisible ([`leer-tabla.ts`](src/app/core/utils/leer-tabla.ts)), y se quitó un import sin usar en el panel del responsable.
- **Pendiente conocido:** probar la demostración en red local con un teléfono físico y el servidor real (Supabase) con cuentas reales.
