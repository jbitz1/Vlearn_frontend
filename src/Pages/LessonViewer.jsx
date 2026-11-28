import React, { useState, useEffect, useCallback, useContext } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router';
import UserContext from '../Context/UserContext';
import { BlockRenderer } from '../Components/LessonBlocks/BlockRenderer';
import { ConceptCompletionCard } from '../Components/LessonBlocks/BlueprintComponents';
import apiClient from '../config/apiClient';
import { ContentNormalizer } from '../utils/ContentNormalizer';
import {
    ChevronLeft, ChevronRight, Clock,
    CheckCircle, Circle, LayoutList, Flag,
    Edit, ArrowLeft, Send, ShieldCheck,
    CheckCircle2, XCircle, AlertTriangle, Loader2
} from 'lucide-react';
import ReportVisualizationModal from '../Components/Common/ReportVisualizationModal';
import { ExamScriptReport } from '../Components/LessonBlocks/ExamScriptReport';
import { useLessonProgress } from '../Hooks/useLessonProgress';
import { LessonTimeline, LessonCompletionCard } from '../Components/LessonBlocks/LessonProgressComponents';
import { PresentationEngine } from '../services/presentation/PresentationEngine';
import { LayoutSelectionService } from '../services/presentation/LayoutSelectionService';
import studentCurriculumService from '../services/studentCurriculumService';

// ─────────────────────────────────────────────────────────────────────────────
// Error Boundary to prevent any child render failure from triggering Router 404
// ─────────────────────────────────────────────────────────────────────────────
class LessonErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null };
    }
    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }
    componentDidCatch(error, errorInfo) {
        console.error('[LessonViewer ErrorBoundary]:', error, errorInfo);
    }
    componentDidUpdate(prevProps) {
        if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
            this.setState({ hasError: false, error: null });
        }
    }
    render() {
        if (this.state.hasError) {
            return (
                <div className="p-8 my-8 max-w-2xl mx-auto bg-amber-50 border border-amber-200 rounded-3xl text-center space-y-4">
                    <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto text-xl font-bold">!</div>
                    <h3 className="text-xl font-bold text-amber-900">Unable to display this concept</h3>
                    <p className="text-sm text-amber-700 max-w-md mx-auto">
                        An error occurred while rendering this concept's interactive elements.
                    </p>
                    {this.state.error?.message && (
                        <p className="text-xs font-mono text-amber-800 bg-amber-100/60 p-3 rounded-xl max-w-lg mx-auto overflow-x-auto text-left whitespace-pre-wrap">
                            {this.state.error.message}
                        </p>
                    )}
                    <button
                        onClick={() => this.setState({ hasError: false, error: null })}
                        className="px-6 py-2.5 bg-amber-800 hover:bg-amber-900 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                    >
                        Try Again
                    </button>
                </div>
            );
        }
        return this.props.children;
    }
}
function estimateReadingTime(blocks) {
    let seconds = 0;
    blocks.forEach((b) => {
        const type = b.block_type;
        if (type === 'video_ref' || type === 'suggested_video') {
            seconds += 180;
        } else if (type === 'image_placeholder' || type === 'suggested_image' || type === 'suggested_diagram') {
            seconds += 60;
        } else if (type === 'knowledge_check' || type === 'revision_questions') {
            seconds += 120;
        } else if (type === 'experiment' || type === 'mini_activity' || type === 'suggested_activity') {
            seconds += 120;
        } else if (type === 'suggested_simulation') {
            seconds += 180;
        }
        
        const textStr = ContentNormalizer.extractText(b.content);
        const words = textStr.split(/\s+/).filter(Boolean).length;
        seconds += (words / 200) * 60;
    });
    return Math.max(1, Math.ceil(seconds / 60));
}

