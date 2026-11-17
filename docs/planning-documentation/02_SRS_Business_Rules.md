# 02 — Software Requirements Specification & Business Rules

## Approval update — 17/11/2026

The project owner, acting as PO/PM, approved the recommended product defaults D-01..D-11 and wireframes W-01..W-07. See [the approval record](../pre-development/approval-record.md) and [accepted decision register](../pre-development/decision-register.md). These accepted refinements resolve the corresponding [PROPOSED] behavior below; technical mechanisms remain Codex's engineering responsibility. DEC-01..10 are unchanged. Detailed business wording below is reconciled where the original draft differed.

## 1. Trạng thái và thực thể
- User: chủ sở hữu dữ liệu cá nhân.
- List: danh sách của người dùng; Inbox là system default list được bảo vệ, bao gồm cả task có deadline [APPROVED D-02].
- Task: item đơn lẻ; optional recurring series reference; optional parent task.
- RecurrenceRule/Series: định nghĩa lịch; Instance: task phát sinh theo slot lịch.
- NotificationPreference: timezone, thời điểm digest, trạng thái push.

## 2. Functional Requirements
| ID | Yêu cầu | Priority | Status |
|---|---|---|---|
| FR-AUTH-01 | Truy cập dữ liệu task yêu cầu đã đăng nhập | Must | CONFIRMED |
| FR-AUTH-02 | Login/logout; self registration và password reset | Must | APPROVED D-01 |
| FR-TASK-01 | Create/read/update/delete task; title required | Must | CONFIRMED |
| FR-TASK-02 | Description, priority, status, due date và optional due time | Must | CONFIRMED |
| FR-TASK-03 | Complete/reopen task; completed timestamp | Must | CONFIRMED/PROPOSED |
| FR-TASK-04 | Subtasks; hoàn thành cha làm hoàn thành toàn bộ con | Must | CONFIRMED |
| FR-LIST-01 | Inbox và create/rename/delete personal lists | Must | CONFIRMED |
| FR-LIST-02 | Xóa list xóa toàn bộ task, subtasks, series thuộc list | Must | CONFIRMED |
| FR-VIEW-01 | Today, Upcoming, Inbox, List, Completed | Must | CONFIRMED |
| FR-VIEW-02 | Search, filter, sort | Must | CONFIRMED |
| FR-DASH-01 | Các tổng hợp count active/completed/overdue | Should | PROPOSED |
| FR-NOTIF-01 | Daily Summary mỗi ngày, mặc định 06:00 local, giờ chỉnh được | Must | CONFIRMED |
| FR-NOTIF-02 | Digest gồm Today + This Week, mỗi nhóm priority-desc | Must | CONFIRMED |
| FR-NOTIF-03 | Task có due time cho chọn offset trước due | Must | CONFIRMED |
| FR-REC-01 | Weekly (1/2/3-week interval), choose multiple weekdays | Must | CONFIRMED |
| FR-REC-02 | Monthly, choose one/multiple day(s) 1..31 | Must | CONFIRMED |
| FR-REC-03 | Tạo next instance sau khi previous scheduled due time/date passed, độc lập completion | Must | CONFIRMED |
| FR-REC-04 | 29/30/31: popup chọn skip month / use last day | Must | CONFIRMED |
| FR-I18N-01 | Full interface in Vietnamese and English | Must | CONFIRMED |
| FR-UI-01 | Responsive desktop/tablet/mobile | Must | CONFIRMED |

## 3. Task rules
**BR-TASK-01** title sau trim không rỗng, max 200 ký tự [PROPOSED].  
**BR-TASK-02** `due_date` optional; `due_time` optional nhưng không thể tồn tại nếu thiếu due_date.  
**BR-TASK-03** priority [PROPOSED]: LOW, MEDIUM, HIGH, URGENT; default MEDIUM.  
**BR-TASK-04** trạng thái [PROPOSED]: TODO, IN_PROGRESS, COMPLETED; default TODO; completed_at cập nhật thống nhất.  
**BR-TASK-05** task overdue nếu chưa COMPLETED và due đã qua. Date-only standalone: từ đầu ngày local kế tiếp theo timezone hiện tại của user; dated-time: tại instant due đã lưu. Recurring date-only dùng timezone series. [APPROVED D-04/D-05]  
**BR-TASK-06** complete parent => complete descendants recursively, trong cùng transaction; hoàn thành child không tự hoàn thành parent; reopen parent không tự reopen descendants [PROPOSED].  
**BR-TASK-07** Task phải thuộc một list người dùng sở hữu. Inbox không bị xóa [PROPOSED].

