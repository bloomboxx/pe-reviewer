
const { GoogleGenerativeAI } = require("@google/generative-ai");

exports.handler = async (event, context) => {
  // CORS 처리
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      },
      body: "",
    };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const { images, image, mimeType, modelAnswer } = JSON.parse(event.body);
    const API_KEY = process.env.VITE_GEMINI_API_KEY;
    
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`;
    
    let promptText = `당신은 대한민국 최고 권위의 건축전기설비기술사 전문 채점 위원입니다. 수험생의 답안지 이미지를 심층 분석하여 전문가 수준의 첨삭을 제공해야 합니다.

[작업 지시]
1. 여러 장의 답안지를 분석하여 문항이 바뀌는 지점을 정확히 파악하고, 각 문제 단위별로 분리된 객체를 만드세요.
2. 반드시 JSON 배열(Array) 형태로만 반환하세요. 배열 외의 마크다운이나 설명 텍스트는 절대 추가하지 마세요.
3. 아래 JSON 스키마를 엄격히 준수하세요.

[등급 기준 — 대부분의 답안은 B 또는 C 수준임을 명심하고 관대하게 채점하지 마세요]
- A+ : 완벽하거나 그에 준하는 답안. 극히 드뭄.
- A0 : 매우 우수. 핵심 요건 대부분 충족, 사소한 미흡만 있음.
- B+ : 평균 이상. 핵심 개념은 있으나 눈에 띄는 약점 존재.
- B0 : 평균. 최소 기준은 충족하나 중요한 누락 요소 있음.
- C+ : 평균 이하. 기초 이해는 있으나 중대한 오류나 누락 다수.
- C0 : 불량. 핵심 개념 오해 또는 대부분 누락.
- D  : 완전히 주제를 벗어났거나, 판독 불가, 치명적 오류.

[감점 기준 — 아래 해당 시 등급 하향]
- 도해가 필요한 문제에서 도해 누락 → 1단계 하향
- 공식 유도 없이 결과만 기재 → 1단계 하향
- KEC 조항 번호 오기재 → 1단계 하향
- 답안 여백이 60% 이상 (내용이 너무 빈약) → 1단계 하향
- 서론·본론·결론의 논리 흐름 단절 → 1단계 하향

[JSON 스키마]
[
  {
    "problemName": "문제 번호 및 간략한 제목 (예: 1번 문제: 변압기 결선형태)",
    "grade": "A+ | A0 | B+ | B0 | C+ | C0 | D 중 하나",
    "criteria": {
      "structure": "서론·본론·결론 및 논리적 전개에 대한 50자 이상의 구체적 비평",
      "technical": "핵심 공식, KEC 규정, 수치 정확성에 대한 전문가적 소견",
      "diagram": "도해·그래프·표의 적절성 및 누락 요인 분석",
      "layout": "여백 활용, 줄 맞춤, 가독성 등 기술사 답안 작성 요령 측면의 평가"
    },
    "summary": "합격을 위해 보완해야 할 치명적 약점과 잘한 점을 100자 이상 구체적으로 서술",
    "comments": [
      {
        "type": "text | circle | arrow 중 하나",
        "text": "빨간펜 첨삭 코멘트 (짧고 날카롭게)",
        "x": "가로 좌표 (0~1000 사이 상대값, 예: 왼쪽 20%면 200)",
        "y": "세로 좌표 (0~1000 사이 상대값, 예: 상단 30%면 300)",
        "pageIndex": "해당 답안 이미지의 0-based 인덱스"
      }
    ]
  }
]

[필수 주의사항]
- comments는 각 문제당 최소 2개 이상 반드시 작성하세요.
- pageIndex는 해당 코멘트가 실제로 위치한 이미지 순번(0부터 시작)이어야 합니다.
- 모든 텍스트는 반드시 한국어로 작성하세요.`;

    if (modelAnswer && modelAnswer.trim() !== '') {
      promptText += `\n\n[🔥 특별 채점 기준 — 최우선 적용]\n사용자가 다음 기준을 직접 제시했습니다:\n"""\n${modelAnswer}\n"""\n이 기준의 키워드·공식·규정이 답안에 명확히 기재되어 있는지 반드시 확인하고, 누락 또는 부실하다면 가차 없이 등급을 하향하고 그 이유를 technical 및 summary에 명시하세요.`;
    }

    const parts = [
      { text: promptText }
    ];

    if (Array.isArray(images)) {
      images.forEach(img => {
        parts.push({
          inline_data: { mime_type: mimeType, data: img }
        });
      });
    } else if (image) {
      parts.push({
        inline_data: { mime_type: mimeType, data: image }
      });
    }

    const payload = {
      contents: [{
        parts: parts
      }],
      safetySettings: [
        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
      ],
      generationConfig: {
        temperature: 0.1,
        response_mime_type: "application/json"
      }
    };

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("API Error Response:", errText);
      throw new Error(`Gemini API Error: ${response.status}`);
    }

    const data = await response.json();
    console.log("Full Gemini Data:", JSON.stringify(data, null, 2));
    
    if (!data.candidates || !data.candidates[0]) {
      throw new Error("AI 응답이 없습니다.");
    }

    const aiText = data.candidates[0].content.parts[0].text;
    console.log("Finish Reason:", data.candidates[0].finishReason);

    return {
      statusCode: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: aiText,
    };
  } catch (error) {
    console.error("Function Error Details:", error);
    return {
      statusCode: 500,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ 
        error: error.message
      }),
    };
  }
};
