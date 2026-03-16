
import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from 'dotenv';
dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.VITE_GEMINI_API_KEY);

async function testAll() {
  const models = ["gemini-2.0-flash-lite", "gemini-1.5-flash-8b", "gemini-pro", "gemini-1.5-flash"];
  for (const m of models) {
    try {
      console.log(`Testing ${m}...`);
      const model = genAI.getGenerativeModel({ model: m });
      const result = await model.generateContent("Hi");
      console.log(`✅ Success with ${m}!`);
      return;
    } catch (e) {
      console.log(`❌ Failed with ${m}: ${e.message.split('\n')[0]}`);
    }
  }
}
testAll();
