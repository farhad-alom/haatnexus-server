import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";

let warnedAboutMissingEmailConfig = false;
let emailTransporter: Transporter | null = null;

// Gmail SMTP সেটিংস থাকলে মেইল পাঠানো হয়; ব্যর্থতা request-কে থামায় না।
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  const user = process.env.GMAIL_USER?.trim();
  const password = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !password) {
    if (!warnedAboutMissingEmailConfig) {
      console.warn("Email notifications are disabled because Gmail settings are missing");
      warnedAboutMissingEmailConfig = true;
    }
    return;
  }

  try {
    if (!emailTransporter) {
      emailTransporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user, pass: password },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
    }
    await emailTransporter.sendMail({
      from: `HaatNexus <${user}>`,
      to,
      subject,
      text: html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      html,
    });
  } catch {
    console.error("Email notification could not be sent");
  }
}
