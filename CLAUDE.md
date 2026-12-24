# CLAUDE.md

Local-first time tracker (Angular 21, standalone components, signals). All state
lives in the browser's `localStorage`. Optionally, a signed-in user syncs it with
a Supabase project (see "Sync con Supabase"): then the cloud is the source of
truth, `localStorage` is the working copy, and only one instance at a time (the
holder of the edit lock) may write. Without a session the app is 100% local.

## Persistencia y export/import (IMPORTANTE)

**Toda configuración nueva debe poder exportarse e importarse.** Cuando añadas un
ajuste o preferencia que se guarde en `localStorage`:

1. **Registra su clave** en `KNOWN_STORAGE_KEYS` en
   [src/app/services/time-entry.ts](src/app/services/time-entry.ts). Esa lista es
   la única fuente de verdad que usan `exportAll()`, `importAll()` y `resetAll()`.
   Si la clave no está en la lista, el ajuste **no** viaja en el backup y **no** se
   borra al hacer reset.
2. **Asegura que se aplique en vivo tras importar.** El import escribe en
   `localStorage` y luego llama a `refreshAll()` en
   [data-section.ts](src/app/components/settings-modal/sections/data-section.ts).
   El servicio dueño de la clave debe exponer un `reloadFromStorage()` (o
   equivalente) que reestablezca sus signals desde `localStorage`, y `refreshAll()`
   debe invocarlo. Si no, la clave se importa pero la UI no cambia hasta recargar
   la página.
3. **Convención de claves:** los ajustes nuevos usan el prefijo `tt.`
   (p. ej. `tt.companyStartDate`). Hay claves antiguas con prefijo `timeTracker*`
   que se mantienen por compatibilidad.
4. **Nube:** una clave de `KNOWN_STORAGE_KEYS` viaja también a Supabase
   (`CLOUD_SETTING_KEYS`, tabla `user_settings`) sin hacer nada más: el motor
   detecta cambios comparando contra una "sombra". Si el ajuste se guarda
   **fuera** del modal de ajustes, llama a `CloudOutboxService.requestSettingsScan()`
   tras escribirlo para que suba al momento (si no, sube en ≤30 s).

**Qué SÍ se incluye:** datos (fichajes, festivos, ausencias `tt.absences`) y todas las preferencias del
usuario (jornada, comida, redondeo, pomodoro, recordatorio, calendario, idioma,
tema, antigüedad y sus felicitaciones…).

**Qué NO se incluye (estado de vista / interno, no es configuración):** el periodo
del gráfico y su modo (`monthlyChart.period`, `monthlyChart.mode`), el seguimiento de release notes
(`release-notes-*`) y el estado en memoria de pestañas.

**Claves locales del dispositivo (nunca en backup ni en la nube):** `tt.deviceId`,
`tt.lastExportAt` (fecha del último export, para el aviso de backup),
`tt.alerts.fired` (avisos de jornada ya mostrados hoy), el resumen del año
`wrapped_YYYY` y `tt.wrapped.autoShown` (ver "Resumen del año"), y todo
`tt.cloud.*` (config del proyecto, sesión, outbox, filas rechazadas, backup de
cambios descartados al perder el mutex, cursores, sombra y dueño de la caché). `timeTrackerPomodoroState` sí va en el backup, pero no a la
nube (es estado en ejecución).

## Sync con Supabase

Código en [src/app/services/cloud/](src/app/services/cloud/); SQL y guía de
administración en [supabase/](supabase/README.md).

- **La app necesita internet.** No hay modo offline soportado: `public/sw.js`
  no cachea nada (solo existe para que sea instalable) y no hay que prometer lo
  contrario en la UI ni en la documentación. Si una pestaña abierta pierde la
  red, usa la copia local y lo que dependa de Supabase avisa de que no hay
  conexión (`cloud.state.offline`, `cloud.err.network`).
- **Con sesión, la nube es la verdad;** `localStorage` es la copia que lee la UI.
  Las mutaciones pasan por
  `saveEntries`/`saveRunningEntry` de `TimeEntryService`, que calculan el diff y lo
  encolan en `CloudOutboxService` (`tt.cloud.outbox`, persistente, coalescido por
  `id`/clave). `CloudSyncService` lo sube (upsert; borrados = tombstone
  `deleted = true`) y trae cambios incrementales por `updated_at` (cursor),
  disparados por Realtime, foco, `online` y un tick de 30 s.
