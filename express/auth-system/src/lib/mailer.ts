import nodemailer from "nodemailer";

// Dev: SMTP_URL points at Mailpit (smtp://localhost:1025), which catches every email.
// Production: a real provider's SMTP URL. Read once at startup.
const smtpUrl = process.env.SMTP_URL;
const transport = smtpUrl ? nodemailer.createTransport(smtpUrl) : undefined;
const from = process.env.MAIL_FROM ?? "Auth System <no-reply@auth.test>";

export async function sendMail(to: string, subject: string, text: string) {
  if (transport) {
    await transport.sendMail({ from, to, subject, text });
    return;
  }
  // No SMTP configured. Locally, print the email so the link is still usable.
  // In production, never log it: the body holds a token that works like a password.
  if (process.env.NODE_ENV === "production") {
    console.warn(`SMTP_URL is not set: email "${subject}" was not sent`);
  } else {
    console.log(`--- email to ${to}: ${subject}\n${text}\n---`);
  }
}
