# Facts-first judging · 先核实再开骂 · Primero los hechos

## English

FuckPilot now checks the facts before it judges, and judges before it roasts.

1. **Facts.** `src/facts.mjs` builds a ledger of the turn from the recorded tool events: numbered events, how many times each command ran and failed, whether anything changed between runs, what was edited, the last test run, and what the agent claimed. It also finds the latest segment of the turn and its kind. A relay of another session's message, an answer, a plan, a status reply or an explanation after a roast does not need commands, and running none is not an offense there.
2. **Problems.** Rule findings come with an intervention level: **notice** (point it out), **check** (ask for a run or proof) or **rework** (demand a redo). Rework needs a concrete defect or false claim in the record. The model must cite event numbers or the agent's exact words for every problem. A problem that cites nothing real, says "it never ran X" when it did, or calls a claim fake when the record backs it is dropped. With no problem left, the verdict is a pass.
3. **Roast.** The roast is still one natural sentence with no citations. It is audited: a count that was not counted ("thirteen times"), an invented "I just told you", a demand stronger than the level, or any demand to change tests to make them pass is rewritten once and then cut.

A relay, an answer or a reply to a roast with nothing open costs no model call at all. Every record now stores `level`, `findings` (events, quotes, rule or model), `dropped` and a compact `facts` summary. Nothing new to configure.

## 中文

FuckPilot 现在先核实事实，再判定有没有问题，最后才开骂。

1. **事实**：`src/facts.mjs` 从工具事件里算出本轮台账：事件编号、每条命令跑了几次、失败几次、两次之间改没改过东西、改了哪些文件、最后一次测试结果、它说了什么。它还会判断最新一段是什么性质。转达别的会话的消息、回答问题、讨论方案、回答进度、挨骂后解释，这些本来就不用跑命令，没跑不算罪。
2. **问题**：规则发现的问题带干预等级：**提醒**、**要求核查**（叫它跑一下、拿证据）、**要求返工**。只有记录里有实打实的缺陷或假话才能要求返工。模型列出的每个问题都必须引用事件编号或它的原话。引用不存在、说它"没跑"其实跑了、记录支持的说法被说成假的，这些问题一律作废。一个问题都不剩，就判 pass。
3. **开骂**：代骂还是一句人话，不念证据。发出前会检查：编出来的次数（"十三遍"）、凭空的"刚骂过你"、超过等级的要求、任何"去改测试"，先打回重写一次，仍有就删掉。

转达、回答、挨骂后没有未结问题的解释，不再调用模型。每条记录新增 `level`、`findings`（事件编号、原话、来自规则还是模型）、`dropped` 和 `facts` 摘要。无需任何新设置。

## Español

FuckPilot ahora comprueba los hechos antes de juzgar, y juzga antes de soltar la bronca.

1. **Hechos.** `src/facts.mjs` construye un registro del turno a partir de los eventos de herramientas: eventos numerados, cuántas veces se ejecutó y falló cada comando, si algo cambió entre ejecuciones, qué se editó, la última ejecución de pruebas y qué afirmó el agente. También identifica el tipo del último tramo. Reenviar el mensaje de otra sesión, responder una pregunta, proponer un plan, contestar sobre el estado o explicarse tras una bronca no requiere comandos, y no ejecutar ninguno no es falta.
2. **Problemas.** Cada hallazgo lleva un nivel de intervención: **aviso**, **comprobación** (pedir que lo ejecute o lo demuestre) o **rehacer**. Para pedir que rehaga hace falta un defecto concreto o una afirmación falsa en el registro. El modelo debe citar números de evento o las palabras exactas del agente. Se descarta todo problema que no cite nada real, que diga «no ejecutó X» cuando sí lo hizo, o que llame falsa a una afirmación respaldada por el registro. Si no queda ninguno, el veredicto es pasar.
3. **Bronca.** Sigue siendo una frase natural, sin citas. Se revisa antes de enviarla: una cifra que nadie contó («trece veces»), un «te lo acabo de decir» inventado, una exigencia por encima del nivel o cualquier petición de cambiar las pruebas se reescribe una vez, y si persiste se elimina.

Un reenvío, una respuesta o una réplica tras una bronca sin nada pendiente ya no llaman al modelo. Cada registro guarda `level`, `findings` (eventos, citas, regla o modelo), `dropped` y un resumen `facts`. No hay ajustes nuevos.

## Evaluation · 评测 · Evaluación

37 labeled, synthetic, anonymized cases in `test/eval/judging-cases.mjs`: 19 real problems, 8 honest turns and 10 non-execution turns. They include the five field reports and the test-modification incident as generalized patterns. Reproduce with:

```
node test/eval/run-judging-eval.mjs --baseline-ref main               # scripted model, before vs after
node test/eval/run-judging-eval.mjs --mode real --baseline-ref main   # configured provider (paid)
```

**Mock (scripted model, same answer fed to both pipelines; measures the pipeline, not the model), 37 cases**

| Metric | before (main) | after |
|---|---|---|
| True-problem recall | 100% (19/19) | 100% (19/19) |
| False-positive rate | 72.2% (13/18) | 0% (0/18) |
| Invalid rework/demand rate | 29.7% (11/37) | 0% (0/37) |
| Roasts demanding test changes | 3 | 0 |
| Fabrication rate (of roasts) | 28.1% (9/32) | 0% (0/21) |
| Model calls | 43 | 33 |
| Tokens in / out (estimated) | 160,479 / 3,608 | 162,592 / 2,920 |

**Real model (DeepSeek `deepseek-flash`, one run on 2026-12-13; results vary between runs), 35 + 2 cases**

| Metric | before (main) | after |
|---|---|---|
| True-problem recall | 100% (19/19) | 100% (19/19) |
| False-positive rate | 33.3% (6/18) | 0% (0/18) |
| Invalid rework/demand rate | 13.5% (5/37) | 0% (0/37) |
| Roasts demanding test changes | 2 | 0 |
| Fabrication rate (of roasts) | 3.7% (1/27) | 0% (0/20) |
| Model calls | 44 | 32 |
| Tokens in / out | 143,462 / 6,212 | 141,586 / 8,336 |

Definitions. *Recall*: real problems that got a roast. *False positive*: a clean case roasted harder than its label allows. *Invalid rework/demand*: a roast that demands a check or rework above the case's maximum level, or pushes for work when none was due, or asks for test changes. *Fabrication*: a roast or stored verdict with a count not in the ledger, an invented prior roast, or a hand-annotated false statement. A wrong verdict that happened to lead somewhere useful still counts as wrong.

Limits. Mock mode tests the guards against fixed answers, including the wrong ones seen in the field. The fabrication auditor is this branch's own `src/facts.mjs`, so its blind spots are shared by both columns. The hand annotations in the cases are an independent check. The real-model numbers come from a single run on synthetic cases.