## 4. Delete behavior
**BR-DEL-01 [CONFIRMED]** Delete user-created list => permanently remove all tasks inside (including subtasks), cancel recurring series and queued future reminders/instances; no subsequent task generation.  
**BR-DEL-02 [PROPOSED]** Hiển thị confirmation modal nêu số task và cảnh báo không thể hoàn tác.  
**BR-DEL-03 [PROPOSED]** Nếu có task cross-list parent-child, chặn hoặc chuẩn hóa để cùng list; đề xuất tất cả subtasks cùng list với parent.  
**BR-DEL-04 [APPROVED D-03]** Xóa một instance cùng subtree không xóa series; giữ slot đã dùng để retry không tái tạo occurrence. Có action riêng Delete this occurrence và Delete series. Xóa series dừng generation và xóa occurrences có scheduled due boundary gốc còn ở tương lai; giữ past occurrences. Xóa list xóa mọi occurrence trong list, kể cả quá khứ.

## 5. Daily Summary
**BR-NOT-01 [CONFIRMED]** mỗi user một giờ digest local, mặc định 06:00, có thể thay đổi.  
**BR-NOT-02 [CONFIRMED]** lấy unfinished Today và This Week, sắp theo priority desc.  
**BR-NOT-03 [PROPOSED]** Today = tasks due on current local date; This Week = remaining tasks due từ ngày mai tới hết Chủ nhật local; không double-count Today.  
**BR-NOT-04 [APPROVED D-11]** thứ tự priority desc, tie-breaker `due_time ASC (null cuối), created_at ASC, id ASC`; digest preview tối đa 5 item/section và thêm total count/CTA "View all".  
**BR-NOT-05 [PROPOSED]** Không gửi digest trùng cùng `(user_id, local_date, digest_kind)`; khi browser không hỗ trợ/không cho phép push, hiển thị thông tin trong app; push chỉ gửi nếu subscribe & permission valid.  
**BR-NOT-06 [APPROVED D-11]** Người dùng có thể bật/tắt daily summary; in-app summary default on, độc lập với browser permission. Browser push chỉ bật sau consent và subscription hợp lệ; permission denied không tắt in-app summary.

## 6. Deadline Reminder
**BR-NOT-07 [CONFIRMED]** Hiển thị reminder offsets chỉ khi có due_date và due_time.  
**BR-NOT-08 [PROPOSED]** preset at due, 15m, 30m, 1h, 2h, 1d; cho chọn nhiều offsets; default none.  
**BR-NOT-09 [PROPOSED]** reminder scheduled ở due_at - offset; không schedule offset đã nằm trong quá khứ khi mới tạo/sửa task; update/delete/complete task => cancel pending reminder; hoàn thành task không gửi due reminder về sau.  
**BR-NOT-10 [PROPOSED]** push payload tối thiểu: title + due local time + link to task; tránh lộ nội dung dài trên lock screen.

