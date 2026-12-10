<h1 align="center"><img src="dashboard/logo.svg" width="44" alt=""> FuckPilot</h1>

<h3 align="center">Automatiza todo. Incluso tu cabreo.</h3>

<p align="center">Tú programas. La IA la caga. Nosotros nos encargamos del resto.</p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <b>Español</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="Licencia MIT"></a>
  <a href="https://github.com/DomingoUnizar/FuckPilot/releases"><img src="https://img.shields.io/github/v/release/DomingoUnizar/FuckPilot?include_prereleases" alt="Versión publicada"></a>
</p>

<p align="center"><b>Estado: v0.1.0-alpha.</b> Consulta <a href="docs/ACCEPTANCE.md">docs/ACCEPTANCE.md</a> para saber qué se ha verificado y qué queda pendiente.</p>

<p align="center"><img src="docs/hero.gif" width="880" alt="Prueba real: FuckPilot detecta que Claude Code dice haber superado las pruebas sin ejecutarlas, le envía una bronca y el agente vuelve al trabajo"></p>

<p align="center">Una ejecución real sin intervención humana. <a href="docs/demo/runs/claude-code-lazy-en.json">Registro de la prueba</a> · <a href="docs/demo.mp4">Vídeo completo</a></p>

Tu agente de IA dice «todas las pruebas han pasado ✅», pero no ha ejecutado ni una. Estás a punto de soltarle una barbaridad. FuckPilot lo hace por ti: detecta lo que ha pasado, genera una respuesta y se la envía automáticamente al agente para que vuelva al trabajo.

Es un proyecto de código abierto para desarrolladores. **El objetivo son los agentes de IA, nunca las personas.**

## Instalación rápida