- **Mutex de edición (migración 0004):** solo UNA instancia (pestaña) por cuenta
  escribe. Cada pestaña tiene un id aleatorio (`CloudLockService.instanceId`) y
  llama a `claim_lock()` cada minuto: quien lo tiene renueva `heartbeat_at`; el
  resto solo lo coge si lleva 2 min sin renovarse. Es un único
  `INSERT … ON CONFLICT DO UPDATE … WHERE` con el `now()` del servidor: sin
  carreras ni dependencia del reloj del dispositivo. Al cerrar (`pagehide`, si
  no queda nada por subir) se libera con un `fetch` `keepalive`. "Tomar el
  control" lo fuerza. **Fencing:** cada fila subida lleva `writer_instance` y el
  trigger `tt_require_lock` la rechaza (`TT409`) si esa instancia no es la
  dueña, así una pestaña congelada que despierta no pisa nada.
  **Pestañas del mismo navegador** comparten `localStorage` (y la outbox): cada
  instancia mantiene un Web Lock `tt.instance.<id>` mientras está abierta, y si
  el dueño del mutex es otra pestaña abierta aquí (`CloudLockService.isOpenHere`)
  la lectora no descarta la cola ni recarga desde la nube. Al tomar el mutex
  desde lector, lo que quede en la cola se guarda en `tt.cloud.discarded` antes
  de recargar.
- **Solo lectura:** `WriteAccessService` (sin dependencias) dice si se puede
  escribir: `local` (sin cuenta), `checking`, `holder` o `reader`. **Todo servicio
  que escriba datos debe llamar a `access.guard()` antes** (ya lo hacen
  `TimeEntryService`, festivos, calendario, `SettingsDraftService.apply()` y
  `setCompanyStartDate`). El lector no sube ajustes; lo que retoque en local
  (tema, idioma…) se sustituye por lo de la nube cuando toma el mutex.
- **Sin conexión (no soportado, best effort), el dueño sigue editando** (y un arranque sin respuesta del
  servidor cuenta como dueño). Si al reconectar otro tiene el mutex, gana la
  nube: los cambios sin subir se descartan, antes se guarda un export completo
  en `tt.cloud.discarded` (aviso con botón de descarga) y la copia local se
  reemplaza por la de la nube (`replaceLocalWithCloud`).
- **Merge por `id`** en el pull incremental: lógica pura y testeada en
  [cloud-sync.logic.ts](src/app/services/cloud/cloud-sync.logic.ts). Una operación
  local pendiente gana a la remota; si no, gana la remota. Si la outbox cambia
  mientras un pull espera respuesta (`CloudOutboxService.revision()`, contador
  `tt.cloud.outboxRev` compartido entre pestañas), la respuesta se descarta y se
  repite el pull: podría ser anterior a un push ya confirmado.
- **Encolar ≠ empujar:** la outbox encola siempre que la caché esté vinculada a
  una cuenta (`tt.cloud.ownerUserId`), haya sesión o no (sesión caducada, esquema
  pendiente de migración, arranque antes de restaurar la sesión). Solo el
  *push* depende de que el sync esté activo y de tener el mutex. Sin sesión y con
  datos vinculados, el estado es `reauth` (aviso en el indicador y en Ajustes → Nube).
- **Aplicar datos remotos no re-encola:** usa `TimeEntryService.applyRemoteState()`
  o escribe `localStorage` + `DataRefreshService.refreshAll()`. No llames a
  `saveEntries` con datos que vienen de la nube.
- **Timer compartido:** una fila con `end_time is null`, única por usuario (índice
  parcial). Lo para quien tenga el mutex, sea cual sea el dispositivo que lo
  arrancó (`started_by` es informativo).
- **Primera conexión** de un dispositivo con datos que no están vinculados a esa
  cuenta: nunca se mezclan, el usuario elige **nube → local** o **local → nube**
  (este último borra en la nube lo que no esté en local). Si otro tiene el
  mutex, solo se ofrece nube → local. Si los datos son de otra cuenta
  (`tt.cloud.ownerUserId`, o tras un logout `tt.cloud.lastOwnerUserId`) se avisa.
  Logout hace un último pull (la copia local queda igual que la nube), libera el
  mutex y limpia la vinculación, así que volver a entrar pregunta otra vez.
