import React from 'react';

export function Hero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-shade"></div>
      <div className="hero-content">
        <span className="eyebrow light">
          <span className="tiny-spark">✦</span> KHÁM PHÁ VIỆT NAM CÙNG AI
        </span>
        <h1 id="hero-title">
          Đi theo cách
          <br />
          <em>của riêng bạn.</em>
        </h1>
        <p>
          Một lịch trình vừa đủ khám phá, vừa đủ thảnh thơi.
          <br />
          Bắt đầu từ nơi bạn muốn đến, cùng những điều bạn yêu.
        </p>
        <a href="#planner" className="button cream">
          Thiết kế chuyến đi của tôi <span>↗</span>
        </a>
        <div className="hero-caption">
          <span className="pin">⌖</span> TRÀNG AN, NINH BÌNH{' '}
          <span className="caption-line"></span> Vẻ đẹp di sản Việt Nam
        </div>
      </div>
      <div className="hero-preview" aria-label="Cảm hứng hành trình">
        <span className="preview-kicker">MỘT CHÚT CẢM HỨNG</span>
        <div className="preview-line">
          <span className="preview-icon">⌖</span>
          <div>
            <strong>Ninh Bình</strong>
            <small>Núi non, di sản và những ngày chậm</small>
          </div>
          <span className="preview-arrow">↗</span>
        </div>
        <div className="preview-divider"></div>
        <div className="preview-stops">
          <span>
            <i></i>Chèo thuyền giữa Tràng An
          </span>
          <span>
            <i></i>Ngắm hoàng hôn ở Hang Múa
          </span>
          <span>
            <i></i>Thử món ngon địa phương
          </span>
        </div>
        <button type="button" className="preview-start" id="hero-preset">
          Lên kế hoạch cho Ninh Bình <span>→</span>
        </button>
        <small className="preview-caption">
          Gợi ý cảm hứng · lịch trình sẽ được tạo theo lựa chọn của bạn
        </small>
      </div>
      <div className="hero-note">
        <span>01 / 06</span>
        <p>
          Đi xa hơn.
          <br />
          Chạm sâu hơn.
        </p>
      </div>
    </section>
  );
}

export function Destinations() {
  return (
    <section className="destinations section-wrap" id="destinations">
      <div className="section-heading">
        <div>
          <span className="eyebrow">ĐI ĐỂ THẤY, ĐI ĐỂ YÊU</span>
          <h2>Một Việt Nam, muôn cảm hứng.</h2>
        </div>
        <span className="subtle">Chọn điểm đến để bắt đầu ↗</span>
      </div>
      <div className="destination-grid">
        <button className="destination-card" data-destination="Ninh Bình">
          <img
            src="https://images.unsplash.com/photo-1528127269322-539801943592?w=720&auto=format&fit=crop&q=85"
            alt="Núi đá vôi và mặt nước xanh tại Việt Nam"
            loading="lazy"
          />
          <span className="destination-overlay">
            <small>DI SẢN & THIÊN NHIÊN</small>
            <strong>
              Ninh Bình <span>↗</span>
            </strong>
            <span>Nơi bình yên len giữa núi non</span>
          </span>
        </button>
        <button className="destination-card" data-destination="Hội An">
          <img
            src="https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?w=720&auto=format&fit=crop&q=85"
            alt="Khung cảnh phố Hội An"
            loading="lazy"
          />
          <span className="destination-overlay">
            <small>PHỐ CỔ & VĂN HÓA</small>
            <strong>
              Hội An <span>↗</span>
            </strong>
            <span>Chậm một nhịp, thương một miền</span>
          </span>
        </button>
        <button className="destination-card" data-destination="Đà Lạt">
          <img
            src="https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=720&auto=format&fit=crop&q=85"
            alt="Núi rừng, ảnh minh họa du lịch vùng cao"
            loading="lazy"
          />
          <span className="destination-overlay">
            <small>CAO NGUYÊN & NGHỈ DƯỠNG</small>
            <strong>
              Đà Lạt <span>↗</span>
            </strong>
            <span>Một cuộc hẹn với những ngày xanh</span>
          </span>
        </button>
      </div>
      <p className="image-note">Ảnh mang tính minh họa · Unsplash</p>
    </section>
  );
}

