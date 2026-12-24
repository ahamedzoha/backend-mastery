const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;

/**
 * What the link in the email opens. Opening it changes nothing: mail scanners and link previews
 * fetch every link they see, and must not verify the address. Pressing the button does.
 * `token` goes into the HTML, so only pass one that matched the base64url pattern.
 */
export const confirmPage = (token: string) =>
  page(
    "Verify your email address",
    `<form method="post" action="/auth/verify-email"><input type="hidden" name="token" value="${token}"><button type="submit">Verify my email</button></form>`,
  );

export const verifiedPage = () =>
  page("Email verified", "<p>You can close this page.</p>");
