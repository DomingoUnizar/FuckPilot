// Original cut-paper characters. Local origin at the centre of each face.
export function monitor(p, k, paper, shade, accent, mood = 'panic') {
  const { rect, oval, path, at } = p;
  path('M-54 -117L-93 -192M-54 -117L-18 -176', null, k, 10);
  oval(-93, -192, 14, 14, accent, k, 8);
  oval(-18, -176, 10, 10, paper, k, 7);
  rect(-182, -100, 345, 246, shade, 43, k, 12);
  rect(-156, -122, 339, 246, paper, 43, k, 12);
  for (let i = 0; i < 6; i++) rect(-172, 9 + i * 12, 12, 5, k);
  rect(-132, -95, 291, 174, k, 36);
  path('M-110 -42 Q-113 -76 -79 -76 H-49 M-111 -23v2', null, shade, 6);
  rect(-105, 94, 77, 11, k, 6);
  for (const x of [85, 112, 139]) oval(x, 99, 8, 8, x === 139 ? accent : k, k, 3);
  const smug = mood === 'smug',
    outlaw = mood === 'outlaw';
  for (const d of [-1, 1])
    at(23 + d * 53, -22, 1, 0, () => {
      if (smug) {
        path('M-33 10 Q0 -42 32 10 Q0 -6 -33 10', paper, paper, 5);
      } else {
        oval(0, 0, 39, 48, paper);
        oval(d * 6 + 9, 4, outlaw ? 12 : 9, outlaw ? 26 : 14, k);
        oval(d * 6 + 12, 0, 3, 4, paper);
        if (outlaw) path(d < 0 ? 'M-50 -54L42 -5V-54' : 'M50 -54L-42 -5V-54', k, k, 8);
      }
      for (let i = 0; i < 3; i++) path('M' + (-17 + i * 11) + ' 45l-6 10', null, accent, 4);
    });
  if (smug) path('M-10 22 Q15 35 65 14 Q28 83 -10 22', paper, paper, 4);
  else if (!outlaw) path('M-12 58 Q11 5 56 55L39 49L27 57L7 48Z', accent, paper, 4);
  if (mood === 'panic') {
    for (const [x, y, a] of [
      [-165, -108, -0.7],
      [-211, -51, -1],
      [183, -127, 0.7],
    ])
      at(x, y, 1, a, () => {
        path('M0 26Q-38 -6 0 -49 Q38 -6 0 26Z', paper, k, 8);
        path('M-8 -3l3 -13', null, shade, 5);
      });
  }
}

export function inferno(p, k, paper, hot, yellow) {
  const { path, oval, at } = p;
  path(
    'M-12 161C-155 156 -212 27 -155 -92Q-141 -45 -103 -53Q-140 -148 -56 -216Q-63 -131 -13 -134Q63 -145 44 -239Q162 -148 113 -45Q153 -61 156 -96C239 73 100 177 -12 161Z',
    hot,
    k,
    13,
  );
  path(
    'M-102 93Q-157 16 -106 -16L-81 17Q-81 -59 -28 -83Q-38 -41 9 -49Q79 -63 78 -118Q132 -68 104 3L136 -9Q159 49 103 100Q0 183 -102 93',
    yellow,
  );
  for (const d of [-1, 1])
    at(-13, 0, 1, 0, () => {
      p.g.scale(d, 1);
      path('M8 13L99 -30Q113 57 8 13', paper, k, 10);
      oval(30, 10, 10, 12, k);
      path('M0 -10L76 -50', null, k, 12);
    });
  path('M-78 93Q-41 22 53 60L71 83Q-17 63 -78 93', paper, k, 9);
  path('M-35 60l3 15 M17 54l3 20', null, k, 5);
  path(
    'M-174 -145Q-206 -162 -191 -208Q-151 -171 -174 -145M115 -194Q127 -235 157 -245Q164 -211 115 -194',
    yellow,
    k,
    7,
  );
}
