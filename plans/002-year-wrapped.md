# 002 — "Tu año en horas": Wrapped personalizado del año

- **Estado**: Implementado (fases 1–4 y tarjetas 1–10). Pendiente: imagen para
  compartir (§3.3) y enlace desde Ajustes. Decisiones del product owner que
  cambian el plan: ventana del 20-dic al 10-ene, se calcula una sola vez y se
  guarda en `wrapped_YYYY`, y el botón va junto a la campana de novedades.
- **Commit base**: ea1b3d2
- **Fecha**: 2026-12-19
- **Ventana de uso**: del 15-dic al 31-ene (el Wrapped de 2026 se puede abrir ya,
  con datos "hasta hoy", y vuelve a calcularse solo cuando termina el año)

---

## 1. Análisis: qué datos tiene la app

Todo lo que sigue está en `localStorage` (y, con sesión, replicado en Supabase).
El Wrapped se calcula **en el navegador, con los datos del propio usuario**: así
"cada usuario" tiene el suyo sin servidor, sin datos cruzados y funcionando igual
en modo local que con cuenta.

### 1.1 Fichajes (`timeTrackerEntries`) — la materia prima

`TimeEntry` ([time-entry.model.ts](../src/app/models/time-entry.model.ts)):

| Campo | Qué permite sacar |
| --- | --- |
| `startTime` / `endTime` (epoch ms) | Hora de entrada/salida, día de la semana, mes, días trabajados, rachas, madrugones/trasnoches, cruces de medianoche |
| `duration` (ms) | Horas totales, por día/semana/mes, sesión más larga, media por sesión |
| `title` (≤1000, opcional) | "Proyectos"/tareas más frecuentes, % de fichajes con título, palabra del año |
| `description` (≤10000, opcional) | Solo recuento ("escribiste N notas"); **nunca** mostrar texto libre en algo compartible |
| `startedBy { deviceName, browser }` | Dispositivos y navegadores usados, "dónde fichaste más" (solo entradas recientes: es opcional/legacy) |
| `id` | — |

Varios fichajes por día = intervalos; el hueco entre ellos son pausas (comida
incluida: la pausa de comida **no** se guarda como fichaje, solo como hueco).

### 1.2 Calendario de no-trabajo

| Clave | Contenido | Uso en el Wrapped |
| --- | --- | --- |
| `timeTrackerHolidayDates` | `{ personal: string[], public: string[] }` (vacaciones / festivos) | Días de vacaciones disfrutados, mes favorito para vacaciones, puentes, festivos del año |
| `timeTrackerHolidays` | Cupo `{ total, byYear }` | `vacationBalance()` ([vacation-balance.ts](../src/app/utils/vacation-balance.ts)): usados / disponibles / que pasan a enero-febrero |
| `tt.absences` | `Absence { date, kind: sick\|leave\|strike\|other, hours\|null }` | Días/horas de baja, permiso, huelga (con tacto: ver §4) |

### 1.3 Configuración que da contexto (no son "datos del año")

`tt.workdayHours`, `tt.weeklyTargetHours`, `tt.workdays`, `tt.firstDayOfWeek`
→ objetivo y balance vía `ExpectedHoursService`. `tt.companyStartDate` →
antigüedad e hitos del año (`TenureCelebrationService`). `tt.language`,
`tt.themeMode`, `tt.timeFormat` → presentación. Comida, margen/redondeo,
pomodoro, recordatorios → solo "funciones que usas".

### 1.4 Qué NO existe (y limita lo que se puede prometer)

- **Sin histórico de ajustes.** Si la jornada cambió a mitad de año, el balance
  se calcula con la jornada actual (igual que hace hoy `calculateGlobalBalance`).
  Se acepta y se avisa con una nota pequeña en la tarjeta de balance.
- **Pomodoros completados, pausas de comida, redondeos aplicados**: no se
  registran. No hay métricas de pomodoro salvo que se añada un contador (fuera de
  alcance; ver §8).
- **Ediciones**: solo la nube guarda `updated_at`; en local no se sabe qué se
  editó. No se usa.
- **Sin categorías/proyectos formales**: solo `title` libre → se agrupa por título
  normalizado (trim + minúsculas + espacios colapsados).
