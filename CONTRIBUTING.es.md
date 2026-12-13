# Cómo colaborar con FuckPilot

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md) · **Español**

Gracias por ayudar. FuckPilot critica a los **agentes de programación con IA**, nunca a personas, y no hace falta programar para mejorarlo. Las contribuciones se aceptan bajo la [licencia MIT](LICENSE) y toda contribución aceptada, con o sin código, se reconoce en [CONTRIBUTORS.md](CONTRIBUTORS.md). Lee el [código de conducta](CODE_OF_CONDUCT.md) y cómo combinamos el [código abierto y lo comercial](docs/community/open-source-and-commercial.es.md).

¿No sabes por dónde empezar? Visita la [página de la comunidad](https://fuckpilot.todomingo.company/es/community/), abre la pestaña **Comunidad** del panel de FuckPilot o pregunta en el [foro](https://github.com/DomingoUnizar/FuckPilot/discussions).

## Sin programar

| Quiero… | Haz esto |
|---|---|
| Corregir una traducción o añadir un idioma | Abre el [formulario de traducción](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=translation.yml) con la ubicación, el texto original y tu propuesta. |
| Compartir un personaje | Crea un personaje en **Voz y taller** del panel, exporta el código y envíalo con el [formulario de personajes](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=persona_pack.yml). |
| Compartir un momentazo | Exporta una tarjeta anonimizada desde **Momentos** y publícala en [Discussions › Show and tell](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/show-and-tell). |
| Reportar un fallo | Usa el [formulario de fallos](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) con versión, pasos, lo esperado y lo ocurrido. |
| Probar mi sistema o agente | Usa el [formulario de compatibilidad](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml). Un resultado parcial también ayuda. |
| Mejorar el diseño | Usa el [formulario de diseño](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=design_feedback.yml) con una captura o boceto. |
| Proponer una función | Coméntala en [Ideas](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/ideas) o usa el [formulario de propuestas](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=feature_request.yml). |

Las tareas para empezar llevan las etiquetas [`good first issue`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) y [`no-code`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22no-code%22). Comenta en la incidencia para reservarla y un mantenedor te la asignará.

## Con código

- **Corregir o crear algo.** Elige una [`good first issue`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) o revisa la [hoja de ruta](docs/ROADMAP.es.md) antes de proponer cambios grandes.
- **Editar traducciones directamente.** Los textos del panel están en `dashboard/i18n/{zh,en,es}.js`, los de la CLI en `src/i18n/cli.mjs`, los de la extensión en `extension/_locales/*/messages.json`, los de la web en `site/lib/copy.mjs` y los de la comunidad en `dashboard/js/community-data.js`. Mantén las mismas claves en todos los idiomas.
- **Añadir un adaptador.** Usa el [protocolo de adaptadores](docs/protocol/adapter-v1.md) y los SDK de TypeScript / Python en `sdk/`. Registra la evidencia real con el [formulario de compatibilidad](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml).
- **Datos de la comunidad.** Las formas de colaborar, la hoja de ruta, las etiquetas y la lista de colaboradores salen de `dashboard/js/community-data.js`. Tras editarlo, ejecuta `node scripts/community-sync.mjs` para regenerar `CONTRIBUTORS.md`, `docs/ROADMAP*.md` y `.github/labels.yml`.

Comprobaciones locales:

```sh
npm ci
npm test
npm run release-scan
npm pack --dry-run
```

Las comprobaciones según el tipo de cambio (proveedores, protocolo y SDK, panel y extensión, instalador, navegador, demos y tono) se detallan en la [guía en inglés](CONTRIBUTING.md#run-relevant-checks).

Usa datos ficticios y entornos de prueba aislados. Antes de compartir, elimina claves, tokens, URL privadas, identificadores de cuenta, rutas personales y conversaciones. No publiques detalles de seguridad; consulta [SUPPORT.md](SUPPORT.md) para reportes privados.

## Flujo de incidencias y PR

1. **Incidencia.** Cada formulario añade una etiqueta de tipo y `needs-triage`. Un mantenedor la revisa en pocos días, añade `good first issue`, `help wanted` o `roadmap` si corresponde y responde.
2. **Reserva.** Comenta «Me gustaría encargarme». Tras 14 días sin avances, la tarea vuelve a quedar libre.
3. **PR.** Mantén el cambio acotado y rellena la [plantilla](.github/pull_request_template.md). Quien colabora por primera vez recibe un mensaje de bienvenida con estos enlaces.
4. **Revisión.** Un mantenedor reproduce lo esencial, revisa las pruebas y fusiona o pide cambios. Las traducciones y personajes los revisa, si es posible, alguien nativo o con soltura.
5. **Reconocimiento.** Tras fusionar o aceptar el trabajo, el mantenedor te añade a `CONTRIBUTORS` y ejecuta el script de sincronización.

Si cambias la voz o el tono, aporta varios ejemplos reales de antes y después. Las críticas se dirigen solo al agente.
