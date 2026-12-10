# Publicaciones promocionales en español

Guía de publicaciones listas para adaptar en X/Twitter, `r/programacion` y comunidades de desarrollo. Sin tono corporativo ni relleno de LinkedIn.

---

## Sección `es-ES` (España)

### 1. Hilo en X / Twitter (`es-ES`)

**Tuit 1 (gancho):**
Acabo de sacar la v1.1.0 de FuckPilot en español.

Cuando Claude Code, Codex o Cursor te sueltan un "ya está todo arreglado, tests en verde ✅" sin haber ejecutado ni un puto test, FuckPilot lee la jugada y le echa la bronca al instante por ti.

Tú no tecleas nada. El agente la lee y vuelve a picar código.

**Tuit 2 (cómo funciona):**
Se conecta por los hooks oficiales de Claude Code, Codex, Cursor, Gemini CLI y Antigravity (y por extensión de navegador en ChatGPT, Claude, Gemini y DeepSeek web).

Cuando el agente acaba un turno, DeepSeek V4.1 Flash revisa si cumplió o hizo una chapuza. Si cuela un falso «listo», responde en segundos por su cuenta.

**Tuit 3 (variantes en español):**
En la v1.1.0 el español viene separado de verdad:
- `es-ES`: bronca de España, sin latinoamericanismos colados.
- `es-419`: puteada latinoamericana con jerga opcional (`neutral`, `MX`, `AR`, `CO`, `CL`).

También tienes voz TTS para oír cómo suelta la bronca en voz alta (con pitido SFW si compartes pantalla).

**Tuit 4 (privacidad y CTA):**
Tu código y tus secretos se censuran antes de salir de tu ordenador. Si pones un `.fuckpilot-off` en un repo, ni lo toca.

Instalación en 1 minuto (Windows `.exe`, macOS `.dmg`, Linux AppImage/`.deb` o CLI):
https://github.com/DomingoUnizar/FuckPilot

---

### 2. Post en Reddit (`r/programacion`, `es-ES`)

**Título:** He sacado FuckPilot v1.1.0: un daemon en segundo plano que pilla cuando tu agente de IA miente con los tests y le echa la bronca en español por ti

**Cuerpo:**
Buenas a todos,

Si curras a diario con Claude Code, Codex o Cursor seguro que te habrá pasado mil veces: le pides un arreglo, toca dos líneas, no ejecuta `npm test` ni una vez y te responde con toda la cara que "todo pasa ✅".

Normalmente acabas perdiendo tiempo escribiendo un mensaje cabreado para que haga su trabajo. Así que monté **FuckPilot** (MIT, sin dependencias en runtime) y en la **v1.1.0** ya viene con soporte completo en español (`es-ES` y `es-419`).

**Cómo funciona por debajo:**
- Se engancha a los hooks oficiales (`Stop` / `PostToolUse` en Claude Code y Codex, `stop` en Cursor, `AfterAgent` en Gemini CLI, más extensión para ChatGPT/Claude/Gemini/DeepSeek en navegador).
- Cuando el agente termina turno, envía un expediente recortado y censurado (sin contenido de archivos leídos, sin claves ni rutas locales) a DeepSeek V4.1 Flash (~0,001 USD por turno).
- Si el turno es limpio, no hace nada. Si detecta falso "listo", excusas baratas, placeholders o dar vueltas en círculo, responde con una bronca corta en tu idioma y el agente vuelve a currar en ese mismo hilo.

**Qué trae de nuevo en español (v1.1.0):**
- Separación estricta entre `es-ES` y `es-419` (y selector de jerga `neutral`, `MX`, `AR`, `CO`, `CL`).
- Filtro de tono (`src/tone.mjs`) para que suene a programador cabreado y no a bot de atención al cliente ni a guion teatral.
- CLI, panel web (`http://127.0.0.1:2333/`), bandeja de escritorio y voces TTS localizados.
- Modo `strict` (`fuckpilot privacy strict`) si no quieres que salga ni una línea de código de tu máquina.

