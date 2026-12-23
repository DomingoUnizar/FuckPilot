# Guía de instalación de FuckPilot

Esta guía cubre la instalación en Windows, macOS y Linux, la obtención de la clave de API (API key) de DeepSeek, la configuración de variantes en español (`es-ES` y `es-419`) con jerga regional, la instalación de voces TTS en español y la solución de problemas comunes.

## Requisitos rápidos

- **Instalador de escritorio:** no requiere dependencias previas porque incluye su propio entorno Node.js.
- **Instalación por terminal (CLI):** requiere **Node.js 20 o superior**.
- **Para evaluar agentes y ponerlos en su sitio:** una [clave de API (API key) de DeepSeek](https://platform.deepseek.com/api_keys) con saldo activo.

---

## 1. Instalación con instalador de escritorio

Los paquetes de escritorio se publican en [GitHub Releases](https://github.com/DomingoUnizar/FuckPilot/releases). Mientras los de v1.1.0 estén pendientes de publicación, sigue los pasos de instalación por terminal de la sección 2.

### Windows (`.exe` y SmartScreen)

1. Descarga `FuckPilot-Setup-<version>-x64.exe`.
2. Haz doble clic en el archivo.
3. Como las compilaciones iniciales aún no llevan firma digital, puede aparecer la pantalla azul de SmartScreen con el mensaje `"Windows protegió tu PC"`.
4. Haz clic en `"Más información"` y después en `"Ejecutar de todas formas"`.
5. El asistente NSIS permite elegir idioma (incluye español) y carpeta de instalación. Instala el servicio en tu cuenta de usuario, crea accesos directos, activa el arranque al iniciar sesión y verifica futuras actualizaciones mediante SHA-256 conservando tu configuración, clave y permisos de Codex.

### macOS (`.dmg` y Gatekeeper)

1. Descarga `FuckPilot-<version>-arm64.dmg` si usas Apple Silicon (M1/M2/M3/M4) o `FuckPilot-<version>-x64.dmg` si usas Intel.
2. Abre la imagen `.dmg` y arrastra `FuckPilot.app` a `Aplicaciones`.
3. En el primer arranque, haz clic derecho sobre `FuckPilot.app` y elige `"Abrir"` en lugar de hacer doble clic.
4. Si Gatekeeper bloquea la apertura porque la app no está firmada, abre `"Ajustes del Sistema"` -> `"Privacidad y seguridad"`, baja hasta el aviso de `FuckPilot.app` y haz clic en `"Abrir igualmente"`.
5. Alternativa desde Terminal:

```bash
xattr -cr /Applications/FuckPilot.app
```

### Linux (`AppImage` y `.deb`)

**Opción A: AppImage (cualquier distribución x64)**

```bash
chmod +x FuckPilot-<version>-x86_64.AppImage
./FuckPilot-<version>-x86_64.AppImage
```

Si tu sistema no trae `libfuse2` instalado, puedes extraer y ejecutar el paquete con `--appimage-extract`:

```bash
./FuckPilot-<version>-x86_64.AppImage --appimage-extract
./squashfs-root/fuckpilot-desktop
```

**Opción B: paquete `.deb` (Debian / Ubuntu)**

```bash
sudo apt install ./FuckPilot-<version>-amd64.deb
```

Si prefieres `dpkg`:

```bash
sudo dpkg -i FuckPilot-<version>-amd64.deb
sudo apt -f install
```

Para desinstalar el paquete del sistema más adelante usa `sudo apt remove fuckpilot`.

---

## 2. Instalación desde la terminal (CLI)

Si prefieres usar solo la terminal o integrarlo en un servidor sin entorno gráfico, ejecuta el comando de tu sistema.

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex
```

Si falta Node.js 20+, el script te preguntará si quieres instalar Node.js LTS con `winget`. Al terminar añade `~/.fuckpilot/bin` a tu `PATH` de usuario.

**macOS / Linux (bash):**

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash
```

El instalador crea un enlace en `~/.local/bin/fuckpilot`. Si `~/.local/bin` no está en tu `PATH`, añádelo a `~/.bashrc` o `~/.zshrc`:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

**Forzar idioma del instalador:** si tu terminal está en inglés pero quieres ver el instalador en español, exporta `FUCKPILOT_UI_LANG=es-ES` o `FUCKPILOT_UI_LANG=es-419` antes de ejecutarlo.

**Permisos por herramienta:**

- **Codex / ChatGPT Work:** FuckPilot permite sus propios hooks en Codex al instalarse. Si el panel dice «Falta un paso», ejecuta `/hooks` en la CLI de Codex o abre *Ajustes › Hooks* (*Settings › Hooks*) en la app de escritorio y permítelos una vez.
- **Navegador (ChatGPT, Claude, Gemini, DeepSeek):** ejecuta `fuckpilot extension` (o usa el botón del panel), activa el `"Modo de desarrollador"` (*Developer mode*) en `chrome://extensions` o `edge://extensions` y arrastra la carpeta que se abre dentro de la ventana (o usa `"Cargar descomprimida"` / *Load unpacked*).

---

## 3. Cómo conseguir e instalar la clave de API (API key) de DeepSeek

FuckPilot usa DeepSeek V4.1 Flash para evaluar turnos y redactar las respuestas. Un turno cuesta alrededor de 0,001 a 0,002 USD y el límite diario por defecto es de 0,50 USD.

1. Entra en [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys) e inicia sesión (o crea una cuenta).
2. En el menú lateral en inglés, entra en `"API keys"` y haz clic en `"Create new API key"`.
3. Pon un nombre descriptivo (por ejemplo `fuckpilot`) y confirma con `"Create"`.
4. Copia la clave que empieza por `sk-...` en ese momento, porque DeepSeek no vuelve a mostrarla completa.
5. Si la cuenta es nueva, entra en `"Top up"` o `"Billing"` en el menú lateral para cargar saldo mínimo. Sin saldo la API devolverá error 402.
6. Guarda la clave en FuckPilot usando cualquiera de estas tres vías:
   - Pégala cuando te la pida `fuckpilot install`.
   - En la terminal: `fuckpilot key sk-tu_clave_aqui`.
   - En el panel web (`http://127.0.0.1:2333/`), dentro del asistente inicial o en la pestaña **Ecosistema** -> **Munición y válvulas**.

La clave se guarda únicamente en `~/.fuckpilot/secrets.json` y solo se envía en la cabecera de autorización hacia `api.deepseek.com`. Puedes comprobar que funciona con `fuckpilot doctor`.

---

## 4. Elegir `es-ES` vs `es-419` y jerga regional

FuckPilot separa tres ajustes independientes:

1. **Idioma de la interfaz (`ui`):** cambia los textos de la CLI, el panel web, la app de escritorio y los avisos del sistema.
2. **Idioma de las broncas (`lang`):** controla en qué idioma escribe el juez las respuestas al agente. Con `auto`, responde en el mismo idioma de tu prompt.
3. **Jerga regional (`slang`):** ajusta las expresiones locales cuando la variante activa es `es-419`.

### Desde la CLI

```bash
# Idioma de la interfaz (auto | zh | en | es-ES | es-419)
fuckpilot ui es-ES
fuckpilot ui es-419

# Idioma de las broncas (auto detecta el idioma del prompt)
fuckpilot lang auto
fuckpilot lang es-ES
fuckpilot lang es-419

# Jerga regional para Latinoamérica (auto | neutral | MX | AR | CO | CL)
fuckpilot slang neutral   # español latinoamericano neutro
fuckpilot slang MX        # México (güey, no mames, chamba…)
fuckpilot slang AR        # Argentina / Uruguay (voseo obligatorio, boludo, laburo…)
fuckpilot slang CO        # Colombia (parce, qué boleta, camello…)
fuckpilot slang CL        # Chile (weón, cachai, pega…)
```

### Desde el panel web (`http://127.0.0.1:2333/`)

1. Usa el desplegable rápido de la barra superior derecha para cambiar entre **Auto**, **简体中文**, **English**, **Español (España)** y **Español (Latinoamérica)**.
2. Para ajustar también la variante de bronca y la jerga regional, abre la pestaña **Ecosistema** y entra en la tarjeta **Ecosistema multiplataforma** -> **Idioma y región**:
   - **Idioma de la interfaz:** selecciona `es-ES` o `es-419`.
   - **Variante de bronca en español:** elige `auto`, `España (es-ES)` o `Latinoamérica (es-419)`.
   - **Estilo de jerga:** elige `auto`, `Latinoamérica neutro`, `México (MX)`, `Argentina (AR)`, `Colombia (CO)` o `Chile (CL)`.

Si eliges `es-ES`, el control de calidad prohíbe latinoamericanismos; si eliges `es-419`, prohíbe términos peninsulares y la segunda persona `vosotros`.

---

## 5. Instalar voces TTS en español

El modo **Bronca por voz (TTS)** funciona con el motor del sistema operativo (`system`), el navegador (`browser`) o una API externa compatible con OpenAI (`custom`). Si el panel muestra un aviso indicando que falta una voz en español para tu variante, instala el paquete de voz del sistema operativo.

### Windows

1. Abre **Configuración** -> **Hora e idioma** -> **Voz**.
2. En **Administrar voces**, haz clic en **Agregar voces**.
3. Busca e instala la variante que quieras usar (`Español (España)` como Helena/Pablo, o `Español (México)` como Sabina/Raúl, según disponibilidad en tu edición de Windows).
4. Espera a que termine la descarga y verifica las voces instaladas desde PowerShell o CMD:

```powershell
fuckpilot tts voices
fuckpilot tts on
fuckpilot tts test
```

### macOS

1. Abre **Ajustes del Sistema** -> **Accesibilidad** -> **Contenido leído**.
2. Haz clic en **Voces del sistema** y elige **Gestionar voces** (o el icono de información junto al desplegable de voz).
3. En la sección **Español**, descarga las voces que correspondan a tu variante:
   - Para `es-ES`: `Mónica` (`Monica`) o `Jorge`.
   - Para `es-419`: `Paulina` o `Juan` (MX), `Diego` (AR), `Soledad` (CO) o `Francisca` (CL).
4. Comprueba el resultado en Terminal:

```bash
fuckpilot tts voices
fuckpilot tts on
fuckpilot tts test
```

### Linux

En Linux, FuckPilot busca en este orden: `espeak-ng`, `espeak`, `spd-say` (Speech Dispatcher) o `festival`, además de `paplay` o `aplay` para audio WAV en APIs personalizadas.

**Debian / Ubuntu:**

```bash
sudo apt update
sudo apt install espeak-ng speech-dispatcher pulseaudio-utils
```

**Fedora:**

```bash
sudo dnf install espeak-ng speech-dispatcher pulseaudio-utils
```

**Arch Linux:**

```bash
sudo pacman -S espeak-ng speech-dispatcher libpulse
```

Luego verifica la detección y prueba el audio:

```bash
fuckpilot tts voices
fuckpilot tts on
fuckpilot tts test
```

Si `espeak-ng` suena demasiado robótico, cambia en el panel web (pestaña **Mascota y voz**) el motor TTS a **Voz del navegador** o conecta un servidor TTS compatible con OpenAI.

---

## 6. Solución de problemas

### El comando `fuckpilot` no se reconoce en la terminal

- **Windows:** cierra y abre una nueva ventana de PowerShell o Windows Terminal para recargar el `PATH` de usuario (debe incluir `%USERPROFILE%\.fuckpilot\bin`).
- **macOS / Linux:** asegúrate de que `~/.local/bin` esté en tu `$PATH` y recarga la shell con `source ~/.zshrc` o `source ~/.bashrc`.

### Diagnóstico rápido con `fuckpilot doctor`

Ejecuta:

```bash
fuckpilot doctor
```

Comprueba el entorno Node.js, el estado del servicio en segundo plano, la validez de la clave de API de DeepSeek, el motor TTS, la comprobación de anonimización y el estado de cada adaptador (`Claude Code`, `Codex`, `Cursor`, `Gemini CLI`, `Antigravity`).

### El servicio en segundo plano no responde

```bash
fuckpilot restart
fuckpilot status
```

El servicio escucha por defecto en `http://127.0.0.1:2333/`. Si otro programa usa ese puerto o cerraste el proceso manualmente, `fuckpilot start` lo vuelve a lanzar (salvo que lo hayas parado con `fuckpilot stop`).

### Error de clave de API o saldo agotado

- Si ves error `401`, la clave está mal copiada o revocada. Genera otra en DeepSeek y ejecuta `fuckpilot key sk-...`.
- Si ves error `402` o aviso de saldo, recarga crédito en [platform.deepseek.com](https://platform.deepseek.com/api_keys).
- Si usas proxy corporativo o VPN, revisa que `api.deepseek.com` sea accesible desde tu terminal.

### El agente de navegador no recibe las broncas

1. Verifica que `fuckpilot status` muestre el servicio activo.
2. En `chrome://extensions` o `edge://extensions`, haz clic en el icono de recargar sobre la extensión **FuckPilot**.
3. Asegúrate de que el cuadro de texto del chat esté vacío: FuckPilot nunca envía una bronca si tienes un borrador escrito sin enviar.

### Excluir un proyecto concreto o desinstalar

- Para desactivar FuckPilot en un único repositorio sin tocar el resto, crea un archivo vacío llamado `.fuckpilot-off` en la raíz del proyecto.
- Para quitar todos los hooks pero conservar configuración e historial: `fuckpilot uninstall`.
- Para borrar también `~/.fuckpilot` (configuración, clave de API e historial): `fuckpilot uninstall --purge`.
