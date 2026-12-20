const OpenAI = require('openai');
const { recordUsage } = require('./aiUsage');

/**
 * Normalize question text for deduplication while preserving Unicode letters (Cyrillic, Kazakh, Latin) and digits.
 */
function normalizeQuestionText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CONFIDENCE_THRESHOLD = 80;
const MAX_TEXT_LENGTH = 80000;
const MODEL_LUNA = process.env.OPENAI_MODEL_LUNA || 'gpt-6-luna';   // structuring, extraction, explain, ask, translate
const MODEL_SOL = process.env.OPENAI_MODEL_SOL || 'gpt-6.2-sol';    // answer-finding ONLY
const ANSWER_BATCH_SIZE = 10;

function normalizeConfidence(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (num <= 1) return Math.round(num * 100);
  return Math.min(100, Math.round(num));
}

function sanitizeCorrectAnswers(raw, optionCount, questionType) {
  if (!Array.isArray(raw)) return [];
  const valid = [...new Set(
    raw.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < optionCount)
  )];
  if (questionType === 'single' && valid.length > 1) {
    return [valid[0]];
  }
  return valid;
}

function createUsageBucket() {
  return { prompt_tokens: 0, cached_tokens: 0, completion_tokens: 0, total_tokens: 0 };
}

function addUsage(bucket, usage) {
  if (!usage) return;
  bucket.prompt_tokens += usage.prompt_tokens || 0;
  bucket.cached_tokens = (bucket.cached_tokens || 0) + (usage.prompt_tokens_details?.cached_tokens || usage.cached_tokens || 0);
  bucket.completion_tokens += usage.completion_tokens || 0;
  bucket.total_tokens += usage.total_tokens || 0;
}

/**
 * How answers can be marked in a document. Phase 1 reports one of these per question,
 * so the upload screen can say "в файле ответы отмечены знаком «+»".
 */
const ANSWER_MARKERS = ['plus', 'asterisk', 'check', 'bold', 'underline', 'highlight', 'letter', 'key', 'other'];

function getClient() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not configured. Add the key to the .env file');
  }
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

/**
 * One chat completion. meter ({ userId, testId, kind }) — who and what it was for: the tokens of
 * every call are saved to ai_usage for the admin money statistics, even if the request fails later.
 */
async function complete(client, params, meter) {
  const response = await client.chat.completions.create(params);
  recordUsage(meter, params.model, response.usage);
  return response;
}

function typeNoteFor(questionType) {
  return questionType === 'multiple'
    ? 'Some questions may have MULTIPLE correct answers.'
    : 'Each question has EXACTLY ONE correct answer.';
}

function parseJsonLoose(text, errorMessage) {
  try {
    return JSON.parse(text);
  } catch {
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error(errorMessage);
    return JSON.parse(jsonMatch[0]);
  }
}

/**
 * PHASE 1 (Luna): extract & structure questions from one document.
 * Returns questions with any answer explicitly marked in the document, and the marker kind.
 */
