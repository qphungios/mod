/* Dùng chung cho /anims và /macdinh (02/12/2026, bản 275). Hoạt ảnh (hồi máu / cửa sổ / lốp xe), Dáng chạy, Nắm đấm mặc định
   và "Tiếng đấm trong trận" của trang Nhân vật đều ghi vào MỘT file optionalab_maxanimation: trong game chỉ file dán sau cùng
   có tác dụng. Hai trang nhớ chung lựa chọn (sessionStorage) để chuyển tab không mất, và tạo một lần ra một file có đủ. */
(function () {
  const KEY = "msff_maxanim";
  const EMPTY = { cure: "", window: "", falling: "", run: "keep", fist: "" };
  MSFF.maxShare = {
    load() {
      try { return { ...EMPTY, ...(JSON.parse(sessionStorage.getItem(KEY) || "{}") || {}) }; } catch { return { ...EMPTY }; }
    },
    save(part) {
      try { sessionStorage.setItem(KEY, JSON.stringify({ ...this.load(), ...part })); } catch { /* chế độ riêng tư: bỏ qua */ }
    },
    // một câu giải thích, dùng ở cả hai trang
    NOTE: "Hoạt ảnh, Dáng chạy, Nắm đấm mặc định và Tiếng đấm trong trận (trang Nhân vật) dùng chung <b>một file</b> trong game. Dán hai file thì <b>file sau đè file trước</b>, nên hãy chọn hết những gì bạn muốn rồi tạo một lần.",
  };
})();
