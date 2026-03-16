import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { LocalVectorStore } from './LocalVectorStore.js';
import * as pdfParseModule from 'pdf-parse';
const pdfParse = pdfParseModule.default || pdfParseModule;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'), // Since we use module system, preload might be mjs or js
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

// -- Local Vector Store Instance --
const VECTOR_DB_PATH = path.join(app.getPath('userData'), 'local_rag_vectors.json');
const vectorStore = new LocalVectorStore(VECTOR_DB_PATH, 'nomic-embed-text');

function getPromptText(modelAnswer) {
  let prompt = `당신은 대한민국 '건축전기설비기술사' 시험의 최고 전문 채점관입니다.
수험생의 답안지 이미지(또는 추가 텍스트)를 보고 아래 2가지 요소를 엄격하게 평가하여 JSON 형식으로 반환하세요.

### 평가 항목
1. 논리 구조 (서론/본론/결론의 명확성)
2. 기술 정확성 (KEC 규정 및 전기공학 원리 부합 여부)
3. 도해 및 수식의 정밀도
4. 답안 레이아웃 및 여백 활용 (가독성)

### 최종 등급 (Grade) 체계
- A0 ~ A+ : 합격권 우수 답안
- B0 ~ B+ : 합격 경계선 (보완 필요)
- C0 ~ C+ : 불합격 (기본 개념 부족)
- D : 논제 이탈 또는 치명적 오류

### JSON 응답 형식 (이 형식 외의 마크다운이나 텍스트는 절대 출력하지 마세요)
{
  "problemName": "분석한 문제의 제목이나 핵심 주제 (짧게)",
  "grade": "'A0', 'B+' 등의 등급",
  "criteria": {
    "structure": "논리 구조에 대한 짧은 평가 코멘트",
    "technical": "기술 정확성에 대한 짧은 평가 코멘트",
    "diagram": "도해 및 수식에 대한 평가",
    "layout": "답안 작성 요령(글씨체, 여백 등)에 대한 평가"
  },
  "comments": [
    {
      "type": "text 또는 circle 또는 arrow",
      "text": "도면에 표시할 짧은 첨삭 텍스트",
      "x": 200, 
      "y": 300,
      "pageIndex": 0 // 문제가 여러 페이지에 걸쳐 있을 때 0부터 시작하는 페이지 번호
    }
  ],
  "summary": "종합 총평 (2~3문장)"
}

### 참고: 좌표 (x, y) 시스템
* x: 0 (왼쪽 끝) ~ 1000 (오른쪽 끝) 상대 좌표
* y: 0 (위쪽 끝) ~ 1000 (아래쪽 끝) 상대 좌표
* 이 좌표를 기반으로 Frontend에서 캔버스에 빨간펜 첨삭 그래픽을 그립니다. 적절한 위치를 추정해서 반환하세요.
`;

  if (modelAnswer && modelAnswer.trim() !== '') {
    prompt += `\n\n[🔥 중요: 사용자 맞춤형 채점 기준]\n다음은 사용자가 특별히 요구한 채점 기준입니다. 기존 지식보다 이 기준을 최우선으로 적용하여 매우 엄격하게(감점 위주로) 채점하세요:\n${modelAnswer}`;
  }

  return prompt;
}