- **Filas inválidas:** si Postgres rechaza una fila por sus datos o porque su `id`
  es de otra cuenta (RLS, `isRowRejection`), sale de la cola a `tt.cloud.rejected`
  en vez de bloquear el resto. Un 42501 "permission denied" (sin sesión) NO.
  Esas entradas se quedan en local también cuando el cambio de mutex recarga la
  copia de la nube (`replaceLocalWithCloud` con `lockChange`), y salen de la lista
  cuando el servidor acepta su fila (editada o borrada). Si esa recarga va a
  quitar algo sin subir o que solo existe en local, antes se guarda el backup en
  `tt.cloud.discarded`. Los inputs de título/descripción limitan a 1000/10000
  caracteres, igual que los CHECK de la 0003.
- **Trabajo en vuelo:** `pull`/`flush`/`connect` capturan `epoch` (sube en
  `deactivate`) y descartan su resultado si cambió: nada escribe en la caché tras
  cerrar sesión. `signOut` espera al flush en curso.
- **Validación:** la migración 0003 añade CHECKs (tiempos, longitudes); los
  tombstones están exentos. El import de backups filtra con `isValidTimeEntry`.
- **Backup:** `.github/workflows/supabase-backup.yml` (semanal, cifrado con gpg).
- Un fichaje cerrado nunca vuelve a "en marcha" en la nube (trigger
  `tt_keep_closed`, migración 0002).
- **CSP:** `vercel.json` solo permite `*.supabase.co` en `connect-src` y scripts
  de `'self'` (nada de `<script>` inline ni `onload=` en `index.html`).
- Con sesión: **reset deshabilitado**. **Import = merge** hacia la cuenta con
  sesión o con la caché vinculada (solo con el mutex). Un reset sin sesión llama a
  `CloudSyncService.forgetLocalData()` (desvincula y descarta la outbox).
- **Migraciones:** cada cambio de esquema es un nuevo `supabase/migrations/000N_*.sql`
  que sube `public.schema_version()`; registra el fichero en
  [cloud-schema.ts](src/app/services/cloud/cloud-schema.ts) y sube
  `CLOUD_SCHEMA_VERSION`. Los `.sql` se empaquetan como texto (`loader` en
  `angular.json`) para el botón "Copiar SQL".
- No hay registro desde la app: los usuarios los crea el admin en el dashboard.

## Internacionalización

Tres idiomas (`en`, `es`, `ca`) en
[src/app/i18n/translations/](src/app/i18n/translations/). `en.ts` define
`TranslationKey`, así que **cada clave nueva debe añadirse a los tres diccionarios**
o el build falla. Uso en plantilla: `{{ 'clave' | t }}`; admite parámetros con
`{{ 'clave' | t: { years: 5 } }}` interpolando `{years}`.

## Formato de hora (12h / 24h)

El ajuste `tt.timeFormat` (`SettingsService.timeFormat()`, valores `'12h'`/`'24h'`)
gobierna cómo se muestra **cualquier hora de reloj** (hora del día), nunca las
duraciones/temporizadores (esos usan `formatDuration`/`formatHoursToTime`).

**Cuando muestres o edites una hora de reloj nueva, no la formatees a mano.** Usa
los helpers centralizados de [src/app/utils/format.ts](src/app/utils/format.ts):

- **En plantilla:** `{{ valor | clockTime }}`
  ([ClockTimePipe](src/app/pipes/clock-time.pipe.ts), impuro, lee el signal).
- **En TypeScript:** `formatClockTime(valor, this.settings.timeFormat())`.
- **Para editar horas y fechas** usa los pickers propios de
  [src/app/shared/datetime/](src/app/shared/datetime/), no un `<input type="time|date">`
  ni una librería: `app-time-field` (valor `"HH:mm"`), `app-date-time-field`
  (`Date`) y `app-date-field` (ISO `"yyyy-MM-dd"`). Admiten `[value]` +
  `(valueChange)` o formularios de Angular, y siempre se puede escribir a mano.
  Por defecto siguen `SettingsService.timeFormat()`; dentro del modal de ajustes
  pasa `[format]="draft.timeFormat()"` para que el cambio se vea en vivo.
  La lógica está separada de la vista: `core/` (TS puro: parseo, pasos,
  rejilla del mes), `state/` (controladores con signals, testeados) y `ui/`
  (plantillas). Cambiar el aspecto no toca `core/` ni `state/`.