Repositorio y guía de instalación en español:
- Repo: https://github.com/DomingoUnizar/FuckPilot
- Guía: `docs/es/instalacion.md`

Si lo pruebas con tu flujo de Claude Code o Cursor, abre issue o cuéntame qué tal por `r/programacion`.

---

## Sección `es-419` (Latinoamérica)

### 1. Hilo en X / Twitter (`es-419`)

**Tuit 1 (gancho):**
Salió FuckPilot v1.1.0 en español latinoamericano.

Cada vez que tu agente de IA te dice "ya quedó todo listo ✅" sin correr un solo test o te tira excusas de permisos, FuckPilot lo putea en automático por ti y lo manda de vuelta a trabajar.

Sin copiar ni pegar. Pasa directo por el hook del agente.

**Tuit 2 (jerga regional):**
Le metimos soporte separado para `es-419` con selector de jerga regional por país (`fuckpilot slang`):
- `neutral`: español latino neutro
- `MX`: México
- `AR`: Argentina / Uruguay (con voseo real)
- `CO`: Colombia
- `CL`: Chile

Y si usas español de España, tienes `es-ES` aparte para que no mezcle modismos.

**Tuit 3 (control de calidad + extras):**
Tiene medidor de ira progresiva (arranca tranquilo y se va encabronando si el agente repite la misma cagada), mascota flotante en el escritorio, tarjetas para compartir momentos censurados en PNG y voz TTS que lee la puteada en voz alta.

**Tuit 4 (instalación y privacidad):**
Todo corre en tu computadora, con censura automática de claves y rutas antes de consultar a DeepSeek. Si un proyecto es sensible, dejas un archivo `.fuckpilot-off` y listo.

Instalador para Windows, macOS y Linux o una línea en terminal:
https://github.com/DomingoUnizar/FuckPilot

---

### 2. Post para comunidad dev LatAm (Discord / Foro / Dev.to en español)

**Título:** FuckPilot v1.1.0: deja de gastar teclas peleando con Claude Code, Codex o Cursor cuando te mienten con los tests

**Texto:**
A todos nos pasó: le pides a tu agente que arregle un bug y corra los tests, edita dos archivos, no corre nada y te responde "listo, todos los tests pasan ✅".

**FuckPilot** es una herramienta open source (MIT) que corre en segundo plano conectada a los hooks de Claude Code, Codex, Cursor, Gemini CLI, Antigravity y a una extensión para ChatGPT, Claude, Gemini y DeepSeek en el navegador.

Cuando el agente termina su turno:
1. FuckPilot revisa el resumen censurado del turno con DeepSeek V4.1 Flash.
2. Si el agente sí trabajó y verificó todo, no hace nada.
3. Si tiró falso "listo", dejó TODOs, cambió tests para que pasen o se puso a dar excusas, FuckPilot le manda una puteada corta y directa en el mismo canal del agente para que vuelva a trabajar sin que toques el teclado.

**Novedades clave de la v1.1.0 para nuestra región:**
- **Español `es-419` nativo** con jerga opcional (`neutral`, `MX`, `AR` con voseo, `CO`, `CL`), completamente separado de `es-ES`.
- **Panel web, CLI, app de escritorio y extensión** traducidos al 100 %.
- **Censura previa y modo estricto:** nunca manda contenido de archivos que leyó el agente ni claves/tokens, y con `fuckpilot privacy strict` no sale ni una línea de código.
- **Extras opcionales:** medidor de ira progresiva, voz TTS con soporte regional y pitido SFW, tarjetas PNG censuradas de momentos destacados y copias portables de configuración.

Lo instalas en un minuto con el instalador de escritorio desde Releases o desde la terminal:
- Windows (PowerShell): `irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex`
- macOS / Linux: `curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash`

Documentación completa en español: `README.es.md` y `docs/es/instalacion.md`.
