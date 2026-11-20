import React from 'react';

export function GuideBanner() {
  return (
    <section className="guide-banner section-wrap">
      <div className="guide-banner-mark">♫</div>
      <div>
        <span className="eyebrow light">KHÔNG CHỈ LÀ MỘT LỊCH TRÌNH</span>
        <h2>Có An, đi đâu cũng có bạn đồng hành.</h2>
        <p>
          Lắng nghe câu chuyện điểm đến. Hỏi điều bạn tò mò.
          <br />
          Hướng dẫn viên ảo luôn sẵn sàng sau khi bạn tạo chuyến đi.
        </p>
      </div>
      <button id="banner-guide" className="button cream">
        Gặp hướng dẫn viên An <span>↗</span>
      </button>
    </section>
  );
}

export function GuidePanel() {
  return (
    <>
      <button
        className="guide-fab"
        id="guide-fab"
        aria-label="Mở hướng dẫn viên ảo"
      >
        <span>♫</span> Trò chuyện với An <span className="online-dot"></span>
      </button>
      <aside
        id="guide-panel"
        className="guide-panel"
        aria-label="Hướng dẫn viên ảo"
        hidden
      >
        <div className="guide-top">
          <div className="avatar">
            A<span className="online-dot"></span>
          </div>
          <div>
            <strong>An · Hướng dẫn viên ảo</strong>
            <small id="guide-status">Bạn đồng hành của bạn</small>
          </div>
          <button id="close-guide" aria-label="Đóng hướng dẫn viên">
            ×
          </button>
        </div>
        <div className="voice-controls">
          <label htmlFor="voice-select">Giọng đọc</label>
          <select id="voice-select">
            <option>Giọng mặc định thiết bị</option>
          </select>
          <label className="checkbox-label">
            <input type="checkbox" id="auto-speak" defaultChecked /> Đọc câu trả
            lời
          </label>
          <button id="stop-speech" title="Dừng đọc">
            ■ Dừng
          </button>
        </div>
        <p id="voice-note" className="voice-note"></p>
        <div
          className="chat-messages"
          id="chat-messages"
          role="log"
          aria-live="polite"
        ></div>
        <div className="quick-questions">
          <button data-question="Gợi ý món ăn địa phương nên thử?">
            Ăn gì ngon?
          </button>
          <button data-question="Cần chuẩn bị gì cho chuyến đi?">
            Mang theo gì?
          </button>
          <button data-question="Giới thiệu hành trình của tôi">
            Giới thiệu tour
          </button>
        </div>
        <form id="chat-form">
          <label className="sr-only" htmlFor="chat-input">
            Câu hỏi cho hướng dẫn viên
          </label>
          <input
            id="chat-input"
            placeholder="Hỏi An về chuyến đi…"
            maxLength="1000"
            autoComplete="off"
          />
          <button
            type="button"
            id="mic-btn"
            aria-label="Nhập câu hỏi bằng giọng nói"
          >
            ♫
          </button>
          <button type="submit" id="chat-send" aria-label="Gửi câu hỏi">
            ↑
          </button>
        </form>
        <p className="chat-footnote">Kiểm tra thông tin trước khi đi.</p>
      </aside>
    </>
  );
}
