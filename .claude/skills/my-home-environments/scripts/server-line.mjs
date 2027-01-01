export function serverLine(label, { status, type, path }, answeredHere) {
  return answeredHere
    ? `faked   ${label}: ${status} ${type} ${path}, answered in the browser by the check, not by the server`
    : `server  ${label}: ${status} ${type} ${path}`;
}

export function watchServerAnswers(page, { host, label, answeredHere, redact }) {
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.host !== host || response.status() < 500) return;
    const answer = {
      status: response.status(),
      type: response.request().resourceType(),
      path: redact(url.pathname),
    };
    console.log(serverLine(label, answer, answeredHere.has(response.url())));
  });
}