app.whenReady().then(async () => {
  await vectorStore.load();
  createWindow();

// -- Secure IPC Handler for Local Ollama API --
ipcMain.handle('analyze-image', async (event, { images, image, mimeType, modelAnswer }) => {
  try {
    const OLLAMA_URL = 'http://localhost:11434/api/generate';
    // Use llama3.2-vision or llava for image understanding
    const OLLAMA_VISION_MODEL = 'llama3.2-vision'; 
    
    let ragContext = "";
    
    // 1. RAG Retrieval Step
    // If user provided a specific modelAnswer/query, use it for retrieval. 
    // Otherwise, do a generic retrieval if the vector store has documents.
    if (vectorStore.memoryVectors.length > 0) {
      const searchQuery = modelAnswer && modelAnswer.trim() !== '' 
        ? modelAnswer 
        : "설비 규정, KEC, 전압, 접지, 결선, 기술사"; // generic domain keywords
        
      console.log(`Searching local RAG for: ${searchQuery}`);
      const results = await vectorStore.similaritySearch(searchQuery, 3);
      
      if (results && results.length > 0) {
        ragContext = "\n\n[🔥로컬 문서(RAG) 참고 내용]\n다음은 사용자가 업로드한 참고 자료에서 발췌한 관련 내용입니다. 채점 시 반드시 참고하세요:\n";
        results.forEach((res, idx) => {
          ragContext += `\n--- 참고문헌 ${idx + 1} ---\n${res.pageContent}\n`;
        });
      }
    }

    // 2. Construct Prompt
    const systemInstruction = getPromptText(modelAnswer);
    const finalPrompt = systemInstruction + ragContext;
    
    console.log("Sending request to Local Ollama...");

    // Flatten image inputs for single or multiple images
    const base64Images = [];
    if (Array.isArray(images)) {
      base64Images.push(...images);
    } else if (image) {
      base64Images.push(image);
    }

    // 3. Call Local Ollama API
    const payload = {
      model: OLLAMA_VISION_MODEL,
      prompt: finalPrompt,
      images: base64Images,
      stream: false,
      format: "json",
      options: {
        temperature: 0.1
      }
    };

    const response = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Local API Error Response:", errText);
      throw new Error(`Local LLM Error: ${response.status} - Is Ollama running?`);
    }

    const data = await response.json();
    
    if (!data.response) {
      throw new Error("AI 응답이 없습니다.");
    }

    console.log("Local LLM Finish Reason:", data.done_reason);
    
    // Attempt to parse JSON response
    try {
      return JSON.parse(data.response);
    } catch(parseErr) {
        console.error("Failed to parse Ollama JSON response. Raw string:", data.response);
        throw new Error("AI가 유효한 JSON 스키마를 반환하지 않았습니다.");
    }
  } catch (error) {
    console.error("IPC Analyze Error:", error);
    throw new Error(error.message);
  }
});

// -- PDF Export IPC Handler --
ipcMain.handle('export-pdf', async (event) => {
  try {
    const defaultPath = path.join(app.getPath('downloads'), `첨삭결과_${Date.now()}.pdf`);
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '결과 PDF 저장',
      defaultPath: defaultPath,
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });

    if (canceled || !filePath) return { success: false, canceled: true };

    const win = BrowserWindow.getFocusedWindow();
    if (!win) throw new Error("활성화된 창을 찾을 수 없습니다.");

    const pdfBuffer = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true
    });

    await fs.promises.writeFile(filePath, pdfBuffer);
    return { success: true, filePath };
  } catch (error) {
    console.error('PDF Export Error:', error);
    return { success: false, error: error.message };
  }
});

// -- Local RAG Cache Creation IPC Handler --
ipcMain.handle('create-cache', async (event) => {
  try {
    // 1. 파일 선택용 다이얼로그
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: '참고 자료(보조 교재/KEC 등) PDF 선택 (로컬 벡터 DB 저장)',
      properties: ['openFile'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });

    if (canceled || filePaths.length === 0) return { success: false, canceled: true };
    const filePath = filePaths[0];
    const fileName = path.basename(filePath);
    
    // 2. Read and parse PDF
    console.log(`Parsing PDF: ${fileName}...`);
    const fileBuffer = await fs.promises.readFile(filePath);
    const pdfData = await pdfParse(fileBuffer);
    const fullText = pdfData.text;

    // 3. Very basic chunking (split by double newlines or large paragraphs)
    const rawChunks = fullText.split(/\n\s*\n/);
    const docs = [];
    
    // Naive chunk merging to ensure chunks aren't too small
    let currentChunk = "";
    for (const chunk of rawChunks) {
        if (chunk.trim().length === 0) continue;
        currentChunk += chunk + "\n";
        if (currentChunk.length > 500) { // arbitrary char limit per chunk
            docs.push({ pageContent: currentChunk.trim(), metadata: { source: fileName } });
            currentChunk = "";
        }
    }
    if (currentChunk.trim().length > 0) {
        docs.push({ pageContent: currentChunk.trim(), metadata: { source: fileName } });
    }

    console.log(`Extracted ${docs.length} chunks from ${fileName}`);
    
    // 4. Add to Local Vector Store (Ollama Embeddings API)
    console.log('Generating embeddings and saving to local vector store...');
    await vectorStore.addDocuments(docs);

    return { 
      success: true, 
      cacheName: "local_rag_index",
      fileName: fileName
    };

  } catch (error) {
    console.error('Create Cache Error:', error);
    return { success: false, error: error.message };
  }
});

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

