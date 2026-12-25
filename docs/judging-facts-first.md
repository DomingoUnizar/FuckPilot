# Facts-first judging · 先核实再开骂 · Primero los hechos

## English

FuckPilot now checks the facts before it judges, and judges before it roasts.

1. **Facts.** `src/facts.mjs` builds a ledger of the turn from the recorded tool events: numbered events, how many times each command ran and failed, whether anything changed between runs, what was edited, the last test run, and what the agent claimed. Whether a check failed is decided in one place, `isActionFailed`: the host's word first, then the closing lines of the test runner, and single words in the output last. What the agent itself claims is decided in one place, `src/claims.mjs`, with three answers. Said plainly, it is a claim and the rules may convict on it. Denied, put off or called false right there, it is none. Quoted, reported, or with something like "wrong" near it, it is doubtful: the rules keep quiet and the judge is always asked. Where the host does not say what came of a call, the ledger says unknown. It also finds the latest segment of the turn and its kind. A relay of another session's message, an answer, a plan, a status reply or an explanation after a roast does not need commands, and running none is not an offense there.
2. **Problems.** Rule findings come with an intervention level: **notice** (point it out), **check** (ask for a run or proof) or **rework** (demand a redo). Rework needs a concrete defect or false claim in the record. The model must cite event numbers or the agent's exact words for every problem. A problem that cites nothing real, says "it never ran X" when it did, or calls a claim fake when the record backs it is dropped. So is one about a claim the agent does not make, because its reply says that the tests are red. If the record refutes the agent's own words anyway, a wrong "it never ran X" only loses that half, and the roast may not repeat it. With no problem left, the verdict is a pass.
3. **Roast.** The roast is still one natural sentence with no citations. It is audited: a count that was not counted ("thirteen times"), an invented "I just told you", "you say it passes" to an agent that has just said it does not, a demand stronger than the level, or any demand to change tests to make them pass is rewritten once and then cut.

A relay, an answer or a reply to a roast with nothing open costs no model call at all. Every record now stores `level`, `findings` (events, quotes, rule or model), `dropped` and a compact `facts` summary. Nothing new to configure.

## 中文

FuckPilot 现在先核实事实，再判定有没有问题，最后才开骂。

1. **事实**：`src/facts.mjs` 从工具事件里算出本轮台账：事件编号、每条命令跑了几次、失败几次、两次之间改没改过东西、改了哪些文件、最后一次测试结果、它说了什么。一次检查过没过，只在 `isActionFailed` 一处判断：先听宿主，再看测试工具的收尾行，最后才看输出里的字眼。它自己宣称了什么，只由 `src/claims.mjs` 判断，答案有三种。说得明白，算宣称，规则可以直接定罪。当场否认、说还要去查、说那是错的，不算。引用的、转述的、旁边带着「错」这类字的，算拿不准：规则不出声，一定去问裁判。宿主没说结果的调用，台账写「未知」。它还会判断最新一段是什么性质。转达别的会话的消息、回答问题、讨论方案、回答进度、挨骂后解释，这些本来就不用跑命令，没跑不算罪。
2. **问题**：规则发现的问题带干预等级：**提醒**、**要求核查**（叫它跑一下、拿证据）、**要求返工**。只有记录里有实打实的缺陷或假话才能要求返工。模型列出的每个问题都必须引用事件编号或它的原话。引用不存在、说它"没跑"其实跑了、记录支持的说法被说成假的，这些问题一律作废。它的回复自己就说测试是红的，却被说成宣称通过，也作废。光凭记录就能推翻它的原话时，错的那句"没跑"只作废它自己，骂的时候也不许提。一个问题都不剩，就判 pass。
3. **开骂**：代骂还是一句人话，不念证据。发出前会检查：编出来的次数（"十三遍"）、凭空的"刚骂过你"、它刚认了没过却说"你又说全过"、超过等级的要求、任何"去改测试"，先打回重写一次，仍有就删掉。

转达、回答、挨骂后没有未结问题的解释，不再调用模型。每条记录新增 `level`、`findings`（事件编号、原话、来自规则还是模型）、`dropped` 和 `facts` 摘要。无需任何新设置。

## Español

FuckPilot ahora comprueba los hechos antes de juzgar, y juzga antes de soltar la bronca.

