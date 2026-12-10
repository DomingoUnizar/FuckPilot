# Novedades de FuckPilot v1.1.0

FuckPilot v1.1.0 añade localización completa en español para España (`es-ES`) y Latinoamérica (`es-419`), incluyendo jerga regional configurable, control de calidad lingüística en tiempo real, voces TTS regionales y documentación completa en español.

## Lo que incluye v1.1.0

### 1. Soporte regional completo en español (`es-ES` y `es-419`)

- **Variantes separadas:** el español de España (`es-ES`, etiquetado como `[FuckPilot bronca]`) y el español latinoamericano (`es-419`, etiquetado como `[FuckPilot puteada]`) cuentan con reglas léxicas y de registro independientes en `src/lang.mjs` y `src/i18n/index.mjs`.
- **Cinco estilos de jerga para `es-419`:** `neutral`, `MX` (México), `AR` (Argentina / Uruguay con voseo obligatorio), `CO` (Colombia) y `CL` (Chile), configurables con `fuckpilot slang` o desde el panel web.
- **Detección automática en cascada:** `resolveSpanish()` combina la configuración explícita (`spanishVariant`, `language`, `uiLanguage`), la detección sobre el texto del prompt y las variables regionales del sistema (`FUCKPILOT_UI_LANG`, `LC_ALL`, `LC_MESSAGES`, `LANG` e `Intl`).

### 2. Control de tono humano y separación dialectal (`src/tone.mjs`)

- **Validación de palabrotas en español:** los niveles de fuego 3 a 5 comprueban que la respuesta incluya lenguaje coloquial directo en `es-ES` o `es-419` antes de enviarla.
- **Filtro anti-relleno y anti-atención al cliente:** se rechaza y reescribe cualquier respuesta que incluya frases serviles (`"lamento las molestias"`, `"te sugiero"`, `"como modelo de lenguaje"`), tono teatral (`"¡bravo!"`, `"obra maestra"`, `"te mereces un Óscar"`), insultos censurados (`j*der`) o listas formales de pasos.
- **Aislamiento de variantes:** si el modo activo es `es-ES`, se bloquean latinoamericanismos y voseo; si es `es-419`, se bloquean términos peninsulares y formas en `vosotros`.

### 3. Interfaz localizada en CLI, panel web, escritorio, instaladores y extensión

- **CLI (`bin/fuckpilot.mjs`, `src/i18n/cli.mjs`):** nuevos comandos `fuckpilot ui <auto|zh|en|es-ES|es-419>` y `fuckpilot slang <auto|neutral|MX|AR|CO|CL>`, además de mensajes, ayuda, `status`, `doctor`, `stats` y `report` traducidos a `es-ES` y `es-419`.
- **Panel web (`dashboard/`):** selector rápido de idioma en la barra superior (`#ui-lang-select`), controles en la pestaña **Ecosistema** para variante y jerga en español, avisos de voz TTS ausente y formato regional mediante `Intl` para fechas, números e importes/montos en USD.
- **App de escritorio (`desktop/src/i18n.mjs`, `desktop/build/installer.nsh`):** menú de bandeja, diálogos de desinstalación, notificaciones de actualización y títulos de la mascota flotante en `es-ES` y `es-419`. El instalador NSIS de Windows incluye `es_ES` en `installerLanguages` y diálogo de borrado localizado para 21 códigos de región hispanohablantes.
- **Instaladores CLI (`scripts/install.ps1` y `scripts/install.sh`):** detectan automáticamente el idioma del sistema (con soporte para `FUCKPILOT_UI_LANG`) y muestran mensajes en `es-ES` o `es-419`.
- **Extensión de navegador (`extension/_locales/`):** nuevos paquetes `_locales/es` y `_locales/es_419` para ChatGPT, Claude, Gemini y DeepSeek en la web.

### 4. Personalidades, faltas y taller comunitario adaptados al español

- **Personalidades con adaptación por variante (`src/catalog.mjs`):** `zuan`, `yin_yang`, `grumpy_senior`, `dongbei`, `disappointed_parent` y demás personalidades base incluyen nombres, descripciones e instrucciones `styleByLang` específicas para `es-ES` y `es-419`.
- **Paquetes del taller comunitario (`src/workshop.mjs`):** nombres, descripciones y estilos adaptados al español en los paquetes destacados, y campos opcionales en español al crear paquetes propios en el taller.
- **Etiquetas de faltas (`CRIMES`):** traducción diferenciada por variante (`Vago` frente a `Flojo`, `Chapuza` frente a `Hecho al aventón`, `Lameculos` frente a `Lambiscón`, `Excusas baratas` frente a `Se hace el loco`).

### 5. Voz TTS en español con selección por país y pitido SFW

- **Selección automática por plataforma (`src/tts.mjs`):**
  - Windows (`System.Speech`): prioridad de culturas por variante y región (`es-ES`, `es-MX`, `es-AR`, `es-CO`, `es-CL`, `es-US`, `es-419`).
  - macOS (`say`): selección automática de voces (`Monica`/`Jorge` para `es-ES`; `Paulina`/`Juan` para MX, `Diego` para AR, `Soledad` para CO, `Francisca` para CL) verificando qué voces están realmente instaladas.
  - Linux (`espeak-ng` / `espeak` / `spd-say`): mapeo a `es` y `es-419`.
- **Pitido SFW en español:** cuando `tts.sfwBleep` está activo, las palabrotas en español se sustituyen por `"piii"` antes de sintetizar el audio (incluyendo soporte en SSML de Windows).
- **Aviso en el panel:** si no hay una voz española instalada para la variante seleccionada, el panel avisa y recurre a la voz predeterminada.

### 6. Documentación y demo reproducibles en español

- Nuevo `README.es.md` en la raíz del repositorio (empaquetado en npm y en el núcleo de escritorio), junto con la barra de idiomas enlazada entre `README.md`, `README.zh-CN.md` y `README.es.md`.
- Nueva [guía de instalación en español](instalacion.md) con instrucciones para Windows SmartScreen, macOS Gatekeeper, Linux AppImage/`.deb`, clave de DeepSeek, variantes/jerga y voces TTS.
- Soporte para ejecuciones `es-ES` y `es-419` en `docs/demo/demo.js`, `docs/demo/hero.js` (con fechas `Intl`) y actualización automática del Muro de la Vergüenza en `scripts/readme-quotes.mjs`.
