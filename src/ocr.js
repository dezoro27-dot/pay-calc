// 스케줄표 캡처 읽기 (Claude AI)
// API 키는 설정 화면에서 입력하며, 이 휴대폰 브라우저에만 저장됩니다.
import Anthropic from 'https://esm.sh/@anthropic-ai/sdk@1.9.0';

const SCHEMA = {
  type: 'object',
  properties: {
    entries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD' },
          start: { type: 'string', description: 'HH:MM, 없으면 빈 문자열' },
          end: { type: 'string', description: 'HH:MM, 없으면 빈 문자열' },
          hours: { type: 'number', description: '근무시간(0.5 단위)' },
        },
        required: ['date', 'start', 'end', 'hours'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string', description: '읽기 어려웠던 부분 등 사용자에게 알릴 말 (없으면 빈 문자열)' },
  },
  required: ['entries', 'notes'],
  additionalProperties: false,
};

/** 큰 사진·HEIC 사진도 보낼 수 있게 JPEG로 줄여서 base64로 바꿈 */
async function imageToJpegBase64(file, maxSide = 2000) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('이미지를 열 수 없습니다. JPG나 PNG 캡처로 다시 올려주세요.'));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readSchedule({ apiKey, file, employeeName, year, month }) {
  if (!apiKey) throw new Error('설정 화면에서 Claude API 키를 먼저 넣어주세요.');
  const data = await imageToJpegBase64(file);
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  const prompt = [
    '이 이미지는 가게 직원 근무 스케줄표입니다.',
    `직원 "${employeeName}"의 근무 일정만 찾아 날짜별로 정리해 주세요.`,
    '표에 직원이 한 명뿐이거나 이름이 따로 없으면 그 일정을 이 직원의 것으로 보세요.',
    `연도나 월이 표에 없으면 ${year}년 ${month}월로 보세요. 날짜는 YYYY-MM-DD 형식으로 쓰세요.`,
    '시작·종료 시각이 있으면 HH:MM(24시간)으로 적고, hours는 종료-시작 시간입니다. 표에 휴게시간이 적혀 있으면 빼세요.',
    '시각 없이 시간 수만 있으면 start와 end는 빈 문자열로 두세요. hours는 0.5시간 단위로 반올림하세요.',
    '같은 날 두 번 근무하면 항목을 두 개로 나누세요. 휴무·OFF·빈칸인 날은 넣지 마세요.',
    '이름을 못 찾았거나 흐려서 확실하지 않은 부분은 notes에 한국어로 짧게 적어주세요.',
  ].join('\n');

  let res;
  try {
    res = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
            { type: 'text', text: prompt },
          ],
        },
      ],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error('API 키가 올바르지 않습니다. 설정에서 다시 확인해주세요.');
    if (err instanceof Anthropic.PermissionDeniedError) throw new Error('이 API 키로는 사용할 수 없습니다. 키 권한·결제 상태를 확인해주세요.');
    if (err instanceof Anthropic.RateLimitError) throw new Error('잠시 요청이 많습니다. 1분 뒤 다시 시도해주세요.');
    if (err instanceof Anthropic.BadRequestError) throw new Error(`요청을 처리하지 못했습니다: ${err.message}`);
    if (err instanceof Anthropic.APIConnectionError) throw new Error('인터넷 연결을 확인해주세요.');
    if (err instanceof Anthropic.APIError) throw new Error(`AI 서버 오류(${err.status}). 잠시 뒤 다시 시도해주세요.`);
    throw err;
  }

  if (res.stop_reason === 'refusal') throw new Error('이 이미지는 읽을 수 없었습니다. 다른 캡처로 시도해주세요.');
  if (res.stop_reason === 'max_tokens') throw new Error('표가 너무 커서 다 읽지 못했습니다. 나눠서 캡처해주세요.');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parsed = JSON.parse(text);
  return {
    entries: parsed.entries
      .filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date))
      .map((e) => ({ ...e, hours: Math.round(Number(e.hours) * 2) / 2 })),
    notes: parsed.notes || '',
  };
}
