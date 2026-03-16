import fs from 'fs';
import path from 'path';
import { OllamaEmbeddings } from '@langchain/ollama';

function cosineSimilarity(A, B) {
    let dotProduct = 0, normA = 0, normB = 0;
    for (let i = 0; i < A.length; i++) {
        dotProduct += A[i] * B[i];
        normA += A[i] * A[i];
        normB += B[i] * B[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Local Vector Store utility for persisting embeddings to a JSON file.
 */
export class LocalVectorStore {
  constructor(dbPath, embeddingModel = 'nomic-embed-text', baseUrl = 'http://localhost:11434') {
    this.dbPath = dbPath;
    this.embeddings = new OllamaEmbeddings({
      model: embeddingModel,
      baseUrl: baseUrl,
    });
    this.memoryVectors = [];
  }

  async load() {
    if (fs.existsSync(this.dbPath)) {
      try {
        const data = await fs.promises.readFile(this.dbPath, 'utf8');
        const parsed = JSON.parse(data);
        this.memoryVectors = parsed.memoryVectors || [];
        console.log(`Loaded ${this.memoryVectors.length} vectors from ${this.dbPath}`);
      } catch (err) {
        console.error('Failed to load vector store from JSON:', err);
      }
    } else {
      console.log('No existing vector store found. Starting fresh.');
    }
  }

  async save() {
    try {
      const data = JSON.stringify({ memoryVectors: this.memoryVectors });
      await fs.promises.writeFile(this.dbPath, data, 'utf8');
      console.log(`Saved ${this.memoryVectors.length} vectors to ${this.dbPath}`);
    } catch (err) {
      console.error('Failed to save vector store to JSON:', err);
    }
  }

  async addDocuments(docs) {
    if (docs.length === 0) return;
    const texts = docs.map(d => d.pageContent);
    const arrays = await this.embeddings.embedDocuments(texts);
    for (let i = 0; i < docs.length; i++) {
      this.memoryVectors.push({
        id: Date.now().toString() + '-' + i,
        content: docs[i].pageContent,
        metadata: docs[i].metadata,
        embedding: arrays[i]
      });
    }
    await this.save();
  }

  async similaritySearch(query, k = 3) {
    if (this.memoryVectors.length === 0) return [];
    
    const queryEmbeddingArray = await this.embeddings.embedDocuments([query]);
    const queryEmbedding = queryEmbeddingArray[0];

    const results = this.memoryVectors.map(vec => {
      const score = cosineSimilarity(queryEmbedding, vec.embedding);
      return { 
        pageContent: vec.content, 
        metadata: vec.metadata, 
        score 
      };
    });

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, k);
  }

  async clear() {
    this.memoryVectors = [];
    await this.save();
  }
}