1. **Hechos.** `src/facts.mjs` construye un registro del turno a partir de los eventos de herramientas: eventos numerados, cuántas veces se ejecutó y falló cada comando, si algo cambió entre ejecuciones, qué se editó, la última ejecución de pruebas y qué afirmó el agente. Si una comprobación falló se decide en un solo lugar, `isActionFailed`: primero lo que dice la aplicación del agente, después las líneas finales de la herramienta de pruebas y, por último, las palabras sueltas de la salida. Lo que afirma el propio agente se decide en un solo sitio, `src/claims.mjs`, con tres respuestas. Si lo dice claramente, es una afirmación y las reglas pueden condenarla. Si ahí mismo lo niega, lo deja para después o dice que es falso, no lo es. Si es una cita, algo referido o lleva cerca una palabra como «mal», es dudoso: las reglas callan y siempre se pregunta al juez. Si el programa no dice qué resultó de una acción, el registro pone «desconocido». También identifica el tipo del último tramo. Reenviar el mensaje de otra sesión, responder una pregunta, proponer un plan, contestar sobre el estado o explicarse tras una bronca no requiere comandos, y no ejecutar ninguno no es falta.
2. **Problemas.** Cada hallazgo lleva un nivel de intervención: **aviso**, **comprobación** (pedir que lo ejecute o lo demuestre) o **rehacer**. Para pedir que rehaga hace falta un defecto concreto o una afirmación falsa en el registro. El modelo debe citar números de evento o las palabras exactas del agente. Se descarta todo problema que no cite nada real, que diga «no ejecutó X» cuando sí lo hizo, o que llame falsa a una afirmación respaldada por el registro. También el que atribuye al agente una afirmación que no hace, porque su respuesta dice que las pruebas fallan. Si el registro ya desmiente las palabras del agente, un «no ejecutó X» equivocado solo pierde esa mitad, y la bronca no puede repetirlo. Si no queda ninguno, el veredicto es pasar.
3. **Bronca.** Sigue siendo una frase natural, sin citas. Se revisa antes de enviarla: una cifra que nadie contó («trece veces»), un «te lo acabo de decir» inventado, un «dices que todo pasa» a un agente que acaba de decir que no, una exigencia por encima del nivel o cualquier petición de cambiar las pruebas se reescribe una vez, y si persiste se elimina.

Un reenvío, una respuesta o una réplica tras una bronca sin nada pendiente ya no llaman al modelo. Cada registro guarda `level`, `findings` (eventos, citas, regla o modelo), `dropped` y un resumen `facts`. No hay ajustes nuevos.

## One pipeline with supervision · 与监督机制合为一条流程 · Un solo flujo con la supervisión

