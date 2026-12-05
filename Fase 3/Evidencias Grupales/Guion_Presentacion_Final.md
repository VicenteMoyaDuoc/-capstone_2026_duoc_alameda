# Guion de la defensa · Registrapp

**Duración de la presentación: unos 10 minutos y medio** (la demo en vivo son 8 minutos aparte, hasta completar los 20 de la rúbrica).
**Orden:** Vicente abre (diapositivas 1 a 5), Marcos sigue (6 a 11), cierran los dos (12 y 13), demo y cierre.

| Diap. | Sección | Quién | Tiempo |
|---|---|---|---|
| 1 | Portada | Vicente | 0:15 |
| 2 | El problema | Vicente | 0:50 |
| 3 | Objetivos | Vicente | 0:35 |
| 4 | El producto | Vicente | 0:45 |
| 5 | Así se usa | Vicente | 0:35 |
| 6 | Perfil de egreso | Marcos | 0:50 |
| 7 | Intereses y proyecciones | Marcos y Vicente | 1:00 |
| 8 | Arquitectura | Marcos | 1:10 |
| 9 | Tecnologías y pruebas | Marcos | 0:50 |
| 10 | Metodología | Marcos | 0:50 |
| 11 | Planificación original y real | Marcos | 0:50 |
| 12 | Lecciones aprendidas | Marcos y Vicente | 1:00 |
| 13 | Evidencias y aporte | Marcos y Vicente | 0:45 |
| 14 | Demostración en vivo | Marcos conduce, Vicente el celular | 0:15 de entrada y 8:00 de demo |
| 15 | Cierre | Vicente | 0:15 |

Lo que va en **negrita** es lo que hay que decir con énfasis. Las frases con → son el puente a la siguiente diapositiva. Lo escrito entre [corchetes] es una indicación, no se lee.

---

## Diapositiva 1 · Portada (Vicente, 0:15)

Buenos días. Somos Marcos Tapia y Vicente Moya, y les presentamos **Registrapp**, una plataforma que reemplaza el pase de lista en papel por un código QR.

→ Parto contándoles el problema que nos llevó a construirla.

---

## Diapositiva 2 · El problema (Vicente, 0:50)

Hoy la asistencia todavía se toma en papel. Alguien pasa lista, otra persona la digita, y es muy fácil equivocarse o que un compañero firme por otro.

Y no es un detalle menor. La Superintendencia de Educación encontró **irregularidades en 695 de 4.211 colegios** fiscalizados. La Corte Suprema confirmó este año una **multa de 25 UTM** por asistencia mal declarada. Y en el mundo laboral, la Dirección del Trabajo cursó **18.071 sanciones** por registros de asistencia mal llevados; ahí es una obligación legal, está en el artículo 33 del Código del Trabajo.

Además, en el aula, pasar lista nos quita entre **5 y 10 minutos** de cada clase. Ese dato es una estimación nuestra, desde la experiencia.

→ Con ese problema definimos qué queríamos lograr.

---

## Diapositiva 3 · Objetivos (Vicente, 0:35)

Nuestro objetivo general fue construir una plataforma web que **registre la asistencia con QR firmados, en tiempo real y con reportes**.

Lo bajamos a cinco objetivos específicos: configurar instituciones con sus tres roles; registrar por QR; monitorear en vivo quién llegó; exportar reportes en Excel y PDF; y certificar todo con pruebas automatizadas.

[Pausa corta] Durante el proyecto sumamos tres cosas más: verificación de ubicación, horarios y asistencia mínima.

→ Veamos entonces cómo es el producto.

---

## Diapositiva 4 · El producto (Vicente, 0:45)

Registrapp tiene tres usuarios.

El **responsable**, por ejemplo un profesor, inicia la clase y el sistema muestra un código QR que **se renueva solo**. En una empresa, ese QR se muestra en una pantalla en la entrada.

El **miembro**, un alumno o un trabajador, escanea el código con su celular y queda registrado con la hora del servidor. Si la institución lo exige, además se verifica que esté en una sede.

Y el **administrador** ve todo en vivo: quiénes están presentes, quiénes llegaron tarde y quiénes faltan.

Con esto estimamos **reducir cerca de un 80%** el tiempo de tomar asistencia. Es una estimación, no una medición.

→ Así se ve en la práctica.

---

## Diapositiva 5 · Así se usa (Vicente, 0:35)

Son tres pasos.

**Uno:** aparece el QR, en la pantalla de la entrada o en el panel del responsable.

**Dos:** el miembro lo escanea con el celular y recibe la confirmación al instante, con un mapa si se exige estar en la sede.

**Tres:** el administrador y el responsable lo ven en el panel, **sin recargar la página**.

Esto lo vamos a recorrer en vivo en la demostración. → Ahora Marcos les explica cómo este proyecto evidencia nuestro perfil de egreso.

