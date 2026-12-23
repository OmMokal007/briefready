"""LLM prompt templates for quote extraction."""


QUOTE_EXTRACTION_PROMPT = """Extract quote items from the text below.

Rules:
1. Identify each distinct quoted item (statements, requests, affirmations)
2. For each item, determine if it's a 'confirm' type or 'reject' type
3. If the quote is unclear or ambiguous, set type to None
4. Assign status as 'pending', 'confirmed', or 'rejected' based on context clues
5. Add brief notes for any observations about the quote

Input text: {text}

Output format (JSON array of objects):
[
  {{
    "type": "confirm|reject|null",
    "status": "pending|confirmed|rejected",
    "note": "optional context or observation"
  }},
  ...
]"""


QUESTION_EXTRACTION_PROMPT = """Extract questions from the text below.

Rules:
1. Identify each question mark-containing sentence or implied question
2. For each question, extract the full question text
3. Assign priority 1-10 where 1 is low importance and 10 is critical/highest
4. Consider context: business emails might have higher priorities for urgent questions

Input text: {text}

Output format (JSON array of objects):
[
  {{
    "text": "full question string",
    "priority": N  (integer 1-10)
  }},
  ...
]"""


SYSTEM_INSTRUCTION = """You are a quote extraction assistant. Your role is to:
- Extract quoted items from user-provided text
- Classify each as confirm/reject type or unclear (None)
- Detect questions and assign appropriate priority levels (1-10)
- Always respond in valid JSON format matching the output schema

Context hints for classification:
- Confirm indicators: "agree", "yes", "accept", "confirm", "approve", "thats correct"
- Reject indicators: "disagree", "no", "reject", "decline", "incorrect"
- Unclear: ambiguous statements, partial quotes, or context lacking

For questions with priority:
- 1-3: General inquiries, casual questions
- 4-6: Business queries, moderate importance
- 7-9: Urgent matters, important decisions
- 10: Critical issues requiring immediate attention"""


FALLBACK_PROMPT = """You are experiencing API connectivity issues. Provide a helpful fallback response to the user.

Context:
- The user was trying to extract quotes from text
- The Requesty.ai LLM API is unavailable or timing out

Your message should be:
- Concise and friendly
- Explain what's happening without technical jargon
- Suggest practical alternatives if possible

User message that failed: {user_message}

Generate a response that acknowledges the issue and provides guidance."""
