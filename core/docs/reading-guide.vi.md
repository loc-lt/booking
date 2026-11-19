# Đọc code như một kỹ sư senior

Bản tiếng Việt của [reading-guide.md](reading-guide.md). Tên file, tên hàm, tên lớp và đường
dẫn giữ nguyên như trong code. Thuật ngữ lần đầu xuất hiện được viết dạng "Tiếng Việt
(English)".

Đây là lộ trình đọc `core/api/` theo thứ tự giúp hiểu nhanh nhất: hợp đồng API (contract) và
các quy tắc trước, rồi đến xương sống của một request, rồi từng engine (bộ máy xử lý) từ file
thuần nhất đi ra ngoài, cuối cùng là các test ghim chặt hành vi. Mỗi chặng nêu rõ file nào,
câu hỏi phải trả lời được trước khi sang chặng sau, và cần để ý điều gì. Mất khoảng hai giờ
khi mở sẵn code; hãy chạy `python scripts/dev.py up` và `seed` trước để vừa đọc vừa thử trên
`http://localhost:8000/api/docs`.

Nguyên tắc: **đọc ràng buộc trước khi đọc code.** Codebase này được định hình bởi một số ít
quy tắc (một request chỉ gọi một service, chỉ đổi trạng thái qua `transition()`, khóa cấp dòng
RLS (row-level security), hộp thư sự kiện outbox). Khi đã nắm các quy tắc đó, hầu hết các file
đều đoán trước được, bạn đọc để xác nhận chứ không phải để khám phá.

Vai trò của từng file trong một module (đã chốt, xem [conventions.md](conventions.md) và
[implementation-guide.md](implementation-guide.md)): `views.py` chỉ khai báo các lớp View;
`serializers.py` chỉ mô tả hình dạng request; `presenters.py` chỉ dựng JSON response;
`service.py` giữ mọi quy tắc nghiệp vụ và mọi truy vấn.

## Chặng 0: các ràng buộc (15 phút)

| Đọc | Câu hỏi cần trả lời |
| --- | --- |
| `../../CLAUDE.md` (mục "Rules for everyone") và `../../docs/backend.md` (mục "Rules") | Một route được làm gì? Một service phải làm gì? Ai được đổi trạng thái? |
| `../../docs/core-boundaries.md` | Vì sao không có chỗ nào viết `if product == …`, và thay vào đó làm thế nào? |
| `../../docs/api.md` (mục "Conventions", "Errors") | Mọi response và mọi lỗi trông như thế nào? |
| `core/api/pyproject.toml` (`[tool.importlinter]`) | Những kiểu import nào bị cấm? Tìm hai hợp đồng (contract) import. |

## Chặng 1: xương sống của một request (20 phút)

Theo dõi một request `POST /bookings`, mở [request-lifecycle.md](request-lifecycle.md) bên
cạnh.

| File | Cần để ý |
| --- | --- |
| `app/settings/base.py` | `ATOMIC_REQUESTS`, `MIDDLEWARE`, `REST_FRAMEWORK` (lớp xác thực, bộ xử lý ngoại lệ). Mọi thứ phía sau đều dựa vào các cấu hình này. |
| `app/urls.py` | Cách các module được gắn dưới `/api/v1/`; `healthz`. |
| `kernel/auth.py` | `AuthAdapter.verify()`: một token bắt buộc phải có gì. `JWTAuthentication.authenticate()`: `sub` trở thành user thế nào mà kernel không phải import `modules.users` (dùng `import_string`). |
| `kernel/access.py` | `TenantAPIView.initial()`: thứ tự chính xác header → `SET LOCAL` → membership (tư cách thành viên) → `Access`. `require_perm()`: quyền theo từng site nghĩa là gì. Các lớp nền `PublicAPIView`, `ThrottledPublicAPIView`, `TenantScopedAPIView`. |
| `kernel/errors.py` | Mỗi mã lỗi một lớp; `problem_handler()`: `ValidationError` của DRF trở thành `errors[{field, message}]` thế nào. |
| `kernel/serializers.py` | `parse_input()` và `build_input()`: cách view đọc body mà không lặp lại ba dòng `is_valid`. |
| `modules/booking/views.py` | `BookingListView.post`: đếm số dòng; đây chính là toàn bộ mẫu (kiểm tra quyền, serializer, một lần gọi service, trả response). |
| `kernel/idempotency.py` | Vì sao thao tác insert nằm trong savepoint; replay (phát lại) khác conflict (xung đột) ở đâu. |

Tự kiểm tra: không nhìn tài liệu, hãy nói được status và `code` nhận về khi thiếu header, sai
tenant, thiếu quyền, sai một field, slot đã bị chiếm.

## Chặng 2: vòng đời (lifecycle), trái tim của hệ thống (20 phút)

