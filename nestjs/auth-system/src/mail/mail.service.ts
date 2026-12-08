import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';

// Dev: SMTP_URL points at Mailpit (smtp://localhost:1025), which catches every email.
// Production: a real provider's SMTP URL.
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  // Read once, when Nest creates the service (after .env is loaded).
  private readonly transport = process.env.SMTP_URL
    ? nodemailer.createTransport(process.env.SMTP_URL)
    : undefined;
  private readonly from =
    process.env.MAIL_FROM ?? 'Auth System <no-reply@auth.test>';

  async send(to: string, subject: string, text: string) {
    if (this.transport) {
      await this.transport.sendMail({ from: this.from, to, subject, text });
      return;
    }
    // No SMTP configured. Locally, print the email so the link is still usable.
    // In production, never log it: the body holds a token that works like a password.
    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(`SMTP_URL is not set: email "${subject}" was not sent`);
    } else {
      this.logger.log(`--- email to ${to}: ${subject}\n${text}\n---`);
    }
  }
}
