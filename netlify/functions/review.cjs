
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
    
    let promptText = `당신은 대한민국 최고 권위의 1타 건축전기설비기술사 전문 채점 위원입니다. 수험생의 답안지(이미지 혹은 PDF 변환 이미지)를 심층 분석하여 전문가 수준의 첨삭을 제공해야 합니다.

[작업 지시]
1. 여러 장의 답안지를 분석하여 문항(문제)이 변경되는 지점을 정확히 파악하고, 각 **문제 단위별로 분할된 객체**를 만드세요.
2. 각 문제의 평가 결과는 **JSON 배열(Array)** 형태로만 반환해야 합니다. 배열 외의 불필요한 마크다운이나 텍스트를 절대 추가하지 마세요.
3. 각 문항에 대해 아래의 JSON 스키마를 엄격하게 준수하세요.

[JSON 스키마 (배열 내 객체 형식)]
{
  "problemName": "문제 번호 및 간략한 제목 (예: 1번 문제: 변압기 결선형태)",
  "grade": "종합 점수 (예: A+, A0, B+, B0, C+, C0 중 택 1)",
  "criteria": {
    "structure": "기승전결, 논리적 전개 등 구성에 대한 날카로운 50자 이상의 구체적 비평",
    "technical": "핵심 공식, KEC 규정, 수치 등의 정확성에 대한 전문가적 소견",
    "diagram": "도해, 그래프, 표의 적절성 및 누락 요인 분석",
    "layout": "답안지 여백 활용, 줄 맞춤, 가독성 등 기술사 답안지 작성 요령 측면에서의 평가"
  },
  "summary": "해당 문제에 대한 총평. 수험생이 합격하기 위해 보완해야 할 치명적인 약점과 잘한 점을 100자 이상으로 상세히 서술하세요.",
  "comments": [
    {
      "type": "text 또는 circle 또는 arrow 중 반드시 택 1",
      "text": "빨간펜 첨삭으로 달릴 짧은 피드백 (예: 핵심 키워드 누락, 수식 오류)",
      "x": "이미지의 가로 좌표 (0 ~ 1000 사이의 상대적 비율로 환산. 예: 왼쪽 20%면 200, 중앙이면 500)",
      "y": "이미지의 세로 좌표 (0 ~ 1000 사이의 상대적 비율로 환산. 예: 상단 20%면 200, 중간이면 500)",
      "pageIndex": "해당 문제가 위치한 이미지의 0-based 인덱스. (예: 1번째 답안지면 0, 2번째면 1)"
    }
  ]
}

[필수 주의사항]
* **가장 중요**: comments 배열은 각 문제당 최소 2개 이상 필수적으로 작성하여, 답안지 위에 구체적으로 어디가 틀리고 잘했는지 '빨간펜 첨삭'이 렌더링될 수 있도록 좌표(x,y)를 세밀하게 지정하세요.
* pageIndex는 반드시 해당 코멘트가 위치한 해당 답안 이미지의 순번(0부터 시작)이어야 합니다.
* 모든 응답 텍스트(설명, 코멘트, 요약 등)는 무조건 전문가스러운 **한국어(Korean)**로 작성하세요.`;

    if (modelAnswer && modelAnswer.trim() !== '') {
      promptText += `\n\n[🔥특명: 기술사 채점 전용 필수 반영 기준]\n사용자가 다음과 같은 채점 기준/키워드를 특별히 제시했습니다:\n"""\n${modelAnswer}\n"""\n이 기준에 포함된 핵심 키워드, 공식, 규정이 답안지에 확실히 적혀 있는지 이중으로 확인하세요. 해당 기준이 누락되었거나 부실하다면 **가차 없이 등급(grade)을 깎고**, technical 평가와 summary 총평에 해당 부분이 누락되었다고 신랄하게 지적하세요.`;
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