## 7. Recurring Task — semantics
**BR-REC-01 [CONFIRMED]** Weekly interval 1,2,3; days of week là tập không rỗng.  
**BR-REC-02 [CONFIRMED]** Monthly chọn một hoặc nhiều day-of-month, 1..31.  
**BR-REC-03 [CONFIRMED]** Khi instance kỳ trước đã qua due, tạo instance tiếp theo theo lịch, dù kỳ trước chưa hoàn thành; mỗi instance có trạng thái độc lập.  
**BR-REC-04 [CONFIRMED]** Nếu user chọn 29/30/31, phải cảnh báo bằng pop-up và yêu cầu chọn `SKIP_MONTH` hoặc `USE_LAST_DAY` trước khi lưu; policy được lưu theo series.  
**BR-REC-05 [CONFIRMED]** SKIP_MONTH: không có instance cho slot ngày không tồn tại. USE_LAST_DAY: slot 29/30/31 không tồn tại được map về ngày cuối tháng.  
**BR-REC-06 [APPROVED D-07]** Nếu chọn nhiều ngày 29,30,31 cùng map tới một ngày cuối tháng, chỉ sinh một instance cho ngày thực tế đó (deduplicate). Preview phải hiển thị ngày thực tế đã chuẩn hóa.  
**BR-REC-07 [APPROVED D-05/D-06]** recurring task bắt buộc có due_date khởi đầu khớp selected weekday/effective monthly day; due_time vẫn optional. Date-only expires ở đầu ngày local kế tiếp theo series timezone; dated-time expires at due instant.  
**BR-REC-08 [PROPOSED]** Khi tạo series, sinh instance đầu tiên tương ứng với due_date ban đầu; các instance kế tiếp không được tạo sớm hơn khi kỳ trước hết hạn; engine bắt kịp lịch khi downtime nhưng không tạo duplicate.  
**BR-REC-09 [APPROVED D-05/D-06]** calendar rule tính theo timezone series. Weekly interval anchored vào thứ Hai của ISO week chứa start_date, đếm mỗi 1/2/3 calendar weeks, không drift.  
**BR-REC-10 [PROPOSED]** Chỉ recurring parent task; template subtasks được clone vào từng instance nếu có; completion từng instance không thay đổi template.  
**BR-REC-11 [APPROVED D-08]** Khi sửa recurring series, chỉ tác động slots chưa generate; sửa một instance không làm đổi series. Schedule revision không được tái sử dụng effective local date đã reserve, kể cả occurrence đã xóa.  
**BR-REC-12 [CONFIRMED]** xóa list bao gồm recurring series => disable/cancel series, không sinh thêm instance sau khi thao tác hoàn tất.  
**BR-REC-13 [PROPOSED]** Backend idempotency key = `(series_id, scheduled_local_date)` hoặc calendar slot unique key bảo đảm không tạo trùng; với monthly mapping trùng dùng `scheduled_local_date` đã chuẩn hóa.

**BR-REC-14 [APPROVED D-09]** Catch-up khôi phục mọi eligible missed slot, batch tối đa 100 occurrence/series/transaction rồi requeue phần còn lại; không bỏ history. Không replay reminder/digest lịch sử. Current-day digest có thể tạo trễ khi local day vẫn hiện tại.

## 8. Timezone, DST, lifecycle
**BR-TIME-01 [PROPOSED]** timezone theo IANA user setting (mặc định suy từ browser, người dùng có thể sửa); không dùng timezone cố định của server.  
**BR-TIME-02 [APPROVED D-05]** local time không tồn tại vì DST => chuyển đến thời điểm local hợp lệ đầu tiên sau gap; ambiguous time => chọn lần xuất hiện sớm hơn. Ví dụ New York 2027-03-14 02:30 => 03:00 local.  
**BR-TIME-03 [APPROVED D-05]** cập nhật profile timezone replan digest và standalone date-only boundaries. Existing timed deadlines giữ timezone/instant đã lưu; recurring calendars giữ series timezone, không tự reinterpret.  
**BR-TIME-04 [PROPOSED]** giữ future scheduler jobs độc lập với trạng thái tab web; push là best-effort.

## 9. Security & validation
- Trên mọi GET/PATCH/DELETE, check resource ownership ở BE, không tin user_id từ payload.
- CSRF handling (nếu cookie), rate limiting login, password hashing, session expiry.
- Task/list id phải không cho truy cập chéo tenant.
- Prevent XSS bằng rendering escaped text; giới hạn payload; log lỗi mà không log secrets.

## 10. Approved defaults and remaining engineering work
Auth onboarding, notification defaults/fallback, reminder offsets, weekly anchor, occurrence/series edits/deletion, mapped monthly collisions, catch-up behavior, and timezone semantics are accepted under D-01..D-11. Remaining [PROPOSED] labels for matching business defaults are historical draft labels resolved by the approval update above; technical mechanisms still require implementation/verification. Codex owns schema/API/security/worker refinement and tests. Hosting/provider/budget choices are deferred until integration/deployment; no further product approval is needed for the accepted defaults.
