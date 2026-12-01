import { createTransport } from 'nodemailer';

export const createEmailTransport = () => {
  const service = process.env.EMAIL_SERVICE;
  const configuredPassword = process.env.EMAIL_PASSWORD;
  const password =
    service?.toLowerCase() === 'gmail'
      ? configuredPassword?.replace(/\s/g, '')
      : configuredPassword;

  return createTransport({
    service,
    auth: {
      user: process.env.EMAIL_USER,
      pass: password
    }
  });
};