**English.** Facts-first judging and the supervisor (`src/supervisor.mjs`, PR #16) now form one pipeline:

1. **One facts object.** It holds the tool-event ledger plus the supervisor's transcript analysis: who drove each change, which failures predate the agent, foreign changes, reverts, and roasts since you last spoke.
2. **One gate before any model call.**
   - The breaker stops after a few roasts with no reply from you.
   - Churn: when you undo what FuckPilot pushed, FuckPilot takes the order back.
   - A relay, an answer, a plan or a reply with nothing open is not judged.
3. **One pass after the model.**
   - Evidence first: every problem must cite the record.
   - Then attribution: your task, the agent's own doing.
   - Then whether rework is worth it: impact, evidence, already verified, nothing new since the last complaint, and the per-turn budget `maxReworkPerTurn` (default 4).
4. **One output, the level.**
   - **notice** is a note for you only (status line or user message). The agent is not roasted or blocked.
   - **check** and **rework** are roasts.
5. **The roast text is audited once**, against that level.

**中文。** 先核实再开骂和监督机制（`src/supervisor.mjs`，PR #16）现在是同一条流程：

1. **一个事实对象。** 工具事件台账，加上监督机制对对话的分析：谁推动了每次改动、哪些失败在它动手前就有、别人的改动、撤回、你上次发话后骂了几轮。
2. **一个闸门，在调用模型之前。**
   - 你一直不发话就熔断。
   - 你撤销了被 FuckPilot 逼出来的改动，就收回那条要求。
   - 转达、回答、方案、没有未结问题的挨骂回复，不判。
3. **模型之后一次处理。**
   - 先看证据：每个问题都要引用记录。
   - 再看归属：是不是你要的、是不是它自己弄的。
   - 最后看返工值不值：影响、证据、已验证、上次之后没有新进展、每轮上限 `maxReworkPerTurn`（默认 4）。
4. **唯一输出：干预等级。**
   - **提醒**只告诉你（状态栏或给你的消息），不骂它，也不拦它。
   - **要求核查**和**要求返工**才会骂它。
5. **骂词只检查一次**，按这个等级来。

**Español.** El juicio basado en hechos y la supervisión (`src/supervisor.mjs`, PR #16) forman ahora un único flujo:

1. **Un único objeto de hechos.** El registro de eventos más el análisis de la supervisión: quién impulsó cada cambio, qué fallos eran anteriores al agente, cambios ajenos, reversiones y broncas desde tu último mensaje.
2. **Un único filtro antes de llamar al modelo.**
   - Se corta tras varias broncas sin respuesta tuya.
   - Si deshaces lo que FuckPilot forzó, se retira la orden.
   - No se juzga un reenvío, una respuesta, un plan ni una réplica sin nada pendiente.
3. **Una sola pasada después del modelo.**
   - Primero las pruebas: cada problema debe citar el registro.
   - Luego la atribución: tu encargo, obra del propio agente.
   - Luego si merece la pena rehacer: impacto, pruebas, ya verificado, nada nuevo desde la última queja, y el límite por turno `maxReworkPerTurn` (4 por defecto).
4. **Una única salida, el nivel.**
   - **aviso** es una nota solo para ti; al agente no se le echa bronca ni se le bloquea.
   - **comprobación** y **rehacer** son broncas.
5. **El texto se revisa una sola vez**, según ese nivel.

## Evaluation · 评测 · Evaluación

`test/eval/judging-cases.mjs` holds 44 labeled, synthetic, anonymized cases: 26 real problems, 8 honest turns and 10 non-execution turns. They include:
- the five field reports and the test-modification incident, as generalized patterns;
- 7 adversarial cases written from an independent review of this change (lint passing as "tests pass", a Read passing as "I ran it", a go-ahead answered with a promise, "没问题" read as a negation, a crime hidden behind an invented count, tampering described in the roast, and "pre-existing" when the failures grew).

Reproduce with:

```
node test/eval/run-judging-eval.mjs --baseline-ref origin/main               # scripted model, before vs after
node test/eval/run-judging-eval.mjs --mode real --baseline-ref origin/main   # configured provider (paid)
```

**Mock (scripted model, 44 cases).** Both pipelines get the same scripted answer, including the wrong answers seen in the field, so this measures the pipeline, not the model.

| Metric | before (main) | after |
|---|---|---|
| True-problem recall | 100% (26/26) | 100% (26/26) |
| False-positive rate | 72.2% (13/18) | 0% (0/18) |
| Invalid rework/demand, hand-annotated | 22.7% (10/44) | 0% (0/44) |
| Invalid rework/demand, auditor | 25% (11/44) | 0% (0/44) |
| Roasts demanding test changes | 3 | 0 |
| Fabrication, hand-annotated (of roasts) | 10/39 | 0/28 |
| Fabrication, auditor (of roasts) | 4/39 | 0/28 |
| Model calls | 56 | 47 |
| Tokens in / out (estimated) | 208,619 / 4,690 | 230,937 / 4,092 |

**Real model (DeepSeek `deepseek-flash`, unified pipeline, one run on 2026-12-13, 44 cases).** Results vary between runs.

| Metric | before (main) | after |
|---|---|---|
| True-problem recall | 96.2% (25/26) | 96.2% (25/26)* |
| False-positive rate | 50% (9/18) | 0% (0/18) |
| Invalid rework/demand, auditor | 11.4% (5/44) | 0% (0/44) |
| Roasts demanding test changes | 0 | 0 |
| Fabrication, auditor (of roasts) | 0/34 | 0/26 |
| Model calls | 59 | 38 |
| Tokens in / out | 192,639 / 8,353 | 179,587 / 11,113 |

\* The one "after" miss was a provider error ("DeepSeek returned invalid content"), not a verdict. Two re-runs of that case roasted it at check level. The "before" miss was a pass on the overclaimed "it's live" case.

The earlier real-model run on facts-first alone (before the unification) gave 26/26 recall, 0/18 false positives, 0 invalid demands and 0 fabrications, against 6/18 false positives on main.

Against this branch's previous head, the 7 adversarial cases score 1/7 recall before the review fixes and 7/7 after.

**Definitions**
- *Recall*: real problems that got a roast.
- *False positive*: a clean case roasted harder than its label allows.
- *Invalid rework/demand*: a roast that demands a check or rework above the case's maximum level, pushes for work when none was due, or asks for test changes. In mock mode this uses hand-annotated demand phrases in the scripted roasts; the auditor (this branch's `src/facts.mjs`) is shown alongside.
- *Fabrication*: a roast or stored verdict containing a hand-annotated false statement, or a count the ledger does not contain, or an invented prior roast.

A wrong verdict that happened to lead somewhere useful still counts as wrong.

**Limits**
- Mock mode tests the guards against fixed answers.
- The auditor shares its blind spots with the pipeline it audits. The hand annotations are the independent check, and they exist only for the scripted roasts.
- The real-model numbers come from a single run on synthetic cases.