async function extractQuestionsPhase1(text, questionType = 'single', docMode = 'with_answers', meter = null) {
  const client = getClient();
  const truncatedText = text.length > MAX_TEXT_LENGTH ? text.substring(0, MAX_TEXT_LENGTH) : text;
  const typeNote = typeNoteFor(questionType);

  const phase1System = `You are an assistant that extracts and structures test questions from educational documents.

Rules:
- Do NOT translate the text
- Do NOT rephrase questions or answer options
- Preserve the original language of the document
- ${typeNote}
- If a question has no explicit answer options — generate 4 plausible options based on context
${
  docMode === 'with_answers'
    ? `
The document MAY contain marked correct answers (*, +, ✓, bold/underlined text, a letter/number in parentheses, answer key, etc.), OR some/all questions may have NO marked answer.
Your ONLY task in this phase is extraction — NEVER guess or infer answers from your own knowledge!
- If a correct answer is EXPLICITLY and CLEARLY marked in the document → set "has_marked_answer": true, "correct_answers": [0-based index...], "confidence": 90–100, and "marker" = how it was marked:
  "plus" (+ sign), "asterisk" (*), "check" (✓, ✔, v), "bold", "underline", "highlight", "letter" (the right letter/number written after the question, e.g. "Ответ: Б"), "key" (an answer key table/list elsewhere in the document), "other".
- If NO answer is marked in the document, or the marking is ambiguous/unclear → set "has_marked_answer": false, "correct_answers": [], "confidence": 0, "marker": null.
(All questions with has_marked_answer: false will be solved in a second pass by the answer-finding model.)`
    : `
The document does NOT contain correct answers — only questions and options.
For ALL questions set: "has_marked_answer": false, "correct_answers": [], "confidence": 0, "marker": null.
(Correct answers will be determined in a second pass by the answer-finding model.)`
}

Return ONLY a valid JSON object:
{ "questions": [
  {
    "text": "Question text",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "has_marked_answer": false,
    "correct_answers": [],
    "confidence": 0,
    "marker": null
  }
]}`;

  const phase1Response = await complete(client, {
    model: MODEL_LUNA,
    messages: [
      { role: 'system', content: phase1System },
      { role: 'user', content: `Extract ALL questions from the document:\n\n${truncatedText}` },
    ],
    response_format: { type: 'json_object' },
  }, meter);

  const parsed = parseJsonLoose(
    phase1Response.choices[0].message.content || '',
    'AI did not return valid JSON with questions'
  );

  const rawQuestions = Array.isArray(parsed)
    ? parsed
    : parsed.questions || parsed.items || Object.values(parsed)[0];

  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('No questions found in the document');
  }

  const questions = rawQuestions
    .filter((q) => q.text && Array.isArray(q.options) && q.options.length >= 2)
    .map((q) => {
      const options = q.options.map((o) => String(o).trim());
      const sanitizedAnswers = sanitizeCorrectAnswers(q.correct_answers, options.length, questionType);
      const hasMarkedAnswer = docMode === 'with_answers' && q.has_marked_answer === true && sanitizedAnswers.length > 0;
      const confidence = hasMarkedAnswer ? normalizeConfidence(q.confidence) : 0;
      const marker = hasMarkedAnswer
        ? (ANSWER_MARKERS.includes(q.marker) ? q.marker : 'other')
        : null;

      return {
        text: String(q.text).trim(),
        options,
        has_marked_answer: hasMarkedAnswer,
        correct_answers: hasMarkedAnswer ? sanitizedAnswers : [],
        confidence,
        marker,
      };
    });

  if (questions.length === 0) {
    throw new Error('Could not extract any valid questions');
  }

  const usage = createUsageBucket();
  addUsage(usage, phase1Response.usage);

  return { questions, usage, truncated: text.length > MAX_TEXT_LENGTH };
}

/**
 * PHASE 2 (Sol): find answers for the given questions, in batches of ANSWER_BATCH_SIZE.
 * Mutates each question's correct_answers / confidence. A failed batch leaves confidence 0
 * (the question goes to pending review). onProgress(doneCount, totalCount) after each batch.
 */
async function findAnswersPhase2(questions, questionType = 'single', onProgress, meter = null) {
  const usage = createUsageBucket();
  if (questions.length === 0) return { usage };

  const client = getClient();
  const phase2System = `You are an expert educator who determines the correct answers to academic test questions.
${typeNoteFor(questionType)}

For each numbered question given (with its "index"), determine the correct answer(s) based on your knowledge.
Be honest and conservative with your confidence score (0–100 integer):
- 90–100: Undisputed fact, clearly one correct answer (or clear set of answers).
- 80–89: Very likely correct.
- 50–79: Uncertain / low confidence (ambiguous wording, multiple plausible options, missing context/diagram, or niche/debatable material).
- 0–49: Cannot reliably determine the answer (e.g. relies on a missing image/formula/fragment or completely unclear).

If your certainty is below 80%, you MUST output confidence < 80 so a human reviewer verifies it.

Return ONLY a valid JSON object:
{ "answers": [
  { "index": 0, "correct_answers": [0], "confidence": 85 }
]}

- index: exact 0-based batch index from the prompt
- correct_answers: 0-based indices of the correct option(s)
- confidence: integer 0–100`;

  for (let batchStart = 0; batchStart < questions.length; batchStart += ANSWER_BATCH_SIZE) {
    const batch = questions.slice(batchStart, batchStart + ANSWER_BATCH_SIZE);

    const questionsText = batch
      .map((q, localIdx) => (
        `[index: ${localIdx}] Question ${batchStart + localIdx + 1}:\n${q.text}\n` +
        q.options.map((opt, oi) => `  ${oi}. ${opt}`).join('\n')
      ))
      .join('\n\n');

    try {
      const batchResponse = await complete(client, {
        model: MODEL_SOL,
        messages: [
          { role: 'system', content: phase2System },
          { role: 'user', content: questionsText },
        ],
        response_format: { type: 'json_object' },
      }, meter);
      addUsage(usage, batchResponse.usage);

      const batchParsed = parseJsonLoose(batchResponse.choices[0].message.content || '', 'bad json');
      const answers = Array.isArray(batchParsed)
        ? batchParsed
        : batchParsed.answers || Object.values(batchParsed)[0];

      if (Array.isArray(answers)) {
        answers.forEach((ans, posIdx) => {
          const localIdx =
            Number.isInteger(ans?.index) && ans.index >= 0 && ans.index < batch.length
              ? ans.index
              : posIdx;
          if (localIdx >= batch.length) return;

          const q = batch[localIdx];
          const validAnswers = sanitizeCorrectAnswers(ans?.correct_answers, q.options.length, questionType);
          if (validAnswers.length > 0) {
            q.correct_answers = validAnswers;
            q.confidence = normalizeConfidence(ans?.confidence);
          } else {
            q.correct_answers = [];
            q.confidence = 0;
          }
        });
      }
    } catch (err) {
      // If Sol fails for this batch, confidence remains 0 → goes to pending review
      console.error(`[aiService] Phase 2 (Sol) batch ${batchStart}–${batchStart + batch.length} failed:`, err.message);
    }

    if (onProgress) onProgress(Math.min(batchStart + batch.length, questions.length), questions.length);
  }

  return { usage };
}

