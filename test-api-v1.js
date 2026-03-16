
import { GoogleGenerativeAI } from "@google/generative-ai";
import dotenv from 'dotenv';
dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.VITE_GEMINI_API_KEY);

async function testV1() {
  try {
    console.log("Testing with gemini-1.5-flash using v1...");
    // The second argument to getGenerativeModel can specify apiVersion
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" }, { apiVersion: "v1" });
    const result = await model.generateContent("Hi");
    console.log("✅ Success with v1!");
  } catch (e) {
    console.error("❌ Failed with v1:", e.message);
  }
}
testV1();
