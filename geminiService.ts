
import { GoogleGenAI, Type } from "@google/genai";
import { Question, Difficulty, QuestionSource } from "./types";

// Always use named parameter for apiKey and source it directly from process.env.API_KEY
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const generateQuizQuestions = async (
  base64Images: string[],
  difficulty: Difficulty,
  numQuestions: number,
  source: QuestionSource = 'highlights',
  targetPage?: number
): Promise<Question[]> => {
  const model = "gemini-3-flash-preview";
  
  // If targetPage is provided, we filter to just that page.
  const imagesToProcess = targetPage 
    ? [base64Images[targetPage - 1]].filter(Boolean) 
    : base64Images;

  if (imagesToProcess.length === 0) {
    throw new Error("Invalid page number specified or page data missing.");
  }

  const instructionHighlights = `
    STRICT VISUAL RULE: You are an expert at identifying manual marks on documents. 
    Analyze the images and ONLY create questions from content that has been MANUALLY MARKED.
    Manual marks include:
    - Color highlighting (yellow, pink, green, blue, orange, etc.)
    - Hand-drawn circles or boxes around text/diagrams
    - Handwritten notes, arrows, or underlining in colored ink
    
    STRICT CONSTRAINT: You MUST IGNORE all plain, unhighlighted, or un-annotated text. 
    If a page has no marks, skip it. If no marks are found in the entire set, return an empty array: [].
  `;
  
  const instructionFull = "Analyze the entire content of the provided PDF page images. Create comprehensive questions based on all text, images, and data visible, regardless of highlighting.";
  
  const visualAnalysisInstruction = `
    VISUAL STRUCTURE & DIAGRAM ANALYSIS:
    - You must actively look for chemical structural formulas, skeletal structures, Lewis structures, complex ions (e.g., [Fe(H2O)5 NO]2+), and diagrams in the images.
    - If such a structure is visible (especially if highlighted), generate questions that require analyzing its visual properties (e.g., "Identify the ligands in the complex shown on page X", "What is the oxidation state of the central metal in this highlighted structure?").
    - Ensure all chemical formulas and ions in your response follow standard scientific notation (e.g., H2O, [Fe(CN)6]3-).
  `;

  const pageContext = targetPage ? `Focus EXCLUSIVELY on Page ${targetPage}. Do not use info from any other pages.` : "";

  const systemInstruction = `
    You are an expert educational content creator specializing in Chemistry and STEM.
    Analyze the provided images.
    ${source === 'highlights' ? instructionHighlights : instructionFull}
    ${visualAnalysisInstruction}
    ${pageContext}
    The difficulty should be ${difficulty}.
    Create exactly ${numQuestions} questions.
    Return a JSON array of objects with the following schema:
    {
      "id": "string (unique)",
      "pageNumber": "number (the 1-based page number within the document)",
      "question": "string",
      "options": ["string", "string", "string", "string"],
      "correctAnswerIndices": ["number (0-3)"], 
      "explanation": "string (detailed explanation)",
      "contextSnippet": "string (short quote or description of the specific marked part used as source)"
    }
  `;

  const contents = [
    ...imagesToProcess.map(img => ({
      inlineData: {
        mimeType: "image/jpeg",
        data: img.split(',')[1]
      }
    })),
    { text: "Generate the questions based on these instructions in JSON format." }
  ];

  try {
    const response = await ai.models.generateContent({
      model,
      contents: { parts: contents },
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              pageNumber: { type: Type.NUMBER },
              question: { type: Type.STRING },
              options: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              correctAnswerIndices: { 
                type: Type.ARRAY,
                items: { type: Type.NUMBER }
              },
              explanation: { type: Type.STRING },
              contextSnippet: { type: Type.STRING }
            },
            required: ["id", "pageNumber", "question", "options", "correctAnswerIndices", "explanation", "contextSnippet"]
          }
        }
      }
    });

    // Extract text output from GenerateContentResponse using the .text property
    const text = response.text || "[]";
    return JSON.parse(text);
  } catch (error) {
    console.error("Gemini API Error:", error);
    throw error;
  }
};