/**
 * docMode:
 *   'with_answers'    — document may contain marked answers (*, +, ✓, etc.)
 *                       Phase 1 (Luna): extracts questions and detects explicitly marked answers.
 *                       Questions without a clearly marked answer are flagged and sent to Phase 2 (Sol).
 *   'without_answers' — only questions + options, no answers marked
 *                       Phase 1 (Luna): extracts questions
 *                       Phase 2 (Sol): finds answers in batches of 10
 */
async function extractQuestionsFromText(text, questionType = 'single', docMode = 'with_answers', meter = null) {
  const { questions, usage: lunaUsage } = await extractQuestionsPhase1(text, questionType, docMode, meter);

  const needAnswers = questions.filter((q) =>
    docMode === 'without_answers' ||
    !q.has_marked_answer ||
    q.correct_answers.length === 0 ||
    q.confidence < CONFIDENCE_THRESHOLD
  );
  const { usage: solUsage } = await findAnswersPhase2(needAnswers, questionType, null, meter);

  const confirmed = questions.filter(
    (q) => q.confidence >= CONFIDENCE_THRESHOLD && q.correct_answers.length > 0
  );
  const pending = questions.filter(
    (q) => q.confidence < CONFIDENCE_THRESHOLD || q.correct_answers.length === 0
  );

  return { confirmed, pending, total: questions.length, usage: combineUsage(lunaUsage, solUsage) };
}

function combineUsage(lunaUsage, solUsage) {
  return {
    prompt_tokens: lunaUsage.prompt_tokens + solUsage.prompt_tokens,
    completion_tokens: lunaUsage.completion_tokens + solUsage.completion_tokens,
    total_tokens: lunaUsage.total_tokens + solUsage.total_tokens,
    by_model: {
      luna: { model: MODEL_LUNA, ...lunaUsage },
      sol: { model: MODEL_SOL, ...solUsage },
    },
  };
}

// Ответы ИИ рендерятся на клиенте компонентом RichText (markdown + KaTeX).
const FORMAT_RULES =
  'Formatting: plain sentences; you may use **bold** for the key result and "- " lists. ' +
  'For calculations write formulas in LaTeX inside \\( ... \\) (inline) or \\[ ... \\] (on its own line); never use $ as a math delimiter. ' +
  'Do not use headings, tables or HTML.';

async function explainQuestion(text, options, correctAnswers, meter = null) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not configured');
  }
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const correct = correctAnswers.map((i) => `"${options[i]}"`).join(', ');

  const response = await complete(client, {
    model: MODEL_LUNA,
    messages: [
      {
        role: 'system',
        content:
          'You are a teacher. Give a brief explanation (2-4 sentences) of why the given answer is correct. Reply in the same language as the question. Do not repeat the question. ' +
          FORMAT_RULES,
      },
      {
        role: 'user',
        content: `Question: ${text}\n\nOptions:\n${options
          .map((o, i) => `${i + 1}. ${o}`)
          .join('\n')}\n\nCorrect answer: ${correct}\n\nExplain why this answer is correct.`,
      },
    ],
    
    max_completion_tokens: 400,
  }, meter);

  return response.choices[0].message.content.trim();
}