// ─────────────────────────────────────────────────────────────────────────────
// LessonViewer
//
// Modes:
//   - Default (paginated=false): V1 scrolling behaviour — UNCHANGED
//   - paginated=true            : concept-by-concept student experience
//
// The ContentStudio uses paginated=false (default) so the existing preview
// in the old layout continues to work without any change.
// The new student route can pass paginated={true}.
// ─────────────────────────────────────────────────────────────────────────────
export const LessonViewer = ({ lessonData, paginated = false, onExitPreview, isPreviewMode = false }) => {
    const { topicId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useContext(UserContext);
    const [lesson, setLesson] = useState(lessonData || null);
    const [loading, setLoading] = useState(!lessonData);
    const [error, setError] = useState(null);
    const [v1ReportingVisual, setV1ReportingVisual] = useState(null);

    useEffect(() => {
        if (lessonData) {
            setLesson(lessonData);
            setLoading(false);
            return;
        }
        
        const searchParams = new URLSearchParams(location.search);
        const lessonIdParam = searchParams.get('lessonId');
        const isPreview = searchParams.get('preview') === 'true' || isPreviewMode || Boolean(onExitPreview);

        const validTopicId = topicId && topicId !== 'undefined' ? topicId : null;

        if (!validTopicId && !lessonIdParam) {
            setError('No topic or lesson specified.');
            setLoading(false);
            return;
        }
        const fetchLesson = async () => {
            try {
                let url = '';
                if (lessonIdParam) {
                    url = `/api/curriculum/lessons/${lessonIdParam}/?v=2`;
                } else if (validTopicId) {
                    url = `/api/curriculum/topics/${validTopicId}/lesson/${isPreview ? '?preview=true' : ''}`;
                }
                
                const response = await apiClient.get(url);
                setLesson(response.data);
            } catch (err) {
                if (err.response?.status === 403) {
                    setError('You do not have an active subscription for this subject. Please upgrade your plan to unlock this lesson.');
                } else if (err.response?.status === 404) {
                    setError('No published lesson is available for this topic yet.');
                } else {
                    setError('Failed to load lesson. Please try again.');
                }
            } finally {
                setLoading(false);
            }
        };
        fetchLesson();
    }, [topicId, lessonData, location.search, isPreviewMode, onExitPreview]);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="text-xl text-blue-600 font-semibold animate-pulse">Loading Lesson...</div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="bg-red-50 text-red-600 p-6 rounded-lg shadow-md max-w-md w-full text-center">
                    <h2 className="text-2xl font-bold mb-2">Unable to Load Lesson</h2>
                    <p>{error}</p>
                    <button
                        type="button"
                        onClick={() => {
                            if (onExitPreview) onExitPreview();
                            else if (window.history.length > 1) navigate(-1);
                            else navigate('/student/home');
                        }}
                        className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-custom-blue rounded-lg hover:opacity-90 transition cursor-pointer"
                    >
                        <ArrowLeft size={14} />
                        <span>{onExitPreview ? 'Exit Preview' : 'Go Back'}</span>
                    </button>
                </div>
            </div>
        );
    }

    if (!lesson) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="text-gray-400 text-center">
                    <p className="text-lg font-medium">No lesson content available.</p>
                    <p className="text-sm mt-1">This topic has not been published yet.</p>
                    {onExitPreview && (
                        <button
                            type="button"
                            onClick={onExitPreview}
                            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-custom-blue rounded-lg hover:opacity-90 transition cursor-pointer"
                        >
                            <Edit size={14} />
                            <span>Exit Preview</span>
                        </button>
                    )}
                </div>
            </div>
        );
    }

    // ── Render ──────────────────────────────────────────────────────────────
    const searchParams = new URLSearchParams(location.search);
    const isPreview = searchParams.get('preview') === 'true' || isPreviewMode || Boolean(onExitPreview);

    const isRevisionQuiz = (lesson?.immutable_metadata?.lesson_type === 'revision_quiz') ||
        Boolean(lesson?.blocks?.some(b => b.block_type === 'overview' && (b.content?.quiz_mode || b.metadata?.quiz_mode)));

    if ((paginated || isRevisionQuiz) && lesson.blocks && lesson.blocks.length > 0) {
        return (
            <LessonErrorBoundary resetKey={lesson.id}>
                <PaginatedViewer 
                    lesson={lesson} 
                    topicId={topicId} 
                    isPreview={isPreview} 
                    userId={user?.id} 
                    onExitPreview={onExitPreview} 
                />
            </LessonErrorBoundary>
        );
    }

    // ── V1 scrolling mode (default, unchanged) ───────────────────────────────
    return (
        <div className="min-h-screen bg-white">
            {onExitPreview && (
                <div className="bg-gray-900 text-white px-4 py-2.5 flex items-center justify-between sticky top-0 z-50">
                    <button
                        type="button"
                        onClick={onExitPreview}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-custom-blue hover:opacity-90 rounded-lg transition-colors cursor-pointer shrink-0 shadow-sm"
                        title="Exit Preview"
                    >
                        <Edit size={14} />
                        <span>Exit Preview</span>
                    </button>
                    <span className="text-xs font-bold text-gray-300">Content Studio Preview</span>
                </div>
            )}
            <div className="bg-gradient-to-r from-blue-900 to-indigo-800 text-white py-12 px-4 sm:px-6 lg:px-8">
                <div className="max-w-4xl mx-auto">
                    <h1 className="text-4xl font-extrabold mb-4">{lesson.title}</h1>
                    <div className="flex gap-4 text-sm opacity-80">
                        <span className="bg-white/20 px-3 py-1 rounded-full">Version: {lesson.version}</span>
                        <span className="bg-white/20 px-3 py-1 rounded-full capitalize">Status: {lesson.status}</span>
                        {lesson.published_at && (
                            <span className="bg-white/20 px-3 py-1 rounded-full">
                                Published: {new Date(lesson.published_at).toLocaleDateString()}
                            </span>
                        )}
                    </div>
                </div>
            </div>
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                <div className="space-y-6">
                    {lesson.blocks && lesson.blocks.map((block) => (
                        <BlockRenderer key={block.id} block={block} onReportVisual={setV1ReportingVisual} />
                    ))}
                </div>
                {(!lesson.blocks || lesson.blocks.length === 0) && (
                    <div className="text-center text-gray-500 py-12 border-2 border-dashed border-gray-200 rounded-lg">
                        This lesson has no content blocks yet.
                    </div>
                )}
            </div>

            {/* Report Visualization Modal for V1 Mode */}
            <ReportVisualizationModal
                isOpen={Boolean(v1ReportingVisual)}
                onClose={() => setV1ReportingVisual(null)}
                visual={v1ReportingVisual}
                lessonId={lesson?.id}
                lessonBlockId={v1ReportingVisual?.lessonBlockId}
                visualizationTitle={v1ReportingVisual?.title}
                visualizationType={v1ReportingVisual?.type}
            />
        </div>
    );
};