| File | Cần để ý |
| --- | --- |
| `../../docs/domain/booking.md` (mục "The lifecycle") | Bảng các bước chuyển được phép. Mở sẵn suốt chặng này. |
| `modules/booking/models.py` | `BookingStatus` (chín giá trị, lưu nguyên văn), `BookingAllocation` (`effect`, `closed_at`): vì sao việc giữ chỗ là các dòng dữ liệu chứ không phải một cờ. |
| `modules/booking/lifecycle.py` | `MOVES` chính là bảng trong tài liệu, chép nguyên văn. Đọc `transition()` từ trên xuống: tra bảng → các điều kiện chặn (guards) → đổi trạng thái → hiệu ứng phụ (effects) → ghi lịch sử → phát đúng một sự kiện. Sau đó đọc `_effects()`: mỗi trạng thái đích tác động thế nào lên allocation và bộ hẹn giờ. `check_in_window()`, `cancel_deadline()`: các giá trị chính sách tính bằng giây. |
| `modules/booking/migrations/0003_db_rules.py` | Cột sinh tự động `during` và ràng buộc loại trừ (exclusion constraint): dòng duy nhất khiến việc đặt trùng là bất khả thi. |
| `tests/test_lifecycle.py` | Cách 90 ca test được sinh ra từ `MOVES`; nửa "mọi bước chuyển khác đều trả 409". |

Tự kiểm tra: gọi tên hàm duy nhất được ghi vào `bookings.status`, và ba thứ nó luôn ghi kèm.

## Chặng 3: pipeline (chuỗi xử lý đặt chỗ) (20 phút)

| File | Cần để ý |
| --- | --- |
| `../../docs/domain/booking.md` (mục "The pipeline") | Bảy bước, và câu "bước 1–6 chỉ quyết định, không ghi gì". |
| `modules/booking/service.py` | `BookingRequest`, `Evaluation`, `evaluate()`: tìm từng bước và module mà nó gọi. `create_booking()`: bước 7 bắt đầu ở đâu, thao tác insert allocation và `SlotTaken`, `start_payment`, lời gọi `transition()` và nó dùng bước chuyển nào. `preview_booking()`: nó thêm vào được bao nhiêu (rất ít). Sau đó là các hành động (`approve` … `cancel`, `complete`, `mark_no_show`) và phía thanh toán (`mark_paid`, `apply_payment_webhook`, `receive_payment_webhook`, `run_timer`). |
| `modules/booking/serializers.py` | `CreateBookingRequest.create()`: request được đổi thành lệnh `BookingRequest` ở đây, không phải trong view. `BookingListQuery`: bộ lọc (filter) của danh sách được kiểm tra hình dạng ở đây. |
| `modules/booking/presenters.py` | `booking_json()`: `history`, `appliedConfig` và `payment` đến từ đâu. `present_bookings()`: dựng cả một trang. |
| `tests/test_bookings.py`, `tests/test_concurrency.py` | Test tranh chấp (race): hai luồng, một slot, và biến thể deadlock (khóa chết). |

## Chặng 4: các engine mà pipeline gọi (30 phút)

Đọc từng engine từ file thuần (pure, không dùng ORM) tới service của nó.

| Engine | File thuần | Rồi đọc | Câu hỏi |
| --- | --- | --- | --- |
| Trường tùy biến (custom fields) | `modules/config/fields.py` | `config/service.py: validate_values, add_fields, archive_field`; `config/models.py` | Vì sao dùng `pattern` thay vì `format`? `schema_id` của một bản ghi trỏ tới đâu và vì sao không bao giờ đổi? |
| Chính sách và phiên bản (policies and versions) | `modules/config/policy.py` | `config/service.py: publish_body`; `resources/service.py: update_flow_config, restore_policy_version` | `STALE_VERSION` đến từ đâu? Vì sao khôi phục (restore) lại tạo ra một phiên bản mới? |
| Khả dụng (availability) | `modules/availability/service.py: open_intervals, _subtract, free_slots` | `availability/search.py`; `availability/models.py` | Vì sao giờ mở cửa lưu theo giờ địa phương trong khi mọi thứ khác lưu UTC? Vì sao `search.py` nằm ngoài `service.py`? |
| Luật (rules) | `modules/rules/jsonlogic.py`, rồi `rules/engine.py` | `rules/service.py: check_rules, publish, list_rules, create_rule, update_rule, delete_rule`; `rules/references.py`; `docs/examples/rule.json` | "Từ chối thắng cho phép, phạm vi cụ thể thắng" thể hiện trong `evaluate_rules()` ở đâu? Bản vết (trace) được dựng ở đâu? Vì sao một luật có thể bật thanh toán nhưng không bao giờ tắt được? Vì sao sửa từng luật vẫn phát hành ra cả bộ luật phiên bản kế tiếp? |
| Thanh toán (payments) | `modules/payments/service.py: quote, start_payment, record_webhook, refund_for` | `payments/views.py: PaymentWebhookView` | Vì sao tin nhắn của cổng thanh toán được lưu *trước* khi kiểm tra? Tenant được đặt thế nào cho một request không có JWT? |

