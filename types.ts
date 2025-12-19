
export enum Difficulty {
  EASY = 'easy',
  MEDIUM = 'medium',
  HARD = 'hard'
}

export enum QuizMode {
  QUIZ = 'quiz', // Immediate feedback
  TEST = 'test'  // Feedback at the end
}

export type QuestionSource = 'highlights' | 'full';

export interface Question {
  id: string;
  pageNumber: number;
  question: string;
  options: string[];
  correctAnswerIndices: number[]; // Supporting multiple correct answers
  explanation: string;
  contextSnippet: string;
}

export interface PDFDocument {
  id: string;
  name: string;
  uploadDate: string;
  pageCount: number;
  pageImages: string[]; // Base64 images for processing
  corrections: Record<string, number[]>; // questionText -> array of correct indices
}

export interface Quiz {
  id: string;
  documentId: string;
  title: string;
  date: string;
  questions: Question[];
  difficulty: Difficulty;
  mode: QuizMode;
  score?: number;
  completed: boolean;
}

export interface Bookmark {
  id: string;
  question: Question;
  quizTitle: string;
  savedAt: string;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  documentId: string;
  title: string;
  score: number;
  totalQuestions: number;
  date: string;
  difficulty: Difficulty;
  mode: QuizMode;
  answers: number[]; 
  questions: Question[]; // Preserved questions for retakes
}
