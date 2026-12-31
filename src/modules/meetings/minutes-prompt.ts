/**
 * Sample prompt for an AI tool (Claude, ChatGPT...), sent with the Word minutes
 * to get Markdown in the structure the app reads (see parseMarkdown).
 * `context` holds the right spelling of names (see buildMinutesContext).
 */
export function buildMinutesPrompt(context: string): string {
  return `Chuyển biên bản họp giao ban (file đính kèm / nội dung bên dưới) sang Markdown theo ĐÚNG cấu trúc sau. Chỉ trả về markdown trong 1 khối code, không giải thích thêm.

\`\`\`markdown
---
title: Giao ban ngày DD/MM/YYYY
date: YYYY-MM-DD HH:mm
chair: <người chủ trì>
---

# <tiêu đề biên bản>

**Thành phần:** <thành phần tham dự>

## Nội dung

### I. <Mảng 1>

- <ý chính, số liệu, ý kiến chỉ đạo>

### II. <Mảng 2>

- ...

## Nhiệm vụ

| Hạng mục | Nội dung chỉ đạo | Đơn vị phụ trách | Thời hạn |
|---|---|---|---|
| <tên ngắn> | <việc cụ thể cần làm> | <phòng/người> | <thời hạn> |

## Cần xác nhận

- "<chữ trong biên bản>": <vì sao chưa chắc, các khả năng>
\`\`\`

Quy tắc:
1. Frontmatter: "date" theo định dạng YYYY-MM-DD HH:mm (không rõ giờ thì 08:00; biên bản không ghi ngày thì để trống). "title" ngắn gọn dạng "Giao ban ngày DD/MM/YYYY".
2. "## Nội dung": tóm tắt theo từng mảng như biên bản, giữ nguyên số liệu, tên người, tên đơn vị, mốc thời gian. Không bịa thêm thông tin.
3. "## Nhiệm vụ": bảng đúng 4 cột như trên, mỗi dòng là 1 việc cụ thể cần giao.
   - Biên bản có sẵn bảng tổng hợp nhiệm vụ thì lấy từ đó, rồi bổ sung các việc được chỉ đạo rõ ràng trong phần nội dung mà bảng còn thiếu.
   - 1 ý chỉ đạo giao cho nhiều việc khác nhau thì tách thành nhiều dòng.
   - "Nội dung chỉ đạo" viết thành câu hành động, bắt đầu bằng động từ (Lập, Hoàn thiện, Làm việc với...).
   - "Thời hạn" ghi đúng như biên bản ("Tuần tới", "Sáng mai", "Tháng 12"...); không có thì để trống.
   - Trong ô KHÔNG dùng ký tự "|" và KHÔNG xuống dòng.
4. Tên riêng (người, phòng ban, công ty, nhà thầu) phải thật chính xác. Đối chiếu từng tên với "Dữ liệu tham chiếu" ở cuối:
   - Biên bản có thể gõ sai hoặc do máy ghi âm nghe nhầm. Tên gần giống về chữ hoặc âm VÀ đúng ngữ cảnh công việc thì sửa theo cách viết trong dữ liệu tham chiếu, rồi ghi lại chỗ đã sửa ở "## Cần xác nhận" (dạng "chữ gốc" → tên đã sửa).
   - Tên nước ngoài hay bị ghi theo âm tiếng Việt, tách thành nhiều chữ hoặc thành từ có nghĩa khác (VD "kai mét trích" là Kitemetric). Gặp chữ lạ hoặc vô nghĩa ở chỗ đáng lẽ là tên, hãy đọc thành tiếng rồi so với từng tên trong dữ liệu tham chiếu và công việc cùng chủ đề. Chưa đủ chắc để sửa thì giữ nguyên, nhưng phải nêu 1-3 tên gần âm nhất ở "## Cần xác nhận".
   - Người: chỉ ghi đủ họ tên khi chắc chắn là ai. Tên gọi bị trùng thì dựa vào họ, tên đệm, chức danh hoặc người phụ trách công việc đó để xác định; vẫn không rõ thì giữ nguyên như biên bản và đưa vào "## Cần xác nhận". Giữ chức danh nếu biên bản có ghi.
   - Phòng ban: "Đơn vị phụ trách" dùng đúng tên trong danh sách phòng ban. Đơn vị không có trong danh sách thì giữ nguyên như biên bản.
   - Công ty, nhà thầu: danh sách được lọc tự động từ nội dung nhân viên gõ nên có thể lẫn từ thường hoặc lỗi chính tả. Có hai cách viết gần giống nhau thì không tự chọn: giữ như biên bản và đưa vào "## Cần xác nhận".
   - Tên không có trong dữ liệu tham chiếu thì giữ nguyên, không đổi sang tên khác, và đưa vào "## Cần xác nhận".
   - Chữ viết tắt không chắc nghĩa thì giữ nguyên, không tự diễn giải.
5. Dữ liệu tham chiếu CHỈ dùng để viết đúng tên. Không đưa vào biên bản người, công việc, số liệu hay thời hạn mà cuộc họp không nhắc tới.
6. "## Cần xác nhận": không có gì cần xác nhận thì bỏ hẳn mục này.

## Dữ liệu tham chiếu

${context}

## Biên bản cần chuyển

(file đính kèm, hoặc nội dung dán bên dưới)
`;
}