El almacenamiento interno de horas sigue en `"HH:mm"` 24h; el ajuste solo afecta a
la presentación.

## Horas esperadas (festivos y ausencias)

Cualquier objetivo, balance o línea de "esperado" sale de
[ExpectedHoursService](src/app/services/expected-hours.service.ts): jornada en
laborables, 0 en festivos/vacaciones, menos las horas de una **ausencia**
(baja, permiso, huelga…; [AbsenceService](src/app/services/absence.service.ts),
un día completo o N horas, no gasta vacaciones). No recalcules a mano con
`getWeekdayHolidaysInRange`.

**Cupo de vacaciones por año** (`timeTrackerHolidays` = `{ total, byYear }`, lógica pura en
[vacation-balance.ts](src/app/utils/vacation-balance.ts)): un año sin valor propio hereda el
anterior más cercano; editar un año no toca los previos. Lo que sobra de un año pasa al
siguiente hasta fin de febrero (enero-febrero gastan primero lo arrastrado; no se encadena).

## Resumen del año (wrapped)

Del **20 de diciembre al 10 de enero** se ofrece el resumen del año (el día de
inicio es `WRAPPED_START_DAY` en `utils/wrapped.ts`)
([WrappedService](src/app/services/wrapped.service.ts), cálculo puro y testeado en
[utils/wrapped.ts](src/app/utils/wrapped.ts), modal en
[wrapped-modal/](src/app/components/wrapped-modal/)).

- Se calcula **una sola vez** (primer arranque del periodo con ≥ 20 días
  trabajados, con datos hasta el día anterior) y se guarda en `wrapped_YYYY`.
  Las cargas siguientes lo leen tal cual: no se recalcula aunque cambien los
  fichajes. Es caché del dispositivo: no va en backup ni en la nube; el reset la
  borra y un cambio de cuenta (`owner`) la invalida.
- Se abre solo **la primera vez** (`tt.wrapped.autoShown` = año) y antes que las
  release notes (`WrappedService.deciding()`); después, con el botón de la barra.
- Se guarda en datos neutros (números, fechas ISO, minutos del día): el idioma y
  el formato 12h/24h se aplican al mostrarlo.
- **Cálculos:** la media diaria es sobre los laborables trabajados (lo fichado en
  fin de semana o festivo suma al balance, no a la media). El balance cuenta lo
  esperado desde el 1 de enero o desde el primer fichaje si es posterior, igual
  que el saldo del dashboard. Las tarjetas explican ambos cálculos.
- **Si cambias el cálculo, sube `WRAPPED_VERSION`:** los resúmenes guardados de
  otra versión se descartan y se recalculan en la siguiente carga.
- `?wrapped` (o `?wrapped=2025`) lo previsualiza en cualquier fecha, sin mínimo
  de días y sin guardar nada.
- Estilos en `wrapped-modal.css` (global, clases `wr-*`): como estilos del
  componente superaba el presupuesto de 4 kB.

## Tema oscuro

Se activa con la clase `dark` en `<html>` (via `ThemeService`). En vez de anotar
cada plantilla con variantes `dark:`, [src/styles.css](src/styles.css) reescribe el
conjunto de utilidades Tailwind que usa la app. Si usas clases estándar
(`bg-white/95`, `bg-slate-900/40`, `text-slate-800`…) el modo oscuro funciona solo.

## Animaciones

Tailwind + CSS + Web Animations API; `gsap` solo para lo que CSS no resuelve bien
(hoy, el pomodoro, el progreso diario y semanal, el calendario, el gráfico, la antigüedad y los modales). Reutiliza esto en vez de
inventar curvas o duraciones nuevas:

- **Curvas** (tokens en [src/styles.css](src/styles.css), en Tailwind como
  `ease-out` / `ease-in-out` / `ease-drawer`): entrar/salir y pulsar →
  `--ease-out`; mover por pantalla → `--ease-in-out`; cajones → `--ease-drawer`;
  rebote juguetón en hover (solo al entrar, nunca al salir) → `--ease-bounce`
  (`ease-bounce`, barras del progreso semanal). Hover/color: la curva por
  defecto de Tailwind. Nada de `ease-in` ni de
  `transition-all` (usa `transition`, `transition-colors`, `transition-transform`).
- **Duraciones:** UI < 300 ms (pulsar ~150, popover/modal 150–200, salida más
  corta que la entrada). Pulsar: `active:scale-95` en botones pequeños,
  `active:scale-[0.97]` en los grandes, `0.98` en tarjetas enteras.
- **Solo `transform`/`opacity`** para lo que se repinta a menudo (las barras y el
  "depósito" se actualizan cada segundo con el timer).
- **Modales** (GSAP, [modal-motion.ts](src/app/shared/modal-motion.ts)): en el
  nodo que se añade y elimina, `(animate.enter)="modalEnter($event)"` y
  `(animate.leave)="modalLeave($event)"`; dentro, `.tt-backdrop` funde y
  `.tt-modal` sube con un rebote leve (mayor con `.tt-celebrate`). Entrada 360 ms,
  salida 180 ms. Con teclado es instantáneo; con movimiento reducido, fundido.
- **Popovers / banners:** clases `tt-popover` (+ `origin-*` hacia su disparador),
  `tt-banner-top|bottom`. Para la salida, `animate.leave="tt-leave"` **en el nodo
  que se elimina**: la raíz del `@if` o el host del componente en la plantilla del
  padre (Angular solo anima la salida del nodo raíz eliminado, no de sus
  descendientes).
- **Tarjeta de dos modos** (timer ⇄ añadir intervalo): las caras se deslizan en
  horizontal como dos páginas contiguas (timer a la izquierda), 280 ms con
  `--ease-in-out`, clases `tt-slide-in-next|prev` / `tt-slide-out-next|prev` y
  `tt-slide-clip` en la tarjeta (ver `toggleTimerPanel()` en `dashboard.ts`). Un
  clic durante el deslizamiento espera a que acabe. Solo al hacer clic: el atajo de
  teclado cambia de cara al instante.
- **Pomodoro** (GSAP): la tarjeta se llena de agua
  según avanza la sesión (coral en trabajo, verde en descanso). Tres piezas en
  [pomodoro-timer/](src/app/components/pomodoro-timer/): `tide.ts` (simulación:
  muelle de nivel, superficie y gotas, pintada como `clip-path` sobre una copia
  `inert` de colores invertidos), `pomodoro-motion.ts` (motor sin Angular:
  `start`, `pause`, `reset`, `tick`, `changeMode`, `complete`, `advance`,
  `resume`) y el componente con el estado, que nunca depende de que termine una
  animación. Con teclado (`event.detail === 0`) las acciones son instantáneas
  (`motion.instantly`); con movimiento reducido, fundido.
- **Progreso diario** (GSAP): la jornada es un montón macizo de cuentas, una por
  cada 3 min trabajados; el objetivo del día llena la tarjeta y cada hora tiene su
  tono (azul → violeta). Con el timer en marcha, la cuenta actual crece dentro del
  montón encendida en naranja; al completarse se enfría y cae la siguiente; al parar
  se apaga donde está. Al llegar al objetivo, una onda esmeralda sale de la última. En
  [daily-summary/](src/app/components/daily-summary/): `bead-pile.ts` (física pura,
  testeada), `pile-body.ts` (relleno entre cuentas: cuellos y huecos, geometría pura,
  testeada; se encoge a cero al separarse para que el contorno nunca salte),
  `daily-motion.ts` (motor sin Angular, pinta en `<canvas>`; recibe el
  estado con `update()` cada segundo y anima solo la diferencia) y el componente,
  que dibuja el texto dos veces: la copia blanca (`inert`) se recorta al montón.
  Colores en `daily-summary.css`. Un cambio provocado con el teclado o con
  movimiento reducido salta al reposo (`settle()`). `?daily` reproduce una jornada
  entera en 45 s, sin guardar nada. No animes con GSAP elementos ocultos
  (`display: none`, vistas de móvil): los puede dejar desordenados en el DOM.