- **Datos de otros usuarios**: nunca. No hay ranking ni comparativa "top 5 %".

---

## 2. Catálogo de métricas

Todas son funciones puras sobre `(entries, holidays, absences, settings, year, today)`.
Atribución de un fichaje a un día = **día local de `startTime`** (lo mismo que
hace hoy la app). El timer en marcha se ignora.

### A. Volumen
1. **Horas totales del año** + equivalencia amable ("≈ N jornadas", "≈ N películas" no; mantener sobrio: jornadas y semanas).
2. **Días trabajados** (días con ≥1 fichaje) y **días en laborable vs. fin de semana/festivo**.
3. **Media diaria** en días trabajados.
4. **Mes más intenso** y **mes más tranquilo** (horas; mini-gráfico de 12 barras).
5. **Semana récord** (semana con más horas, respetando `tt.firstDayOfWeek`).
6. **Día récord** (día con más horas).

### B. Ritmo y hábitos
7. **Hora media de entrada** (mediana del primer `startTime` del día) y **de salida** (mediana del último `endTime`).
8. **Día de la semana favorito** (más horas medias).
9. **Mapa de calor día × hora** (7 × 24, minutos trabajados por franja): la tarjeta "estrella" visual.
10. **Madrugón del año** (entrada más temprana) y **trasnoche del año** (salida más tardía).
11. **Sesión más larga** sin parar y **media de intervalos por día**.
12. **Racha más larga** de laborables seguidos fichando (los festivos/vacaciones/ausencias no rompen la racha).
13. **Regularidad**: desviación típica de las horas diarias en laborables → base del arquetipo "Metrónomo".

### C. Balance y objetivo
14. **Horas esperadas del año** (`ExpectedHoursService.inRange(1-ene, min(hoy, 31-dic))`) vs. trabajadas → **balance del año** (no el global histórico).
15. **Semanas en las que llegaste al objetivo** (`tt.weeklyTargetHours`), % del total.
16. **Horas extra en fin de semana/festivo** (si las hay; tono neutro, no celebratorio).

### D. Tiempo libre
17. **Días de vacaciones disfrutados**, mes con más vacaciones, **puente más largo** (bloque de días no laborables consecutivos incluyendo festivos y fines de semana).
18. **Festivos del año** que cayeron en laborable.
19. **Días que pasan al año siguiente** (`vacationBalance(...).ownLeft` si > 0) → "te quedan N días hasta fin de febrero".
20. **Ausencias**: solo recuento total de días/horas por tipo, en una tarjeta opcional y nunca en la imagen compartible.

### E. Tareas (si hay títulos)
21. **Top 5 títulos** por horas y por número de fichajes.
22. **% de fichajes con título** (si < 20 %, se omite la sección E entera).
23. **Tarea nueva del año**: título con más horas cuyo primer uso es de este año.

### F. Hitos y contexto
24. **Aniversario en la empresa** si cae en el año (reutiliza `reachedMilestones` de `TenureCelebrationService`).
25. **Primer fichaje del año** (fecha y hora) y **último**.
26. **Dispositivos**: nº de dispositivos distintos y el más usado (solo si `startedBy` cubre ≥ 50 % de los fichajes).

### G. Arquetipo (la "personalidad" del año)

Reglas deterministas, ordenadas; gana la primera que se cumple (y se enseñan
1–2 "rasgos secundarios"). Umbrales en un único objeto para poder ajustarlos:

| Arquetipo | Regla (orientativa) |
| --- | --- |
| **Madrugador/a** | mediana de entrada < 08:00 |
| **Búho** | mediana de salida > 19:30 o ≥ 15 días con salida > 21:00 |
| **Metrónomo** | desviación típica diaria < 0,5 h y ≥ 80 % de días dentro de ±15 min de la jornada |
| **Maratoniano/a** | media de sesión > 3 h |
| **Malabarista** | ≥ 4 intervalos/día de media |
| **Equilibrista** | balance del año entre −5 h y +5 h y ≥ 80 % de semanas en objetivo |
| **Explorador/a** | ≥ 10 títulos distintos con > 5 h cada uno |
| **Constante** (fallback) | — |

Cada arquetipo: nombre + frase + icono SVG propio, en los 3 idiomas.

