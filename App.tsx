
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Difficulty, 
  QuizMode,
  QuestionFormat,
  Question, 
  Quiz, 
  Bookmark, 
  QuizAttempt,
  PDFDocument,
  QuestionSource
} from './types';
import { ICONS, COLORS } from './constants';
import { generateQuizQuestions } from './geminiService';

// PDF.js worker setup
// @ts-ignore
const pdfjsLib = window['pdfjs-dist/build/pdf'];
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const App: React.FC = () => {
  const [view, setView] = useState<'home' | 'library' | 'quiz' | 'history' | 'bookmarks' | 'review'>('home');
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState('');
  const [darkMode, setDarkMode] = useState(false);
  
  // App Tour State
  const [showTour, setShowTour] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  const tourSteps = [
    { title: "Welcome to HighlighterIQ", text: "This app turns your manual PDF highlights into custom quizzes using AI.", target: "home" },
    { title: "My Library", text: "View all your uploaded PDFs here. You can pick specific pages to quiz on.", target: "library" },
    { title: "Configuration", text: "Adjust difficulty, choose formats like 'Mixture', and set question counts in the sidebar.", target: "sidebar" },
    { title: "Study History", text: "Track your progress and review past attempts in the History section.", target: "history" },
    { title: "Bookmarks", text: "Save challenging questions to your focus list for targeted practice later.", target: "bookmarks" }
  ];

  const handleNextTour = () => {
    if (tourStep < tourSteps.length - 1) setTourStep(tourStep + 1);
    else setShowTour(false);
  };

  // State for data
  const [documents, setDocuments] = useState<PDFDocument[]>([]);
  const [selectedDocument, setSelectedDocument] = useState<PDFDocument | null>(null);
  const [currentQuiz, setCurrentQuiz] = useState<Quiz | null>(null);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  
  // Deletion States (3-step process)
  const [deletionState, setDeletionState] = useState<{ id: string | null, step: number }>({ id: null, step: 0 });
  const [attemptDeletionState, setAttemptDeletionState] = useState<{ id: string | null, step: number }>({ id: null, step: 0 });

  // History Sorting
  const [historySortOrder, setHistorySortOrder] = useState<'date' | 'pdf'>('date');

  // State for active quiz
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<number[]>([]);
  const [quizFinished, setQuizFinished] = useState(false);
  
  // Edit Question Modal
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [tempCorrectIndices, setTempCorrectIndices] = useState<number[]>([]);
  const [activeBookmarkMenu, setActiveBookmarkMenu] = useState<string | null>(null);

  // Source Modal
  const [showSourceSnippet, setShowSourceSnippet] = useState<{ 
    text: string, 
    pageNumber: number, 
    docId: string 
  } | null>(null);

  // Bookmark Practice
  const [practicingBookmark, setPracticingBookmark] = useState<Bookmark | null>(null);
  const [practiceAnswer, setPracticeAnswer] = useState<number | null>(null);

  // Page Preview Modal
  const [preGenerationPreview, setPreGenerationPreview] = useState<{ 
    image: string, 
    source: QuestionSource, 
    pageNum: number 
  } | null>(null);

  // Settings
  const [difficulty, setDifficulty] = useState<Difficulty>(Difficulty.MEDIUM);
  const [quizMode, setQuizMode] = useState<QuizMode>(QuizMode.QUIZ);
  const [questionFormat, setQuestionFormat] = useState<QuestionFormat>(QuestionFormat.STANDARD);
  const [numQuestions, setNumQuestions] = useState<number | string>(5);
  const [targetPage, setTargetPage] = useState<string>("");

  // Review state
  const [reviewAttempt, setReviewAttempt] = useState<QuizAttempt | null>(null);

  // Load from LocalStorage
  useEffect(() => {
    const savedAttempts = localStorage.getItem('hIQ_attempts_v5');
    if (savedAttempts) setQuizAttempts(JSON.parse(savedAttempts));

    const savedBookmarks = localStorage.getItem('hIQ_bookmarks_v5');
    if (savedBookmarks) setBookmarks(JSON.parse(savedBookmarks));

    const savedDocs = localStorage.getItem('hIQ_docs_meta_v5');
    if (savedDocs) setDocuments(JSON.parse(savedDocs));

    const savedTheme = localStorage.getItem('hIQ_theme_v5');
    if (savedTheme === 'dark') setDarkMode(true);
  }, []);

  useEffect(() => {
    localStorage.setItem('hIQ_attempts_v5', JSON.stringify(quizAttempts));
  }, [quizAttempts]);

  useEffect(() => {
    localStorage.setItem('hIQ_bookmarks_v5', JSON.stringify(bookmarks));
  }, [bookmarks]);

  useEffect(() => {
    const metaOnly = documents.map(({ pageImages, ...rest }) => rest);
    localStorage.setItem('hIQ_docs_meta_v5', JSON.stringify(metaOnly));
  }, [documents]);

  useEffect(() => {
    localStorage.setItem('hIQ_theme_v5', darkMode ? 'dark' : 'light');
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Global click handler
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (activeBookmarkMenu && !target.closest('.menu-container')) {
        setActiveBookmarkMenu(null);
      }
      if (deletionState.id && !target.closest(`.doc-card-${deletionState.id}`)) {
        setDeletionState({ id: null, step: 0 });
      }
      if (attemptDeletionState.id && !target.closest(`.attempt-card-${attemptDeletionState.id}`)) {
        setAttemptDeletionState({ id: null, step: 0 });
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, [activeBookmarkMenu, deletionState, attemptDeletionState]);

  const renderInlineChemicals = (text: string) => {
    // Advanced chemical notation regex:
    // 1. Charges like ^2+, ^-, ^3+
    // 2. Numbers following letters or brackets as subscripts
    // 3. Keep special characters
    return text.split(/(\^[\d]*[+-])|([A-Z][a-z]?|\)|\])(\d+)/g).map((part, i) => {
      if (!part) return null;
      
      // If it starts with ^, it's a charge (Superscript)
      if (part.startsWith('^')) {
        return <sup key={i} className="text-[0.75em] leading-none font-bold text-indigo-500" style={{ verticalAlign: 'super' }}>{part.substring(1)}</sup>;
      }

      // Handle common charge suffixes that might not have a caret
      if (/^[\d]*[+-]$/.test(part) && i > 0) {
        return <sup key={i} className="text-[0.75em] leading-none font-bold text-indigo-500" style={{ verticalAlign: 'super' }}>{part}</sup>;
      }

      // If it's a digit and preceded by a letter/bracket (Subscript)
      if (/^\d+$/.test(part)) {
        return <sub key={i} className="text-[0.75em] leading-none" style={{ verticalAlign: 'sub' }}>{part}</sub>;
      }
      
      return <span key={i}>{part}</span>;
    });
  };

  const renderFormattedText = (text: string) => {
    if (!text) return null;
    const lines = text.split('\n');
    return lines.map((line, lineIdx) => {
      const trimmed = line.trim();
      
      // Detection for specific spacing/formatting based on starts
      const isListItem = /^(\([A-E]\))|(\d+\. )/.test(trimmed);
      const isStatementStart = /^(Statement|Assertion|Reason)/i.test(trimmed);
      
      // Spacing classes based on content
      let spacingClass = "py-1";
      if (trimmed === "" && lineIdx > 0) spacingClass = "h-4"; // Empty line height
      if (isStatementStart || isListItem) spacingClass = "py-2";

      // Match List row detection
      const matchListRegex = /^(\([A-D]\).+)(\([IVX]+\).+)$/;
      const match = trimmed.match(matchListRegex);

      if (match) {
        return (
          <div key={lineIdx} className="grid grid-cols-2 gap-8 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0 font-medium group hover:bg-indigo-50/50 dark:hover:bg-indigo-900/10 transition-colors px-2 rounded-lg">
             <div className="flex items-start">{renderInlineChemicals(match[1].trim())}</div>
             <div className="flex items-start text-indigo-500 dark:text-indigo-400 font-bold">{renderInlineChemicals(match[2].trim())}</div>
          </div>
        );
      }

      return (
        <div key={lineIdx} className={spacingClass}>
          {renderInlineChemicals(line)}
        </div>
      );
    });
  };

  const convertPdfToImages = async (file: File): Promise<string[]> => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const images: string[] = [];
    const totalPages = pdf.numPages;
    const maxPages = Math.min(totalPages, 200);
    
    for (let i = 1; i <= maxPages; i++) {
      setLoadingStep(`Processing Page ${i} of ${maxPages}...`);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (context) {
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        await page.render({ canvasContext: context, viewport }).promise;
        images.push(canvas.toDataURL('image/jpeg', 0.8));
      }
    }
    return images;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setLoadingStep('Initializing PDF parser...');
    try {
      const pageImages = await convertPdfToImages(file);
      const newDoc: PDFDocument = {
        id: Date.now().toString(),
        name: file.name,
        uploadDate: new Date().toLocaleDateString(),
        pageCount: pageImages.length,
        pageImages: pageImages,
        corrections: {}
      };
      setDocuments(prev => [newDoc, ...prev]);
      setSelectedDocument(newDoc);
      setView('library');
    } catch (error) {
      console.error(error);
      alert('Failed to process PDF.');
    } finally {
      setLoading(false);
      setLoadingStep('');
    }
  };

  const executeQuizGeneration = async (doc: PDFDocument, source: QuestionSource, pageNum?: number) => {
    setLoading(true);
    setLoadingStep(`AI is generating your quiz...`);
    setPreGenerationPreview(null);
    
    const count = typeof numQuestions === 'string' ? (parseInt(numQuestions) || 5) : numQuestions;

    try {
      await new Promise(resolve => setTimeout(resolve, 100));
      let questions = await generateQuizQuestions(doc.pageImages, difficulty, count, source, questionFormat, pageNum);
      
      if (questions.length === 0) {
        alert(source === 'highlights' ? "No manual marks found on those pages." : "Unable to generate questions.");
        setLoading(false);
        return;
      }
      
      const correctedQuestions = questions.map(q => {
        if (doc.corrections && doc.corrections[q.question] !== undefined) {
          return { ...q, correctAnswerIndices: doc.corrections[q.question] };
        }
        return q;
      });

      const newQuiz: Quiz = {
        id: Date.now().toString(),
        documentId: doc.id,
        title: doc.name + (pageNum ? ` (Page ${pageNum})` : ""),
        date: new Date().toLocaleDateString(),
        questions: correctedQuestions,
        difficulty,
        mode: quizMode,
        format: questionFormat,
        completed: false
      };
      
      setCurrentQuiz(newQuiz);
      setUserAnswers(new Array(correctedQuestions.length).fill(-1));
      setActiveQuestionIndex(0);
      setQuizFinished(false);
      setView('quiz');
    } catch (error) {
      console.error(error);
      alert('Generation failed.');
    } finally {
      setLoading(false);
      setLoadingStep('');
    }
  };

  const startQuizFromDocument = async (doc: PDFDocument, source: QuestionSource = 'highlights') => {
    if (!doc.pageImages || doc.pageImages.length === 0) {
      alert("Document data missing. Please re-upload.");
      return;
    }
    const pageNumStr = targetPage.trim();
    const pageNum = pageNumStr ? parseInt(pageNumStr) : undefined;
    if (pageNum) {
      if (pageNum < 1 || pageNum > doc.pageCount) {
        alert(`Invalid page number.`);
        return;
      }
      setPreGenerationPreview({ image: doc.pageImages[pageNum - 1], source, pageNum });
      return;
    }
    executeQuizGeneration(doc, source);
  };

  const handleDeleteStep = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (deletionState.id !== id) {
      setDeletionState({ id, step: 1 });
    } else if (deletionState.step === 1) {
      setDeletionState({ id, step: 2 });
    } else if (deletionState.step === 2) {
      setDocuments(prev => prev.filter(d => d.id !== id));
      if (selectedDocument?.id === id) setSelectedDocument(null);
      setDeletionState({ id: null, step: 0 });
    }
  };

  const handleAttemptDeleteStep = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (attemptDeletionState.id !== id) {
      setAttemptDeletionState({ id, step: 1 });
    } else if (attemptDeletionState.step === 1) {
      setAttemptDeletionState({ id, step: 2 });
    } else if (attemptDeletionState.step === 2) {
      setQuizAttempts(prev => prev.filter(a => a.id !== id));
      setAttemptDeletionState({ id: null, step: 0 });
    }
  };

  const finishQuiz = () => {
    if (!currentQuiz) return;
    const score = userAnswers.reduce((acc, ans, idx) => {
      return acc + (currentQuiz.questions[idx].correctAnswerIndices.includes(ans) ? 1 : 0);
    }, 0);

    const attempt: QuizAttempt = {
      id: Date.now().toString(),
      quizId: currentQuiz.id,
      documentId: currentQuiz.documentId,
      title: currentQuiz.title,
      score,
      totalQuestions: currentQuiz.questions.length,
      date: new Date().toLocaleString(),
      difficulty: currentQuiz.difficulty,
      mode: currentQuiz.mode,
      format: currentQuiz.format,
      answers: [...userAnswers],
      questions: JSON.parse(JSON.stringify(currentQuiz.questions))
    };

    setQuizAttempts(prev => [attempt, ...prev]);
    setQuizFinished(true);
  };

  const startReview = (attempt: QuizAttempt) => {
    setReviewAttempt(attempt);
    setView('review');
  };

  const retakeAttempt = (attempt: QuizAttempt) => {
    const newQuiz: Quiz = {
      id: Date.now().toString(),
      documentId: attempt.documentId,
      title: attempt.title,
      date: new Date().toLocaleDateString(),
      questions: attempt.questions,
      difficulty: attempt.difficulty,
      mode: attempt.mode,
      format: attempt.format,
      completed: false
    };
    setCurrentQuiz(newQuiz);
    setUserAnswers(new Array(attempt.questions.length).fill(-1));
    setActiveQuestionIndex(0);
    setQuizFinished(false);
    setView('quiz');
  };

  const isBookmarked = (id: string) => bookmarks.some(b => b.question.id === id);
  const toggleBookmark = (question: Question) => {
    const existing = bookmarks.find(b => b.question.id === question.id);
    if (existing) {
      setBookmarks(prev => prev.filter(b => b.question.id !== question.id));
    } else {
      setBookmarks(prev => [{
        id: Date.now().toString(),
        question,
        quizTitle: currentQuiz?.title || reviewAttempt?.title || 'Study Session',
        savedAt: new Date().toLocaleDateString()
      }, ...prev]);
    }
  };

  const openCorrectionModal = (q: Question) => {
    setEditingQuestion(q);
    setTempCorrectIndices(q.correctAnswerIndices);
  };

  const finalizeCorrection = () => {
    if (!selectedDocument || !editingQuestion) return;
    if (tempCorrectIndices.length === 0) {
      alert("Choose at least one correct key.");
      return;
    }
    const updatedDocs = documents.map(doc => {
      if (doc.id === selectedDocument.id) {
        return {
          ...doc,
          corrections: {
            ...doc.corrections,
            [editingQuestion.question]: tempCorrectIndices
          }
        };
      }
      return doc;
    });
    setDocuments(updatedDocs);
    if (currentQuiz) {
      const updatedQuestions = currentQuiz.questions.map(q => {
        if (q.question === editingQuestion.question) {
          return { ...q, correctAnswerIndices: tempCorrectIndices };
        }
        return q;
      });
      setCurrentQuiz({ ...currentQuiz, questions: updatedQuestions });
    }
    setEditingQuestion(null);
  };

  const sortedAttempts = [...quizAttempts].sort((a, b) => {
    if (historySortOrder === 'date') {
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    } else {
      return a.title.localeCompare(b.title);
    }
  });

  return (
    <div className={`flex flex-col md:flex-row h-screen overflow-hidden ${darkMode ? 'dark bg-slate-900' : 'bg-slate-50'}`}>
      
      {/* Sidebar */}
      <nav id="sidebar" className={`w-full md:w-64 ${darkMode ? 'bg-slate-950' : 'bg-indigo-950'} text-white flex flex-col p-6 space-y-8 relative z-20 shadow-2xl overflow-y-auto`}>
        <div className="flex items-center space-x-3 cursor-pointer" onClick={() => setView('home')}>
          <div className="p-2 bg-indigo-500 rounded-lg shadow-lg"><ICONS.BookOpen className="w-6 h-6 text-white" /></div>
          <h1 className="text-xl font-bold tracking-tight">HighlighterIQ</h1>
        </div>
        <div className="flex flex-col space-y-2">
          <button onClick={() => setView('home')} className={`flex items-center space-x-3 p-3 rounded-xl transition-all ${view === 'home' ? 'bg-indigo-800' : 'hover:bg-indigo-900/50 text-indigo-200'}`}><ICONS.FileUp className="w-5 h-5" /><span>New Upload</span></button>
          <button onClick={() => setView('library')} className={`flex items-center space-x-3 p-3 rounded-xl transition-all ${view === 'library' ? 'bg-indigo-800' : 'hover:bg-indigo-900/50 text-indigo-200'}`}><ICONS.BookOpen className="w-5 h-5" /><span>My Library</span></button>
          <button onClick={() => setView('history')} className={`flex items-center space-x-3 p-3 rounded-xl transition-all ${view === 'history' ? 'bg-indigo-800' : 'hover:bg-indigo-900/50 text-indigo-200'}`}><ICONS.History className="w-5 h-5" /><span>History</span></button>
          <button onClick={() => setView('bookmarks')} className={`flex items-center space-x-3 p-3 rounded-xl transition-all ${view === 'bookmarks' ? 'bg-indigo-800' : 'hover:bg-indigo-900/50 text-indigo-200'}`}><ICONS.Bookmark className="w-5 h-5" /><span>Bookmarks</span></button>
        </div>
        <div className="mt-auto pt-6 border-t border-indigo-900 space-y-6">
          <div className="flex items-center justify-between p-3 bg-indigo-900/30 rounded-xl border border-indigo-800/50">
            <span className="text-xs font-bold text-indigo-300">Theme</span>
            <button onClick={() => setDarkMode(!darkMode)} className="p-2 rounded-lg bg-indigo-800 hover:bg-indigo-700 transition-colors">{darkMode ? <ICONS.Sun className="w-4 h-4" /> : <ICONS.Moon className="w-4 h-4" />}</button>
          </div>
          <div className="flex flex-col space-y-4">
            <h3 className="text-xs uppercase font-bold text-indigo-400 tracking-widest">Config</h3>
            
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-indigo-400">Difficulty</label>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} className="w-full bg-indigo-900 text-white text-sm p-2 rounded border border-indigo-800 outline-none">
                <option value={Difficulty.EASY}>Easy</option>
                <option value={Difficulty.MEDIUM}>Medium</option>
                <option value={Difficulty.HARD}>Hard</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-indigo-400">Question Format</label>
              <select value={questionFormat} onChange={(e) => setQuestionFormat(e.target.value as QuestionFormat)} className="w-full bg-indigo-900 text-white text-sm p-2 rounded border border-indigo-800 outline-none">
                <option value={QuestionFormat.STANDARD}>Standard MCQ</option>
                <option value={QuestionFormat.ASSERTION_REASON}>Assertion-Reason</option>
                <option value={QuestionFormat.MATCH_LIST}>Match List</option>
                <option value={QuestionFormat.STATEMENT}>Statement I & II</option>
                <option value={QuestionFormat.MULTI_STATEMENT}>Multi-Statement Evaluation</option>
                <option value={QuestionFormat.MIXTURE}>Mixture (Random All)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-indigo-400">Question Count</label>
              <input 
                type="text"
                value={numQuestions} 
                onChange={(e) => setNumQuestions(e.target.value)} 
                className="w-full bg-indigo-900 text-white text-sm p-2 rounded border border-indigo-800 outline-none" 
              />
            </div>
            
            <div className="flex bg-indigo-900 p-1 rounded-lg border border-indigo-800">
              <button onClick={() => setQuizMode(QuizMode.QUIZ)} className={`flex-1 text-[10px] font-black uppercase py-2 rounded-md transition-all ${quizMode === QuizMode.QUIZ ? 'bg-indigo-600 shadow-md' : 'text-indigo-400'}`}>Quiz</button>
              <button onClick={() => setQuizMode(QuizMode.TEST)} className={`flex-1 text-[10px] font-black uppercase py-2 rounded-md transition-all ${quizMode === QuizMode.TEST ? 'bg-indigo-600 shadow-md' : 'text-indigo-400'}`}>Test</button>
            </div>
          </div>
        </div>
      </nav>

      <main className={`flex-1 overflow-y-auto relative p-4 md:p-10 transition-colors duration-300 ${darkMode ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-900'}`}>
        
        {/* App Tour Button */}
        <div className="absolute top-6 right-6 z-30">
          <button onClick={() => { setTourStep(0); setShowTour(true); }} className={`flex items-center space-x-2 px-4 py-2 rounded-full font-bold shadow-lg transition-all ${darkMode ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-white text-indigo-600 border border-indigo-100 hover:bg-slate-50'}`}>
            <ICONS.Info className="w-4 h-4" />
            <span>App Tour</span>
          </button>
        </div>

        {loading && (
          <div className={`absolute inset-0 z-50 flex flex-col items-center justify-center space-y-6 text-center px-6 ${darkMode ? 'bg-slate-900/95' : 'bg-white/95'}`}>
            <div className="w-20 h-20 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
            <div><h2 className="text-2xl font-black mb-2">HighlighterIQ is Thinking</h2><p className="text-indigo-600 font-medium">{loadingStep}</p></div>
          </div>
        )}

        {view === 'home' && (
          <div id="home" className="max-w-4xl mx-auto space-y-12 py-10 animate-in fade-in slide-in-from-bottom-4 duration-700 text-center">
            <span className={`px-4 py-1.5 rounded-full text-sm font-bold tracking-wide uppercase ${darkMode ? 'bg-indigo-900/50 text-indigo-300' : 'bg-indigo-100 text-indigo-700'}`}>AI Highlighter Detection</span>
            <h1 className="text-6xl font-black tracking-tight leading-tight">Study Your <br/><span className="text-indigo-600">Actual Highlights.</span></h1>
            <p className="text-xl max-w-2xl mx-auto opacity-70">Import a PDF with manual highlights or markings. HighlighterIQ identifies your focus areas and generates a custom quiz.</p>
            <div className={`p-12 rounded-[3rem] shadow-2xl border-4 border-dashed flex flex-col items-center justify-center space-y-8 transition-all hover:border-indigo-400 ${darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-white border-slate-100 shadow-indigo-50'}`}>
              <ICONS.FileUp className="w-16 h-16 text-indigo-600" />
              <label className="cursor-pointer bg-indigo-600 text-white px-10 py-5 rounded-2xl font-black shadow-xl hover:bg-indigo-700 transition-all">Import PDF<input type="file" className="hidden" accept=".pdf" onChange={handleFileUpload} /></label>
            </div>
          </div>
        )}

        {view === 'library' && (
          <div id="library" className="max-w-5xl mx-auto space-y-8 animate-in fade-in duration-500">
            <h2 className="text-4xl font-black">Your Documents</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {documents.map((doc) => {
                const isBeingDeleted = deletionState.id === doc.id;
                return (
                  <div key={doc.id} onClick={() => { setSelectedDocument(doc); setTargetPage(""); }} className={`doc-card-${doc.id} relative p-8 rounded-[2rem] border-4 transition-all cursor-pointer group ${selectedDocument?.id === doc.id ? 'border-indigo-600 shadow-2xl' : (darkMode ? 'bg-slate-800 border-slate-800' : 'bg-white border-white')}`}>
                    <div className="flex justify-between items-start mb-6">
                      <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${selectedDocument?.id === doc.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-400'}`}><ICONS.BookOpen className="w-7 h-7" /></div>
                      <button onClick={(e) => handleDeleteStep(doc.id, e)} className={`p-2 transition-all rounded-xl font-black text-[10px] uppercase flex items-center justify-center min-w-[40px] ${isBeingDeleted ? (deletionState.step === 1 ? 'bg-amber-100 text-amber-700 px-3' : 'bg-red-500 text-white px-3') : 'text-slate-400 hover:text-red-500'}`}>
                        {isBeingDeleted ? (deletionState.step === 1 ? 'Step 1: Sure?' : 'Step 2: Confirm?') : <ICONS.Trash className="w-5 h-5" />}
                      </button>
                    </div>
                    <h3 className="text-xl font-black mb-2 line-clamp-1">{doc.name}</h3>
                    <div className="text-xs text-slate-400 font-bold">{doc.pageCount} Pages • {doc.uploadDate}</div>
                    {selectedDocument?.id === doc.id && !isBeingDeleted && (
                      <div className="mt-8 pt-6 border-t border-indigo-50/10 space-y-4 animate-in slide-in-from-top-2">
                        <input type="number" placeholder={`Target Page (1-${doc.pageCount})`} min="1" max={doc.pageCount} value={targetPage} onClick={(e) => e.stopPropagation()} onChange={(e) => setTargetPage(e.target.value)} className={`w-full rounded-xl px-4 py-3 text-sm outline-none ${darkMode ? 'bg-slate-900 border-slate-700' : 'bg-slate-50 border-slate-200 shadow-inner'}`} />
                        <div className="space-y-3">
                          <button onClick={(e) => { e.stopPropagation(); startQuizFromDocument(doc, 'highlights'); }} className="w-full bg-indigo-600 text-white py-3 rounded-xl font-black shadow-lg hover:bg-indigo-700 transition-all">Analyze Highlights</button>
                          <button onClick={(e) => { e.stopPropagation(); startQuizFromDocument(doc, 'full'); }} className={`w-full py-3 rounded-xl font-black shadow-lg ${darkMode ? 'bg-white text-slate-900' : 'bg-slate-900 text-white'}`}>Analyze Full Page</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {view === 'history' && (
          <div id="history" className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
              <h2 className="text-4xl font-black">History</h2>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold uppercase opacity-50">Sort by:</span>
                <select 
                  value={historySortOrder} 
                  onChange={(e) => setHistorySortOrder(e.target.value as 'date' | 'pdf')}
                  className={`text-xs font-black uppercase px-3 py-2 rounded-xl border outline-none ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-200 shadow-sm'}`}
                >
                  <option value="date">Date (Newest)</option>
                  <option value="pdf">Document Name</option>
                </select>
              </div>
            </div>
            <div className="grid gap-4">
              {sortedAttempts.map((attempt) => {
                const isBeingDeleted = attemptDeletionState.id === attempt.id;
                return (
                  <div key={attempt.id} className={`attempt-card-${attempt.id} p-8 rounded-3xl border flex items-center justify-between transition-all relative ${darkMode ? 'bg-slate-800 border-slate-800 hover:border-slate-700' : 'bg-white border-slate-100 shadow-sm hover:shadow-xl'}`}>
                    <div className="flex items-center space-x-6">
                      <div className={`w-16 h-16 rounded-2xl flex flex-col items-center justify-center text-white shadow-lg ${attempt.score / attempt.totalQuestions >= 0.8 ? 'bg-green-500' : attempt.score / attempt.totalQuestions >= 0.5 ? 'bg-amber-500' : 'bg-red-500'}`}>
                        <span className="text-2xl font-black">{attempt.score}</span>
                        <span className="text-[10px] font-bold opacity-70">/ {attempt.totalQuestions}</span>
                      </div>
                      <div><h4 className="text-xl font-black truncate max-w-[200px] sm:max-w-[400px]">{attempt.title}</h4><div className="text-xs text-slate-400 font-bold">{attempt.date}</div></div>
                    </div>
                    <div className="flex items-center space-x-3">
                      <button onClick={(e) => handleAttemptDeleteStep(attempt.id, e)} className={`p-3 transition-all rounded-xl font-black text-[10px] uppercase flex items-center justify-center min-w-[50px] ${isBeingDeleted ? (attemptDeletionState.step === 1 ? 'bg-amber-100 text-amber-700 px-4' : 'bg-red-500 text-white px-4') : 'text-slate-400 hover:text-red-500'}`}><ICONS.Trash className="w-5 h-5" /></button>
                      <button onClick={() => startReview(attempt)} className="px-6 py-3 border-2 border-indigo-100 text-indigo-600 rounded-2xl font-black transition-all hidden sm:block">Review</button>
                      <button onClick={() => retakeAttempt(attempt)} className="px-6 py-3 bg-indigo-600 text-white rounded-2xl font-black shadow-lg hover:bg-indigo-700">Retake</button>
                    </div>
                  </div>
                );
              })}
              {quizAttempts.length === 0 && <div className="text-center py-20 opacity-30 text-2xl font-black">No quizzes taken yet.</div>}
            </div>
          </div>
        )}

        {view === 'quiz' && currentQuiz && (
          <div className="max-w-3xl mx-auto py-6 animate-in fade-in duration-500">
            <div className="mb-8 flex justify-between items-end">
              <div><h2 className="text-3xl font-black line-clamp-1">{currentQuiz.title}</h2><div className="flex items-center space-x-4 mt-2"><span className={`text-xs font-black uppercase px-3 py-1.5 rounded-lg ${darkMode ? 'bg-indigo-900/50 text-indigo-300' : 'bg-indigo-100 text-indigo-700'}`}>{currentQuiz.difficulty}</span></div></div>
              {!quizFinished && <div className="text-right"><span className="text-sm font-bold opacity-50">Q {activeQuestionIndex + 1} / {currentQuiz.questions.length}</span><div className={`w-40 h-3 rounded-full mt-2 overflow-hidden ${darkMode ? 'bg-slate-800' : 'bg-slate-200'}`}><div className="h-full bg-indigo-500 transition-all" style={{ width: `${((activeQuestionIndex + 1) / currentQuiz.questions.length) * 100}%` }} /></div></div>}
            </div>
            {!quizFinished ? (
              <div className="space-y-6">
                <div className={`rounded-[2.5rem] shadow-2xl p-10 border relative overflow-hidden transition-colors ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'}`}>
                  <div className="relative z-10">
                    <div className="absolute -top-2 -right-2 flex space-x-2">
                      <button onClick={() => openCorrectionModal(currentQuiz.questions[activeQuestionIndex])} className={`p-3 rounded-2xl border transition-all ${darkMode ? 'bg-slate-700 text-slate-400 border-slate-600' : 'bg-white text-slate-300 border-slate-100 hover:text-indigo-600'}`} title="Modify Key"><ICONS.MoreVertical className="w-5 h-5" /></button>
                      <button onClick={() => toggleBookmark(currentQuiz.questions[activeQuestionIndex])} className={`p-3 rounded-2xl border transition-all ${isBookmarked(currentQuiz.questions[activeQuestionIndex].id) ? 'bg-indigo-600 text-white border-indigo-600' : (darkMode ? 'bg-slate-700 text-slate-400 border-slate-600' : 'bg-white text-slate-300 border-slate-100')}`}><ICONS.Bookmark className="w-5 h-5" fill={isBookmarked(currentQuiz.questions[activeQuestionIndex].id) ? "currentColor" : "none"} /></button>
                    </div>
                    <div className="mb-4 flex space-x-3 items-center">
                      <span className="font-black text-[10px] uppercase tracking-widest px-3 py-1 rounded-full bg-indigo-600/10 text-indigo-500">Page {currentQuiz.questions[activeQuestionIndex].pageNumber}</span>
                      <button onClick={() => { const q = currentQuiz.questions[activeQuestionIndex]; setShowSourceSnippet({ text: q.contextSnippet, pageNumber: q.pageNumber, docId: currentQuiz.documentId }); }} className={`text-[10px] font-black uppercase px-3 py-1 rounded-full flex items-center ${darkMode ? 'bg-slate-700 hover:bg-slate-600' : 'bg-slate-100 hover:bg-slate-200'}`}><ICONS.Info className="w-3 h-3 mr-1" />View Source</button>
                    </div>
                    <h3 className="text-2xl font-black mb-10 leading-snug">{renderFormattedText(currentQuiz.questions[activeQuestionIndex].question)}</h3>
                    <div className="grid gap-4">
                      {currentQuiz.questions[activeQuestionIndex].options.map((opt, idx) => {
                        const isSelected = userAnswers[activeQuestionIndex] === idx;
                        const isCorrect = currentQuiz.questions[activeQuestionIndex].correctAnswerIndices.includes(idx);
                        const hasAnswered = userAnswers[activeQuestionIndex] !== -1;
                        let s = darkMode ? 'border-slate-700 bg-slate-900/50 hover:bg-slate-900' : 'border-slate-100 bg-slate-50/50 hover:bg-white';
                        if (hasAnswered && currentQuiz.mode === QuizMode.QUIZ) {
                          if (isCorrect) s = 'border-green-500 bg-green-500/10 text-green-500';
                          else if (isSelected) s = 'border-red-500 bg-red-500/10 text-red-500';
                          else s = 'opacity-30';
                        } else if (isSelected) s = 'border-indigo-600 bg-indigo-500/10 text-indigo-400';
                        return (
                          <button key={idx} disabled={hasAnswered && currentQuiz.mode === QuizMode.QUIZ} onClick={() => { const a = [...userAnswers]; a[activeQuestionIndex] = idx; setUserAnswers(a); }} className={`w-full text-left p-6 rounded-2xl border-2 transition-all flex items-center justify-between ${s}`}>
                            <div className="flex items-center space-x-4"><span className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm ${isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-700/50'}`}>{String.fromCharCode(65 + idx)}</span><span className="text-lg">{renderFormattedText(opt)}</span></div>
                            {isSelected && (currentQuiz.mode === QuizMode.QUIZ ? (isCorrect ? <ICONS.CheckCircle className="w-6 h-6 text-green-600" /> : <ICONS.XCircle className="w-6 h-6 text-red-600" />) : <ICONS.CheckCircle className="w-6 h-6 text-indigo-600" />)}
                          </button>
                        );
                      })}
                    </div>
                    {currentQuiz.mode === QuizMode.QUIZ && userAnswers[activeQuestionIndex] !== -1 && (
                      <div className="mt-8 animate-in slide-in-from-top-4">
                        <div className="bg-slate-950 text-white p-8 rounded-[2rem] relative overflow-hidden">
                          <h5 className="text-[10px] font-black text-indigo-400 uppercase tracking-widest mb-3 flex items-center"><ICONS.BookOpen className="w-3 h-3 mr-2" />Explanation</h5>
                          <p className="text-slate-300 text-lg font-medium italic leading-relaxed">{renderFormattedText(currentQuiz.questions[activeQuestionIndex].explanation)}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex justify-between px-4">
                  <button disabled={activeQuestionIndex === 0} onClick={() => setActiveQuestionIndex(prev => prev - 1)} className={`px-8 py-4 font-black transition-all ${activeQuestionIndex === 0 ? 'opacity-0' : (darkMode ? 'text-slate-500' : 'text-slate-400 hover:text-indigo-600')}`}>← Previous</button>
                  {activeQuestionIndex === currentQuiz.questions.length - 1 ? <button disabled={userAnswers[activeQuestionIndex] === -1} onClick={finishQuiz} className="bg-indigo-600 text-white px-12 py-5 rounded-[1.5rem] font-black shadow-2xl hover:bg-indigo-700 transition-all">See Results</button> : <button disabled={userAnswers[activeQuestionIndex] === -1} onClick={() => setActiveQuestionIndex(prev => prev + 1)} className={`border-2 px-10 py-4 rounded-[1.5rem] font-black transition-all ${darkMode ? 'bg-slate-800 border-slate-700 text-indigo-400' : 'bg-white border-indigo-100 text-indigo-600'}`}>Next Question →</button>}
                </div>
              </div>
            ) : (
              <div className={`rounded-[3rem] shadow-2xl p-12 text-center space-y-8 animate-in zoom-in ${darkMode ? 'bg-slate-800' : 'bg-white'}`}>
                <ICONS.CheckCircle className="w-20 h-20 text-indigo-600 mx-auto" />
                <h3 className="text-5xl font-black">Session Finished!</h3>
                <p className="text-xl opacity-60">You scored {quizAttempts[0]?.score} / {quizAttempts[0]?.totalQuestions}</p>
                <div className="flex flex-col sm:flex-row space-y-4 sm:space-y-0 sm:space-x-4 justify-center">
                  <button onClick={() => startReview(quizAttempts[0])} className="px-10 py-5 rounded-2xl font-black bg-indigo-600 text-white shadow-xl hover:bg-indigo-700">Review Answers</button>
                  <button onClick={() => setView('library')} className="px-10 py-5 rounded-2xl font-black border-2 border-indigo-100 text-indigo-600">Library</button>
                </div>
              </div>
            )}
          </div>
        )}

        {view === 'review' && reviewAttempt && (
          <div className="max-w-4xl mx-auto py-6 animate-in fade-in duration-500 pb-24">
            <div className="flex justify-between items-center mb-10">
              <h2 className="text-4xl font-black">{reviewAttempt.mode === QuizMode.TEST ? 'Test Review' : 'Quiz Review'}</h2>
              <button onClick={() => setView('history')} className="text-indigo-600 font-bold flex items-center">← Back to History</button>
            </div>
            <div className="space-y-12">
              {reviewAttempt.questions.map((q, qIdx) => {
                const userAns = reviewAttempt.answers[qIdx];
                const isUserCorrect = q.correctAnswerIndices.includes(userAns);
                return (
                  <div key={qIdx} className={`rounded-[2.5rem] shadow-xl p-10 border transition-colors ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'}`}>
                    <div className="flex items-center justify-between mb-6">
                      <div className="flex items-center space-x-3">
                        <span className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-white ${isUserCorrect ? 'bg-green-500' : 'bg-red-500'}`}>{qIdx + 1}</span>
                        <span className="font-bold opacity-50">Page {q.pageNumber}</span>
                      </div>
                      {/* Bookmark Button specifically added for review section */}
                      <button onClick={() => toggleBookmark(q)} className={`p-3 rounded-2xl border transition-all ${isBookmarked(q.id) ? 'bg-indigo-600 text-white border-indigo-600' : (darkMode ? 'bg-slate-700 text-slate-400 border-slate-600' : 'bg-white text-slate-300 border-slate-100')}`}><ICONS.Bookmark className="w-5 h-5" fill={isBookmarked(q.id) ? "currentColor" : "none"} /></button>
                    </div>
                    <h3 className="text-2xl font-black mb-8 leading-tight">{renderFormattedText(q.question)}</h3>
                    <div className="grid gap-4 mb-8">
                      {q.options.map((opt, optIdx) => {
                        const isCorrect = q.correctAnswerIndices.includes(optIdx);
                        const isSelected = userAns === optIdx;
                        let bS = darkMode ? 'border-slate-700 bg-slate-900/50' : 'border-slate-100 bg-slate-50/50';
                        if (isCorrect) bS = 'border-green-500 bg-green-500/10 text-green-500 font-bold';
                        else if (isSelected) bS = 'border-red-500 bg-red-500/10 text-red-500 font-bold';
                        return (
                          <div key={optIdx} className={`p-5 rounded-2xl border-2 flex items-center justify-between ${bS}`}>
                            <div className="flex items-center space-x-4"><span className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black ${isSelected ? 'bg-indigo-600 text-white' : (darkMode ? 'bg-slate-800' : 'bg-slate-200')}`}>{String.fromCharCode(65 + optIdx)}</span><span>{renderFormattedText(opt)}</span></div>
                            {isCorrect && <ICONS.CheckCircle className="w-5 h-5" />}
                            {isSelected && !isCorrect && <ICONS.XCircle className="w-5 h-5" />}
                          </div>
                        );
                      })}
                    </div>
                    <div className="bg-slate-900 text-white p-8 rounded-[1.5rem] relative overflow-hidden">
                      <h5 className="text-[10px] font-black text-indigo-400 uppercase tracking-widest mb-3">Explanation</h5>
                      <p className="text-slate-300 italic">{renderFormattedText(q.explanation)}</p>
                      <div className="mt-4 mb-4 rounded-xl overflow-hidden border border-white/10">
                        {(() => { const doc = documents.find(d => d.id === reviewAttempt.documentId); const img = doc?.pageImages[q.pageNumber - 1]; return img ? <img src={img} alt="Visual Reference" className="w-full h-auto opacity-90" /> : null; })()}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="fixed bottom-8 left-1/2 -translate-x-1/2 flex space-x-4 z-40"><button onClick={() => retakeAttempt(reviewAttempt)} className="px-8 py-4 bg-indigo-600 text-white rounded-2xl font-black shadow-2xl">Retake This Quiz</button></div>
          </div>
        )}

        {view === 'bookmarks' && (
          <div id="bookmarks" className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
            <h2 className="text-4xl font-black">Focus List</h2>
            <div className="grid gap-4">
              {bookmarks.map((b) => (
                <div key={b.id} onClick={() => setPracticingBookmark(b)} className={`p-8 rounded-[2rem] border transition-all relative group cursor-pointer menu-container ${darkMode ? 'bg-slate-800 border-slate-800 hover:border-slate-600' : 'bg-white border-slate-100 hover:shadow-2xl'}`}>
                  <div className="flex justify-between items-start">
                    <div className="flex-1 pr-12"><span className="text-[9px] font-black uppercase tracking-widest px-3 py-1 rounded-full bg-indigo-500/10 text-indigo-400">{b.quizTitle}</span><h4 className="text-xl font-black mt-4">{renderFormattedText(b.question.question)}</h4></div>
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button onClick={(e) => { e.stopPropagation(); setActiveBookmarkMenu(activeBookmarkMenu === b.id ? null : b.id); }} className={`p-3 rounded-2xl border transition-all ${darkMode ? 'bg-slate-700 border-slate-600' : 'bg-slate-50 border-slate-100'}`}><ICONS.MoreVertical className="w-5 h-5" /></button>
                      {activeBookmarkMenu === b.id && (
                        <div className={`absolute right-0 mt-2 w-56 rounded-2xl shadow-2xl border z-50 py-2 animate-in slide-in-from-top-2 ${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'}`}>
                          <button onClick={(e) => { e.stopPropagation(); openCorrectionModal(b.question); setActiveBookmarkMenu(null); }} className="w-full flex items-center px-4 py-3 text-sm font-bold hover:bg-indigo-500/10 transition-colors"><ICONS.Edit className="w-4 h-4 mr-3" />Modify Key</button>
                          <button onClick={(e) => { e.stopPropagation(); toggleBookmark(b.question); setActiveBookmarkMenu(null); }} className="w-full flex items-center px-4 py-3 text-sm font-bold text-red-500 hover:bg-red-50 transition-colors"><ICONS.Trash className="w-4 h-4 mr-3" />Delete Bookmark</button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {bookmarks.length === 0 && <div className="text-center py-20 opacity-30 text-2xl font-black">No bookmarked questions yet.</div>}
            </div>
          </div>
        )}

      </main>

      {/* App Tour Overlay */}
      {showTour && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/60 backdrop-blur-md">
          <div className={`w-full max-w-md p-8 rounded-[3rem] shadow-2xl animate-in zoom-in-95 ${darkMode ? 'bg-slate-800 border border-slate-700' : 'bg-white border border-slate-100'}`}>
            <div className="flex justify-between items-center mb-6">
              <span className="bg-indigo-600/10 text-indigo-600 px-4 py-1.5 rounded-full text-xs font-black uppercase tracking-widest">App Tour ({tourStep + 1}/{tourSteps.length})</span>
              <button onClick={() => setShowTour(false)} className="p-2 text-slate-400 hover:text-red-500 transition-colors"><ICONS.XCircle className="w-6 h-6" /></button>
            </div>
            <h3 className="text-2xl font-black mb-4">{tourSteps[tourStep].title}</h3>
            <p className="text-slate-500 mb-8 leading-relaxed font-medium">{tourSteps[tourStep].text}</p>
            <div className="flex space-x-3">
              <button onClick={() => setShowTour(false)} className={`flex-1 py-4 font-bold ${darkMode ? 'text-slate-400 hover:text-slate-300' : 'text-slate-400 hover:text-slate-600'}`}>Skip</button>
              <button onClick={handleNextTour} className="flex-[2] py-4 bg-indigo-600 text-white rounded-2xl font-black shadow-xl hover:bg-indigo-700 transition-all">{tourStep < tourSteps.length - 1 ? 'Next Step' : 'Get Started'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {preGenerationPreview && selectedDocument && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[120] flex items-center justify-center p-6">
          <div className={`${darkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'} border w-full max-w-4xl rounded-[2.5rem] p-8 shadow-2xl animate-in zoom-in-95 flex flex-col max-h-[90vh]`}>
            <div className="flex justify-between items-center mb-6"><h3 className="text-2xl font-black tracking-tight">Preview: Page {preGenerationPreview.pageNum}</h3><button onClick={() => setPreGenerationPreview(null)} className="p-2 text-slate-400 hover:text-red-500 transition-colors"><ICONS.XCircle className="w-7 h-7" /></button></div>
            <div className="flex-1 overflow-auto rounded-3xl border border-slate-700/20 bg-slate-100 dark:bg-slate-900 flex justify-center p-4 mb-8"><img src={preGenerationPreview.image} alt="Target Page Preview" className="max-w-full h-auto object-contain shadow-2xl rounded-lg" /></div>
            <div className="flex flex-col sm:flex-row space-y-3 sm:space-y-0 sm:space-x-4"><button onClick={() => setPreGenerationPreview(null)} className={`flex-1 px-8 py-5 rounded-2xl font-bold ${darkMode ? 'bg-slate-700 text-slate-300 hover:bg-slate-600' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>Cancel</button><button onClick={() => executeQuizGeneration(selectedDocument, preGenerationPreview.source, preGenerationPreview.pageNum)} className="flex-1 bg-indigo-600 text-white px-8 py-5 rounded-2xl font-black shadow-lg hover:bg-indigo-700 transition-all">Generate Questions</button></div>
          </div>
        </div>
      )}

      {showSourceSnippet && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-6" onClick={() => setShowSourceSnippet(null)}>
          <div className={`${darkMode ? 'bg-slate-800' : 'bg-white'} w-full max-w-2xl rounded-[2.5rem] p-10 shadow-2xl animate-in zoom-in-95`} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-6"><h3 className="text-2xl font-black tracking-tight flex items-center"><ICONS.Info className="w-6 h-6 mr-2 text-indigo-500" />Question Source (Page {showSourceSnippet.pageNumber})</h3><button onClick={() => setShowSourceSnippet(null)} className="p-2 text-slate-400 hover:text-red-500 transition-colors"><ICONS.XCircle className="w-6 h-6" /></button></div>
            <div className="mb-6 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 max-h-80 overflow-y-auto bg-slate-100 dark:bg-slate-900 flex items-start justify-center">{(() => { const doc = documents.find(d => d.id === showSourceSnippet.docId); const img = doc?.pageImages[showSourceSnippet.pageNumber - 1]; return img ? <img src={img} alt="Source context" className="w-full h-auto shadow-sm" /> : null; })()}</div>
            <div className={`${darkMode ? 'bg-slate-900 text-slate-300' : 'bg-indigo-50 text-indigo-900'} p-8 rounded-3xl italic border-l-8 border-indigo-500 text-lg leading-relaxed`}>"...{showSourceSnippet.text}..."</div>
          </div>
        </div>
      )}

      {editingQuestion && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[150] flex items-center justify-center p-6" onClick={() => setEditingQuestion(null)}>
          <div className={`${darkMode ? 'bg-slate-800' : 'bg-white'} w-full max-w-xl rounded-[2.5rem] p-10 shadow-2xl animate-in zoom-in-95`} onClick={(e) => e.stopPropagation()}>
            <h3 className="text-2xl font-black mb-6">Modify Answer Key</h3>
            <div className="space-y-3 mb-8">{editingQuestion.options.map((opt, idx) => (<button key={idx} onClick={() => { setTempCorrectIndices(prev => prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx]); }} className={`w-full text-left p-4 rounded-xl border-2 transition-all flex items-center space-x-4 ${tempCorrectIndices.includes(idx) ? 'border-indigo-600 bg-indigo-500/10' : (darkMode ? 'border-slate-700 bg-slate-900' : 'border-slate-100 bg-slate-50')}`}><div className={`w-6 h-6 rounded flex items-center justify-center border ${tempCorrectIndices.includes(idx) ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-400'}`}>{tempCorrectIndices.includes(idx) && <ICONS.CheckCircle className="w-4 h-4" />}</div><span className="text-sm font-medium">{renderFormattedText(opt)}</span></button>))}</div>
            <div className="flex space-x-3"><button onClick={() => setEditingQuestion(null)} className="flex-1 py-3 font-bold opacity-50 hover:opacity-100 transition-opacity">Cancel</button><button onClick={finalizeCorrection} className="flex-1 py-4 bg-indigo-600 text-white rounded-2xl font-black shadow-xl hover:bg-indigo-700 transition-all">Save Key</button></div>
          </div>
        </div>
      )}

      {practicingBookmark && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[105] flex items-center justify-center p-6" onClick={() => {setPracticingBookmark(null); setPracticeAnswer(null);}}>
          <div className={`${darkMode ? 'bg-slate-800' : 'bg-white'} w-full max-w-2xl rounded-[3rem] p-10 shadow-2xl animate-in zoom-in-95 overflow-y-auto max-h-[90vh]`} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-8">
              <span className={`text-[10px] font-black uppercase tracking-widest ${darkMode ? 'bg-slate-700 text-slate-300' : 'bg-indigo-100 text-indigo-700'} px-4 py-1.5 rounded-full`}>
                Practice Session • Page {practicingBookmark.question.pageNumber}
              </span>
              <button onClick={() => {setPracticingBookmark(null); setPracticeAnswer(null);}} className="p-2 text-slate-400 hover:text-red-500 transition-colors"><ICONS.XCircle className="w-6 h-6" /></button>
            </div>
            <h4 className={`text-2xl font-black mb-8 leading-tight`}>{renderFormattedText(practicingBookmark.question.question)}</h4>
            <div className="space-y-4">{practicingBookmark.question.options.map((opt, i) => { const isSelected = practiceAnswer === i; const isCorrect = practicingBookmark.question.correctAnswerIndices.includes(i); const showFeedback = practiceAnswer !== null; let bS = darkMode ? 'border-slate-700 bg-slate-900/50 text-slate-300' : 'border-slate-100 bg-slate-50/50 text-slate-600'; if (showFeedback) { if (isCorrect) bS = 'border-green-500 bg-green-500/10 text-green-500 font-bold'; else if (isSelected) bS = 'border-red-500 bg-red-500/10 text-red-500 font-bold'; else bS = 'opacity-30 border-slate-700'; } return (<button key={i} disabled={showFeedback} onClick={() => setPracticeAnswer(i)} className={`w-full p-5 rounded-2xl border-2 text-left flex items-center transition-all ${bS}`}><span className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs mr-4 font-black ${isSelected ? 'bg-indigo-600 text-white' : (darkMode ? 'bg-slate-700' : 'bg-slate-200')}`}>{String.fromCharCode(65 + i)}</span><span className="flex-1">{renderFormattedText(opt)}</span></button>); })}</div>
            {practiceAnswer !== null && (<div className="mt-8 animate-in slide-in-from-top-4"><div className="bg-slate-900 text-white p-8 rounded-3xl"><h5 className="text-[10px] font-black text-indigo-400 uppercase tracking-widest mb-3 flex items-center"><ICONS.BookOpen className="w-3 h-3 mr-2" />Explanation</h5><p className="text-slate-300 text-lg font-medium leading-relaxed italic">{renderFormattedText(practicingBookmark.question.explanation)}</p></div></div>)}
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
