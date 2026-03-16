
import fetch from 'node-fetch';
import dotenv from 'dotenv';
dotenv.config();

const API_KEY = process.env.VITE_GEMINI_API_KEY;

async function listModels() {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${API_KEY}`;
  try {
    const response = await fetch(url);
    const data = await response.json();
    console.log("=== GENERATE CONTENT SUPPORTED MODELS ===");
    if (data.models) {
      data.models
        .filter(m => m.supportedGenerationMethods.includes('generateContent'))
        .forEach(m => console.log(`- ${m.name}`));
    } else {
      console.log("No models found:", JSON.stringify(data));
    }
  } catch (e) {
    console.error("Fetch failed:", e.message);
  }
}
listModels();