**Umbral mínimo de datos**: < 20 días trabajados en el año → no se ofrece el
Wrapped (se muestra "vuelve el año que viene" solo si el usuario lo abre a mano).

---

## 3. Experiencia (UX)

### 3.1 Descubrimiento
- Del **15-dic al 31-ene**, un chip discreto en `dashboard-nav` ("Tu 2026") con
  punto de "nuevo" hasta que se abre una vez — mismo patrón que release notes.
- En enero, el año mostrado es el anterior (completo). Del 15 al 31 de diciembre,
  el año en curso con la etiqueta "hasta hoy".
- Siempre accesible desde Ajustes → Datos → "Ver mi resumen de AAAA" (también fuera
  de la ventana, para años anteriores con datos: selector de año).

### 3.2 Formato: historias a pantalla completa
Modal de pantalla completa (móvil: 100 dvh; escritorio: tarjeta 9:16 centrada)
con 8–10 tarjetas, barra de progreso segmentada arriba, tocar derecha/izquierda
o flechas del teclado para avanzar/retroceder, `Esc` para cerrar. **Sin
autoavance** (cansa y es un problema de accesibilidad); las tarjetas se omiten si
no tienen datos.

Orden propuesto:
1. **Portada** — "Tu 2026 en horas" + nombre del año.
2. **Horas totales** — número grande + días trabajados.
3. **Tu año mes a mes** — 12 barras, mes récord resaltado.
4. **Tu ritmo** — hora media de entrada/salida + día favorito.
5. **Mapa de calor** semanal.
6. **Récords** — día, semana, sesión más larga, racha.
7. **Balance** — esperado vs. trabajado, semanas en objetivo.
8. **Desconexión** — vacaciones, puente más largo, días que te quedan.
9. **Tus tareas** (si aplica) — top 5.
10. **Tu arquetipo** — tarjeta final + botones *Compartir imagen* / *Cerrar*.

### 3.3 Compartir
- Botón que genera un **PNG 1080×1920** de la tarjeta resumen (arquetipo + 4
  cifras: horas, días, racha, mes récord) con `<canvas>` dibujado a mano — sin
  librerías (CSP solo permite scripts de `'self'`; no hace falta nada externo).
- `navigator.share({ files })` si existe; si no, descarga con el helper de
  [download.ts](../src/app/utils/download.ts).
- La imagen **nunca** incluye títulos, descripciones, ausencias ni dispositivos.
  Selector opcional "mostrar mis tareas" desactivado por defecto.

### 3.4 Movimiento (respetando las reglas de CLAUDE.md)
- Abrir/cerrar: `tt-backdrop` + `tt-modal`, salida con `animate.leave="tt-leave"`.
- Cambio de tarjeta: deslizamiento horizontal 220 ms `--ease-in-out` (solo
  `transform`/`opacity`); avanzar con teclado = **sin animación**.
- Cifras grandes: aparición con `appEnter` preset `pop`; **no** contadores que
  suben número a número (contenido que cambia cada frame).
- Barras de meses: crecen con `scaleY` y `--ease-out`, escalonadas 30 ms.
- `prefers-reduced-motion`: solo fundidos.

---

## 4. Privacidad y tono

- Cálculo 100 % local; nada nuevo viaja a Supabase ni a terceros.
- Ausencias (bajas, huelgas) solo en una tarjeta propia, redactada en neutro
  ("N días de ausencia"), y omitible con un interruptor "no mostrar ausencias".
- Nada de culpabilizar: un balance negativo se cuenta como dato, no como fallo;
  las horas en fin de semana no se "celebran".
- Sin comparativas con otros usuarios.

---

## 5. Arquitectura

```
src/app/features/wrapped/
  core/                      # TS puro, sin Angular → testeable a fondo
    wrapped.model.ts         # YearWrapped { year, partial, totals, months[12], heatmap[7][24], records, balance, timeOff, tasks?, archetype, ... }
    wrapped-compute.ts       # computeYearWrapped(input): YearWrapped
    wrapped-archetype.ts     # reglas + umbrales
    wrapped-day-index.ts     # agrupa fichajes por día local, recorta al año
  state/
    wrapped.service.ts       # reúne entradas/festivos/ausencias/settings, memoiza por (año, revisión de datos), decide si se ofrece
  ui/
    wrapped-modal.ts         # contenedor de historias, navegación, foco
    cards/*.ts               # una tarjeta por componente, solo presentación
    wrapped-share.ts         # dibujo en canvas + share/download
```

