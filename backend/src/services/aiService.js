const OpenAI = require('openai');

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
  return { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
}

function addUsage(bucket, usage) {
  if (!usage) return;
  bucket.prompt_tokens += usage.prompt_tokens || 0;
  bucket.completion_tokens += usage.completion_tokens || 0;
  bucket.total_tokens += usage.total_tokens || 0;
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
async function extractQuestionsFromText(text, questionType = 'single', docMode = 'with_answers') {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not configured. Add the key to the .env file');
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const truncatedText = text.length > MAX_TEXT_LENGTH ? text.substring(0, MAX_TEXT_LENGTH) : text;

  const typeNote =
    questionType === 'multiple'
      ? 'Some questions may have MULTIPLE correct answers.'
      : 'Each question has EXACTLY ONE correct answer.';

  // ── PHASE 1: extract & structure questions (Luna) ─────────────────────────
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
- If a correct answer is EXPLICITLY and CLEARLY marked in the document → set "has_marked_answer": true, "correct_answers": [0-based index...], "confidence": 90–100.
- If NO answer is marked in the document, or the marking is ambiguous/unclear → set "has_marked_answer": false, "correct_answers": [], "confidence": 0.
(All questions with has_marked_answer: false will be solved in a second pass by the answer-finding model.)`
    : `
The document does NOT contain correct answers — only questions and options.
For ALL questions set: "has_marked_answer": false, "correct_answers": [], "confidence": 0.
(Correct answers will be determined in a second pass by the answer-finding model.)`
}

Return ONLY a valid JSON object:
{ "questions": [
  {
    "text": "Question text",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "has_marked_answer": false,
    "correct_answers": [],
    "confidence": 0
  }
]}`;

  const phase1Response = await client.chat.completions.create({
    model: MODEL_LUNA,
    messages: [
      { role: 'system', content: phase1System },
      { role: 'user', content: `Extract ALL questions from the document:\n\n${truncatedText}` },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.0,
  });

  const phase1Text = phase1Response.choices[0].message.content || '';
  let parsed;
  try {
    parsed = JSON.parse(phase1Text);
  } catch {
    const jsonMatch = phase1Text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error('AI did not return valid JSON with questions');
    parsed = JSON.parse(jsonMatch[0]);
  }

  const rawQuestions = Array.isArray(parsed)
    ? parsed
    : parsed.questions || parsed.items || Object.values(parsed)[0];

  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error('No questions found in the document');
  }

  const extracted = rawQuestions
    .filter((q) => q.text && Array.isArray(q.options) && q.options.length >= 2)
    .map((q) => {
      const options = q.options.map((o) => String(o).trim());
      const sanitizedAnswers = sanitizeCorrectAnswers(q.correct_answers, options.length, questionType);
      const hasMarkedAnswer = docMode === 'with_answers' && q.has_marked_answer === true && sanitizedAnswers.length > 0;
      const confidence = hasMarkedAnswer ? normalizeConfidence(q.confidence) : 0;

      return {
        text: String(q.text).trim(),
        options,
        has_marked_answer: hasMarkedAnswer,
        correct_answers: hasMarkedAnswer ? sanitizedAnswers : [],
        confidence,
      };
    });

  if (extracted.length === 0) {
    throw new Error('Could not extract any valid questions');
  }

  // Track token usage per model
  const lunaUsage = createUsageBucket();
  const solUsage = createUsageBucket();
  addUsage(lunaUsage, phase1Response.usage);

  // Determine which questions need Sol to find answers:
  // - in 'without_answers' mode: all questions
  // - in 'with_answers' mode: every question where Luna did NOT find a clear marked answer
  const indicesNeedingAnswers = extracted
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) =>
      docMode === 'without_answers' ||
      !q.has_marked_answer ||
      q.correct_answers.length === 0 ||
      q.confidence < CONFIDENCE_THRESHOLD
    )
    .map(({ idx }) => idx);

  // ── PHASE 2: find answers with Sol for questions without marked answers ───
  const answeredQuestions = [...extracted];

  if (indicesNeedingAnswers.length > 0) {
    const phase2System = `You are an expert educator who determines the correct answers to academic test questions.
${typeNote}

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

    for (let batchStart = 0; batchStart < indicesNeedingAnswers.length; batchStart += ANSWER_BATCH_SIZE) {
      const batchIndices = indicesNeedingAnswers.slice(batchStart, batchStart + ANSWER_BATCH_SIZE);

      const questionsText = batchIndices
        .map((globalIdx, localIdx) => {
          const q = answeredQuestions[globalIdx];
          return (
            `[index: ${localIdx}] Question ${globalIdx + 1}:\n${q.text}\n` +
            q.options.map((opt, oi) => `  ${oi}. ${opt}`).join('\n')
          );
        })
        .join('\n\n');

      let batchResponse;
      try {
        batchResponse = await client.chat.completions.create({
          model: MODEL_SOL,
          messages: [
            { role: 'system', content: phase2System },
            { role: 'user', content: questionsText },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.0,
        });
      } catch (err) {
        // If Sol fails for this batch, confidence remains 0 → goes to pending review
        console.error(`[aiService] Phase 2 (Sol) batch ${batchStart}–${batchStart + batchIndices.length} failed:`, err.message);
        continue;
      }

      addUsage(solUsage, batchResponse.usage);

      const batchText = batchResponse.choices[0].message.content || '';
      let batchParsed;
      try {
        batchParsed = JSON.parse(batchText);
      } catch {
        const jsonMatch = batchText.match(/\[[\s\S]*\]/);
        if (!jsonMatch) continue;
        batchParsed = JSON.parse(jsonMatch[0]);
      }

      const answers = Array.isArray(batchParsed)
        ? batchParsed
        : batchParsed.answers || Object.values(batchParsed)[0];

      if (!Array.isArray(answers)) continue;

      answers.forEach((ans, posIdx) => {
        const localIdx =
          Number.isInteger(ans?.index) && ans.index >= 0 && ans.index < batchIndices.length
            ? ans.index
            : posIdx;
        if (localIdx >= batchIndices.length) return;

        const globalIdx = batchIndices[localIdx];
        const q = answeredQuestions[globalIdx];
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
  }

  // Split by confidence threshold (questions without valid answers or low confidence go to pending)
  const confirmed = answeredQuestions.filter(
    (q) => q.confidence >= CONFIDENCE_THRESHOLD && q.correct_answers.length > 0
  );
  const pending = answeredQuestions.filter(
    (q) => q.confidence < CONFIDENCE_THRESHOLD || q.correct_answers.length === 0
  );

  const totalUsage = {
    prompt_tokens: lunaUsage.prompt_tokens + solUsage.prompt_tokens,
    completion_tokens: lunaUsage.completion_tokens + solUsage.completion_tokens,
    total_tokens: lunaUsage.total_tokens + solUsage.total_tokens,
    by_model: {
      luna: { model: MODEL_LUNA, ...lunaUsage },
      sol: { model: MODEL_SOL, ...solUsage },
    },
  };

  return { confirmed, pending, total: answeredQuestions.length, usage: totalUsage };
}

async function explainQuestion(text, options, correctAnswers) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not configured');
  }
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const correct = correctAnswers.map((i) => `"${options[i]}"`).join(', ');

  const response = await client.chat.completions.create({
    model: MODEL_LUNA,
    messages: [
      {
        role: 'system',
        content:
          'You are a teacher. Give a brief explanation (2-4 sentences) of why the given answer is correct. Reply in the same language as the question. Do not repeat the question.',
      },
      {
        role: 'user',
        content: `Question: ${text}\n\nOptions:\n${options
          .map((o, i) => `${i + 1}. ${o}`)
          .join('\n')}\n\nCorrect answer: ${correct}\n\nExplain why this answer is correct.`,
      },
    ],
    temperature: 0.7,
    max_tokens: 400,
  });

  return response.choices[0].message.content.trim();
}

async function askAboutQuestion(questionText, options, correctAnswers, userQuestion) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not configured');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const correct = correctAnswers.map((i) => `"${options[i]}"`).join(', ');

  const response = await client.chat.completions.create({
    model: MODEL_LUNA,
    messages: [
      {
        role: 'system',
        content:
          'You are a helpful teacher answering student questions about test material. Provide clear, concise answers (2-5 sentences). Reply in the same language as the student question.',
      },
      {
        role: 'user',
        content: `Test question context:\n${questionText}\n\nOptions:\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}\nCorrect answer: ${correct}\n\nStudent question: ${userQuestion}`,
      },
    ],
    temperature: 0.7,
    max_tokens: 500,
  });

  return response.choices[0].message.content.trim();
}

async function translateText(text, targetLang) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not configured');
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  const langNames = { RU: 'Russian', KZ: 'Kazakh', EN: 'English' };
  const targetName = langNames[targetLang] || targetLang;

  const response = await client.chat.completions.create({
    model: MODEL_LUNA,
    messages: [
      {
        role: 'system',
        content: `You are a professional translator. Translate the following text to ${targetName}. Return ONLY the translated text, nothing else.`,
      },
      { role: 'user', content: text },
    ],
    temperature: 0.3,
    max_tokens: 600,
  });

  return response.choices[0].message.content.trim();
}

async function extractUniqueQuestions(files) {
  const fileResults = [];
  for (const file of files) {
    const extracted = await extractQuestionsFromText(file.text, 'single', 'with_answers');
    const all = [...extracted.confirmed, ...extracted.pending];
    fileResults.push({ name: file.name, questions: all });
  }

  // Deduplicate across all files by normalized question text
  const seen = new Map();
  const uniqueQuestions = [];

  for (const file of fileResults) {
    for (const q of file.questions) {
      const key = normalizeQuestionText(q.text);
      if (!seen.has(key)) {
        seen.set(key, true);
        uniqueQuestions.push({ ...q, source: file.name });
      }
    }
  }

  const totalAcrossFiles = fileResults.reduce((sum, f) => sum + f.questions.length, 0);

  return {
    files: fileResults.map((f) => ({ name: f.name, count: f.questions.length })),
    unique_questions: uniqueQuestions,
    unique_count: uniqueQuestions.length,
    total_count: totalAcrossFiles,
    duplicate_count: totalAcrossFiles - uniqueQuestions.length,
  };
}

module.exports = { extractQuestionsFromText, explainQuestion, askAboutQuestion, translateText, extractUniqueQuestions, normalizeQuestionText, CONFIDENCE_THRESHOLD };