export function ProvinceTours() {
  return (
    <section
      className="province-tours section-wrap"
      aria-labelledby="province-title"
    >
      <div className="section-heading">
        <div>
          <span className="eyebrow">THÊM 15 HÀNH TRÌNH</span>
          <h2 id="province-title">Một điểm đến mới, một câu chuyện mới.</h2>
        </div>
      </div>
      <p className="province-note">
        Chọn tour để điền thông tin. Chỉnh ngày đi, ngân sách và sở thích, rồi
        tạo lịch trình demo hoặc AI.
      </p>
      <div className="province-grid">
        <button
          type="button"
          className="province-card"
          data-preset="province-ha-noi"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Hà Nội</strong>
          <span>Phố cổ & di sản</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-tp-ho-chi-minh"
        >
          <span className="province-region">
            MIỀN NAM <span>↗</span>
          </span>
          <strong>TP. Hồ Chí Minh</strong>
          <span>Nhịp sống Sài Gòn</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-hue"
        >
          <span className="province-region">
            MIỀN TRUNG <span>↗</span>
          </span>
          <strong>Huế</strong>
          <span>Cố đô & sông Hương</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-hai-phong"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Hải Phòng</strong>
          <span>Cát Bà & Lan Hạ</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-lao-cai"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Lào Cai</strong>
          <span>Sa Pa & bản làng</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-tuyen-quang"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Tuyên Quang</strong>
          <span>Hà Giang & cao nguyên đá</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-cao-bang"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Cao Bằng</strong>
          <span>Thác nước & non xanh</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-thanh-hoa"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Thanh Hóa</strong>
          <span>Pù Luông xanh</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-khanh-hoa"
        >
          <span className="province-region">
            MIỀN TRUNG <span>↗</span>
          </span>
          <strong>Khánh Hòa</strong>
          <span>Nha Trang & biển xanh</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-gia-lai"
        >
          <span className="province-region">
            MIỀN TRUNG <span>↗</span>
          </span>
          <strong>Gia Lai</strong>
          <span>Quy Nhơn & duyên hải</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-quang-tri"
        >
          <span className="province-region">
            MIỀN TRUNG <span>↗</span>
          </span>
          <strong>Quảng Trị</strong>
          <span>Phong Nha & hang động</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-phu-tho"
        >
          <span className="province-region">
            MIỀN BẮC <span>↗</span>
          </span>
          <strong>Phú Thọ</strong>
          <span>Mai Châu & nhà sàn</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-dak-lak"
        >
          <span className="province-region">
            MIỀN TRUNG <span>↗</span>
          </span>
          <strong>Đắk Lắk</strong>
          <span>Cà phê & đại ngàn</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-tay-ninh"
        >
          <span className="province-region">
            MIỀN NAM <span>↗</span>
          </span>
          <strong>Tây Ninh</strong>
          <span>Núi Bà Đen & văn hóa</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
        <button
          type="button"
          className="province-card"
          data-preset="province-can-tho"
        >
          <span className="province-region">
            MIỀN NAM <span>↗</span>
          </span>
          <strong>Cần Thơ</strong>
          <span>Chợ nổi & miệt vườn</span>
          <small>3 ngày · 2 người · Mẫu tham khảo</small>
        </button>
      </div>
      <p className="image-note">
        Tên tỉnh/thành hiện hành · Tour tập trung vào cụm điểm ghi trên thẻ.
        Ngân sách 10 triệu là giả định cho cả nhóm, không phải báo giá.
      </p>
    </section>
  );
}