- **Progreso semanal** (GSAP): el diseño de barras de siempre, con gestos en
  [week-motion.ts](src/app/components/weekly-summary/week-motion.ts): las barras
  suben al cargar, rebotan al pasar el ratón (y sus vecinas), al empezar/parar y
  al cubrir un día; al cubrir la semana las recorre una ola. GSAP solo mueve el
  envoltorio `[data-bar]`; la altura (dato) la pone la plantilla. Las horas de más
  de cada día son una barra aparte sobre la completa, separada 2px. Con el timer
  en marcha, la barra superior de hoy hierve; con el ratón encima hierve con fuerza,
  y cualquier otra barra suda (`week-mood.ts`, un `<canvas>` por barra dentro del
  envoltorio). Teclado: sin movimiento.
- **Hervor y sudor** (progreso semanal y gráfico): una sola implementación en
  [bar-mood.ts](src/app/shared/bar-mood.ts) (simulación pura, testeada) y
  [bar-mood-paint.ts](src/app/shared/bar-mood-paint.ts) (cómo se pinta). Solo se
  repintan las barras con algo encima, y nada si la tarjeta no está a la vista.
  Movimiento reducido: ni hierven ni sudan.
- **Calendario** (GSAP): un planificador de pared metálico. El número está impreso y
  nunca se mueve; cada día marcado es un imán (`[data-magnet]`) que lleva su propia
  copia del número. Al marcar cae y se pega, empuja a los que toca y atrae a los
  cercanos; al quitar se despega. Con ratón, la "mano" lleva un imán translúcido del tipo
  elegido y, con el editor de ausencia abierto, espera sobre el día. Completar una
  semana de lunes a viernes la hace saltar desde el último día. Los años son páginas
  contiguas (el siguiente entra por la derecha). En
  [compact-holiday-calendar/](src/app/components/compact-holiday-calendar/):
  `magnet-board.ts` (física pura, testeada), `magnet-motion.ts` (motor sin Angular:
  recibe el estado con `sync()` tras cada render y anima solo la diferencia) y el
  componente. Solo caen los imanes a la vista. Teclado: instantáneo; movimiento
  reducido: fundido. Antes de cambiar `year()` llama a `motion.leaveYear(dirección)`.
- **Gráfico** (GSAP): cada fichaje es un bloque de tiempo, con el mismo grosor en
  los dos modos. En "intervalos" flota a su hora; en "horas" cae y se apila: lo
  alto del montón es exactamente lo trabajado. Sin líneas: el objetivo de cada día
  es una marca ámbar sobre su montón (tenue si es futuro o anterior al primer
  fichaje) y el montón pasa de índigo a verde, de abajo arriba, si lo alcanza
  (tokens `--tt-chart-short|done|live|mark`, en hex). La barra del periodo que se
  está contando es naranja y hierve como la del progreso semanal; con el ratón
  encima hierve con fuerza, y cualquier otra barra suda. Al cambiar de modo o periodo, los
  mismos bloques (misma `key`) van a su nuevo sitio en una ola que nace en el botón
  pulsado; las flechas pasan de página y los montones se inclinan por inercia. En
  [monthly-chart/](src/app/components/monthly-chart/): `chart-blocks.ts` (fichajes →
  bloques, puro, testeado), `block-board.ts` (física pura, testeada),
  `chart-motion.ts` (motor sin Angular: `sync(escena, ejes, cambio)` tras cada
  actualización de Chart.js; sin `cambio` solo se mueve la diferencia) y el
  componente. Chart.js pone los ejes y qué dato hay bajo el ratón (sus barras son
  transparentes); el tooltip es un popover HTML sobre la barra (`chart-tooltip.ts`)
  y el eje de horas tiene ancho fijo (`HOURS_AXIS_WIDTH`) para que nada se desplace en
  horizontal al cambiar de modo. Teclado: instantáneo; movimiento reducido: fundido.
