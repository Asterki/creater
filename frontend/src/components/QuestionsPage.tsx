import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, LoaderCircle, RefreshCw } from "lucide-react";
import { api, errorMessage } from "../api";
import type { OpenQuestion } from "../types";

interface QuestionsPageProps {
  onBack: () => void;
  onOpenQuestion: (mapId: string, nodeId: string) => void;
}

export function QuestionsPage({ onBack, onOpenQuestion }: QuestionsPageProps) {
  const [questions, setQuestions] = useState<OpenQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function loadQuestions() {
    setLoading(true);
    try {
      const next = await api.listQuestions();
      setQuestions(next);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadQuestions();
  }, []);

  const countLabel = `${questions.length} open ${questions.length === 1 ? "question" : "questions"}`;

  return (
    <div className="settings-shell">
      <header className="settings-topbar">
        <button type="button" className="button secondary small" onClick={onBack}>
          <ArrowLeft size={15} />
          Back
        </button>
        <h1 className="settings-title">Questions</h1>
        <span aria-hidden="true" />
      </header>

      <main className="settings-workspace">
        <section className="settings-section" aria-labelledby="open-questions-heading">
          <div className="questions-heading-row">
            <div className="settings-section-heading">
              <h2 id="open-questions-heading">Open questions</h2>
              {!loading && !loadError && <p>{countLabel}</p>}
            </div>
            <button
              type="button"
              className="button secondary small"
              onClick={() => void loadQuestions()}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? "spin" : undefined} />
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>

          {loading && (
            <div className="maps-loading">
              <LoaderCircle size={18} className="spin" /> Loading questions…
            </div>
          )}
          {loadError && (
            <p className="inline-error" role="alert">
              {loadError}
            </p>
          )}
          {!loading && !loadError && questions.length === 0 && (
            <p className="questions-empty">No open questions.</p>
          )}
          {questions.length > 0 && (
            <ul className="map-list question-list">
              {questions.map((question) => (
                <li key={question.id}>
                  <button
                    type="button"
                    className="question-row"
                    onClick={() => onOpenQuestion(question.map_id, question.id)}
                  >
                    <span className="question-row-main">
                      <span className="question-row-map">{question.map_title}</span>
                      <span className="question-row-title">{question.title}</span>
                      {question.snippet && (
                        <span className="question-row-snippet">{question.snippet}</span>
                      )}
                    </span>
                    <ArrowRight size={17} className="map-row-arrow" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
