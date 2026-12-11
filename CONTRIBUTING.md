# Contributing to FuckPilot

Contributions are welcome under the [MIT License](LICENSE). FuckPilot roasts **AI coding agents**, never people. Reports and pull requests in English, Chinese and Spanish are welcome.

## Pick a starting point

- **Reproduce a bug.** Open [a bug report](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) with the version, a minimal fictional task, expected behavior and the observed result.
- **Verify an integration.** Use [the adapter evidence form](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml). A partial result is useful. Record the host version, permissions, test date and the last step you could verify.
- **Improve an existing path.** Start with [open verification gaps](docs/acceptance-v1.2.1.md#remaining-risks-and-release-checks), a translation, a regression test or a documentation correction. Check [the roadmap](docs/ROADMAP.md) before proposing a new integration.

Use synthetic input and isolate test homes. Remove provider keys, tokens, private URLs, account identifiers, personal paths and user conversations before sharing evidence. Keep sensitive security details out of public issues and pull requests. If no private reporting channel is available, ask a maintainer for one without disclosing details.

## Run relevant checks

Use Node.js 20+ and a Python 3.9+ interpreter for the SDK tests. On Windows the tests use `py -3`. Install development dependencies from the repository root. Local contract tests use loopback fixtures and require no paid credentials.

```sh
npm ci
npm test
npm run release-scan
npm pack --dry-run
```

| What changed | Check before review |
|---|---|
| Providers or budgets | Compare actual HTTP payloads and counts, including failed attempts. Test a keyless provider and a failed credential or endpoint change. See [provider contracts](docs/protocol/providers.md). |
| Protocol or SDK | Test submission, duplicate IDs, delivery failure, retry, ACK and stop during an in-flight call. Keep [the schema](schema/adapter-v1.schema.json), clients and [protocol docs](docs/protocol/adapter-v1.md) consistent. |
| Dashboard or extension | Exercise the changed flow with page-level input, include the viewport and language, and identify any simulated host or transport. |
| Installer | Check the staged resources and the installed copy. Distinguish a built package from a verified install, upgrade and removal. |

### Browser checks

On Windows with the shared QA runner installed, run the following in PowerShell. This prepares a disposable, read-only snapshot and checks desktop and mobile layouts. The runner starts the static service and headless browser. Use that entry point for Windows web checks.

```powershell
$dir = node test/browser/prepare-snapshot.mjs
node "$env:USERPROFILE\.codex\web-qa\run.mjs" --dir "$dir" --scenario test/browser/snapshot.scenario.json
```

The snapshot covers provider display, disabled writes and navigation. Live API writes and extension installation need separate evidence. On a non-Windows test host with Playwright Chromium installed, use `npm run test:dashboard` and `npm run test:browser` for the daemon-backed dashboard and extension replicas. Record any unavailable checks in the PR.

## Evidence and review

1. Reproduce the original problem before changing behavior. Include the failing observation and the corrected result in the [PR template](.github/pull_request_template.md).
2. Keep the patch focused. Describe compatibility, data sent to providers, budget impact and how to undo the change.
3. Reviewers should reproduce the key path independently and check the claimed support level. `experimental` covers discovery or contracts. `listen-only` needs real host listening. `full` needs dated host evidence for listening, automatic judgment, user-role feedback and safe stop. Link a sanitized record for each claim.

### Demos and voice changes

- Files in `docs/demo/runs/` must come from real runs (`test/e2e/*`), scrubbed via `test/e2e/report.mjs`.
- Generate Hall of Shame quotes and the GIF/MP4 demos with `node scripts/readme-quotes.mjs` and `node scripts/record-demo.mjs` on a suitable recording host. Never edit generated samples by hand.
- Changes to voice, tone, or persona (`prompts/`, `src/tone.mjs`, `src/judge.mjs`) must include real before/after roast samples across multiple cases.

## 参与贡献

可以用中文[报告问题](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml)或[提交适配验证](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml)。请写明版本、复现步骤、预期和实际结果。欢迎补充[尚未验证的场景](docs/acceptance-v1.2.1.md)，即使只验证了其中一步。

使用上方命令运行测试、发布扫描和打包检查。Windows 网页验收使用统一无头入口。PR 写清实机、模拟和未测范围。完整支持需要宿主实测监听、自动判定、用户角色投递和安全停止。请勿上传密钥、私有对话或未脱敏日志。修改人格或语气时，提供多个真实案例的前后对照。项目遵循 [MIT 协议](LICENSE)，代骂只针对智能体。

## Cómo contribuir

Puedes [informar de un error](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) o [aportar pruebas de un adaptador](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml) en español. Indica la versión, los pasos, el resultado esperado y lo que ocurrió. También sirven las pruebas parciales de los [casos pendientes](docs/acceptance-v1.2.1.md).

Ejecuta las comprobaciones anteriores y distingue en la propuesta las pruebas reales, las réplicas y lo que queda pendiente. En Windows usa la herramienta común sin interfaz visible. Para declarar soporte completo, documenta la escucha, la evaluación automática, el envío como mensaje del usuario y la parada segura en el agente real. Elimina las claves y los datos privados. Si cambias la voz, aporta varios ejemplos reales de antes y después. Se aplica la [licencia MIT](LICENSE). Las críticas se dirigen solo al agente.
