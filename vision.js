// Claude 비전 판독: 답안 글씨를 그림으로 보내 칸마다 글자를 읽는다. (부모님 메뉴에 API 키를 넣었을 때만)
// 정답 문장은 보내지 않는다. 정답을 알면 틀린 맞춤법을 바르게 고쳐 읽기 때문이다.
const API_KEY_STORE = 'dictation-api-key';      // 백업 파일에 섞이지 않게 store와 따로 저장
const VISION_MODEL = 'claude-opus-5-6';
const getApiKey = () => { try { return localStorage.getItem(API_KEY_STORE) || ''; } catch { return ''; } };

async function claudeRequest(content, schema) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: {
        'content-type': 'application/json', 'x-api-key': getApiKey(), 'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01', 'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: VISION_MODEL, max_tokens: 16000, fallbacks: 'default',
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        messages: [{ role: 'user', content }]
      })
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.stop_reason !== 'end_turn') throw new Error(j.stop_reason);
    return JSON.parse(j.content.find(b => b.type === 'text').text);
  } finally { clearTimeout(timer); }
}

// 글씨가 있는 칸만 한 줄에 10칸씩, 칸 위에 칸 번호를 적어 그린다.
function answerImage(a) {
  const used = a.cells.map((s, k) => [s, k]).filter(([s]) => s.length);
  const T = 112, H = 20, cols = 10;
  const cv = document.createElement('canvas');
  cv.width = Math.min(cols, used.length) * T; cv.height = Math.ceil(used.length / cols) * (T + H);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  used.forEach(([s, k], n) => {
    const x = (n % cols) * T, y = Math.floor(n / cols) * (T + H);
    ctx.fillStyle = '#c00'; ctx.font = '14px sans-serif'; ctx.fillText(String(k), x + 4, y + 15);
    ctx.strokeStyle = '#9bb'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + H + 0.5, T - 1, T - 1);
    ctx.save(); ctx.translate(x, y + H); drawStrokes(ctx, s, a.size, T / a.size); ctx.restore();
  });
  return cv.toDataURL('image/png').split(',')[1];
}

const VISION_PROMPT = `위 그림들은 초등학교 1학년 아이의 받아쓰기 답안을 원고지 칸 단위로 그린 것입니다. 각 칸 위의 빨간 숫자는 칸 번호입니다.
칸마다 실제로 그려진 글자 하나(한글 음절 또는 문장 부호)를 그대로 옮겨 적으세요.
- 채점용이므로 맞춤법을 절대 고치지 마세요. 틀린 글자도, 없는 낱말도 쓰인 모양 그대로 적습니다. 앞뒤 글자로 추측하지 말고 자음·모음·받침 획을 보고 판단합니다.
- 삐뚤게 쓴 것은 너그럽게 읽되, 받침이 빠지거나 다르면 보이는 대로 적습니다.
- 문장 부호(. , ? ! 따옴표)는 칸 안의 위치와 모양으로 구별합니다.
- 글자로 볼 수 없는 낙서는 char를 빈 문자열로 둡니다.`;

// 반환: Map('문제번호:칸번호' → 글자). 실패하면 예외.
async function visionRead(answers) {
  const content = [];
  for (const a of answers) {
    if (!a.cells.some(s => s.length)) continue;
    content.push({ type: 'text', text: '답안 no=' + a.no }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: answerImage(a) } });
  }
  if (!content.length) return new Map();
  content.push({ type: 'text', text: VISION_PROMPT });
  const obj = props => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
  const int = { type: 'integer' };
  const out = await claudeRequest(content, obj({ answers: { type: 'array', items: obj({ no: int, cells: { type: 'array', items: obj({ i: int, char: { type: 'string' } }) } }) } }));
  const map = new Map();
  for (const a of out.answers) for (const c of a.cells) map.set(a.no + ':' + c.i, c.char.trim());
  return map;
}
