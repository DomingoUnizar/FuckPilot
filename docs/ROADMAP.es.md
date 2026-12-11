# Hoja de ruta para versiones posteriores

El ciclo de expansión de v1.2.0 se detuvo deliberadamente durante el cierre. T1–T7 ya están incluidas; T8–T15 se pospusieron y no están terminadas. La versión no contiene código de adaptadores T8 incompleto. La prioridad dependerá de comentarios reales de usuarios, no del número de funciones, líneas o tests.

## Trabajo de ecosistema aplazado

- **T8 — OpenCode, Kiro, Aider:** solo detección y consulta de documentación oficial. OpenCode/Aider no se detectaron localmente. Kiro CLI 3.8.2 sí estaba instalado, pero sus comandos aislados exigían autenticación y no se hizo una ejecución real de extremo a extremo; no existe base para declarar soporte `full`. La escucha de archivos documentada por Aider no equivale a un hook completo de comentarios.
- **T9 — Cline, Roo Code, Kilo Code:** implementación y clasificación solo tras verificar escucha real, entrega automática, comentarios con rol de usuario y parada segura.
- **T10/T11 — Frameworks de agentes:** puentes para OpenAI Agents SDK, Claude Agent SDK y Google ADK mediante el protocolo/SDK abiertos.
- **T12 — Automatización y agentes propios:** puentes opcionales sin tomar el control del primer plano.
- **T13 — Configuración de escritorio:** mejoras de detección, diagnóstico, reparación y actualización sobre la interfaz actual.
- **T14 — Servicios comerciales opcionales:** modelos alojados, cuentas, cuotas, pagos y sincronización se diseñarán aparte. El núcleo MIT y las funciones gratuitas seguirán gratis, sin secretos de servidor en clientes.
- **T15 — Matriz de compatibilidad y expansión multilingüe:** niveles completo, solo escucha y experimental basados en evidencia real.

## Condiciones para retomar

Un elemento aplazado vuelve a desarrollo solo con una necesidad confirmada, responsable y alcance de aceptación definidos y, cuando sea necesario, autorización para probar el entorno real. Los mocks y contratos ayudan al desarrollo, pero no sustituyen la evidencia en el anfitrión.
