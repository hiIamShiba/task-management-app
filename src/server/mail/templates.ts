import "server-only";
import { isSessionToken } from "../auth/tokens.ts";
import type { MailMessage } from "../ports.ts";
import type { MailKind, MailPayload } from "./outbox.ts";

const templates = {
  en: {
    welcome: [
      "Welcome to Task Management",
      "Your account is ready. Use your email and password to log in.",
    ],
    account_access: [
      "Access your Task Management account",
      "A sign-up request used this email address. Log in with your current password or use the password recovery page.",
    ],
    password_reset: [
      "Reset your Task Management password",
      "Open this link to choose a new password. The link expires 30 minutes after you requested it and works once. If you did not request a reset, you can ignore this email.",
    ],
  },
  vi: {
    welcome: [
      "Chào mừng bạn đến với Quản lý công việc",
      "Tài khoản của bạn đã sẵn sàng. Hãy dùng email và mật khẩu để đăng nhập.",
    ],
    account_access: [
      "Truy cập tài khoản Quản lý công việc",
      "Có yêu cầu đăng ký bằng địa chỉ email này. Hãy đăng nhập bằng mật khẩu hiện tại hoặc dùng trang khôi phục mật khẩu.",
    ],
    password_reset: [
      "Đặt lại mật khẩu Quản lý công việc",
      "Mở liên kết sau để chọn mật khẩu mới. Liên kết hết hạn sau 30 phút kể từ lúc bạn yêu cầu và chỉ dùng được một lần. Nếu không yêu cầu đặt lại mật khẩu, bạn có thể bỏ qua email này.",
    ],
  },
};

export function renderMail(
  origin: string,
  job: { id: string; kind: MailKind; expires_at: Date },
  payload: MailPayload,
): MailMessage {
  const [subject, copy] = templates[payload.locale][job.kind];
  let links = `${origin}/login`;
  if (job.kind === "account_access") links += `\n${origin}/forgot-password`;
  if (job.kind === "password_reset") {
    if (!isSessionToken(payload.token)) throw new Error("Invalid reset mail");
    links = `${origin}/reset-password#token=${payload.token}`;
  }
  return {
    to: payload.to,
    subject,
    text: `${copy}\n\n${links}\n`,
    idempotencyKey: job.id,
    expiresAt: job.expires_at,
  };
}