// ─────────────────────────────────────────────────────────────────────────────
// Paginated Viewer — one concept at a time
// ─────────────────────────────────────────────────────────────────────────────
function PaginatedViewer({ lesson, topicId, isPreview, userId, onExitPreview }) {
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useContext(UserContext);
    const effectiveTopicId = (topicId && topicId !== 'undefined') ? topicId : lesson?.topic;
    const searchParams = new URLSearchParams(location.search);
    const fromParam = searchParams.get('from');
    const isStudentPath = location.pathname.startsWith('/student');
    const isTeacherPath = location.pathname.startsWith('/teacher');

    // Context-aware navigation:
    // If opened in Content Studio or with from=admin, return to admin.
    // If opened from a teacher path or with ?from=teacher, return to teacher routes.
    // Otherwise return to student routes.
    const isAdminView = fromParam === 'admin' || location.pathname.startsWith('/admin') || Boolean(onExitPreview);
    const isTeacherView = fromParam === 'teacher' || (isTeacherPath && fromParam !== 'student' && !isAdminView);

    // ── Exam Paper & Framework Detection ────────────────────────────────────
    const isRevisionQuiz = (lesson?.immutable_metadata?.lesson_type === 'revision_quiz') ||
        Boolean(lesson?.blocks?.some(b => b.block_type === 'overview' && (b.content?.quiz_mode || b.metadata?.quiz_mode)));
    const quizOverviewBlock = lesson?.blocks?.find(b => b.block_type === 'overview' && (b.content?.quiz_mode || b.metadata?.is_quiz_intro));
    const quizMode = lesson?.immutable_metadata?.quiz_mode || quizOverviewBlock?.content?.quiz_mode || quizOverviewBlock?.metadata?.quiz_mode || 'practice';
    const isFullPaper = isRevisionQuiz && quizMode === 'full_paper';
    const assessmentFramework = lesson?.immutable_metadata?.assessment_framework || quizOverviewBlock?.content?.assessment_framework || 'kcse';
    const isCBC = assessmentFramework === 'cbc';

    const questionBlocks = (lesson?.blocks || []).filter(b => 
        b.block_type === 'knowledge_check' || 
        b.block_type === 'revision_questions' ||
        b.block_type === 'kcse_structured' ||
        b.block_type === 'cbc_scenario_structured'
    );
    const totalQuestions = questionBlocks.length;
    const timeLimitMins = quizOverviewBlock?.content?.time_limit_mins || Math.max(5, (totalQuestions || 5) * 2);

    // ── Exam Answers & Submission State ───────────────────────────────────────
    const examStorageKey = `vlearn_exam_paper_${lesson?.id}`;
    const [paperAnswers, setPaperAnswers] = useState(() => {
        if (!isFullPaper) return {};
        try {
            const saved = localStorage.getItem(examStorageKey);
            return saved ? JSON.parse(saved) : {};
        } catch {
            return {};
        }
    });

    const [isExamSubmitted, setIsExamSubmitted] = useState(false);
    const [isSubmittingExam, setIsSubmittingExam] = useState(false);
    const [examResults, setExamResults] = useState(null);
    const [submitError, setSubmitError] = useState(null);
    const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);

    useEffect(() => {
        if (isFullPaper && lesson?.id && Object.keys(paperAnswers).length > 0 && !isExamSubmitted) {
            try {
                localStorage.setItem(examStorageKey, JSON.stringify(paperAnswers));
            } catch (e) {
                console.error('Failed to save exam paper draft', e);
            }
        }
    }, [paperAnswers, isFullPaper, lesson?.id, examStorageKey, isExamSubmitted]);

    // ── Exam Countdown Timer ──────────────────────────────────────────────────
    const timerStorageKey = `vlearn_exam_timer_${lesson?.id}`;
    const [timeRemaining, setTimeRemaining] = useState(() => {
        if (!isFullPaper) return 0;
        const totalSecs = timeLimitMins * 60;
        try {
            const savedStart = sessionStorage.getItem(timerStorageKey);
            if (savedStart) {
                const elapsed = Math.floor((Date.now() - parseInt(savedStart, 10)) / 1000);
                return Math.max(0, totalSecs - elapsed);
            }
        } catch {}
        return totalSecs;
    });
    const [timerActive, setTimerActive] = useState(false);

    const answeredCount = questionBlocks.filter((qb) => {
        const val = paperAnswers[qb.id];
        return val !== undefined && val !== null && String(val).trim().length > 0;
    }).length;
    const unansweredCount = totalQuestions - answeredCount;

    const formatTimeRemaining = (seconds) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    const handleExitLesson = () => {
        if (isFullPaper && !isExamSubmitted && answeredCount > 0) {
            if (!window.confirm("You have an active examination in progress. Your draft answers will be preserved in this browser. Do you wish to exit now?")) {
                return;
            }
        }
        if (onExitPreview) {
            onExitPreview();
            return;
        }
        if (isAdminView) {
            if (window.opener && !window.opener.closed) {
                window.close();
                return;
            }
            if (effectiveTopicId) {
                navigate(`/admin-dashboard/curriculum-builder`);
            } else {
                navigate('/admin-dashboard');
            }
            return;
        }
        if (isTeacherView) {
            if (effectiveTopicId) {
                navigate(`/teacher/topic/${effectiveTopicId}`);
            } else {
                navigate('/teacher/my-teaching');
            }
            return;
        }
        // Student view
        if (effectiveTopicId) {
            navigate(`/student/topic/${effectiveTopicId}`);
        } else {
            navigate('/student/subjects');
        }
    };

    const presentation = PresentationEngine.composeExperience(lesson, lesson.blocks || [], lesson.assets || []);
    const pages = presentation.pages;
    const totalPages = pages.length;
    
    const progress = useLessonProgress(lesson.id, totalPages, isPreview, userId);
    const { 
        savedConceptIndex,
        completedConcepts,
        isCompleted,
        completionPercentage,
        markConceptCompleted,
        saveCurrentConcept,
        completeLesson,
        updateMetadata
    } = progress;

    const [pageIndex, setPageIndex] = useState(savedConceptIndex || 0);
    const [showContents, setShowContents] = useState(false);
    const [interactedBlocks, setInteractedBlocks] = useState(new Set());
    const [topicData, setTopicData] = useState(null);
    const [reportingVisual, setReportingVisual] = useState(null);

    // Start exam timer once student moves beyond overview (pageIndex > 0)
    useEffect(() => {
        if (isFullPaper && pageIndex > 0 && !isExamSubmitted) {
            setTimerActive(true);
            try {
                if (!sessionStorage.getItem(timerStorageKey)) {
                    sessionStorage.setItem(timerStorageKey, Date.now().toString());
                }
            } catch {}
        }
    }, [isFullPaper, pageIndex, isExamSubmitted, timerStorageKey]);

    useEffect(() => {
        if (!timerActive || isExamSubmitted || timeRemaining <= 0) return;
        const interval = setInterval(() => {
            setTimeRemaining((prev) => {
                if (prev <= 1) {
                    clearInterval(interval);
                    setShowSubmitConfirm(true);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(interval);
    }, [timerActive, isExamSubmitted, timeRemaining]);

    const handleSubmitExamPaper = async () => {
        if (isSubmittingExam) return;
        setIsSubmittingExam(true);
        setSubmitError(null);
        try {
            const res = await apiClient.post('/api/curriculum/revision-quizzes/grade_paper/', {
                lesson_id: lesson.id,
                responses: paperAnswers,
            });
            setExamResults(res.data);
            setIsExamSubmitted(true);
            setShowSubmitConfirm(false);
            try {
                localStorage.removeItem(examStorageKey);
                sessionStorage.removeItem(timerStorageKey);
            } catch {}
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) {
            console.error('Error batch grading full paper:', err);
            const msg = err?.response?.data?.error || 'Failed to submit examination paper for grading. Please try again.';
            setSubmitError(msg);
        } finally {
            setIsSubmittingExam(false);
        }
    };

    const handleRetakeExam = () => {
        try {
            localStorage.removeItem(examStorageKey);
            sessionStorage.removeItem(timerStorageKey);
        } catch {}
        setPaperAnswers({});
        setIsExamSubmitted(false);
        setExamResults(null);
        setSubmitError(null);
        setTimeRemaining(timeLimitMins * 60);
        setTimerActive(false);
        navigateTo(0);
    };

    useEffect(() => {
        if (effectiveTopicId && effectiveTopicId !== 'undefined') {
            apiClient.get(`/api/curriculum/topics/${effectiveTopicId}/`).then(res => {
                setTopicData(res.data);
                if (res.data?.subject && !isPreview && !onExitPreview && !isAdminView) {
                    studentCurriculumService.recordSubjectAccess(res.data.subject, userId);
                }
            }).catch(console.error);
        }
    }, [effectiveTopicId, userId, isPreview, onExitPreview, isAdminView]);

    useEffect(() => {
        if (lesson?.title && effectiveTopicId) {
            updateMetadata(
                lesson.title, 
                effectiveTopicId, 
                totalPages, 
                topicData?.subject || null, 
                topicData?.subject_name || ''
            );
        }
    }, [lesson?.title, effectiveTopicId, totalPages, topicData, updateMetadata]);

    const currentPage = pages[pageIndex];
    const readingTime = estimateReadingTime(currentPage?.blocks || []);
    const totalReadingTime = estimateReadingTime(lesson.blocks || []);

    const navigateTo = useCallback((idx) => {
        setPageIndex(idx);
        saveCurrentConcept(idx);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [saveCurrentConcept]);

    const goNext = useCallback(() => {
        markConceptCompleted(pageIndex);
        const nextIdx = Math.min(pageIndex + 1, totalPages - 1);
        navigateTo(nextIdx);
    }, [pageIndex, totalPages, markConceptCompleted, navigateTo]);

    const goPrev = useCallback(() => {
        navigateTo(Math.max(pageIndex - 1, 0));
    }, [pageIndex, navigateTo]);

    const handleComplete = () => {
        markConceptCompleted(pageIndex);
        completeLesson();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const knowledgeCheckBlocks = currentPage?.blocks?.filter(b => 
        b.block_type === 'knowledge_check' || b.block_type === 'revision_questions'
    ) || [];
    const isGated = knowledgeCheckBlocks.some(b => !interactedBlocks.has(b.id));
    const effectiveIsGated = (isFullPaper && !isExamSubmitted) ? false : isGated;

    const handleInteract = useCallback((blockId) => {
        setInteractedBlocks((prev) => new Set([...prev, blockId]));
    }, []);

    // ── Keyboard Arrow Navigation ──────────────────────────────────────────────
    useEffect(() => {
        const handleKeyDown = (e) => {
            // Do not intercept if typing in an answer box, search field, or input
            const activeTag = document.activeElement?.tagName?.toLowerCase();
            if (activeTag === 'input' || activeTag === 'textarea' || document.activeElement?.isContentEditable) {
                return;
            }

            if (e.key === 'ArrowRight' || e.key === 'Right') {
                if (effectiveIsGated) return;
                e.preventDefault();
                if (pageIndex === totalPages - 1) {
                    if (isFullPaper && !isExamSubmitted) {
                        setShowSubmitConfirm(true);
                    } else {
                        handleComplete();
                    }
                } else {
                    goNext();
                }
            } else if (e.key === 'ArrowLeft' || e.key === 'Left') {
                if (pageIndex > 0) {
                    e.preventDefault();
                    goPrev();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [pageIndex, totalPages, effectiveIsGated, isFullPaper, isExamSubmitted, goNext, goPrev, handleComplete]);

    // ── Custom Event Navigation (e.g. Start Quiz CTA) ─────────────────────────
    useEffect(() => {
        const handleNextEvent = () => {
            if (pageIndex < totalPages - 1) {
                goNext();
            }
        };
        window.addEventListener('vlearn:next_page', handleNextEvent);
        return () => window.removeEventListener('vlearn:next_page', handleNextEvent);
    }, [pageIndex, totalPages, goNext]);

    if (isExamSubmitted && examResults) {
        return (
            <div className="min-h-screen bg-gray-50 flex flex-col">
                <ExamScriptReport 
                    examResults={examResults}
                    lesson={lesson}
                    onRetake={handleRetakeExam}
                    onExit={handleExitLesson}
                />
            </div>
        );
    }

    if (isCompleted) {
        return (
            <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
                <LessonCompletionCard 
                    lessonTitle={lesson.title}
                    completedConceptsCount={totalPages}
                    estimatedStudyTime={totalReadingTime}
                    onBackToTopic={handleExitLesson}
                    backButtonText={onExitPreview ? "Exit Preview" : "Back to Topic"}
                    onReview={() => {
                        progress.resetProgress();
                        setPageIndex(0);
                    }}
                />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 font-sans flex flex-col">
            {/* ── Top bar ──────────────────────────────────────────────── */}
            <div className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-gray-200/60 shadow-sm">
                {/* Progress bar */}
                <div className="h-1 bg-gray-100">
                    <div
                        className="h-1 bg-custom-blue transition-all duration-500"
                        style={{ width: `${completionPercentage}%` }}
                    />
                </div>

                <div className="max-w-[1536px] mx-auto px-4 sm:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-3">
                    {/* Left Exit/Back Button */}
                    {onExitPreview ? (
                        <button
                            type="button"
                            onClick={onExitPreview}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-custom-blue hover:opacity-90 rounded-lg transition-colors cursor-pointer shrink-0 shadow-sm"
                            title="Exit Preview"
                        >
                            <Edit size={14} />
                            <span>Exit Preview</span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleExitLesson}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer shrink-0"
                            title="Exit Lesson"
                        >
                            <ChevronLeft size={16} />
                            <span className="hidden sm:inline">Exit Lesson</span>
                        </button>
                    )}

                    {/* Lesson title + progress meta */}
                    <div className="flex-1 min-w-0">
                        {onExitPreview ? (
                            <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-gray-400 uppercase tracking-widest mb-1 truncate">
                                <span>Content Studio</span>
                                {topicData?.subject_name && (
                                    <>
                                        <ChevronRight size={12} className="text-gray-300 shrink-0" />
                                        <span className="truncate">{topicData.subject_name}</span>
                                    </>
                                )}
                                {topicData?.name && (
                                    <>
                                        <ChevronRight size={12} className="text-gray-300 shrink-0" />
                                        <span className="truncate">{topicData.name}</span>
                                    </>
                                )}
                            </div>
                        ) : topicData ? (
                            <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-gray-400 uppercase tracking-widest mb-1 truncate">
                                <button 
                                    type="button"
                                    onClick={() => navigate(isAdminView ? '/admin-dashboard' : isTeacherView ? '/teacher' : '/student/home')} 
                                    className="hover:text-custom-blue transition-colors cursor-pointer"
                                >
                                    Dashboard
                                </button>
                                <ChevronRight size={12} className="text-gray-300 shrink-0" />
                                <span 
                                    className="hover:text-custom-blue cursor-pointer transition-colors truncate" 
                                    onClick={() => navigate(isAdminView ? '/admin-dashboard/curriculum-builder' : isTeacherView ? `/teacher/subject/${topicData.subject}` : `/student/subject/${topicData.subject}`)}
                                >
                                    {topicData.subject_name}
                                </span>
                                <ChevronRight size={12} className="text-gray-300 shrink-0" />
                                <span 
                                    className="hover:text-custom-blue cursor-pointer transition-colors truncate" 
                                    onClick={() => navigate(isAdminView ? '/admin-dashboard/curriculum-builder' : isTeacherView ? `/teacher/topic/${effectiveTopicId}` : `/student/topic/${effectiveTopicId}`)}
                                >
                                    {topicData.name}
                                </span>
                            </div>
                        ) : null}
                        <h1 className="text-xs sm:text-sm font-bold text-gray-800 truncate">{lesson.title}</h1>
                        {isFullPaper && !isExamSubmitted ? (
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                                <span className={`text-[10px] sm:text-[11px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                    isCBC ? 'bg-cyan-50 text-cyan-800 border-cyan-200' : 'bg-blue-50 text-custom-blue border-blue-200'
                                }`}>
                                    {isCBC ? 'CBC Assessment' : 'KNEC KCSE Paper'}
                                </span>
                                <span className={`text-[10px] sm:text-[11px] font-bold flex items-center gap-1 px-2 py-0.5 rounded-full border ${
                                    timeRemaining <= 120
                                        ? 'bg-rose-50 text-rose-700 border-rose-300 animate-pulse'
                                        : timeRemaining <= 300
                                        ? 'bg-amber-50 text-amber-700 border-amber-300'
                                        : 'bg-gray-100 text-gray-700 border-gray-200'
                                }`}>
                                    <Clock size={11} />
                                    Time Left: {formatTimeRemaining(timeRemaining)}
                                </span>
                                <span className="text-[10px] sm:text-[11px] text-gray-500 font-semibold hidden md:inline">
                                    {answeredCount} / {totalQuestions} Answered
                                </span>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2.5 mt-0.5">
                                <span className="text-[11px] sm:text-xs text-custom-blue font-bold">
                                    {completionPercentage}% complete
                                </span>
                                <span className="text-[11px] sm:text-xs text-gray-400 flex items-center gap-1">
                                    <Clock size={11} />
                                    ~{Math.max(0, totalReadingTime - Math.round(totalReadingTime * completionPercentage / 100))} min left
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Full Exam Submit Button in Top Bar */}
                    {isFullPaper && !isExamSubmitted && (
                        <button
                            type="button"
                            onClick={() => setShowSubmitConfirm(true)}
                            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer shrink-0"
                            title="Submit Exam Paper"
                        >
                            <Send size={13} />
                            <span>Submit Paper</span>
                        </button>
                    )}

                    {/* Report Visual / Lesson Issue */}
                    <button
                        type="button"
                        onClick={() => {
                            const mediaBlock = currentPage?.blocks?.find(b => 
                                ['diagram', 'image', 'youtube', 'video', 'visualization', 'suggested_diagram', 'suggested_video', 'suggested_image', 'suggested_simulation', 'simulation', 'simulation_placeholder', 'experiment'].includes(b.block_type)
                            );
                            setReportingVisual({
                                title: mediaBlock?.title || currentPage?.pageTitle || lesson?.title,
                                type: mediaBlock?.block_type || 'lesson_visualization',
                                lessonId: lesson?.id,
                                lessonBlockId: mediaBlock?.id || null,
                            });
                        }}
                        className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                        title="Report Visual Issue"
                    >
                        <Flag size={18} />
                    </button>

                    {/* Contents toggle */}
                    <button
                        onClick={() => setShowContents((v) => !v)}
                        className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 transition-colors shrink-0 cursor-pointer"
                        title="Table of Contents"
                    >
                        <LayoutList size={18} />
                    </button>
                </div>
            </div>

            {/* ── Question Palette Ribbon for Full Paper Exam ──────────────── */}
            {isFullPaper && !isExamSubmitted && pageIndex > 0 && (
                <div className="bg-slate-50/95 backdrop-blur border-b border-gray-200/80 px-4 sm:px-8 py-2 sticky top-[57px] sm:top-[65px] z-10 shadow-2xs">
                    <div className="max-w-[1536px] mx-auto flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-1.5 overflow-x-auto py-1 max-w-full">
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider shrink-0 mr-1.5 font-sans">
                                Questions:
                            </span>
                            {questionBlocks.map((qb, qIdx) => {
                                const targetPageIdx = pages.findIndex((p) => p.blocks?.some((b) => b.id === qb.id));
                                const isCurrent = targetPageIdx === pageIndex;
                                const hasAnswer = paperAnswers[qb.id] !== undefined && paperAnswers[qb.id] !== null && String(paperAnswers[qb.id]).trim().length > 0;

                                let pillStyle = "bg-white border-gray-200 text-gray-700 hover:bg-gray-100";
                                if (isCurrent) {
                                    pillStyle = "bg-custom-blue text-white border-custom-blue ring-2 ring-blue-200 font-bold shadow-xs";
                                } else if (hasAnswer) {
                                    pillStyle = "bg-emerald-50 text-emerald-800 border-emerald-300 font-bold";
                                }

                                return (
                                    <button
                                        key={qb.id || qIdx}
                                        type="button"
                                        onClick={() => targetPageIdx >= 0 && navigateTo(targetPageIdx)}
                                        className={`min-w-[34px] h-7 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer shrink-0 font-sans ${pillStyle}`}
                                        title={`Question ${qIdx + 1}${hasAnswer ? ' (Answered)' : ' (Not Answered)'}`}
                                    >
                                        <span>Q{qIdx + 1}</span>
                                        {hasAnswer && !isCurrent && <CheckCircle2 size={11} className="text-emerald-600" />}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="flex items-center gap-2.5 text-xs font-semibold text-gray-600 shrink-0">
                            <span className="bg-white border border-gray-200 px-2.5 py-1 rounded-full text-[11px] font-sans">
                                <span className="font-bold text-custom-blue">{answeredCount}</span> of {totalQuestions} answered
                            </span>
                            <button
                                type="button"
                                onClick={() => setShowSubmitConfirm(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg transition shadow-xs cursor-pointer font-sans"
                            >
                                <Send size={12} />
                                <span>Submit Exam</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Table of Contents overlay ─────────────────────────────── */}
            {showContents && (
                <div
                    className="fixed inset-0 z-30 bg-black/40 flex items-start justify-center pt-16 sm:pt-20 px-3"
                    onClick={() => setShowContents(false)}
                >
                    <div
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-auto overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-gray-100">
                            <h2 className="font-bold text-gray-800 text-base">Table of Contents</h2>
                            <p className="text-xs text-gray-500 mt-0.5 truncate">{lesson.title}</p>
                        </div>
                        <div className="max-h-80 overflow-y-auto p-2">
                            {pages.map((page, idx) => {
                                const isDone = completedConcepts.includes(idx);
                                const isCurrent = idx === pageIndex;
                                return (
                                    <button
                                        key={page.key || idx}
                                        onClick={() => { navigateTo(idx); setShowContents(false); }}
                                        className={`w-full text-left flex items-center gap-3 px-3.5 py-3 rounded-xl transition-colors min-h-[44px] ${
                                            isCurrent ? 'bg-blue-50' : 'hover:bg-gray-50'
                                        }`}
                                    >
                                        <span className="flex-shrink-0">
                                            {isDone
                                                ? <CheckCircle size={16} className="text-emerald-500" />
                                                : isCurrent
                                                ? <Circle size={16} className="text-custom-blue fill-custom-blue/20" />
                                                : <Circle size={16} className="text-gray-300" />
                                            }
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <p className={`text-sm font-medium truncate ${isCurrent ? 'text-custom-blue' : 'text-gray-700'}`}>
                                                {page.pageTitle || page.title || `Part ${idx + 1}`}
                                            </p>
                                        </div>
                                        <span className="text-xs text-gray-400 flex-shrink-0 font-mono">
                                            {idx + 1}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* ── Page content ─────────────────────────────────────────── */}
            <div key={pageIndex} className="flex-1 w-full animate-slide-up-fade">
                
                {/* Presentation Engine Strategy Rendering */}
                {(() => {
                    const currentPage = pages[pageIndex];
                    const presentationContext = presentation.getPresentationContext(pageIndex);
                    const layoutKey = currentPage?.resolvedLayoutKey || currentPage?.layoutTemplate || 'DiscoveryLayout';
                    const StrategyComponent = LayoutSelectionService.getStrategyComponent(layoutKey);
                    const primaryBlock = currentPage?.blocks?.find(b => !['image', 'diagram', 'video', 'youtube', 'gif', 'suggested_diagram', 'suggested_image', 'suggested_video', 'image_placeholder', 'diagram_placeholder', 'video_ref', 'simulation_placeholder'].includes((b.block_type || '').toLowerCase())) || currentPage?.blocks?.[0];
                    const rawTitle = (currentPage?.pageTitle && currentPage.pageTitle !== lesson.title)
                        ? currentPage.pageTitle
                        : (primaryBlock?.title || currentPage?.pageTitle || currentPage?.title || lesson.title);
                    const formatCleanTitle = (str, fallback) => {
                        if (!str || str === '---' || str.startsWith('---')) return fallback;
                        let text = str
                            .replace(/^#+\s*/, '')
                            .replace(/\*\*/g, '')
                            .replace(/^-\s*/, '')
                            .replace(/^Module\s*\d+(\.\d+)?:\s*/i, '')
                            .replace(/^(Core|Key)?\s*Concept\s*(\d+|one|two|three|four|five)?[.:\s\-]*/i, '')
                            .replace(/^(Section|Part|Unit|Phase|Step)\s*\d+[.:\s\-]+/i, '')
                            .replace(/\s+(?:Visual|Diagram|Visualization|Video)\s*(?:Card|Slot)?$/i, '')
                            .trim();
                        return text || fallback;
                    };
                    const cleanTitle = formatCleanTitle(rawTitle, lesson.title);

                    return (
                        <div className="max-w-[1536px] mx-auto w-full px-4 sm:px-8 lg:px-12 py-6 sm:py-10">
                            <div className="mb-6 sm:mb-8 border-b border-gray-200/60 pb-4 sm:pb-6">
                                <div className="flex items-center gap-2 mb-2.5 flex-wrap">
                                    <span className="text-[10px] sm:text-[11px] font-bold text-custom-blue bg-blue-50 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full uppercase tracking-widest border border-blue-200/60 font-sans">
                                        Part {pageIndex + 1} of {totalPages}
                                    </span>
                                    <span className="text-xs text-gray-400 flex items-center gap-1.5 font-medium font-sans">
                                        <Clock size={12} /> ~{readingTime} min read
                                    </span>
                                </div>
                                <h2 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-sans font-bold text-gray-900 leading-tight">
                                    {cleanTitle}
                                </h2>
                            </div>

                            <LessonErrorBoundary resetKey={pageIndex}>
                                <StrategyComponent
                                    page={currentPage}
                                    context={presentationContext}
                                    renderBlock={(block) => (
                                        <BlockRenderer 
                                            key={block.id} 
                                            block={block} 
                                            onInteract={handleInteract}
                                            onReportVisual={setReportingVisual}
                                            examMode={isFullPaper && !isExamSubmitted}
                                            studentAnswer={paperAnswers[block.id]}
                                            onAnswerChange={(bId, val) => {
                                                setPaperAnswers(prev => ({ ...prev, [bId]: val }));
                                                handleInteract(bId);
                                            }}
                                        />
                                    )}
                                />
                            </LessonErrorBoundary>
                        </div>
                    );
                })()}

                <div className="max-w-[1536px] mx-auto px-4 sm:px-8 pb-8 sm:pb-12">
                    <LessonTimeline 
                        totalPages={totalPages} 
                        currentPageIndex={pageIndex} 
                        completedConcepts={completedConcepts} 
                        onNavigate={navigateTo} 
                    />
                </div>
            </div>

            {/* ── Navigation footer ─────────────────────────────────────── */}
            <div className="sticky bottom-0 z-20 bg-white/95 backdrop-blur border-t border-gray-200/60 shadow-[0_-4px_20px_-10px_rgba(0,0,0,0.05)]">
                <div className="max-w-[1536px] mx-auto px-4 sm:px-8 py-3 sm:py-4 flex items-center justify-between gap-3">
                    <button
                        onClick={goPrev}
                        disabled={pageIndex === 0}
                        className={`flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2.5 min-h-[44px] rounded-xl font-semibold text-sm transition-all cursor-pointer font-sans ${
                            pageIndex === 0
                                ? 'text-gray-300 cursor-not-allowed'
                                : 'text-gray-600 hover:bg-gray-100'
                        }`}
                    >
                        <ChevronLeft size={18} /> Previous
                    </button>

                    {/* Completion / Submission action */}
                    {pageIndex === totalPages - 1 ? (
                        <button
                            onClick={isFullPaper && !isExamSubmitted ? () => setShowSubmitConfirm(true) : handleComplete}
                            disabled={effectiveIsGated}
                            className={`flex items-center justify-center gap-1.5 px-5 sm:px-6 py-2.5 min-h-[44px] rounded-xl font-bold text-sm transition-all shadow-sm cursor-pointer font-sans ${
                                effectiveIsGated ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                        >
                            {isFullPaper && !isExamSubmitted ? (
                                <>
                                    <Send size={16} /> Submit Exam Paper
                                </>
                            ) : (
                                <>
                                    <CheckCircle size={16} /> Complete Lesson
                                </>
                            )}
                        </button>
                    ) : (
                        <button
                            onClick={goNext}
                            disabled={effectiveIsGated}
                            className={`flex items-center justify-center gap-1.5 px-5 sm:px-6 py-2.5 min-h-[44px] rounded-xl font-bold text-sm transition-all shadow-sm cursor-pointer font-sans ${
                                effectiveIsGated ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'bg-custom-blue text-white hover:bg-blue-700'
                            }`}
                        >
                            {isFullPaper && !isExamSubmitted ? 'Next Question' : 'Continue'} <ChevronRight size={18} />
                        </button>
                    )}
                </div>
            </div>

            {/* ── Full Exam Paper Submit Confirmation Modal ──────────────── */}
            {showSubmitConfirm && (
                <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 sm:p-8 space-y-6 animate-scale-in">
                        <div className="flex items-center gap-3">
                            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-custom-blue flex items-center justify-center shrink-0 border border-blue-100">
                                <ShieldCheck className="w-6 h-6" />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold text-gray-900 font-sans">
                                    Submit Examination Paper?
                                </h3>
                                <p className="text-xs text-gray-500 font-sans">
                                    {isCBC ? 'CBC Junior / Senior Secondary Assessment' : 'KNEC KCSE Examination Paper'}
                                </p>
                            </div>
                        </div>

                        {/* Answer completion summary */}
                        <div className="grid grid-cols-2 gap-3 p-4 bg-gray-50 rounded-2xl border border-gray-200/80 font-sans">
                            <div>
                                <p className="text-xs text-gray-500 font-semibold uppercase">Questions Answered</p>
                                <p className="text-2xl font-black text-emerald-600 mt-0.5">{answeredCount} of {totalQuestions}</p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-500 font-semibold uppercase">Unanswered</p>
                                <p className={`text-2xl font-black mt-0.5 ${unansweredCount > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                                    {unansweredCount}
                                </p>
                            </div>
                        </div>

                        {unansweredCount > 0 && (
                            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-2.5 text-xs text-amber-800 font-sans">
                                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <span>
                                    You have <span className="font-bold">{unansweredCount} unanswered questions</span>. Any unattempted questions will receive 0 marks from the examiner.
                                </span>
                            </div>
                        )}

                        {submitError && (
                            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-xs text-rose-800 font-sans">
                                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                <span>{submitError}</span>
                            </div>
                        )}

                        <p className="text-xs text-gray-600 leading-relaxed font-sans">
                            Once submitted, your responses will be evaluated strictly by the AI Chief Examiner according to official Kenya national examination rubrics.
                        </p>

                        <div className="flex items-center justify-end gap-3 pt-2 font-sans">
                            <button
                                type="button"
                                disabled={isSubmittingExam}
                                onClick={() => setShowSubmitConfirm(false)}
                                className="px-5 py-2.5 text-xs sm:text-sm font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition cursor-pointer"
                            >
                                Back to Paper
                            </button>
                            <button
                                type="button"
                                disabled={isSubmittingExam}
                                onClick={handleSubmitExamPaper}
                                className="px-6 py-2.5 text-xs sm:text-sm font-bold text-white bg-custom-blue hover:bg-blue-700 rounded-xl transition flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
                            >
                                {isSubmittingExam ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        <span>Grading Script...</span>
                                    </>
                                ) : (
                                    <>
                                        <Send className="w-4 h-4" />
                                        <span>Confirm & Submit</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Report Visualization Modal */}
            <ReportVisualizationModal
                isOpen={Boolean(reportingVisual)}
                onClose={() => setReportingVisual(null)}
                visual={reportingVisual}
                lessonId={lesson?.id}
                lessonBlockId={reportingVisual?.lessonBlockId}
                visualizationTitle={reportingVisual?.title}
                visualizationType={reportingVisual?.type}
            />
        </div>
    );
}
