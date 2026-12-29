import { array, body, integer, text } from "./common.js";

/** Validates a quiz question. Throws ValidationError. */
export function questionInput(req) {
  const input = body(req);
  const answers = array(input.answers, "risposte", { min: 2, max: 6 }).map((answer) =>
    text(answer, "risposta", { max: 160 }),
  );
  return {
    question: text(input.question, "domanda", { max: 300 }),
    intro: text(input.intro, "introduzione", { max: 200, required: false }),
    answers,
    correctIndex: integer(input.correctIndex, "risposta corretta", { min: 0, max: answers.length - 1 }),
  };
}

/** Validates quiz answers. Throws ValidationError. */
export function answersInput(value) {
  return new Map(
    array(value, "risposte", { max: 200 }).map((item) => [
      String(item?.questionId ?? ""),
      Number.isInteger(item?.answerIndex) ? item.answerIndex : -1,
    ]),
  );
}
