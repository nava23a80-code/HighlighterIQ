
import { GoogleGenAI, Type } from "@google/genai";
import { Question, Difficulty, QuestionSource, QuestionFormat } from "./types";

// Always use named parameter for apiKey and source it directly from process.env.API_KEY
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export const generateQuizQuestions = async (
  base64Images: string[],
  difficulty: Difficulty,
  numQuestions: number,
  source: QuestionSource = 'highlights',
  format: QuestionFormat = QuestionFormat.STANDARD,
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
  
  const formatInstructions: Record<QuestionFormat, string> = {
    [QuestionFormat.STANDARD]: "Generate standard multiple-choice questions.",
    [QuestionFormat.ASSERTION_REASON]: `
      Generate "Assertion-Reason" type questions. 
      The question text must follow this exact format with AN EMPTY LINE between components:
      "Assertion A: [Statement]
      
      Reason R: [Explanation]
      
      In the light of the above statements, choose the correct answer from the options given below:"
      Ensure Assertion A and Reason R are on separate lines with a blank line in between.
      Options must strictly be:
      0: Both A and R are true and R is the correct explanation of A.
      1: Both A and R are true but R is NOT the correct explanation of A.
      2: A is true but R is false.
      3: A is false but R is true.
    `,
    [QuestionFormat.MATCH_LIST]: `
      Generate "Match List" type questions.
      The question text must present two lists in a clear tabular format:
      "Match List - I with List - II.
      (A) [Item 1] (I) [Desc 1]
      (B) [Item 2] (II) [Desc 2]
      (C) [Item 3] (III) [Desc 3]
      (D) [Item 4] (IV) [Desc 4]
      
      Choose the correct answer from the options given below:"
      Each pair MUST be on its own line.
      Options should present combinations like "(A)-(III), (B)-(I), (C)-(IV), (D)-(II)".
    `,
    [QuestionFormat.STATEMENT]: `
      Generate "Statement I and II" type questions.
      The question text must follow this format with AN EMPTY LINE between components:
      "Statement I: [First Statement]
      
      Statement II: [Second Statement]
      
      In the light of the above statements, choose the most appropriate answer from the options given below:"
      Ensure Statement I and Statement II are on separate lines with a blank line in between.
      Options must strictly be:
      0: Both Statement I and Statement II are true
      1: Both Statement I and Statement II are false
      2: Statement I is true but Statement II is false
      3: Statement I is false but Statement II is true
    `,
    [QuestionFormat.MULTI_STATEMENT]: `
      Generate "Multi-Statement Evaluation" type questions.
      The question text must follow this format with EMPTY LINES between statements:
      "Evaluate the following statements for their correctness:
      
      (A) [Statement A]
      
      (B) [Statement B]
      
      (C) [Statement C]
      
      (D) [Statement D]
      
      (E) [Statement E]
      
      Choose the correct answer from the options given below:"
      Ensure each statement letter (A-E) starts on a new line with an empty line before and after.
      Options should be combinations like "(A), (C) and (E) Only" or "(B) and (D) Only".
    `,
    [QuestionFormat.MIXTURE]: "Randomly select and mix Standard, Assertion-Reason, Match List, Statement I & II, and Multi-Statement formats throughout the generated quiz. Adhere to the spacing and formatting rules for each type."
  };

  const visualAnalysisInstruction = `
    VISUAL STRUCTURE & DIAGRAM ANALYSIS:
    - You MUST identify chemical structural formulas, skeletal structures, Lewis structures, and complex ions.
    - IMPORTANT: Ensure chemical formulas and ions use proper caret notation for charges and standard notation for atoms so they can be parsed (e.g., [Fe(H2O)5 NO]^2+, MnO4^-, H2O).
    - If a visual structure is highlighted, generate a question specifically about its properties.
  `;

  const pageContext = targetPage ? `Focus EXCLUSIVELY on Page ${targetPage}. Do not use info from any other pages.` : "";

  const systemInstruction = `
    You are an expert educational content creator specializing in Chemistry and STEM.
    Analyze the provided images.
    ${source === 'highlights' ? instructionHighlights : instructionFull}
    ${visualAnalysisInstruction}
    ${formatInstructions[format]}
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

    const text = response.text || "[]";
    return JSON.parse(text);
  } catch (error) {
    console.error("Gemini API Error:", error);
    throw error;
  }
};