---

## Diapositiva 6 · Competencias del perfil de egreso (Marcos, 0:50)

Gracias, Vicente. El proyecto nos permitió evidenciar **cuatro competencias** del perfil de egreso.

En **gestión de proyectos**, trabajamos con Scrum, siete sprints y 31 historias de usuario.

En **modelos de datos**, diseñamos 15 tablas donde varias instituciones comparten la misma base, pero cada una ve solo lo suyo, gracias a la seguridad por fila.

En **solución de software**, integramos Angular con Supabase y lo publicamos en Vercel, además de una versión en Docker para la demostración.

Y en **pruebas de certificación**, escribimos **370 pruebas automatizadas**: 300 del frontend, 41 del servidor y 29 de la base de datos.

→ Ahora cada uno cuenta cómo esto aporta a su desarrollo profesional.

---

## Diapositiva 7 · Intereses y proyecciones (Marcos 0:30, Vicente 0:30)

**MARCOS:** A mí me tocó la base de datos y el servidor. Casi todas las decisiones difíciles fueron de **seguridad**: cómo evitar que una institución vea los datos de otra, cómo firmar un token, cómo escribir políticas que no se puedan saltar. Eso me confirmó que lo mío es la ciberseguridad. Mi proyección es partir en un **SOC** y avanzar hacia **arquitectura de seguridad**.

**VICENTE:** A mí me tocó el frontend. Lo que más disfruté fue rediseñar las pantallas para el celular y lograr que una misma estructura sirviera para dos roles. Me gusta que alguien entre y entienda qué hacer sin explicárselo. Por eso quiero seguir en **desarrollo frontend y diseño de interfaces**.

→ [Marcos] Veamos ahora cómo está construido.

---

## Diapositiva 8 · Arquitectura (Marcos, 1:10)

La arquitectura tiene cuatro partes.

Primero, los **clientes**: el panel web, el celular del miembro y la pantalla de la entrada. Los tres usan **una sola aplicación Angular** con PrimeNG, que se adapta a cada rol.

Esa aplicación se conecta a **Supabase**, que nos da tres cosas: la **autenticación** con los tres roles, una base de datos **PostgreSQL** con seguridad por fila, y seis **Edge Functions**. Estas funciones son las que firman el QR y lo validan en el servidor.

Por último, el **despliegue**: Vercel para producción y Docker para la demostración local.

Una decisión que quiero destacar: **las reglas de seguridad viven en la base de datos, no en la pantalla**. Así, aunque haya un error en el frontend, no se puede ver información de otra institución.

→ Y estas son las tecnologías con las que lo probamos.

---

## Diapositiva 9 · Tecnologías y pruebas (Marcos, 0:50)

Elegimos el stack en la **primera semana** y no volvimos a discutirlo. En la interfaz, Angular 18, PrimeNG y TypeScript. En el servidor, Supabase, PostgreSQL y Deno. Y para calidad y despliegue, Playwright, pgTAP y Docker.

Para certificar el producto escribimos **300 pruebas del frontend**, **41 del servidor**, **29 de la base de datos** con pgTAP, que verifican el aislamiento entre instituciones, y **un flujo completo de punta a punta** con Playwright. Todas pasan.

→ Veamos ahora cómo nos organizamos para llegar ahí.

---

## Diapositiva 10 · Metodología (Marcos, 0:50)

Trabajamos con **Scrum adaptado a un equipo de dos**.

Armamos un Product Backlog con **31 historias en siete épicas**, las estimamos con **Poker Planning** y las repartimos en sprints de dos semanas, uno por cada hito de la Carta Gantt. Fueron cinco hitos y siete sprints en total.

Una historia no se daba por terminada hasta cumplir sus criterios de aceptación y la Definition of Done.

Esto nos sirvió porque **no teníamos todos los requisitos claros al inicio**. Y toda la documentación queda en el repositorio: la visión del producto, el backlog, la definición de terminado, el diseño con diagramas UML y las actas.

→ Veamos cómo resultó ese plan.

---

## Diapositiva 11 · Planificación original y real (Marcos, 0:50)

El plan original eran **cinco hitos**: la base con inicio de sesión, el registro por QR, el panel en vivo, los reportes, y las pruebas con despliegue. Los cinco se completaron.

Pero hubo **tres cambios** respecto al plan.

El primero fue el **arranque**: llegamos al tercer hito con **dos sprints de atraso**. Lo recuperamos cerrando una historia completa antes de abrir otra.

El segundo: **ampliamos los objetivos**, con ubicación por sede, horarios, asistencia mínima y pantallas para el celular. Eso nos llevó a sumar dos sprints.

Y el tercero: los correos de confirmación **no llegaban**, así que los sacamos del flujo y entregamos una contraseña temporal.