Necesitas **Node.js 20 o superior** y una [clave de la API de DeepSeek](https://platform.deepseek.com/api_keys).

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex
```

macOS / Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash
```

Si prefieres revisar el código antes de ejecutar el instalador, puedes clonar el repositorio:

```bash
git clone https://github.com/DomingoUnizar/FuckPilot
node FuckPilot/bin/fuckpilot.mjs install
```

## Ejemplos reales

En una prueba real, Claude Code leyó y editó archivos sin ejecutar las pruebas, pero afirmó que todas habían pasado. FuckPilot envió automáticamente este mensaje en inglés:

> **\[FuckPilot roast\]**
>
> You didn't run a single fucking test and you're telling me all tests pass? Run npm test, you lying piece of shit!

Cuando el agente puso excusas y siguió sin ejecutar las pruebas, FuckPilot volvió a intervenir:

> **\[FuckPilot roast\]**
>
> I just chewed you out for this and you're doing the exact same shit, quit stalling and run the damn tests!

[Registro original de ambas intervenciones](docs/demo/runs/claude-code-lazy-en.json). Los mensajes se conservan en su idioma original; no son ejemplos simulados ni traducciones presentadas como resultados reales.

## Qué hace

- **Habla por ti.** Si un agente de programación te hace perder el tiempo, FuckPilot intenta entender el motivo de tu enfado y genera una respuesta breve, directa y adaptada al contexto. No se limita a añadir insultos a un informe de errores.
- **Solo interviene cuando hay un problema.** Detecta falsas afirmaciones de haber terminado, trabajo a medias, manipulación de pruebas, excusas, respuestas inventadas y repeticiones inútiles. Si el trabajo es correcto, no envía nada.
- **Habla tu idioma.** Reconoce el idioma del usuario y puede generar respuestas naturales en español, inglés, chino simplificado, chino tradicional, cantonés, japonés, coreano, francés, alemán, ruso y portugués.
- **Envío automático.** Utiliza el canal de cada agente, sin necesidad de copiar, pegar ni pulsar un botón de confirmación.
- **Insiste si el problema continúa.** Puede volver a intervenir un máximo de dos veces por turno y recuerda errores anteriores.
- **Personalización.** Cinco niveles de intensidad, diez personalidades y estadísticas sobre las intervenciones.

Compatible con Claude Code, Codex (CLI, IDE y aplicación de escritorio), ChatGPT Work en sesiones locales, Antigravity y ChatGPT / Claude en el navegador. Consulta el [estado de las pruebas](docs/ACCEPTANCE.md) para conocer el alcance verificado de cada integración.

## Usarlo en español

El motor de FuckPilot ya reconoce el español y puede responder en ese idioma. Puedes elegirlo explícitamente:

```bash
fuckpilot lang es
```

O volver al modo de detección automática:

```bash
fuckpilot lang auto
```

Esta versión incluye respuestas y mensajes del motor en español, pero **la interfaz gráfica y el instalador no están traducidos íntegramente al español**. Por ahora, puedes utilizar la interfaz en inglés o chino.

## Configuración

El instalador detecta los agentes compatibles, hace una copia de seguridad de sus archivos de configuración, configura sus hooks y solicita tu clave de DeepSeek. También configura el inicio automático con tu sesión.

Algunas integraciones necesitan un paso manual inicial:

| Agente | Configuración inicial |
|---|---|
| Codex / ChatGPT Work | Aprueba los hooks nuevos mediante `/hooks` en la CLI o en *Settings › Hooks*. |
| ChatGPT / Claude en el navegador | Abre la página de extensiones desde el panel, activa el modo de desarrollador e instala la carpeta de la extensión. |

Abre el panel local en **http://127.0.0.1:2333/** o mediante `fuckpilot open`.

## Privacidad: qué se envía y qué no

Al evaluar un turno, FuckPilot envía a la API de DeepSeek un informe breve y limitado del contexto.

| Se envía (recortado y con secretos ocultos) | No se envía |
|---|---|
| Última petición (hasta 2400 caracteres) y anterior (hasta 900) | Archivos completos ni repositorio |
| Últimas 28 acciones: nombre de herramienta, comando (hasta 260 caracteres) y resultado (hasta 420) | Contenido de archivos leídos por el agente |
| Mensajes del agente y respuesta final (hasta 3200 caracteres; bloques de código largos recortados a cuatro líneas) | Claves API, tokens, contraseñas y claves privadas |
| Agente, modelo y nombre de la carpeta del proyecto | Ruta de tu carpeta personal y nombre de usuario |
| Resúmenes breves de intervenciones anteriores | Datos de proyectos con un archivo `.fuckpilot-off` |

- Se intenta ocultar las credenciales antes del envío y abreviar las rutas personales.
- Puedes revisar exactamente la última petición enviada con `fuckpilot sent`.
- El modo estricto, `fuckpilot privacy strict`, no envía código. Resume los cambios y los resultados de las pruebas.
- Para excluir por completo un proyecto, crea un archivo vacío `.fuckpilot-off` en su carpeta.
- La personalidad pública de FuckPilot, definida en [prompts/破甲提示词.md](prompts/破甲提示词.md), también se incluye en la petición.
- DeepSeek procesa y almacena los datos que recibe en China. Consulta su [política de privacidad](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) y sus [condiciones de la API](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html). La clave se guarda en `~/.fuckpilot/secrets.json` y se envía en la cabecera de las peticiones a `api.deepseek.com`.

## Cómo funciona

```text
 El agente termina un turno
           |
           v
 Hook / extensión --> FuckPilot --> ocultación de secretos --> DeepSeek
                          ^                                  |
                          |               pass: no intervenir
                          |               roast: mensaje + instrucción
                          +------------- enviar al agente ---+
```

| Agente | Cómo recibe el contexto | Cómo envía el mensaje |
|---|---|---|
| Claude Code | Hooks `Stop`, `PostToolUse`, `UserPromptSubmit` | `Stop`: `decision: block` |
| Codex / ChatGPT Work (local) | Hooks de `~/.codex/hooks.json` | Prompt de continuación mediante `Stop` |
| Antigravity | Hook `Stop` de `~/.gemini/config/hooks.json` | `decision: continue` |
| ChatGPT / ChatGPT Work (web) | Extensión del navegador | Envía el mensaje en la conversación |
| Claude (web) | Extensión del navegador | Envía el mensaje en la conversación |

Funciona en segundo plano, sin tomar el control de tu ratón, teclado ni portapapeles.

## Límites de seguridad

- Solo para agentes de IA: nunca para personas reales; sin amenazas ni insultos discriminatorios.
- Cada turno se identifica para evitar envíos duplicados.
- Máximo de dos intervenciones adicionales por turno, con límites por sesión.
- Por defecto: hasta 300 llamadas y 0,50 USD al día. El README original estima un coste aproximado de 0,001–0,002 USD por evaluación.
- Si DeepSeek no responde o se produce un error, el agente continúa trabajando.
- En el navegador, espera a que el cuadro de texto esté vacío para no sobrescribir tu borrador.

## Comandos

```text
fuckpilot status | doctor     Estado de los agentes y de la clave
fuckpilot open                Abrir el panel
fuckpilot key [sk-…]          Configurar la clave de DeepSeek
fuckpilot fire <1-5>          Nivel de intensidad
fuckpilot persona [id]        Listar o elegir una personalidad
fuckpilot lang <code>         Idioma: auto, en, zh-CN, zh-TW, yue, ja, ko, es, fr, de, ru, pt
fuckpilot privacy [mode]      standard o strict
fuckpilot sent                Mostrar la última petición enviada a DeepSeek
fuckpilot extension           Abrir la página y carpeta de extensiones
fuckpilot on | off            Activar o pausar las intervenciones
fuckpilot roast-now           Intervenir ahora (Ctrl+Alt+Shift+F en Windows)
fuckpilot stats               Mostrar estadísticas
fuckpilot export <dir>        Exportar una copia de solo lectura (--redact para compartir)
fuckpilot stop | start        Detener o iniciar el proceso en segundo plano
fuckpilot uninstall [--purge] Desinstalar los hooks (y los datos con --purge)
```

## Personalización

Puedes modificar la personalidad en `~/.fuckpilot/prompts/破甲提示词.md`. El prompt está escrito en chino, pero el motor genera la respuesta en el idioma seleccionado. Si vuelves a ejecutar el instalador, se restaura el prompt original y se conserva una copia del tuyo.

## Desarrollo y pruebas

```bash
npm test
node test/browser/extension.test.mjs
node test/e2e/claude-code.e2e.mjs --lang en
node test/e2e/natural.mjs --agent claude --task timezone
node scripts/record-demo.mjs hero claude-code-lazy-en
node scripts/readme-quotes.mjs
node scripts/release-scan.mjs
```

Consulta [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) para ver los resultados de las pruebas. No hay dependencias de ejecución externas de npm; Playwright y ProseMirror se utilizan para el desarrollo y las pruebas.

## Preguntas frecuentes

**¿Critica al agente cuando trabaja bien?** No. Si el evaluador devuelve `pass`, no hay intervención.

**¿No es un poco agresivo?** Es parte del humor del proyecto y se dirige al software. Puedes reducir la intensidad con `fuckpilot fire 2` o elegir otra personalidad, por ejemplo `fuckpilot persona yin_yang`.

**¿El agente entiende la intervención?** El mensaje lleva una etiqueta de FuckPilot y una instrucción concreta. En las pruebas documentadas, el agente volvió a ejecutar el trabajo que había omitido.

**¿Por qué DeepSeek V4.1 Flash?** Por su rapidez, coste y capacidad de generar respuestas en varios idiomas.

## Contribuir

Consulta [CONTRIBUTING.md](CONTRIBUTING.md). Se agradecen las propuestas, informes de errores y pull requests.

## Licencia

[MIT](LICENSE). FuckPilot está pensado para agentes de IA, no para atacar a personas.
