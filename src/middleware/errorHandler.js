/** Answers unknown API routes with a JSON 404. */
export function notFoundApi(req, res) {
  res.status(404).json({ ok: false, message: "Endpoint non trovato." });
}

/** Maps errors to responses. Only messages written by this application reach the client. */
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(error);
  // Only messages written by this application reach the client.
  let message = "Errore interno del server.";
  if (error.type === "entity.too.large") message = "Richiesta troppo grande.";
  else if (error.type) message = "Richiesta non valida.";
  else if (status < 500) message = error.message;
  return res.status(status).json({ ok: false, message });
}