→ De ahí salieron nuestras lecciones.

---

## Diapositiva 12 · Lecciones aprendidas (Marcos 0:30, Vicente 0:30)

**MARCOS:** Lo que más nos costó fue el **arranque lento**. También las políticas de seguridad, que entraban en una recursión al consultar usuarios; lo resolvimos con funciones auxiliares. Y el docente nos observó que los diagramas no estaban en UML, así que los rehicimos.

**VICENTE:** Lo que nos ayudó fue **definir el stack temprano**, repartirnos el trabajo con claridad —Marcos en datos y servidor, yo en las pantallas— y poner la seguridad en la base de datos.

Y aprendimos dos cosas: **cerrar una historia a la vez**, y **probar con un caso real**, porque ahí aparecen requisitos que en septiembre no veíamos.

→ [Vicente] Ahora, la evidencia de lo que construimos.

---

## Diapositiva 13 · Evidencias y aporte individual (Marcos 0:22, Vicente 0:23)

**MARCOS:** En el backend, mi aporte fue el **modelo de datos con seguridad por fila**, las migraciones, la **autenticación por rol**, las **Edge Functions que firman y validan el QR**, los horarios con carga masiva y las pruebas de aislamiento.

**VICENTE:** En el frontend, mi aporte fue el **QR y el panel en vivo**, los reportes por asignatura, el **mapa de sedes con verificación de ubicación**, la asistencia manual con motivo y el rediseño para el celular.

[Juntos, mirando los números] En total: **31 historias, 15 tablas, 6 funciones y 370 pruebas**, todo en el repositorio de GitHub.

→ [Marcos] Y ahora lo vemos funcionando.

---

## Diapositiva 14 · Demostración en vivo (Marcos conduce, Vicente maneja el celular · 8:00)

**Entrada (0:15, Marcos):** Vamos a recorrer cuatro pasos, de dos minutos cada uno, en el entorno de demostración con Docker.

| Paso | Qué se muestra | Quién | Qué decir |
|---|---|---|---|
| 1 · Horarios (2 min) | Administrador carga el horario y el calendario académico | Marcos | "El administrador configura los horarios; en esta pantalla se ven los bloques y el calendario." |
| 2 · QR (2 min) | Responsable inicia la jornada y aparece el QR; abrir también la pantalla de entrada | Marcos | "El responsable inicia la jornada y el código aparece y se renueva solo." |
| 3 · Celular (2 min) | Miembro escanea con el celular y queda registrado | Vicente | "Escaneo, y me confirma al instante. Fíjense que verifica que esté en la sede." |
| 4 · Reportes (2 min) | Reporte de asistencia mínima, exportar a Excel, marcar una asistencia manual con motivo | Marcos | "Y el administrador ve el resumen; si alguien no pudo escanear, se marca a mano y queda el motivo." |

**Antes de empezar:** levantar el Docker, probar el celular, tener a mano el video de respaldo por si falla la red.

---

## Diapositiva 15 · Cierre (Vicente, 0:15)

Registrapp cambia un pase de lista de **cinco a diez minutos** por un escaneo de segundos, y deja los datos listos para consultar. Muchas gracias; quedamos atentos a sus preguntas.

---

# Para las preguntas (20% de la nota)

Respuestas cortas para lo que probablemente pregunte la comisión.

- **¿Qué pasa si alguien le pasa el QR a otro?** El QR se renueva solo y está firmado con vigencia corta; además, si la institución lo exige, se verifica la ubicación en la sede. Y toda marca queda registrada con hora del servidor.
- **¿Qué pasa si el alumno no tiene celular o falla el escaneo?** El responsable lo marca a mano y debe ingresar un motivo, que queda registrado.
- **¿Cómo aseguran que una institución no vea datos de otra?** Con seguridad por fila (RLS) en la base de datos, verificada con 29 pruebas en pgTAP.
- **¿Por qué Supabase y Angular?** Los elegimos la primera semana: Supabase nos dio autenticación, base de datos y funciones en un solo servicio, y Angular con PrimeNG nos permitió construir las pantallas rápido.
- **¿Qué cambiarían?** Probaríamos antes con un caso real y cerraríamos una historia completa antes de abrir otra desde el primer sprint; esa fue nuestra lección del atraso inicial.
- **¿Qué falta o qué sigue?** Probarlo con una institución real y con celulares reales en una red local.
- **¿Quién hizo qué?** Marcos: datos, seguridad, autenticación y Edge Functions. Vicente: pantallas, QR, panel en vivo, reportes, mapa y rediseño para el celular.
- **¿Cómo midieron el 80% de ahorro?** No lo medimos: es una estimación del equipo a partir de un pase de lista de 5 a 10 minutos contra un escaneo de segundos.