- **Antigüedad en la empresa** (GSAP): un cielo con **una constelación real por año**
  (hasta 50, de la más a la menos reconocible). En reposo la tarjeta es la de siempre;
  con el ratón encima cae la noche desde donde entró el puntero, se encienden del año más
  antiguo al actual y al salir amanece más rápido. Los 6 últimos años van grandes; los
  anteriores, pequeños y tenues al fondo. La del año en curso solo tiene encendidas las
  estrellas de los meses cumplidos. Señalar una muestra su nombre y su año. **Clic** (o toque,
  o Intro): el mismo cielo a pantalla completa (`sky-panorama.ts`), con el nombre y el año de
  cada constelación. La ventana nace en la tarjeta y cada estrella viaja a su nuevo sitio; se
  cierra por el mismo camino con otro clic en cualquier punto, la cruz o Escape. Tras un toque la
  tarjeta está de día, así que la noche cae desde el dedo. Con teclado es instantáneo;
  movimiento reducido: fundido.
  Paleta plana: un violeta liso (`--tt-night`), estrellas blancas y líneas violeta; el halo
  solo aparece al encenderse, al señalar y al celebrar.
  Piezas comunes en [shared/sky/](src/app/shared/sky/): `constellations.ts` (catálogo),
  `sky-layout.ts` (reparto) y `sky.ts` (simulación), puros y testeados, y `sky-paint.ts`
  (canvas). Motores sin Angular: `tenure-motion.ts` (tarjeta; el estado llega con
  `update()`; `hold()`/`snapshot()`/`land()`/`release()` son el relevo con la pantalla
  completa), `panorama-motion.ts` (pantalla completa: un solo valor, `grown`, de 0 = tarjeta a
  1 = ventana, del que sale todo) y `celebration-motion.ts` (felicitación: el cielo de los años anteriores al
  fondo, la constelación de este año dibujándose en la tarjeta y, al cerrarse, una lluvia
  de estrellas que sale de ella). Se felicita a los 6 meses y **cada año**. En desarrollo, o
  con `?tenure`, un botón flotante (`tenure-demo.ts`) lanza la felicitación de cualquier
  año sin guardar nada.
- **Cambios de estado** (contenido que sustituye a otro): directiva `appEnter`
  ([enter-motion.directive.ts](src/app/shared/enter-motion.directive.ts),
  presets `swap`/`fade`/`reveal`/`pop`). No se ejecuta en la carga inicial ni si
  un ancestro ya está entrando.
- **Empezar / parar el timer** (solo con clic): al empezar, `appRollDigits`
  con `[roll]` hace un odómetro: cada dígito recorre una tira de números en su
  hueco y se asienta (700 ms `--ease-out`, 30 ms de stagger, las columnas de la
  derecha giran más). Al parar, el número grande vuela y encoge hasta el aviso
  "registrado" cambiando a verde (`snapshotText`/`flyText` de
  [fly-text.ts](src/app/shared/fly-text.ts), 520 ms `--ease-in-out`), y al
  aterrizar salta el check (`--ease-bounce`) y entra la etiqueta.
  Los estados de la tarjeta (parado / en marcha / comida) comparten una celda
  de grid: el que sale hace `tt-leave` encima del que entra (sin saltos) y la
  cabecera no se desmonta, solo entra/sale la etiqueta "activo".
- **Dígitos de timers** (timer, comida, pomodoro, progreso diario y semanal): `appRollDigits` con
  `tick="up|down"` cambia solo el dígito que cambia, 180 ms `--ease-out`,
  desliz de 30 % + fundido (sin blur, clip ni stagger: va cada segundo). Nada más
  que cambie cada segundo se anima. **Nunca** animes acciones de teclado.
- **Movimiento reducido:** la regla global de `styles.css` quita el movimiento
  espacial; cada primitiva `tt-*` y `appEnter` conservan un fundido de opacidad.

## Comandos

- `npm start` — servidor de desarrollo (`ng serve`).
- `npm run build` — build de producción.
- `npm test` — tests unitarios (Karma + Jasmine).
- Verificación rápida de tipos: `npx tsc --noEmit -p tsconfig.app.json`.

## Deuda técnica: escenarios de pérdida de datos (PENDIENTE)

Riesgos de pérdida de información detectados en el antiguo sync con gist y en
`localStorage`. La raíz de la mayoría era la misma: **el sync subía/bajaba un
snapshot completo con "último que escribe gana", sin merge, y comparaba por conteo
de entries**. El sync con Supabase (outbox + merge por `id`) sustituye al gist y
resuelve la mayoría. Probabilidad = estimación cualitativa (no medida); los casos de sync
asumen gist configurado y uso multi-dispositivo. Al resolver un punto, actualiza
la columna **Solucionado** y referencia el commit/PR.

