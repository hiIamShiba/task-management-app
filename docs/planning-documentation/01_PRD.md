# 01 — Product Requirements Document (PRD)

## 1. Tóm tắt
**Sản phẩm:** Task Management Web App v1.0. **Đối tượng:** Cá nhân muốn quản lý việc cần làm qua trình duyệt. **Định hướng:** mở rộng Projects/Teams trong phiên bản sau mà không viết lại core Task.

## 2. Problem statement
Việc phải làm phân tán, khó xác định ưu tiên, dễ bỏ sót deadline, thiếu nhắc việc và không có công cụ lập lịch lặp linh hoạt.

## 3. Product goals
1. Capture công việc nhanh với tên là trường tối thiểu.
2. Tổ chức theo Inbox và Task Lists; tìm, lọc, sắp xếp.
3. Xem việc hôm nay, việc sắp tới và việc trong tuần.
4. Nhắc việc theo daily digest và thời gian trước hạn nếu có giờ.
5. Tự động phát sinh task cho lịch lặp hàng tuần / cách 2–3 tuần / hằng tháng.
6. Hỗ trợ Việt–Anh và responsive desktop/tablet/mobile.

## 4. Personas & jobs-to-be-done
- Người học/người đi làm: cần theo dõi lịch cá nhân và deadline.
- Người có thói quen lặp (học tập, báo cáo, chi tiêu): cần nhắc theo lịch.
- Job: “Khi mở ứng dụng buổi sáng, tôi muốn biết việc hôm nay và tuần này để quyết định làm gì trước.”

## 5. Scope v1.0
**In scope:** login-only account access, hồ sơ và thiết lập, CRUD task, optional deadline date/time, priorities, status, Inbox, user-defined lists, subtasks, Today, Upcoming, search/filter/sort, dashboard cơ bản, daily summary, deadline reminders, recurring series, localization VI/EN, responsive UI.

**Out of scope:** Guest Mode, Projects/Teams, assignee, comments, uploads, collaborative permissions, Kanban team board, external integrations, advanced analytics, AI assistance.

**Note về authentication:** [CONFIRMED] v1 bắt buộc đăng nhập. [APPROVED D-01, 17/11/2026] email/password + self-registration + reset password; không bắt buộc email verification ban đầu. Social login không thuộc accepted onboarding. Xem [approval record](../pre-development/approval-record.md).

## 6. KPI đề xuất (không phải cam kết)
- Median thời gian tạo task: dưới 15 giây.
- Mức độ thành công các core UAT: 100% critical paths.
- Không tạo trùng recurring task trong trường hợp scheduler retry.
- Không gửi trùng cùng một scheduled reminder/digest do retry.
- Đánh giá push delivery dựa trên accepted events và lỗi; không bảo đảm notification hiển thị nếu browser/OS chặn.

## 7. Success & release gates
- Có login + dữ liệu tách biệt theo user.
- CRUD, cascade completion và list deletion hoạt động nhất quán.
- Recurrence có automated test cho weekly/monthly/skip/last-day/timezone.
- Notification configuration hoạt động đúng; UI có fallback khi permission denied.
- Bản dịch VI/EN đầy đủ cho tất cả màn hình và trạng thái thông báo.

## 8. Non-functional priorities
NFR-01 Security: xác thực, ủy quyền trên mọi resource và bảo vệ mật khẩu/token.  
NFR-02 Reliability: scheduled jobs idempotent, retry có kiểm soát, audit log.  
NFR-03 Performance [PROPOSED]: p95 CRUD API dưới 500 ms trong môi trường kiểm thử mục tiêu.  
NFR-04 Accessibility [PROPOSED]: keyboard, focus, label, contrast WCAG 2.2 AA cho core flows.  
NFR-05 Timezone: lưu thời điểm tuyệt đối UTC, lịch theo IANA timezone.  
NFR-06 Observability: metrics/error tracking/jobs queue health.

## 9. Roadmap
Phase 1: account, tasks/lists/subtasks, views. Phase 2 (vẫn thuộc v1): scheduler/digest/recurrence. Phase 3 (vẫn thuộc v1): i18n, hardening, UAT, release. Future: Guest Mode, Projects/Teams.
