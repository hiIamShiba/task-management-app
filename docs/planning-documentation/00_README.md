# TASK MANAGEMENT WEB APP — REQUIREMENTS BASELINE v1.0

**Ngày khóa baseline:** 17/11/2026  
**Tình trạng:** Business scope confirmed; technical design proposals identified separately  
**Đối tượng:** Khách hàng/PO, BA, UX, FE, BE, QA  
**Mô hình:** Personal-first, Team-ready

**Approval update (17/11/2026):** The owner is PO/PM and Codex is engineer. Recommended product defaults D-01..D-11 and UX direction W-01..W-07 are approved; see [the approval record](../pre-development/approval-record.md). This refines the corresponding proposed defaults without changing DEC-01..10. Engineering validation and release acceptance remain separate from product approval.

## Danh mục tài liệu

| File | Nội dung | Người đọc chính |
|---|---|---|
| 01_PRD.md | Vision, scope, KPI, release | Khách hàng, PO, PM |
| 02_SRS_Business_Rules.md | Yêu cầu chức năng, quy tắc và tình huống ngoại lệ | BA, FE, BE, QA |
| 03_User_Stories_Acceptance.md | Backlog và tiêu chí nghiệm thu Gherkin | Dev, QA |
| 04_UX_Flows.md | Sitemap, mô tả màn hình, flows, i18n | UX, FE |
| 05_Data_Model.md | ERD logic, constraints, migration path | BE, DBA |
| 06_API_Contract.md | REST API tham khảo, auth, lỗi, payload | FE, BE |
| 07_Test_Plan_UAT.md | Chiến lược kiểm thử và test cases | QA, PO |
| 08_Roadmap_Decisions.md | Phân kỳ, dependencies, quyết định, rủi ro | PM, PO |

## Quy ước
- **[CONFIRMED]**: Được khách hàng chốt trong cuộc trao đổi.
- **[PROPOSED]**: Đề xuất BA để làm baseline thực thi; cần kỹ thuật kiểm tra trước implementation.
- **[ASSUMPTION]**: Giả định vận hành khi chưa có quyết định tường minh.
- Định danh: `FR-*` functional requirement, `BR-*` business rule, `US-*` user story, `UAT-*` testcase.
- MVP v1.0 bao gồm reminder, recurring và giao diện hai ngôn ngữ. **Không** coi đây là tính năng v1.1.

## Definition of Ready
Feature chỉ vào sprint khi có thiết kế, acceptance criteria, dependency và API được đồng thuận. Các lựa chọn kỹ thuật chưa được khách hàng duyệt không nên hiểu là quyết định sản phẩm.

## Quy tắc dùng tài liệu
PRD xác định *cái gì/tại sao*; SRS là nguồn chuẩn về business behavior; User Stories/UAT được suy ra từ SRS; Data Model/API là thiết kế tham khảo, có thể thay đổi miễn bảo toàn SRS.

## Pre-development handoff addendum

[Handoff package](../pre-development/README.md): engineering design, low-fidelity wireframes, bilingual copy, edge-case recommendations, P0/UAT traceability, and a capacity worksheet. Prepared artifacts are distinguished from stakeholder approvals and implemented test coverage. The roadmap checklist now links evidence and records remaining actions; confirmed DEC-01..10 are unchanged.