- `computeYearWrapped` recibe una función `expectedForDate(date) => number`
  (inyectada desde `ExpectedHoursService.forDate`) para no duplicar la lógica de
  festivos/ausencias (regla de CLAUDE.md "Horas esperadas").
- Horas de reloj siempre con `formatClockTime` / pipe `clockTime`; duraciones con
  `formatDuration` / `formatHoursToTime`.
- Carga diferida: el modal se importa con `@defer` o `import()` dinámico para no
  engordar el bundle inicial.
- Coste: un año ≈ 2–5 k fichajes → cálculo en un recorrido, < 20 ms. Sin Worker.

### Persistencia
- `tt.wrapped.seen` = `string[]` de años ya vistos. Es estado de vista como
  `release-notes-*`: **no** va en `KNOWN_STORAGE_KEYS` (ni backup ni nube).
  Documentarlo en la lista de "Qué NO se incluye" de CLAUDE.md. Consecuencia
  aceptada: en otro dispositivo el chip vuelve a salir como nuevo.
- Preferencias del Wrapped (p. ej. "no mostrar ausencias", "ocultar el chip"):
  si se añaden, **sí** son configuración → registrarlas en `KNOWN_STORAGE_KEYS`
  con `reloadFromStorage()` y `refreshAll()` (§Persistencia de CLAUDE.md).
- Modo lector (sin mutex): el Wrapped es solo lectura, funciona igual. Marcar
  "visto" es estado local, no pasa por `access.guard()`.

### i18n
Todas las cadenas en `en.ts`, `es.ts`, `ca.ts` (prefijo `wrapped.*`). Plurales
con parámetros (`{days}`, `{hours}`). Nombres de mes/día con `Intl.DateTimeFormat`
según `tt.language`.

---

## 6. Fases de implementación

| Fase | Entregable | Tamaño |
| --- | --- | --- |
| **1. Núcleo** | `core/` completo + specs (años bisiestos, cruce de medianoche, cambio de hora DST, año sin datos, fichajes de otro año, festivos que no rompen la racha, umbrales de arquetipo) | M |
| **2. Servicio** | `wrapped.service.ts`: ventana de fechas, umbral de 20 días, memo por año, `tt.wrapped.seen` | S |
| **3. Historias** | Modal + 10 tarjetas + navegación teclado/toque + a11y (foco atrapado, `aria-live` en el contador de tarjeta, contraste en modo oscuro) | L |
| **4. Entrada** | Chip en `dashboard-nav` y enlace en Ajustes → Datos | S |
| **5. Compartir** | Canvas PNG + `navigator.share`/descarga | M |
| **6. Pulido** | Textos en 3 idiomas revisados, movimiento, pruebas en móvil, release notes | S |

MVP para llegar a fin de año: fases 1–4 con tarjetas 1, 2, 3, 4, 6, 7, 8, 10.
Mapa de calor, tareas y compartir pueden llegar en enero (la ventana dura hasta el 31).

---

## 7. Verificación

- `npm test`: specs de `core/` con fixtures de un año sintético (incluye el año
  real anonimizado de un backup propio, si el dueño lo aporta).
- `npx tsc --noEmit -p tsconfig.app.json` y `npm run build` (falla si falta una
  clave i18n).
- Navegador: abrir con datos reales, cambiar idioma/tema/12h-24h en vivo,
  `prefers-reduced-motion`, viewport móvil, modo lector con sesión.

---

## 8. Fuera de alcance / ideas futuras

- Contador de pomodoros completados (nueva clave `tt.pomodoro.stats`, que sí sería
  dato y por tanto exportable).
- Histórico de jornada para balances exactos cuando cambia el contrato.
- Wrapped generado en servidor o comparativas entre usuarios: descartado por
  privacidad y porque la app es local-first.

## Decisiones abiertas para el product owner

1. ¿Nombre? ("Tu año en horas", "Resumen 2026", "Wrapped").
2. ¿Se muestra la tarjeta de ausencias por defecto o solo si el usuario la activa?
3. ¿Compartir imagen entra en el MVP de diciembre o en enero?