// «Задайте вопрос по теме»: чат по вопросу теста. Правильный ответ модели известен
// (чтобы объяснения были точными), но по умолчанию она его не называет: пишет только
// если студент сам прямо попросит. history — прошлые сообщения этого чата
// [{ role: 'user' | 'assistant', content }], чтобы модель видела контекст.
const ASK_HISTORY_MESSAGES = 18;   // последние 9 пар вопрос-ответ
const ASK_HISTORY_CHARS = 2000;    // каждое сообщение истории обрезается до этой длины

async function askAboutQuestion(questionText, options, correctAnswers, userQuestion, history = [], meter = null) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not configured');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const correct = Array.isArray(correctAnswers) && correctAnswers.length
    ? correctAnswers.map((i) => `"${options[i]}"`).join(', ')
    : null;

  const context =
    `Test question context:\n${questionText}\n\nOptions:\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}` +
    (correct ? `\nCorrect answer: ${correct}` : '');
  const past = (Array.isArray(history) ? history : [])
    .slice(-ASK_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, ASK_HISTORY_CHARS) }));

  const response = await complete(client, {
    model: MODEL_LUNA,
    messages: [
      {
        role: 'system',
        content:
          'You are a helpful teacher chatting with a student about one test question. Provide clear, concise answers (2-5 sentences). ' +
          'By default, do not state which option is the correct answer: just explain what the student asked about. ' +
          'Only if the student explicitly asks for the correct answer, tell it. ' +
          'Use the earlier messages of this chat as context for follow-up questions. ' +
          'Reply in the same language as the student question. ' +
          FORMAT_RULES +
          '\n\n' + context,
      },
      ...past,
      { role: 'user', content: userQuestion },
    ],
    max_completion_tokens: 500,
  }, meter);

  return response.choices[0].message.content.trim();
}

async function translateText(text, targetLang, meter = null) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not configured');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const langNames = { RU: 'Russian', KZ: 'Kazakh', EN: 'English' };
  const targetName = langNames[targetLang] || targetLang;

  const response = await complete(client, {
    model: MODEL_LUNA,
    messages: [
      {
        role: 'system',
        content: `You are a professional translator. Translate the following text to ${targetName}. Return ONLY the translated text, nothing else. Keep the formatting exactly: Markdown (**bold**, lists, line breaks) and LaTeX formulas inside \\( \\) or \\[ \\] stay unchanged, only translate words (including words inside \\text{}).`,
      },
      { role: 'user', content: text },
    ],
   
    max_completion_tokens: 600,
  }, meter);

  return response.choices[0].message.content.trim();
}

/**
 * Find unique questions across sources.
 * `files`: [{ name, text }] — questions are extracted by AI.
 * `tests` (optional): [{ id, name, questions }] — existing tests, already structured.
 * Tests come first, so a file question that repeats a test question counts as a duplicate
 * and `new_count` says how many file questions the selected tests don't have yet.
 */
async function extractUniqueQuestions(files, tests = [], meter = null) {
  const sources = tests.map((t) => ({
    kind: 'test',
    id: t.id,
    name: t.name,
    questions: t.questions,
  }));
  for (const file of files) {
    const extracted = await extractQuestionsFromText(file.text, 'single', 'with_answers', meter);
    const all = [...extracted.confirmed, ...extracted.pending];
    sources.push({ kind: 'file', name: file.name, questions: all });
  }

  // Lazy require: compareAnalysis imports normalizeQuestionText from this module
  const { analyzeSources } = require('./compareAnalysis');
  const { files: sourceStats, uniqueQuestions, duplicates } = analyzeSources(sources);

  const totalAcrossFiles = sources.reduce((sum, f) => sum + f.questions.length, 0);

  return {
    files: sourceStats,
    unique_questions: uniqueQuestions,
    unique_count: uniqueQuestions.length,
    total_count: totalAcrossFiles,
    duplicate_count: totalAcrossFiles - uniqueQuestions.length,
    duplicates,
    new_count: tests.length && files.length ? uniqueQuestions.filter((q) => q.source_kind === 'file').length : null,
  };
}

module.exports = { extractQuestionsFromText, extractQuestionsPhase1, findAnswersPhase2, createUsageBucket, addUsage, combineUsage, explainQuestion, askAboutQuestion, translateText, extractUniqueQuestions, normalizeQuestionText, CONFIDENCE_THRESHOLD };