| # | Problema | Solución propuesta | Prob. | Solucionado |
| --- | --- | --- | :---: | :---: |
| 3 | Heurística por **conteo** ciega a ediciones/borrados y a conjuntos divergentes del mismo tamaño → divergencia silenciosa y pisado | Comparar por **unión de `id`** (no por número) y **merge por `id`** en vez de reemplazo | 55% | ✅ Sí (Supabase: pull incremental + merge por `id`) |
| 6 | **Borrar/editar no disparan push** → la nube queda con datos viejos; otro dispositivo los "trae" y resucita lo borrado | ~~Disparar `syncToCloud()` en cada mutación~~ → **Resuelto:** el sync se centralizó en la capa de persistencia (`saveEntries`/`saveRunningEntry`), por la que pasan TODAS las mutaciones; las llamadas se agrupan en un microtask (un push por operación, con el estado final). Import/reload no pasan por ahí, así que traer de la nube no rebota. | 50% | ✅ Sí |
| 2 | **Pull/import/"traer del cloud" = reemplazo total**, no merge → entries locales únicas se pierden | **Merge por `id`** (conservar la versión más reciente por `endTime`/edición) en lugar de sobreescribir | 45% | ✅ Sí (merge por `id`; import con sesión = merge) |
| 1 | Play en dispositivo vacío/reseteado **sube snapshot pobre y borra la nube entera** (last-writer-wins) | **Pull-then-merge antes del primer push** de la sesión; bloquear push que reduzca drásticamente el nº de entries sin confirmación | 40% | ✅ Sí (un dispositivo vacío descarga sin preguntar; con datos, diálogo explícito nube → local / local → nube con sus consecuencias; mutex de edición) |
| 4 | **Multi-pestaña** mismo navegador: la 2ª pestaña pisa el running entry de la 1ª (sesión en curso perdida) | Escuchar evento `window.storage` y recargar signals con `reloadFromStorage()` | 35% | ✅ Sí (evento `storage` en `TimeEntryService`; con sesión, además, solo la pestaña con el mutex escribe) |
| 5 | **Running entry compartido** (feature de identidad de dispositivo) bloquea al otro: no puede pararlo ni arrancar el suyo; si el dueño desaparece, queda irrecuperable | Permitir **"forzar parada / tomar control"** de un timer ajeno; no bloquear el inicio de uno nuevo si el running entry es de otro dispositivo | 30% | ✅ Sí (lo para quien tenga el mutex, sea cual sea el dispositivo que lo arrancó; el mutex caduca a los 2 min y se puede "tomar el control") |
| 8 | Sin gist configurado, el navegador **vacía `localStorage`** (incógnito, "borrar al cerrar", presión de almacenamiento) → pérdida total | Backup opt-in más visible / aviso de respaldo; export automático periódico | 25% | 🟡 Mitigado (con sesión los datos están en la nube) |
| 9 | `reset` deja `gistConfig` vivo → el siguiente play **pushea vacío y borra la nube** | Misma guardia anti-reducción del #1; o pedir confirmación de re-sync tras reset | 15% | ✅ Sí (reset deshabilitado con sesión; logout limpia vinculación) |
| 7 | `localStorage` **corrupto/truncado** → `JSON.parse` sin try/catch en el arranque → app no bootea | Envolver los `JSON.parse` de carga ([time-entry.ts](src/app/services/time-entry.ts) `loadEntries`/`loadRunningEntry`) en **try/catch** (degradar a vacío + avisar) | 8% | ✅ Sí (try/catch en `loadEntries`/`loadRunningEntry`) |
| 10 | **Cuota de `localStorage` excedida** → `setItem` lanza y un stop falla a medias | try/catch en `saveEntries` + aviso | 3% | ✅ Sí (`StorageHealthService`: la escritura fallida no aplica nada, el timer sigue en marcha y se muestra un aviso; la outbox se queda en memoria) |

**Nota:** #1, #2, #3 y #6 compartían núcleo y los resolvió el cambio a Supabase
(**merge por `id` + pull incremental + outbox en todas las mutaciones**). #10 (cuota de
`localStorage`) se resolvió aparte.
