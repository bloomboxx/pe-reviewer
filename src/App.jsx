import React, { useState, useRef, useEffect } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * 건축전기설비기술사 전문 AI 채점 시스템
 */
function App() {
  const [images, setImages] = useState([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isCaching, setIsCaching] = useState(false);
  const [cachedContentName, setCachedContentName] = useState(null);
  const [cachedFileName, setCachedFileName] = useState("");
  const [feedbacks, setFeedbacks] = useState([]); // Changed to array of problems
  const [activeProblemIndex, setActiveProblemIndex] = useState(0); // Tracks which problem tab is open
  const [modelAnswer, setModelAnswer] = useState(""); // User's custom keywords/criteria
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length > 0) {
      setIsParsing(true);
      try {
        const newImagesPromises = files.map(async (file) => {
          if (file.type === 'application/pdf') {
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            const pdfImages = [];
            for (let i = 1; i <= pdf.numPages; i++) {
              const page = await pdf.getPage(i);
              const viewport = page.getViewport({ scale: 2.0 });
              const canvas = document.createElement('canvas');
              const ctx = canvas.getContext('2d');
              canvas.width = viewport.width;
              canvas.height = viewport.height;
              await page.render({ canvasContext: ctx, viewport }).promise;
              pdfImages.push(canvas.toDataURL('image/jpeg', 0.85));
            }
            return pdfImages;
          } else {
            return new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = (event) => resolve([event.target.result]);
              reader.readAsDataURL(file);
            });
          }
        });
        
        const results = await Promise.all(newImagesPromises);
        const flatResults = results.flat();
        setImages(prev => [...prev, ...flatResults]);
        setFeedbacks([]);
        setActiveProblemIndex(0);
      } catch (err) {
        console.error("File processing error:", err);
        alert("파일 처리 중 오류가 발생했습니다: " + err.message);
      } finally {
        setIsParsing(false);
      }
    }
    // reset input value so same files can be selected again if needed
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const resetImages = () => {
    setImages([]);
    setActiveImageIndex(0);
    setFeedbacks([]);
    setActiveProblemIndex(0);
    setIsProcessing(false);
  };

  useEffect(() => {
    if (images.length > 0 && canvasRef.current) {
      renderCanvas();
    }
  }, [images, activeImageIndex, feedbacks, activeProblemIndex]);

  const renderCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      const maxWidth = window.innerWidth * 1.0;
      const scale = Math.min(maxWidth / img.width, 1.2);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      
      // Draw annotations for the currently active problem, filtering by current active image page
      if (feedbacks.length > 0 && feedbacks[activeProblemIndex]) {
        drawAnnotations(ctx, feedbacks[activeProblemIndex], scale); 
      }
    };
    img.src = images[activeImageIndex];
  };

  const resizeImage = (dataUrl, maxDimension = 1000) => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDimension) {
            height *= maxDimension / width;
            width = maxDimension;
          }
        } else {
          if (height > maxDimension) {
            width *= maxDimension / height;
            height = maxDimension;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = dataUrl;
    });
  };

  const getBase64 = async (imgData) => {
    if (!imgData) return null;
    
    let targetData = imgData;
    if (!imgData.startsWith('data:')) {
      try {
        const response = await fetch(imgData);
        const blob = await response.blob();
        targetData = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        });
      } catch (e) {
        console.error("Fetch Error:", e);
        return null;
      }
    }

    const resizedData = await resizeImage(targetData);
    return resizedData.split(',')[1];
  };

  const getPromptText = (modelAnswer) => {
    let prompt = `당신은 대한민국 최고 권위의 건축전기설비기술사 전문 채점 위원입니다. 수험생의 답안지 이미지를 심층 분석하여 전문가 수준의 첨삭을 제공해야 합니다.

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
      prompt += `\n\n[🔥 특별 채점 기준 — 최우선 적용]\n사용자가 다음 기준을 직접 제시했습니다:\n"""\n${modelAnswer}\n"""\n이 기준의 키워드·공식·규정이 답안에 명확히 기재되어 있는지 반드시 확인하고, 누락 또는 부실하다면 가차 없이 등급을 하향하고 그 이유를 technical 및 summary에 명시하세요.`;
    }
    return prompt;
  };

  const extractJsonFromResponse = (text) => {
    // Try to extract JSON from backtick-wrapped block first
    const backtickMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (backtickMatch) {
      return JSON.parse(backtickMatch[1].trim());
    }
    // Fall back to finding a raw JSON object
    const jsonMatch = text.match(/\{[\s\S]*"grade"[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
    throw new Error('JSON을 응답에서 찾을 수 없습니다.');
  };

  const callOllamaDirectly = async (base64Images, modelAnswer) => {
    const OLLAMA_URL = 'http://localhost:11434/api/generate';
    const prompt = getPromptText(modelAnswer);
    // llama3.2-vision supports only 1 image per request - use the first one
    // Remove format:'json' so the model can reason freely before generating JSON
    const payload = {
      model: 'llama3.2-vision',
      prompt: prompt,
      images: [base64Images[0]],
      stream: false,
      options: { temperature: 0.3, top_p: 0.9 }
    };
    const response = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ollama 오류: ${errText}`);
    }
    const data = await response.json();
    if (!data.response) throw new Error('AI 응답이 없습니다.');
    console.log('Raw Ollama response:', data.response);
    return extractJsonFromResponse(data.response);
  };

  const processAI = async () => {
    if (images.length === 0) return;
    setIsProcessing(true);

    try {
      console.log("이미지 최적화 및 분석 요청 중...");
      const base64Images = await Promise.all(images.map(img => getBase64(img)));
      
      if (base64Images.some(img => !img)) {
        throw new Error("이미지 처리 중 오류가 발생했습니다.");
      }

      let resultData;
      if (window.electronAPI) {
        // Electron desktop app environment
        resultData = await window.electronAPI.analyzeImage({
          images: base64Images,
          mimeType: "image/jpeg",
          modelAnswer: modelAnswer,
          cachedContentName: cachedContentName
        });
      } else {
        // Fallback: call local Ollama directly from browser
        console.log("Electron API 없음. 로컬 Ollama에 직접 연결 시도...");
        resultData = await callOllamaDirectly(base64Images, modelAnswer);
      }

      // resultData is expected to be an array of objects
      if (Array.isArray(resultData)) {
        setFeedbacks(resultData);
      } else if (resultData.problemName || resultData.grade) {
        setFeedbacks([resultData]); // fallback if AI didn't wrap in array
      } else {
         throw new Error("AI 응답 형식이 올바르지 않습니다.");
      }
      
      setActiveImageIndex(0); 
      setActiveProblemIndex(0);
      
    } catch (error) {
      console.error("Analysis Error Details:", error);
      alert(`AI 분석 중 오류가 발생했습니다: ${error.message}\n(이미지 크기를 줄이거나 잠시 후 다시 시도해 주세요.)`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportPDF = async () => {
    if (window.electronAPI && window.electronAPI.exportPDF) {
      try {
        const result = await window.electronAPI.exportPDF();
        if (result.success) {
          alert("PDF 저장이 완료되었습니다:\n" + result.filePath);
        } else if (!result.canceled) {
          alert("PDF 저장 중 오류가 발생했습니다: " + result.error);
        }
      } catch (e) {
        alert("PDF 저장 중 오류가 발생했습니다: " + e.message);
      }
    } else {
      alert("데스크탑 환경에서만 지원되는 기능입니다.");
    }
  };

  const handleCreateCache = async () => {
    if (window.electronAPI && window.electronAPI.createCache) {
      setIsCaching(true);
      try {
        const result = await window.electronAPI.createCache({ modelAnswer });
        if (result.success) {
          setCachedContentName(result.cacheName);
          setCachedFileName(result.fileName);
          alert(`캐싱 완료!\n이제 [${result.fileName}] 내용을 기반으로 훨씬 빠르고 정확한 첨삭이 진행됩니다.`);
        } else if (!result.canceled) {
          alert("캐시 생성 중 오류가 발생했습니다: " + result.error);
        }
      } catch (e) {
        alert("캐시 생성 중 오류가 발생했습니다: " + e.message);
      } finally {
        setIsCaching(false);
      }
    } else {
      alert("데스크탑 환경에서만 지원되는 기능입니다.");
    }
  };

  const runDemo = () => {
    setImages(['/demo_answer.png', '/demo_answer.png']); // duplicate for multi-page demo
    setActiveImageIndex(0);
    setFeedbacks([
      {
        problemName: '1번 문제: 변압기 결선',
        grade: 'A0',
        criteria: {
          structure: '정의, 도해, 결론의 흐름이 매우 논리적임',
          technical: '비율차동계전기 결선 관련 기술적 설명이 명확함',
          diagram: '결선도에서 일부 심벌 표기 오류',
          layout: '답안 공간 활용이 우수하며 전문 용어 사용이 적절함'
        },
        comments: [
          { type: 'text', text: '← 비율차동계전기 결선도 보완 要', x: 250, y: 400, pageIndex: 0 },
          { type: 'circle', text: '방향성 일치', x: 550, y: 300, pageIndex: 0 }
        ],
        summary: "전반적으로 우수한 답안입니다. 특히 공학적 근거 제시가 돋보입니다. 다만 1페이지 도해에서 미세한 심벌 수정이 필요합니다."
      },
      {
        problemName: '2번 문제: 접지 시스템',
        grade: 'B+',
        criteria: {
          structure: '도입부는 좋으나 결론부가 다소 빈약함',
          technical: 'KEC 규정에 따른 접지 표시가 정확함',
          diagram: '접지 극 연결 상세도가 누락됨',
          layout: '여백이 많아 추가 설명이 필요함'
        },
        comments: [
          { type: 'arrow', text: '← KEC 2024 개정안 반영 굿!', x: 400, y: 700, pageIndex: 1 }
        ],
        summary: "법규 반영은 훌륭하나, 상세도 누락으로 인해 감점 요인이 있습니다."
      }
    ]);
    setActiveProblemIndex(0);
  };

  const drawAnnotations = (ctx, fb, scale) => {
    if (!fb) return;
    // ...existing logic for grade and comments...
    const canvasWidth = canvasRef.current.width;
    const canvasHeight = canvasRef.current.height;

    // 1. 등급 표기
    const gradeX = canvasWidth * 0.15;
    const gradeY = canvasHeight * 0.12;
    ctx.save();
    ctx.translate(gradeX, gradeY);
    ctx.rotate(-0.15);
    ctx.font = `bold ${Math.round(160 * scale)}px "Courier New"`;
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = Math.max(5, 8 * scale);
    ctx.strokeRect(-40, -140, 300, 180);
    ctx.fillStyle = '#ff0000';
    ctx.fillText(fb.grade, 0, 0);
    ctx.restore();

    // 2. 개별 첨삭 (현재 화면에 떠있는 이미지 index와 코멘트의 pageIndex가 일치할 때만 그림)
    if (fb.comments && Array.isArray(fb.comments)) {
      fb.comments.forEach(comment => {
        // pageIndex 속성이 없으면 하위 호환을 위해 첫 번째 페이지(0)로 간주
        const cPage = comment.pageIndex !== undefined ? comment.pageIndex : 0;
        if (cPage !== activeImageIndex) return;

        let x = (comment.x / 1000) * canvasWidth;
        let y = (comment.y / 1000) * canvasHeight;
        
        ctx.strokeStyle = '#ff0000';
        ctx.fillStyle = '#ff0000';
        ctx.lineWidth = Math.max(4, 6 * scale);
        ctx.font = `bold ${Math.round(64 * scale)}px "Noto Sans KR"`;
        ctx.textBaseline = 'middle'; // 수직 중앙 정렬로 기준점 변경
        ctx.shadowColor = 'white';
        ctx.shadowBlur = 4;

        if (comment.type === 'circle') {
          ctx.beginPath();
          ctx.ellipse(x, y, 100 * scale, 60 * scale, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (comment.type === 'arrow') {
          ctx.beginPath();
          ctx.moveTo(x - 60 * scale, y);
          ctx.lineTo(x, y);
          ctx.lineTo(x - 20 * scale, y - 20 * scale);
          ctx.moveTo(x, y);
          ctx.lineTo(x - 20 * scale, y + 20 * scale);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(x - 50 * scale, y);
          ctx.quadraticCurveTo(x, y - 50 * scale, x + 50 * scale, y);
          ctx.stroke();
        }
        
        // 텍스트가 화면 밖으로 나가지 않도록 위치 보정
        const textToDraw = comment.text || '';
        const textMetrics = ctx.measureText(textToDraw);
        const textWidth = textMetrics.width;
        const padding = 20 * scale;
        
        // 기본 텍스트 렌더링 X 위치 (도형 우측 약간 빗겨서)
        let textX = x + 70 * scale;
        let textY = y + 20 * scale;

        // 텍스트 오른쪽 끝이 캔버스를 넘어가면 X 좌표를 좌측으로 당김
        if (textX + textWidth + padding > canvasWidth) {
          textX = canvasWidth - textWidth - padding;
        }
        // 텍스트 왼쪽 끝이 캔버스를 넘어가면 X 좌표를 우측으로 밂 (도형이 너무 왼쪽에 있을 경우)
        if (textX - padding < 0) {
           textX = padding;
        }

        // 텍스트 아래쪽 끝이 캔버스를 넘어가면 Y 좌표를 위로 올림
        if (textY + padding > canvasHeight) {
          textY = canvasHeight - padding;
        }
        // 텍스트 위쪽 끝이 캔버스를 넘어가면 Y 좌표를 아래로 내림
        if (textY - padding < 0) {
          textY = padding;
        }

        ctx.fillText(textToDraw, textX, textY);
        ctx.shadowBlur = 0;
      });
    }
  };

  return (
    <div className="app-container">
      <header className="no-print">
        <div className="logo-group">
          <h1>건축전기설비기술사 첨삭 AI</h1>
          <span className="subtitle">Expert Analysis with Local AI (Ollama)</span>
        </div>
        <div className="actions">
          {images.length > 0 && (
            <>
              {feedbacks.length > 0 && window.electronAPI && window.electronAPI.exportPDF && (
                <button className="btn-secondary" onClick={handleExportPDF}>
                  결과 PDF 저장
                </button>
              )}
              <button className="btn-secondary" onClick={resetImages}>
                초기화
              </button>
            </>
          )}
          <button className="btn-premium" onClick={processAI} disabled={images.length === 0 || isProcessing}>
            {isProcessing ? '전문 채점관 분석 중...' : 'AI 첨삭 시작'}
          </button>
        </div>
      </header>

      <main className="main-content">
        <div className="image-area">
          {images.length === 0 && (
            <label className="upload-overlay" onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }} onDrop={(e) => {
              e.preventDefault(); e.stopPropagation();
              const files = Array.from(e.dataTransfer.files);
              if (files.length > 0) handleFileUpload({ target: { files } });
            }}>
              <div className="upload-box">
                <div className="icon">📄</div>
                <p>{isParsing ? 'PDF 문서를 분석하는 중입니다...' : '여러 장의 답안지 스캔본이나 PDF 파일을 한 번에 업로드하세요'}</p>
                <input type="file" ref={fileInputRef} hidden multiple onChange={handleFileUpload} accept="image/*,application/pdf" />
              </div>
            </label>
          )}
          
          {images.length > 0 && (
            <div className="gallery-container no-print">
              <div className="criteria-input-wrapper">
                <div className="criteria-header">
                  <label className="criteria-label">⚖️ 맞춤형 채점 연동 기준 (선택 사항)</label>
                  {window.electronAPI && window.electronAPI.createCache && (
                    <button 
                      className={`btn-cache ${cachedContentName ? 'active' : ''}`}
                      onClick={handleCreateCache}
                      disabled={isCaching}
                      title="KEC 규정집이나 관련 교재 PDF를 로컬 RAG 벡터 DB에 학습시킵니다."
                    >
                      {isCaching ? '📚 로컬 문서 캐싱 중...' : (cachedContentName ? `✅ RAG 캐시 적용됨: ${cachedFileName}` : '📚 참고 자료(최대 2000p) 로컬에 학습시키기')}
                    </button>
                  )}
                </div>
                <textarea 
                  className="criteria-input" 
                  placeholder="예: 접지봉 길이 누락 시 감점, KEC 211 규정 필수. (여기를 클릭하여 직접 타이핑해 보세요!)"
                  value={modelAnswer}
                  onChange={(e) => setModelAnswer(e.target.value)}
                />
                <p className="criteria-help">직접 입력하신 기준이 있다면 AI가 기존 지식 대신 이 기준을 우선하여 매우 엄격하게(감점제) 채점합니다.</p>
              </div>
              <div className="thumbnails-wrapper">
                {images.map((img, idx) => (
                  <div 
                    key={idx} 
                    className={`thumbnail ${idx === activeImageIndex ? 'active' : ''}`}
                    onClick={() => {
                      setActiveImageIndex(idx);
                      
                      // 역방향 연동: 상단 썸네일 클릭 시, 해당 이미지를 포함하는 문제 탭으로 자동 변경
                      if (feedbacks.length > 0) {
                        const matchingProblemIdx = feedbacks.findIndex(fb => 
                          fb.comments && fb.comments.some(c => (c.pageIndex !== undefined ? c.pageIndex : 0) === idx)
                        );
                        
                        if (matchingProblemIdx !== -1) {
                          setActiveProblemIndex(matchingProblemIdx);
                        }
                      }
                    }}
                  >
                    <img src={img} alt={`답안지 ${idx + 1}`} />
                    <span className="page-num">{idx + 1}</span>
                  </div>
                ))}
                <div className="thumbnail add-more">
                  <label>
                    <span>{isParsing ? '분석 중...' : '+ 추가'}</span>
                    <input type="file" multiple hidden onChange={handleFileUpload} accept="image/*,application/pdf" disabled={isParsing} />
                  </label>
                </div>
              </div>
            </div>
          )}

          <div className="canvas-wrapper">
            <canvas ref={canvasRef}></canvas>
          </div>
        </div>

        <aside className="feedback-area">
          <div className="section-title">전문 채점 분석</div>
          {feedbacks.length > 0 ? (
            <div className="feedback-content">
              {feedbacks.length > 1 && (
                <div className="problem-tabs no-print">
                  {feedbacks.map((fb, idx) => (
                    <button 
                      key={idx} 
                      className={`tab-btn ${idx === activeProblemIndex ? 'active' : ''}`}
                      onClick={() => {
                        setActiveProblemIndex(idx);
                        // 해당 문제가 포함된 가장 첫 번째 코멘트의 페이지로 이미지 자동 슬라이드
                        const targetPage = fb.comments && fb.comments.length > 0 
                          ? Math.min(...fb.comments.map(c => c.pageIndex !== undefined ? c.pageIndex : 0))
                          : 0;
                        if (targetPage < images.length) {
                          setActiveImageIndex(targetPage);
                        }
                      }}
                    >
                      {fb.problemName || `${idx + 1}번 문제`}
                    </button>
                  ))}
                </div>
              )}
              
              {feedbacks[activeProblemIndex] && (
                <div className="active-feedback">
                  <h3 className="print-only problem-heading">{feedbacks[activeProblemIndex].problemName || `${activeProblemIndex + 1}번 문제`}</h3>
                  <div className="grade-visual"><span className="label">최종 등급</span><span className="value">{feedbacks[activeProblemIndex].grade}</span></div>
                  <div className="stats">
                    <div className="stat-item"><span className="s-label">논리 구조</span><span className="s-value">{feedbacks[activeProblemIndex].criteria.structure}</span></div>
                    <div className="stat-item"><span className="s-label">기술 정확성</span><span className="s-value">{feedbacks[activeProblemIndex].criteria.technical}</span></div>
                    <div className="stat-item"><span className="s-label">도해 정밀도</span><span className="s-value">{feedbacks[activeProblemIndex].criteria.diagram}</span></div>
                    <div className="stat-item"><span className="s-label">레이아웃</span><span className="s-value">{feedbacks[activeProblemIndex].criteria.layout}</span></div>
                  </div>
                  <div className="summary-box">
                    <p><strong>[종합 총평]</strong></p>
                    <p>{feedbacks[activeProblemIndex].summary}</p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="empty-state no-print">
              <p>답안지를 업로드하시면<br/>로컬 AI 전문 채점관의 첨삭이 시작됩니다.</p>
              <button className="btn-secondary" onClick={runDemo} style={{ marginTop: '20px' }}>
                데모 모드로 체험하기
              </button>
            </div>
          )}
        </aside>
      </main>

      <style>{`
        :root {
          --primary: #d4af37;
          --bg: #121212;
          --surface: #1e1e1e;
          --text-primary: #ffffff;
          --text-secondary: #b0b0b0;
        }
        body { margin: 0; background: var(--bg); color: var(--text-primary); font-family: 'Noto Sans KR', sans-serif; }
        .app-container { display: flex; flex-direction: column; height: 100vh; }
        header { padding: 15px 30px; background: var(--surface); border-bottom: 1px solid #333; display: flex; justify-content: space-between; align-items: center; }
        .logo-group h1 { margin: 0; font-size: 1.4rem; color: var(--primary); }
        .subtitle { color: var(--text-secondary); font-size: 0.8rem; font-weight: 500; letter-spacing: 1px; }
        .actions { display: flex; gap: 10px; }
        .btn-premium { background: var(--primary); color: black; border: none; padding: 0.8rem 1.5rem; border-radius: 8px; font-weight: 700; cursor: pointer; transition: 0.2s; }
        .btn-premium:hover { background: #f1c40f; transform: scale(1.05); }
        .btn-premium:disabled { background: #555; cursor: not-allowed; transform: none; }
        .btn-secondary { background: transparent; color: white; border: 1px solid #444; padding: 0.8rem 1.2rem; border-radius: 8px; cursor: pointer; }
        .main-content { flex: 1; display: flex; overflow: hidden; }
        .image-area { flex: 3; background: #000; position: relative; display: flex; flex-direction: column; overflow: auto; }
        .upload-overlay { position: absolute; inset: 0; display: flex; justify-content: center; align-items: center; cursor: pointer; z-index: 10; }
        .upload-box { text-align: center; border: 2px dashed #444; padding: 50px; border-radius: 20px; transition: 0.3s; }
        .upload-box:hover { border-color: var(--primary); background: rgba(212, 175, 55, 0.05); }
        
        /* 썸네일 갤러리 */
        .gallery-container { display: flex; gap: 10px; padding: 10px 20px; background: #1a1a1a; overflow-x: auto; flex-shrink: 0; border-bottom: 1px solid #333; }
        .thumbnail { width: 80px; height: 100px; border-radius: 8px; overflow: hidden; position: relative; cursor: pointer; border: 2px solid transparent; opacity: 0.6; transition: 0.2s; }
        .thumbnail:hover { opacity: 1; }
        .thumbnail.active { border-color: var(--primary); opacity: 1; box-shadow: 0 0 10px rgba(212, 175, 55, 0.5); }
        .thumbnail img { width: 100%; height: 100%; object-fit: cover; }
        .thumbnail .page-num { position: absolute; top: 4px; left: 4px; background: rgba(0,0,0,0.7); color: white; font-size: 10px; padding: 2px 6px; border-radius: 4px; }
        .thumbnail.add-more { display: flex; justify-content: center; align-items: center; border: 2px dashed #555; background: #222; }
        .thumbnail.add-more label { cursor: pointer; color: #888; font-size: 0.85rem; width: 100%; height: 100%; display: flex; justify-content: center; align-items: center; }
        .thumbnail.add-more:hover label { color: white; }

        /* Criteria Input UI */
        .criteria-input-wrapper { margin-bottom: 15px; background: rgba(0,0,0,0.2); padding: 15px; border-radius: 8px; border: 1px dashed #555; }
        .criteria-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
        .criteria-label { display: block; font-size: 0.95rem; font-weight: bold; color: var(--primary); margin: 0; }
        .btn-cache { background: #222; color: #d4af37; border: 1px solid #d4af37; padding: 4px 12px; border-radius: 4px; font-size: 0.8rem; cursor: pointer; transition: 0.2s; display: flex; align-items: center; gap: 4px; }
        .btn-cache:hover { background: rgba(212, 175, 55, 0.1); }
        .btn-cache:disabled { opacity: 0.5; cursor: not-allowed; }
        .btn-cache.active { background: rgba(212, 175, 55, 0.2); border-color: #f1c40f; color: #f1c40f; }
        .criteria-input { width: 100%; height: 70px; background: #1a1a1a; border: 1px solid #666; color: #fff; padding: 12px; border-radius: 6px; resize: vertical; font-size: 0.9rem; line-height: 1.4; outline: none; transition: 0.2s; font-family: 'Noto Sans KR', sans-serif;}
        .criteria-input:focus { border-color: var(--primary); background: #222; box-shadow: 0 0 0 2px rgba(212, 175, 55, 0.3); }
        .criteria-help { font-size: 0.8rem; color: #888; margin-top: 8px; margin-bottom: 0; }
        .thumbnails-wrapper { display: flex; gap: 15px; overflow-x: auto; padding-bottom: 10px; }

        .canvas-wrapper { display: flex; justify-content: center; align-items: center; padding: 40px; min-width: min-content; }
        .feedback-area { flex: 1; background: var(--surface); border-left: 1px solid #333; padding: 25px; overflow-y: auto; display: flex; flex-direction: column; }
        .section-title { font-size: 1.1rem; font-weight: 700; border-left: 4px solid var(--primary); padding-left: 10px; margin-bottom: 20px; }
        .grade-visual { display: flex; flex-direction: column; align-items: center; padding: 20px; background: rgba(212, 175, 55, 0.1); border-radius: 12px; margin-bottom: 20px; border: 1px solid rgba(212, 175, 55, 0.2); }
        .grade-visual .label { font-size: 0.9rem; color: var(--text-secondary); }
        .grade-visual .value { font-size: 5rem; font-weight: 900; color: var(--primary); font-family: 'Courier New'; }
        .stats { display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px; }
        .stat-item { background: #2a2a2a; padding: 12px; border-radius: 8px; border-left: 3px solid var(--primary); }
        .stat-item .s-label { font-size: 0.75rem; color: var(--text-secondary); display: block; margin-bottom: 4px; }
        .stat-item .s-value { font-size: 0.95rem; font-weight: 600; line-height: 1.4; }
        .summary-box { background: rgba(255, 255, 255, 0.05); padding: 20px; border-radius: 12px; line-height: 1.6; font-size: 0.95rem; }
        .empty-state { flex: 1; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; color: var(--text-secondary); }

        /* 탭 버튼 UI */
        .problem-tabs { display: flex; gap: 8px; margin-bottom: 20px; flex-wrap: wrap; }
        .tab-btn { background: #2a2a2a; border: 1px solid #444; color: #bbb; padding: 8px 16px; border-radius: 20px; cursor: pointer; font-size: 0.9rem; transition: 0.2s; white-space: nowrap; }
        .tab-btn:hover { background: #3a3a3a; color: white; }
        .tab-btn.active { background: var(--primary); color: black; border-color: var(--primary); font-weight: bold; }
        .print-only { display: none; }
        .problem-heading { font-size: 1.2rem; margin-bottom: 15px; border-bottom: 2px solid #ccc; padding-bottom: 5px; }

        /* 프린트(PDF 저장) 모드 최적화 CSS */
        @media print {
          body { background: white; color: black; }
          .no-print { display: none !important; }
          .print-only { display: block; }
          .app-container { height: auto; display: block; }
          .main-content { display: flex; overflow: visible; align-items: flex-start; }
          .image-area { background: none; page-break-inside: avoid; flex: 2; height: auto; }
          .canvas-wrapper { padding: 0; margin-bottom: 20px; page-break-inside: avoid; }
          .feedback-area { border: none; background: white; padding: 20px; flex: 1; min-height: auto; page-break-inside: avoid; }
          .section-title { color: black; border-left-color: black; }
          .grade-visual { border-color: black; background: white; border: 2px solid black; }
          .grade-visual .label { color: black; }
          .grade-visual .value { color: black; }
          .stat-item { background: white; border: 1px solid #ccc; border-left: 4px solid black; }
          .stat-item .s-label { color: #555; }
          .stat-item .s-value { color: black; }
          .summary-box { background: white; border: 1px solid #ccc; color: black; }
          canvas { max-width: 100%; height: auto !important; }
        }
      `}</style>
    </div>
  );
}

export default App;
