# 03 — User Stories & Acceptance Criteria

Ưu tiên: P0 bắt buộc để phát hành; P1 mở rộng đã có trong v1. Mỗi story reference SRS là chuẩn cuối cùng.

Product defaults D-01..D-11 and UX direction W-01..W-07 were approved by the owner as PO/PM on 17/11/2026; see [the approval record](../pre-development/approval-record.md). Corresponding proposed onboarding/edge-case acceptance criteria now use those accepted defaults. Automated implementation evidence remains tracked separately.

## Epic E1 — Authentication
**US-01 (P0):** Là người dùng tôi muốn đăng nhập để truy cập task cá nhân.  
AC: Given chưa đăng nhập, When truy cập URL task, Then được chuyển về login. Given user A, When request task user B, Then 404/403 không rò rỉ data. Logout khiến session không còn hợp lệ.

**US-02 (P0, APPROVED D-01 onboarding):** Là người dùng mới tôi muốn tạo tài khoản / khôi phục password.  
AC: email hợp lệ và duy nhất; mật khẩu hash; token reset có expiry; thông báo lỗi không tiết lộ tài khoản tồn tại.

## Epic E2 — Task management
**US-03 (P0):** Tạo task nhanh với title.  
AC: title-only tạo được; default Inbox, priority MEDIUM; title trống báo lỗi; task thuộc user hiện hành.

**US-04 (P0):** Sửa task và tùy chọn due date/time.  
AC: 3 trạng thái hợp lệ (no due/date only/date+time); không thể lưu time without date; remove time sẽ xóa pending reminders.

**US-05 (P0):** Hoàn thành / mở lại task.  
AC: completed_at nhất quán; completed task loại khỏi daily digest; reopen duy trì data.

**US-06 (P0):** Chia task thành subtasks.  
AC: complete parent => tất cả descendants completed; hoàn thành riêng subtask không complete parent; hierarchy không có vòng lặp.

## Epic E3 — Organization & views
**US-07 (P0):** Tạo / đổi tên / xóa danh sách cá nhân.  
AC: deletion confirmation; delete list => remove contained tasks/subtasks/series; scheduler không sinh nữa; Inbox protected.

**US-08 (P0):** Xem Inbox, Today, Upcoming, Completed.  
AC: Today theo ngày local; Upcoming order due ascending; completed có thể lọc; empty states rõ ràng.

**US-09 (P0):** Search/filter/sort task.  
AC: search title/description; filters status/priority/date/list; sort due date, priority, created; kết quả chỉ của user.

**US-10 (P1):** Xem dashboard cá nhân.  
AC: counts active/completed/overdue đúng bộ lọc và timezone.

## Epic E4 — Notifications
**US-11 (P0):** Thiết lập Daily Summary.  
AC: default 06:00; user đổi giờ; đúng local date; 2 nhóm Today/Week; within-group priority descending; no duplicates; UI permission denied.

**US-12 (P0):** Cấu hình reminder trước deadline.  
AC: picker chỉ hiện cho dated+timed task; có 30m, 1h, 2h; nhiều offsets nếu áp dụng đề xuất; no reminders cho date-only; update/delete reschedules/cancels.

## Epic E5 — Recurring
**US-13 (P0):** Tạo task weekly với chọn ngày và interval 1/2/3 tuần.  
AC: có thể chọn Monday+Wednesday+Friday; kỳ tiếp theo vẫn tạo nếu kỳ trước incomplete; không duplicate khi retry.

**US-14 (P0):** Tạo monthly recurring với một/nhiều ngày.  
AC: chọn 29/30/31 bật popup; không lưu nếu chưa chọn policy; skip => no invalid date occurrence; last-day => map đúng; policy được lưu trên series.

**US-15 (P0):** Xóa list có recurring series.  
AC: sau khi deletion transaction hoàn tất, không có instance mới/reminder từ series đó; attempts job cũ không tái tạo dữ liệu.

## Epic E6 — Experience
**US-16 (P0):** Đổi ngôn ngữ Việt/Anh.  
AC: mọi field, validation, modal, notification và empty states đều được dịch; choice persisted.

**US-17 (P0):** Dùng web trên điện thoại và desktop.  
AC: core task flows usable ở 360px width; keyboard/focus hoạt động desktop; layout không horizontal overflow.

## Story sizing guidance
Không estimate độ dài sprint tại tài liệu BA; PM/tech lead estimate theo capacity. US-11 đến US-15 cần spike cho background jobs, web push, calendar edge cases.
