import React from 'react';

export function TripDialogs() {
  return (
    <>
      <dialog id="ticket-dialog">
        <div className="dialog-heading">
          <h2>Chỉnh dự toán vé</h2>
          <button id="close-ticket" type="button" aria-label="Đóng">
            ×
          </button>
        </div>
        <form id="ticket-form">
          <label htmlFor="ticket-arrival">Khứ hồi · đ/người</label>
          <input
            id="ticket-arrival"
            type="number"
            min="0"
            max="100000000"
            step="1000"
            required
          />
          <label className="checkbox-label">
            <input id="ticket-known" type="checkbox" /> Đã xác nhận vé khứ hồi /
            không cần mua vé
          </label>
          <label htmlFor="ticket-activities">
            Dự trù trải nghiệm · đ/người/ngày
          </label>
          <input
            id="ticket-activities"
            type="number"
            min="0"
            max="100000000"
            step="1000"
            required
          />
          <p>
            Khoản dự trù không cộng trùng với vé trong lịch trình. Nhập 0 nếu
            không cần dự trù.
          </p>
          <p id="ticket-feedback" role="status"></p>
          <button type="submit" id="ticket-preview">
            Xem đề xuất
          </button>
        </form>
      </dialog>
      <dialog id="email-dialog" aria-labelledby="email-title">
        <div className="dialog-heading">
          <h2 id="email-title">Gửi lịch trình hiện tại</h2>
          <button type="button" id="close-email" aria-label="Đóng">
            ×
          </button>
        </div>
        <p id="email-preview"></p>
        <form id="email-current-form">
          <p id="email-feedback" role="status" aria-live="polite"></p>
          <button id="confirm-email" type="submit">
            Gửi bản này qua email
          </button>
        </form>
      </dialog>
    </>
  );
}
