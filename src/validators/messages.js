import { body, personName, text } from "./common.js";

/** Validates a guestbook message. Throws ValidationError. */
export function messageInput(req) {
  const input = body(req);
  return {
    name: personName(input.name, "nome", 80),
    email: text(input.email, "contatto", { max: 180, required: false }),
    message: text(input.message, "messaggio", { max: 1200 }),
    type: input.type === "contact" ? "contact" : "guestbook",
  };
}