## Chặng 5: sự kiện, worker, bộ hẹn giờ (15 phút)

| File | Cần để ý |
| --- | --- |
| `../../docs/domain/events.md` | Vì sao cần outbox (hộp thư sự kiện); câu "bên đăng ký (subscriber) phải chịu được sự kiện trùng lặp". |
| `modules/events/service.py` | `emit_event()` (chạy trong transaction của người gọi), `subscribe`, `list_events`, `relay_batch()` (`SKIP LOCKED`, `processed_events`, thử lại). |
| `modules/events/consumers.py`, `modules/identity/consumers.py` | Một subscriber trông ra sao; vì sao email mời được gửi từ đây chứ không phải từ request. |
| `kernel/jobs.py`, `modules/booking/jobs.py` | `register_job`, `schedule_job`, `cancel_jobs`; mỗi handler là một `transition()` với tư cách `SYSTEM`. |
| `worker/management/commands/run_worker.py` | `run_due_jobs()`: nhận việc, `tenant_scope`, handler, hoàn tất hoặc thử lại. Vòng lặp chính. |
| `tests/test_worker.py`, `tests/test_flow_end.py` | "Giao hai lần, xử lý một lần"; một ca no-show (khách không đến) tự xảy ra. |

## Chặng 6: tenant và con người (15 phút)

| File | Cần để ý |
| --- | --- |
| `kernel/db.py` | Câu SQL mà `enable_rls` sinh ra, đặc biệt `NULLIF(...)` và `FORCE`; `same_tenant_fk`. |
| `infra/postgres/init.sql`, `tests/conftest.py: django_db_setup` | Vì sao role của ứng dụng không được là superuser; test đảm bảo điều đó bằng cách nào. |
| `kernel/tenant_context.py` | `activate_tenant`, `tenant_scope`, `fresh_tenant_context`: `ContextVar` và lỗi từng gặp với nó. |
| `modules/users/service.py` | `resolve_access()`: membership → các quyền được cấp; `user_from_claims()`: ba cách một token được ánh xạ thành user; `invite_member` → `accept_invitation`. `users/constants.py`: các vai trò hệ thống định nghĩa trong code. |
| `modules/users/migrations/0003_own_memberships.py` | Ngoại lệ duy nhất của RLS và khi nào nó áp dụng. |
| `tests/test_auth_and_tenancy.py` | `test_a_request_leaves_no_tenant_behind`. |

## Chặng 7: đăng nhập (10 phút)

| File | Cần để ý |
| --- | --- |
| `modules/identity/service.py` | `login()`: vì sao nó không atomic và nó commit gì trước khi báo lỗi. `refresh()`: thu hồi cả họ token (family) khi phát hiện dùng lại. `issue_link` / `_use_link`: chỉ lưu giá trị băm (hash). `guest()`. |
| `kernel/access.py` | `ThrottledPublicAPIView`: không xác thực, `AllowAny`, phạm vi giới hạn tốc độ `auth` (lớp nền của các view identity). |
| `modules/identity/urls.py` | Hai view nào là `non_atomic_requests` và vì sao. |
| `tests/test_identity.py` | Những test nào cần `transaction=True` và vì sao. |

## Chặng 8: các phần rìa (10 phút)

| File | Cần để ý |
| --- | --- |
| `app/docs.py` | Trang tài liệu phục vụ và từ chối những gì (`_safe_file`); vì sao Swagger nhận một bản sao đã chỉnh của contract. |
| `modules/tenancy/management/commands/seed_demo.py` | Mọi thứ đi qua đúng các hàm service như API; những người dùng mẫu và mật khẩu. |
| `scripts/dev.py`, `infra/compose.yaml`, `infra/compose.dev.yaml`, `.env.example` | Cấu hình đến từng tiến trình thế nào; bản ghi đè cho môi trường local thay đổi gì (gắn mã nguồn, tự tải lại). |
| `Dockerfile`, `pyproject.toml`, `uv.lock` | Image chứa gì và các thư viện được ghim phiên bản thế nào. |
| `.gitlab-ci.yml` | CI chạy những lệnh nào; `python scripts/dev.py check` mô phỏng lại đúng các lệnh đó. |

## Khi đã đọc xong

Bạn cần trả lời được từ trí nhớ: bốn header mà client có thể gửi và khi nào; thứ tự các bước
kiểm tra của một request; hàm duy nhất ghi trạng thái booking và ba tác dụng phụ của nó; vì sao
đặt trùng là bất khả thi và bên thua nhìn thấy gì; một thay đổi trở thành sự kiện thế nào và
worker giao nó đúng một lần ra sao; vì sao thiếu thiết lập tenant thì trả về rỗng chứ không phải
trả về tất cả; một module được import gì từ module khác.

Sau đó hãy chọn engine mà việc của bạn đụng tới, mở dòng của nó trong [engines.md](engines.md),
và đọc file test của nó trước: các test chính là hành vi bạn phải giữ nguyên.
