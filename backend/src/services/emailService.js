import nodemailer from "nodemailer";

/**
 * RoseSparke Email Delivery Service
 * Sends branded verification OTP emails via Gmail SMTP or custom mail server.
 * Gracefully falls back to console output if credentials are not configured yet.
 */

let transporter = null;

const getTransporter = () => {
  const user = process.env.SMTP_USER || process.env.EMAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;

  if (!user || !pass) {
    return null;
  }

  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: user.trim(),
      pass: pass.trim(),
    },
  });
  console.log(`[Email Service] Gmail SMTP Transporter initialized for: ${user}`);

  return transporter;
};

/**
 * Send 6-Digit OTP Email
 * @param {string} to - Recipient email address
 * @param {string} otp - 6-digit numeric OTP code
 * @param {string} purpose - "verification" | "login" | "forgot-password"
 */
export const sendOtpEmail = async (to, otp, purpose = "verification") => {
  const mailTransporter = getTransporter();

  // If no SMTP configured, log to console for development testing
  if (!mailTransporter) {
    console.log(
      `\n=======================================================\n` +
      `[DEV EMAIL SIMULATION] To: ${to}\n` +
      `[DEV EMAIL SIMULATION] Purpose: ${purpose}\n` +
      `[DEV EMAIL SIMULATION] >>> YOUR OTP CODE IS: ${otp} <<<\n` +
      `=======================================================\n`
    );
    return {
      success: true,
      simulated: true,
      message: "SMTP not configured. OTP logged to server console.",
    };
  }

  const subject =
    purpose === "forgot-password"
      ? "Reset Your RoseSparke Password - Security Code"
      : `Your RoseSparke Verification Code: ${otp}`;

  const htmlContent = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${subject}</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #050510; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #050510; padding: 40px 15px;">
          <tr>
            <td align="center">
              <table width="100%" max-width="500" cellpadding="0" cellspacing="0" style="max-width: 500px; background-color: #0c0c1e; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 24px; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.7);">
                <!-- Header -->
                <tr>
                  <td align="center" style="padding: 30px 20px 20px 20px; background: linear-gradient(135deg, rgba(124, 58, 237, 0.2), rgba(244, 63, 94, 0.15)); border-bottom: 1px solid rgba(255, 255, 255, 0.08);">
                    <h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; color: #ffffff;">
                      Rose<span style="color: #f43f5e;">Sparke</span>
                    </h1>
                    <p style="margin: 6px 0 0 0; font-size: 11px; text-transform: uppercase; letter-spacing: 2px; color: #a78bfa;">
                      Live 1-on-1 Calling &amp; Social Platform
                    </p>
                  </td>
                </tr>

                <!-- Content -->
                <tr>
                  <td style="padding: 30px 25px;">
                    <h2 style="margin: 0 0 12px 0; font-size: 18px; font-weight: 700; color: #ffffff; text-align: center;">
                      ${purpose === "forgot-password" ? "Password Reset Request" : "Verify Your Account"}
                    </h2>
                    <p style="margin: 0 0 25px 0; font-size: 13px; line-height: 1.6; color: #9ca3af; text-align: center;">
                      Use the 6-digit verification code below to complete your login or registration on RoseSparke.
                    </p>

                    <!-- OTP Code Box -->
                    <table width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td align="center">
                          <div style="display: inline-block; padding: 18px 36px; background: linear-gradient(135deg, rgba(124, 58, 237, 0.25), rgba(236, 72, 153, 0.25)); border: 1px solid rgba(167, 139, 250, 0.5); border-radius: 16px; text-align: center; box-shadow: 0 4px 20px rgba(124, 58, 237, 0.3);">
                            <span style="font-family: 'Courier New', Courier, monospace; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #ffffff; text-shadow: 0 2px 10px rgba(244, 63, 94, 0.5);">
                              ${otp}
                            </span>
                          </div>
                        </td>
                      </tr>
                    </table>

                    <p style="margin: 25px 0 0 0; font-size: 12px; color: #6b7280; text-align: center;">
                      ⏱ This code will expire in <strong style="color: #f43f5e;">10 minutes</strong>.<br>
                      Never share this code with anyone. RoseSparke staff will never ask for your code.
                    </p>
                  </td>
                </tr>

                <!-- Footer -->
                <tr>
                  <td style="padding: 20px 25px; background-color: #070714; border-top: 1px solid rgba(255, 255, 255, 0.08); text-align: center;">
                    <p style="margin: 0; font-size: 11px; color: #4b5563;">
                      &copy; ${new Date().getFullYear()} RoseSparke India. All rights reserved.<br>
                      Adults Only (18+) • Section 79 IT Act Compliant
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `"RoseSparke" <${process.env.SMTP_USER || process.env.EMAIL_USER}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to,
      subject,
      text: `Your RoseSparke verification code is: ${otp}\n\nThis 6-digit code will expire in 10 minutes.\nNever share this code with anyone.\n\n- RoseSparke Team`,
      html: htmlContent,
    });
    console.log(`[Email Sent] Delivered to ${to} (MessageId: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error(`[Email Delivery Error] Failed to send to ${to}:`, error.message);
    // Don't throw fatal error so authentication flow can still continue
    return { success: false, error: error.message };
  }
};

export default { sendOtpEmail };
