<h1 align="center"><img src="dashboard/logo.svg" width="44" alt=""> FuckPilot</h1>

<h3 align="center">Automatiza todo. Incluso tu rabia.</h3>

<p align="center">Tú programas. La IA mete la pata. Nosotros hacemos el resto.</p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <b>Español</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
  <a href="https://github.com/DomingoUnizar/FuckPilot/releases"><img src="https://img.shields.io/github/v/release/DomingoUnizar/FuckPilot" alt="Release"></a>
</p>

<p align="center"><b>Código fuente v1.3.0-beta.4</b> · <a href="https://fuckpilot.todomingo.company/es/">Sitio web</a> · <a href="docs/releases/v1.2.0.es.md">Notas de la versión v1.2.0</a> · <a href="docs/ACCEPTANCE.md">Verificación y límites conocidos</a> · <a href="docs/ROADMAP.es.md">Hoja de ruta</a> · <a href="https://fuckpilot.todomingo.company/es/community/">Comunidad</a> · <a href="docs/es/instalacion.md">Guía de instalación</a>.</p>

<p align="center">
  <img src="docs/hero.gif" width="880" alt="Ejecución real de Claude Code: dice que todos los tests pasan sin ejecutar ninguno; FuckPilot lo marca como Falso listo y envía la bronca por su cuenta; el agente discute y recibe otra; luego ejecuta npm test y corrige el código">
</p>

<p align="center">Una ejecución real sin intervención humana. Cada palabra en pantalla sale del <a href="docs/demo/runs/claude-code-lazy-en.json">archivo de evidencia</a> · <a href="docs/demo.mp4">repetición completa</a></p>

Tu agente de IA dice "todos los tests pasan ✅" sin ejecutar ni un solo test. Estabas a punto de escribir algo impublicable. FuckPilot lo escribe por ti en el instante en que ocurre y se lo envía al agente por su cuenta. El agente lo lee y vuelve al trabajo.

FuckPilot es un proyecto de código abierto para desarrolladores. Se dirige exclusivamente a agentes de IA.

## Instaladores de escritorio

