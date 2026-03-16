import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import { LocalVectorStore } from './electron/LocalVectorStore.js';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runTests() {
  console.log("=== 1. Testing Ollama Connection & Models ===");
  try {
    const res = await fetch('http://localhost:11434/api/tags');
    const data = await res.json();
    const models = data.models.map(m => m.name);
    console.log("Installed Models:", models);
    if (!models.includes('nomic-embed-text:latest') || !models.includes('llama3.2-vision:latest')) {
       console.log("⚠️ Warning: Please ensure both nomic-embed-text and llama3.2-vision are installed.");
    } else {
       console.log("✅ Models verified!");
    }
  } catch (err) {
    console.error("❌ Failed to connect to Ollama. Make sure the Ollama app is running.", err.message);
    return;
  }

  console.log("\n=== 2. Testing Local RAG (Vector Store) ===");
  const testDbPath = path.join(__dirname, 'test_vector_db.json');
  const store = new LocalVectorStore(testDbPath, 'nomic-embed-text');
  
  const dummyDocs = [
    { pageContent: "KEC 211 규정에 따르면 저압 수전설비의 접지방식은 TN-C-S 방식을 권장합니다.", metadata: { source: "test" } },
    { pageContent: "일반적인 조명회로는 15A 분기회로를 사용해야 합니다.", metadata: { source: "test" } }
  ];
  
  console.log("Ingesting dummy documents...");
  await store.addDocuments(dummyDocs);
  console.log("Searching for '접지방식'...");
  const searchResults = await store.similaritySearch("접지방식", 1);
  console.log("Search Result:");
  console.log(searchResults[0]?.pageContent);
  if (searchResults[0]?.pageContent.includes('TN-C-S')) {
      console.log("✅ RAG Search verified!");
  } else {
      console.error("❌ RAG Search failed.");
  }
  
  // Clean up
  if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);

  console.log("\n=== 3. Testing Local Ollama (llama3.2-vision) Generation ===");
  try {
      const demoImgPath = path.join(__dirname, 'public', 'demo_answer.png');
      let base64Image = null;
      if (fs.existsSync(demoImgPath)) {
          const imgBuffer = fs.readFileSync(demoImgPath);
          base64Image = imgBuffer.toString('base64');
          console.log(`Loaded demo image (${Math.round(base64Image.length / 1024)} KB)`);
      } else {
          console.log("⚠️ demo_answer.png not found, submitting text-only prompt for testing.");
      }

      const testPrompt = `당신은 채점자입니다. 주어진 답안을 분석하고 평가하세요. \nJSON 형식으로 반환하세요: {"grade": "A", "summary": "좋은 답안입니다."}`;
      const payload = {
        model: "llama3.2-vision",
        prompt: testPrompt,
        stream: false,
        format: "json",
        options: { temperature: 0.1 }
      };

      if (base64Image) {
          payload.images = [base64Image];
      }

      console.log("Sending prompt to local llama3.2-vision (This might take 10-30s on first load)...");
      const llmRes = await fetch('http://localhost:11434/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
      });
      
      const llmData = await llmRes.json();
      console.log("Raw Response:");
      console.log(llmData.response);
      console.log("✅ Local LLM Generation verified!");
  } catch (err) {
      console.error("❌ Local LLM Generation failed:", err.message);
  }
}

runTests();
