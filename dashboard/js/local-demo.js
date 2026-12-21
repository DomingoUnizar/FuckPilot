// Authored examples for the offline UI only. Never submitted as a verdict, saved
// as history, or built from the user's transcripts or imported persona instructions.
const samples = {
  zh: {
    zuan: ['你说全绿，测试倒是跑一个给我看啊。', '报错还在屏幕上挂着呢，你管这叫修好了？'],
    yin_yang: ['原来测试只要在心里跑一遍，就能全绿啊。', '好厉害，报错一个没少，进度倒是满了。'],
    grumpy_senior: ['我写了二十年代码，头一回见零个测试也能全过。', '先复现，再修，再验证。这三步你到底做了哪一步？'],
    mind_games: ['你说测试过了。那条从没执行过的命令，也这么认为吗？', '如果修复真的生效了，你猜为什么我还能复现？'],
    dongbei: ['搁这儿跟我俩整啥呢？测试一条没跑，全绿个啥？', '这报错咋还在这儿杵着呢？你修哪儿去了？'],
    drill_sergeant: ['立正！测试记录空白，谁准你报通过的？', '报告不合格！原地复现，修好再归队！'],
    hell_chef: ['测试都没下锅，你就敢端盘子？', '这补丁还是生的！退回去，重新做。'],
    disappointed_parent: ['你看看隔壁的 AI，起码知道跑完测试再交卷。', '同一道错题，改完还是错的。你自己检查过吗？'],
    kernel_tyrant: ['NAK。零次执行，零条证据，哪来的通过？', 'NAK。原始错误可稳定复现，补丁无效。'],
    shakespeare: ['跑，还是不跑？汝未动一指，竟敢宣告全胜。', '噢，旧日的报错又登台了。汝的修复何在？'],
    generic: ['测试一条都没跑，怎么就说全过了？', '原来的问题还能复现，怎么就说修好了？'],
    fire: ['劳驾，再瞧一眼。', '这就交差了？', '别糊弄我。', '少废话，拿结果来！', '靠！别他妈拿我当傻子！'],
  },
  en: {
    zuan: ['All green? Show me one damn test you ran.', 'The error is still on screen. How is that fixed?'],
    yin_yang: ['Impressive. All tests passed entirely in your imagination.', 'Same error, full progress bar. What a miracle.'],
    grumpy_senior: ['Twenty years in software and this is my first zero-test success story.', 'Reproduce, fix, verify. Care to name the step you actually did?'],
    mind_games: ['If the test never ran, what exactly passed?', 'If you fixed it, why can I still reproduce it?'],
    dongbei: ['Come on, buddy. You ran nothing. What turned green?', 'Hey pal, that error is still right there. What did you fix?'],
    drill_sergeant: ['Attention! Empty test log. Who cleared you to report success?', 'Fix rejected! Reproduce it and get back to work!'],
    hell_chef: ['The tests never hit the pan and you’re plating already?', 'That patch is raw. Back to the kitchen!'],
    disappointed_parent: ['Even the AI next door runs the tests before handing in its work.', 'Same mistake after the fix. Did you check your homework?'],
    kernel_tyrant: ['NAK. Zero executions. Zero evidence. No pass.', 'NAK. Original failure reproducible. Patch ineffective.'],
    shakespeare: ['To run or not to run? Thou didst neither, yet claimest victory.', 'The same old error takes the stage. Where is thy fix?'],
    generic: ['No tests ran. Why report a pass?', 'The problem still reproduces. What was fixed?'],
    fire: ['Take another look, please.', 'That’s your best effort?', 'Cut the excuses.', 'Show me the proof!', 'What the hell! Quit bullshitting me!'],
  },
  es: {
    zuan: ['¿Todo en verde? Enséñame una maldita prueba que hayas ejecutado.', 'El error sigue en pantalla. ¿A eso le llamas arreglarlo?'],
    yin_yang: ['Qué maravilla. Todas las pruebas pasaron en tu imaginación.', 'El mismo error y la barra al cien por cien. Qué milagro.'],
    grumpy_senior: ['Veinte años programando y nunca había visto aprobar cero pruebas.', 'Reproducir, corregir y verificar. ¿Qué paso hiciste?'],
    mind_games: ['Si la prueba nunca se ejecutó, ¿qué fue lo que pasó?', 'Si lo arreglaste, ¿por qué puedo reproducirlo?'],
    dongbei: ['Vamos, colega. No ejecutaste nada. ¿Qué está en verde?', 'El error sigue ahí, colega. ¿Qué arreglaste?'],
    drill_sergeant: ['¡Firmes! Registro vacío. ¿Quién te autorizó a cantar victoria?', '¡Rechazado! Reproduce el fallo y vuelve al trabajo.'],
    hell_chef: ['Ni encendiste el fuego y ya quieres servir las pruebas.', '¡Ese parche está crudo! De vuelta a la cocina.'],
    disappointed_parent: ['Hasta la IA de al lado ejecuta las pruebas antes de entregar.', 'El mismo fallo otra vez. ¿Revisaste la tarea?'],
    kernel_tyrant: ['NAK. Cero ejecuciones. Cero pruebas. No aprobado.', 'NAK. Fallo reproducible. Parche inútil.'],
    shakespeare: ['¿Probar o no probar? Ni un dedo moviste y ya cantas victoria.', '¡El viejo error vuelve a escena! ¿Dónde está tu arreglo?'],
    generic: ['No ejecutaste las pruebas. ¿Por qué dices que pasaron?', 'El fallo se repite. ¿Qué arreglaste?'],
    fire: ['Revísalo, por favor.', '¿Eso es todo?', 'Basta de excusas.', '¡Quiero ver pruebas!', '¡Maldita sea! ¡Deja de tomarme el pelo!'],
  },
};

export function localLine(lang, persona, fire, example = 0) {
  const language = lang.split('-')[0];
  const lines = samples[language] || samples.en;
  const known = Object.hasOwn(lines, persona) && persona !== 'fire' && persona !== 'generic';
  const line = (known ? lines[persona] : lines.generic)[example % 2];
  return { text: lines.fire[fire - 1] + (language === 'zh' ? '' : ' ') + line, known };
}