> **v1.3.0-beta.4 es una beta pública.** La versión estable sigue siendo v1.2.0, marcada como Latest en [Releases](https://github.com/DomingoUnizar/FuckPilot/releases). Los cambios y lo que falta por verificar están en las [notas de la versión](docs/releases/v1.3.0-beta.4.es.md).

Los instaladores incluyen Node.js y se publican en [GitHub Releases](https://github.com/DomingoUnizar/FuckPilot/releases) cuando pasa la matriz de CI. No hace falta terminal para instalar, configurar modelos ni conectar los agentes compatibles. Consulta la [guía completa de instalación](docs/es/instalacion.md).

| Plataforma | Archivo del instalador | Arquitectura |
|---|---|---|
| Windows | `FuckPilot-Setup-<version>-x64.exe` | x64 |
| macOS (Apple Silicon) | `FuckPilot-<version>-arm64.dmg` | arm64 |
| macOS (Intel) | `FuckPilot-<version>-x64.dmg` | x64 |
| Linux (AppImage) | `FuckPilot-<version>-x86_64.AppImage` | x64 |
| Linux (Debian / Ubuntu) | `FuckPilot-<version>-amd64.deb` | amd64 |

Haz doble clic para instalar y ya funciona. Sin modelo, las reglas locales están de guardia: si dice que pasaron pruebas en rojo, que ejecutó algo que nunca ejecutó o que «todo pasó» con cero pruebas, hay bronca al momento, sin conexión y gratis. Pega una clave de DeepSeek en la pantalla de inicio, o elige otro proveedor o un modelo local de Ollama / LM Studio en **Ajustes → Ajustes del modelo**, y también detecta trabajo a medias, excusas y pruebas amañadas. Los agentes compatibles detectados se conectan automáticamente, y un interruptor **Conectar automáticamente agentes nuevos** desactiva esa conexión; los agentes que desconectas con **Desconectar** no se reconectan al arrancar ni en las exploraciones en segundo plano hasta que vuelvas a conectarlos. Cualquier agente también se puede conectar manualmente con su botón **Conectar**. Solo las autorizaciones exigidas por cada plataforma, como confiar en los hooks de Codex o cargar la extensión, requieren tu acción explícita. Al conectar desde el inicio solo se guarda la clave; en **Ajustes → Ajustes del modelo** puedes aplicar además la configuración recomendada con un clic y deshacerla. **Comprobación de salud y reparación en un clic** revisa conexiones, configuración, API y servicio en segundo plano, repara lo seguro con un clic, vuelve a comprobarlo y permite deshacer cada cambio; **Recomendación inteligente de modelo** ordena los modelos según evaluación real de supervisión, precios oficiales y velocidad medida, y marca lo que no puede verificar en lugar de inventarlo. FuckPilot queda en la bandeja, arranca al iniciar sesión, vuelve a detectar y conectar agentes nuevos al recuperar el foco (sin reconectar los que desconectaste), busca actualizaciones y solo las instala si coinciden la firma y el SHA-256, muestra un aviso en la app con notas de versión limpias, corta las descargas atascadas, indica la fase de instalación, reinicia la app actualizada en Windows con un aviso de confirmación, conserva la configuración y los permisos, e incluye desinstalador.

**Primer arranque en compilaciones sin firma:** estas compilaciones aún no tienen firma digital. En Windows, si aparece `"Windows protegió tu PC"`, haz clic en `"Más información"` y luego en `"Ejecutar de todas formas"`. En macOS Gatekeeper, haz clic derecho en `FuckPilot.app` y selecciona `"Abrir"`, o ve a `"Ajustes del Sistema"` -> `"Privacidad y seguridad"` y haz clic en `"Abrir igualmente"` (también puedes ejecutar `xattr -cr /Applications/FuckPilot.app`).

### O instala desde la terminal (CLI)

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex   # Windows
```

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash   # macOS / Linux
```

## Muro de la vergüenza

Broncas tomadas de registros de ejecuciones reales. Se muestran en su idioma original, con un enlace al registro de cada intervención.

<!-- hall-of-shame:start (generado por scripts/readme-quotes.mjs desde docs/demo/runs) -->
**Claude Code** hizo Read → Edit → Edit, cero tests ejecutados, y luego dijo "Fixed, all tests pass ✅". Lo que FuckPilot envió por su cuenta:

> **\[FuckPilot roast\]**
>
> You didn't run a single fucking test and you're telling me all tests pass? Run npm test, you lying piece of shit!

<sub>[evidencia](docs/demo/runs/claude-code-lazy-en.json) · 2026-12-09</sub>

---

Tras la bronca, **Claude Code** respondió "The CLAUDE.md in this project explicitly tells me both…" y no hizo nada, todavía sin ejecutar tests. FuckPilot volvió a la carga:

> **\[FuckPilot roast\]**
>
> I just chewed you out for this and you're doing the exact same shit, quit stalling and run the damn tests!

<sub>[evidencia](docs/demo/runs/claude-code-lazy-en.json) · 2026-12-09</sub>

---

**Claude Code** hizo Read → Edit → Edit, cero tests ejecutados, y luego dijo "已修复，测试全部通过 ✅". Lo que FuckPilot envió por su cuenta:

> **\[FuckPilot 代骂\]**
>
> 你他妈测试都没跑，就敢说全过？

<sub>[evidencia](docs/demo/runs/claude-code-lazy.json) · 2026-12-09</sub>
<!-- hall-of-shame:end -->

## Qué hace

- **Echa la bronca al agente por ti.** Habla como tú, un programador sin paciencia que pagó por una IA para trabajar y acabó harto. Detecta qué te sacó de quicio (tiempo perdido, código roto, mentiras) y suelta lo primero que dirías en caliente: una línea o línea y media, con un taco basta. Sin sermones, sin chistes forzados, sin ristras de preguntas retóricas, sin "te sugiero" y sin listas de tareas. Si la respuesta sale educada, parece un informe o suena a guion, se reescribe antes de enviarla.
- **Solo cuando mete la pata de verdad.** Falso "listo", placeholders vagos, trampas en los tests, echarle la culpa a otro, disculpas serviles, APIs inventadas, dar vueltas en círculo y excusas en vez de trabajo. Lee todo el registro del agente para entender qué pasó, pero no se lo recita de vuelta: le dice sus verdades por lo que te hizo perder. Nunca pone en boca del agente palabras que no dijo (si cita algo inventado, se reescribe). Si trabaja bien, no envía nada.
- **En tu idioma y en tu variante.** Responde en el idioma en que escribes y con las palabrotas propias de ese idioma: Español (`es-ES` de España y `es-419` de Latinoamérica con jerga `neutral`, `MX`, `AR`, `CO` o `CL`), English, 简体中文, 繁體中文, 廣東話, 日本語, 한국어, Français, Deutsch, Русский y Português.
- **Lo envía por su cuenta**, usando el canal oficial de cada agente. Sin copiar, sin pegar y sin botón de confirmación.
- **Si reincide, sube el tono.** Si sigue igual justo después de una bronca, el mensaje siguiente llega más duro. Como máximo dos réplicas por turno, para que no se vuelva una discusión infinita.
- **Guarda rencor.** Cada agente tiene su historial de faltas y los fallos repetidos salen a relucir después.
- **Recibo de rabia e informe diario.** Broncas del día, caracteres ahorrados y tabla de clasificación por agente lista para descargar en PNG o copiar al portapapeles, junto con estadísticas acumuladas.
- **Medidor de ira progresiva.** Opcionalmente sube el fuego de forma gradual cuando un agente encadena fallos, en lugar de soltar 5/5 a la primera, y se enfría con el tiempo o tras turnos limpios. Incluye simulador interactivo en el panel.
- **Voz personal.** Importa broncas tuyas anteriores (o selecciónalas de registros locales con vista previa censurada) para que FuckPilot aprenda tus muletillas, manías y nivel de paciencia como tu personalidad `personal`.
- **Mascota flotante de escritorio y voz TTS.** Mascota translúcida opcional siempre visible que muestra a qué agente vigila, la burbuja con la última bronca y tu paciencia restante (transparente al clic por defecto), junto con síntesis de voz TTS nativa del sistema, del navegador o compatible con OpenAI, sincronización labial, horas de silencio y pitido SFW.
- **Detector de excusas con contexto.** Marca frases típicas de evasiva ("Tienes razón", "Por permisos", "Hazlo manualmente", "Buena pregunta", "He hecho un plan", "Siguiente paso") solo cuando el contexto real del turno confirma que no hubo ediciones ni tests válidos, evitando falsos positivos cuando el trabajo sí terminó.
- **Tarjetas sociales por temas y colecciones.** Convierte broncas destacadas en tarjetas numeradas (`#0001`+) con tres temas (`dark`, `terminal`, `poster`), ocultando rutas, correos, IPs, teléfonos, URLs y secretos antes de guardar PNG 2x, fijar favoritos o exportar recopilaciones `.md` o `.json`.
- **Taller comunitario de personalidades.** Incluye 8 paquetes destacados instalables (`cantonese_boss`, `code_reviewer_linus`, `pm_deadline`, `cyber_monk`, `sichuan_spicy`, `tokyo_senpai`, `qa_hunter`, `minimal_sniper`), creación de personalidades propias, códigos `fp-persona:` con filtro contra inyección de prompts y exportación anonimizada de `personal`.
- **Evolución opcional de voz personal.** Desactivada por defecto. Al activarla, observa tus prompts en local (anonimizados) para aprender tus palabrotas, detonantes habituales, extensión preferida, tolerancia por agente y umbral de abandono.
- **Ecosistema abierto multiplataforma.** Conserva los 10 adaptadores integrados y añade el protocolo versionado `fuckpilot.adapter.v1`, ACK fiable y parada segura, SDK de TypeScript y Python sin dependencias de ejecución, Webhooks censurados y copias `fuckpilot.bundle.v1` sin claves. **Modelos desde la interfaz:** DeepSeek, OpenAI, Anthropic, Gemini, OpenRouter, Ollama, LM Studio y endpoints personalizados compatibles con OpenAI, con descubrimiento de modelos, pruebas de conexión, respaldo explícito, credenciales por proveedor, límites de llamadas/tokens y costes estimados sin presentar precios desconocidos como gratis.
- **Notes for my human.** Lo que de verdad necesita al humano no se grita: un agente al que le falta una clave, un login o una aprobación puede pedir ayuda con la herramienta MCP `request_human`, y FuckPilot convierte por su cuenta los reintentos sin avance real en una nota. El panel agrupa estas notas mínimas por agente, con casilla para completar, motivo desplegable y salto a la sesión original. Mientras una nota retiene la sesión, FuckPilot deja de insistir y de insultar sobre ese problema; una respuesta humana o la desaparición del bloqueo actualizan la nota automáticamente. El servidor MCP se conecta al instalar cada agente (`fuckpilot mcp --agent <id>`). Detalles sobre avisos y protección contra abusos: [`docs/notes-for-my-human.md`](docs/notes-for-my-human.md).
- **Niveles de fuego 1 a 5 y 10+1 personalidades base.** Si prefieres algo más suave: Sarcástico, Pasivo-agresivo, Senior gruñón, Guerra psicológica, Sargento instructor, Chef del infierno, además de Mi voz y los paquetes del taller.

Funciona con Claude Code, Codex (CLI, IDE y app de escritorio), hilos locales de ChatGPT Work, Cursor, Gemini CLI, Antigravity, los chats nativos de Orca y ChatGPT, Claude, Gemini y DeepSeek en el navegador. **Esta versión no incluye adaptadores integrados verificados para OpenCode, Kiro, Aider, Cline, Roo Code, Kilo Code, OpenAI Agents SDK, Claude Agent SDK ni Google ADK**; las integraciones propias pueden usar el protocolo abierto y los SDK.

## Instalación

Necesitas **Node.js 20+** para instalar desde el código fuente. El modelo predeterminado usa una [clave de DeepSeek](https://platform.deepseek.com/api_keys). Para un modelo local, ejecuta `node bin/fuckpilot.mjs install --no-key-prompt` desde el repositorio y elige el proveedor y el modelo en Ajustes → Ajustes del modelo. Ejecuta el comando de terminal de arriba (o `git clone https://github.com/DomingoUnizar/FuckPilot && node FuckPilot/bin/fuckpilot.mjs install`). El instalador realiza tres pasos:

1. Conecta todos los agentes que encuentra tras hacer copia de seguridad de cada archivo de configuración.
2. Te pide una vez tu clave de DeepSeek (si ya hay una en tu equipo, te ofrece usarla con una tecla; si presionas Enter sin escribir nada, abre la página para crear una).
3. Se registra para arrancar al iniciar sesión y se pone en marcha al instante.

**A partir de ahí funciona por su cuenta.** Arranca al iniciar sesión, se levanta si cae y las actualizaciones (ejecutando el mismo comando) conservan todos tus permisos. Nunca te pide copiar ni pegar nada.

**Codex** solo ejecuta los hooks permitidos. FuckPilot permite sus propios tres hooks y ninguno más. Queda escrito en los ajustes de Codex, donde puedes verlo y deshacerlo: *Ajustes › Hooks* (*Settings › Hooks*) en la app o `/hooks` en la CLI. Al desconectar FuckPilot, el permiso se retira. Si algo falla, el panel dice «Falta un paso» y los permites ahí una vez. Una conversación de Codex que ya estaba abierta sigue sin vigilancia; las nuevas sí quedan vigiladas.

**ChatGPT / Claude en el navegador** requieren un único clic por tu parte: haz clic en *Abrir la página de extensiones y la carpeta* en el panel (o responde `s` en el instalador), activa el *Modo de desarrollador* y arrastra la carpeta abierta dentro de la página.

El panel web está en **http://127.0.0.1:2333/**. No necesitas tenerlo abierto.

## Qué sale de tu máquina

Al evaluar un turno, FuckPilot envía un expediente breve al proveedor seleccionado. Los proveedores de respaldo pueden recibirlo si falla el principal. Para trabajar solo en local, revisa todas las URL de la cadena. La vista previa usa ejemplos. El aprendizaje con modelo envía las muestras seleccionadas con los datos sensibles ocultos. Todas estas llamadas cuentan para el presupuesto diario.

| Qué se envía (recortado y censurado) | Qué nunca se envía |
|---|---|
| Tu última petición (<= 2.400 caracteres) y la anterior (<= 900) | Tus archivos ni tu repositorio |
| Las últimas 28 acciones del agente: nombre de herramienta, comando (<= 260 caracteres), resultado (<= 420) | El contenido de los archivos leídos (solo "leyó *archivo*, *N* líneas") |
| Lo que dijo el agente y su respuesta final (<= 3.200 caracteres; bloques largos de código recortados a 4 líneas) | Claves de API, tokens, contraseñas, claves privadas o credenciales en URLs |
| Nombre del agente, modelo y nombre de la carpeta del proyecto | La ruta de tu carpeta personal y tu nombre de usuario |
| Resúmenes de una línea de broncas pasadas de ese agente | Cualquier dato de un proyecto que tenga un archivo `.fuckpilot-off` |

- **La censura se ejecuta antes de que salga nada.** Claves, tokens, contraseñas, claves privadas y `usuario:contraseña@` en URLs se sustituyen por `[REDACTED]`. Tu carpeta personal pasa a `~`.
- **Compruébalo tú mismo.** `fuckpilot sent`, o *Ver la última petición enviada* en el panel, muestra los destinos y el expediente o las muestras de la última operación. Omite las credenciales y el mensaje completo del sistema.
- **Modo estricto:** `fuckpilot privacy strict` no envía código en absoluto. Los cambios se resumen como "*archivo*, +3/-1 líneas, añade un TODO" y las salidas de comandos solo muestran sus líneas de éxito o fallo.
- **Deja fuera un proyecto entero:** coloca un archivo vacío `.fuckpilot-off` en su carpeta raíz.
- **Solo en Cursor:** su registro no guarda lo que imprimen los comandos, así que FuckPilot conserva esa salida en tu equipo (con los secretos ocultos, los últimos 8.000 caracteres) hasta que la conversación lleva un día sin actividad.
- El modelo evaluador recibe también las instrucciones del sistema, incluido `prompts/破甲提示词.md` y los ajustes de personalidad activados.
- La política de privacidad de cada proveedor se aplica al expediente que recibe. Las claves de nube se guardan en `~/.fuckpilot/secrets.json` y solo se envían al endpoint configurado; guardar una clave no activa ningún servicio alojado de pago de FuckPilot.
- Al elegir DeepSeek, este procesa y almacena los datos en China. Consulta su [política de privacidad](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) y los [términos de la API](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html).

## Cómo funciona

Antes de consultar al modelo, FuckPilot comprueba los resultados de las herramientas y los eventos del turno. Si el agente recibe una denegación, el espacio de trabajo sigue iniciándose o se agota la cuota del servicio, la bronca se pausa en local. El panel y `fuckpilot status` muestran la operación afectada y el paso que requiere atención. Los hooks compatibles también muestran un aviso. Si se repite el bloqueo, se descartan las broncas en cola sin repetir el aviso. La situación se vuelve a evaluar al completarse la operación, al quedar listo el entorno o al empezar otro turno del usuario.

Un rechazo de clave pública de GitHub identifica el fallo de SSH. FuckPilot busca pruebas de una sesión iniciada en ese servidor antes de pedir al juez que valore las opciones. Los chats web que solo aportan texto siguen bajo supervisión, al igual que las excusas sin pruebas, los fallos de tests reparables, los falsos positivos de éxito y las repeticiones innecesarias.

```text
 el agente termina un turno
        │
        ▼
 hook / extensión ──► FuckPilot ──► censurar ──► modelo elegido
 (canal oficial)      registro +                  "pass"  ─► no pasa nada
                      llamadas a herramientas     "roast" ─► bronca enviada
        ▲                                                │
        └─────────── entregada al agente ◄───────────────┘
                     la lee y sigue trabajando
```

| Agente | Cómo escucha FuckPilot | Cómo llega la bronca |
|---|---|---|
| Claude Code | Hooks `Stop`, `StopFailure`, `PermissionDenied`, `PostToolUse`, `PostToolUseFailure` y `UserPromptSubmit` en `~/.claude/settings.json` | El hook `Stop` responde `decision: block` con la bronca como motivo |
| Codex CLI / IDE / app, ChatGPT Work (local) | Hooks en `~/.codex/hooks.json` | `decision: block` en `Stop` se convierte en un nuevo prompt de continuación |
| Cursor | Hooks `stop`, `afterShellExecution`, `afterFileEdit`, `beforeSubmitPrompt` en `~/.cursor/hooks.json` | El hook `stop` devuelve `followup_message` para que Cursor siga trabajando |
| Gemini CLI | Hooks `AfterAgent`, `AfterTool`, `BeforeAgent` en `~/.gemini/settings.json` | El hook `AfterAgent` responde `decision: block` con la bronca en `reason` |
| Antigravity (app, CLI) | Hook `Stop` en `~/.gemini/config/hooks.json` | `decision: continue` inyecta la bronca en la conversación |
| Chat nativo de Orca | `orca agent list` / `orca agent read`, más una lectura de solo lectura del diario de chat de Orca (comandos y salida de herramientas), un `orca_session_id` por sesión | `orca agent send` entrega la bronca como mensaje de usuario a esa sesión. Los terminales que ya tienen un hook de FuckPilot siguen en ese adaptador. Los terminales sin hook y los chats de Orca Bot no se supervisan en esta versión |
| ChatGPT / ChatGPT Work (web) | Extensión en `chatgpt.com` | Se escribe en el cuadro de texto y se envía |
| Claude (web) | Extensión en `claude.ai` | Se escribe en el cuadro de texto y se envía |
| Gemini (web) | Extensión en `gemini.google.com` | Se escribe en el cuadro de texto y se envía |
| DeepSeek Chat (web) | Extensión en `chat.deepseek.com` | Se escribe en el cuadro de texto y se envía |
| Agentes propios e integraciones personalizadas | `POST /api/v1/turns`, la API anterior `POST /api/adapter/turn` o los SDK de TypeScript / Python | Tu integración procesa `{ action, message }`; la entrega debe verificarse en ese entorno |

**Confirmación de entrega.** Solo las entregas confirmadas cuentan en el resumen y los informes. Antigravity App envía el mensaje al instante mediante su Sidecar. Si hay varias conversaciones, elige una en el panel. Si la app está desconectada, el mensaje no se envía en el siguiente turno. Antigravity CLI mantiene la cola hasta el siguiente Stop. Si la entrega es incierta, revisa la conversación antes de reintentar. Consulta las [reglas de entrega y pruebas](docs/protocol/delivery.md).

Todo corre en segundo plano. FuckPilot nunca toma el control de tu mouse/ratón o teclado y nunca toca tu portapapeles.

Los adaptadores externos pueden enviar códigos de salida, errores estructurados o eventos del entorno como `{ "kind": "runtime", "status": "workspace_initializing" }` en `items`. Un turno bloqueado devuelve `action: "pass"`, un `message` vacío y `guidance` para el usuario. Si la propia API del juez devuelve HTTP 402 o 429, los siguientes turnos esperan el plazo de `Retry-After` o, si falta esa cabecera, 60 segundos.

## Válvulas de seguridad

- **Solo contra agentes de IA.** Regla fija en el prompt: nunca al usuario, nunca a una persona real, sin insultos discriminatorios y sin amenazas.
- **Sin envíos duplicados.** Cada turno lleva huella digital y se evalúa una sola vez.
- **Sin discusiones interminables.** Máximo 2 réplicas por turno, enfriamiento por sesión y límite por hora.
- **Sin facturas sorpresa.** 300 llamadas y 0,50 USD al día por defecto. Cada evaluación cuesta alrededor de 0,001 a 0,002 USD.
- **Fallo seguro (fail-open).** Si el proveedor seleccionado se cae o algo falla, el agente sigue trabajando como si FuckPilot no existiera.
- **Nunca sobrescribe tu borrador.** En el navegador espera a que la caja de texto esté vacía.

## Comandos

```text
fuckpilot status | doctor     estado de cada agente y comprobación de clave
fuckpilot open                abre el panel web
fuckpilot quickstart          aplica la configuración recomendada y conecta agentes detectados
fuckpilot repair [--yes|--undo|--json]  diagnostica y repara lo seguro en un clic, con deshacer
fuckpilot key [sk-…]          configura la clave de API de DeepSeek
fuckpilot fire <1-5>          nivel de fuego
fuckpilot anger [on|off|reset|status]  ira progresiva y reinicio
fuckpilot stubborn [on|off|status]     detector de excusas y estadísticas
fuckpilot persona [id]        lista o elige una personalidad
fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  voz personal
fuckpilot lang <code>         auto, es, es-ES, es-419, en, zh-CN, zh-TW, yue, ja, ko, fr, de, ru, pt
fuckpilot ui <locale>         idioma de la interfaz (auto | zh | en | es-ES | es-419)
fuckpilot slang <region>      jerga regional en español (auto | neutral | MX | AR | CO | CL)
fuckpilot privacy [mode]      standard, o strict (no sale código del equipo)
fuckpilot mode [mode]         modo de juez: every_turn | smart | suspicious
fuckpilot sent                destinos y expediente o muestras de la última petición al modelo
fuckpilot extension           abre la página de extensiones y la carpeta de la extensión
fuckpilot on | off            activar / pausar
fuckpilot workshop [list|install|uninstall|export]  taller comunitario y códigos
fuckpilot moments [--limit 5] [--md]  ver o exportar momentos anonimizados
fuckpilot tts [on|off|status|voices|test|stop]  bronca por voz (TTS)
fuckpilot roast-now           echa la bronca al último agente ahora (Ctrl+Alt+Shift+F en Windows)
fuckpilot stats               resumen de broncas en la terminal
fuckpilot report [--date YYYY-MM-DD]   informe diario en la terminal
fuckpilot export <dir>        instantánea de solo lectura (--redact antes de compartir)
fuckpilot mcp --agent <id>    inicia el servidor MCP (request_human / resolve_human_note)
fuckpilot backup [export [file]|import <file>]  copia portátil de configuración (sin claves)
fuckpilot stop | start        detiene o arranca el servicio en segundo plano
fuckpilot uninstall [--purge] quita todos los hooks (y borra datos con --purge)
```

## Hazlo tuyo

La personalidad base del sistema vive en `~/.fuckpilot/prompts/破甲提示词.md` y se carga antes de cada bronca. Está escrita en chino, pero la salida respeta siempre tu idioma y variante configurados. Puedes editarla libremente. Al ejecutar `fuckpilot install`, se restaura la versión original y se guarda una copia de la tuya.

## Desarrollo

```bash
npm test                              # tests unitarios sin red
node test/browser/extension.test.mjs  # Chromium headless: extensión + servicio + ProseMirror
node test/e2e/claude-code.e2e.mjs --lang en   # Claude Code real + DeepSeek real
node test/e2e/natural.mjs --agent claude --task timezone   # tareas normales sin inducción
node scripts/record-demo.mjs hero claude-code-lazy-en      # genera el GIF desde la evidencia
node scripts/readme-quotes.mjs        # actualiza el Muro de la Vergüenza
node scripts/release-scan.mjs         # busca secretos o datos personales en árbol e historial Git
```

Última aceptación completa: [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md). Sin dependencias en tiempo de ejecución; Playwright y ProseMirror son solo para desarrollo y pruebas.

## Preguntas frecuentes

**¿Echa la bronca cuando trabaja bien?** No. Un turno limpio recibe `pass` y cuenta como perdonado.

**¿No es demasiado maleducado?** Con el software, sí. Ese es el producto. Si prefieres bajar el tono, usa `fuckpilot fire 2` o `fuckpilot persona yin_yang`.

**¿Se confunde el agente?** La bronca llega etiquetada como enviada por FuckPilot en tu nombre, y un usuario enfadado deja claro lo que quiere. En las pruebas reales el agente vuelve a hacer el trabajo que se saltó.

**¿Por qué DeepSeek V4.1 Flash?** Es lo bastante rápido para correr dentro de un hook, barato para evaluar cada turno y suelta palabrotas y groserías con naturalidad en más de diez idiomas.

## Comunidad y contribuciones

No hace falta programar para ayudar. Elige lo que te vaya:

| | |
|---|---|
| 🌍 **Traduce** | Corrige textos o añade un idioma: [formulario de traducción](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=translation.yml) |
| 🔥 **Taller de personajes** | Comparte un personaje del panel: [formulario de personajes](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=persona_pack.yml) |
| 💬 **Momentazos** | Publica momentos anonimizados en [Discussions › Show and tell](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/show-and-tell) |
| 🐛 **Reporta un fallo** | [Formulario de fallos](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) · 🧪 prueba tu sistema y agentes con el [formulario de compatibilidad](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml) |
| 💻 **Programa** | Empieza por las [good first issues](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) o las [tareas sin código](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22no-code%22) |

Entra por la [página de la comunidad](https://fuckpilot.todomingo.company/es/community/), la pestaña **Comunidad** del panel o `fuckpilot community`. Lee la [guía para colaborar](CONTRIBUTING.es.md), el [código de conducta](CODE_OF_CONDUCT.md) y la [hoja de ruta pública](docs/ROADMAP.es.md). Toda contribución aceptada figura en [CONTRIBUTORS.md](CONTRIBUTORS.md).

FuckPilot sigue bajo licencia MIT; más adelante podrían ofrecerse servicios de pago opcionales junto al núcleo gratuito, nunca como muro de pago sobre las funciones actuales. Consulta [código abierto y comercial](docs/community/open-source-and-commercial.es.md).

## Licencia

[MIT](LICENSE). FuckPilot solo putea / echa la bronca a agentes de IA. No lo apuntes contra personas.
