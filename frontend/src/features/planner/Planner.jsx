import React from 'react';
import { useAccount } from '../account/AccountDialogs.jsx';

function AccountHint() {
  const user = useAccount();
  return (
    <p className="account-hint" id="account-status">
      {user
        ? 'Đã đăng nhập · ' + (user.displayName || user.email || 'Người dùng')
        : 'Đăng nhập để lưu và đồng bộ tour'}
    </p>
  );
}

export function Planner() {
  return (
    <section className="planner-section section-wrap" id="planner">
      <div className="section-heading">
        <div>
          <span className="eyebrow">HÀNH TRÌNH BẮT ĐẦU TỪ ĐÂY</span>
          <h2>Bạn muốn đi đâu tiếp theo?</h2>
        </div>
        <p>
          Một vài sở thích. Một chút cảm hứng.
          <br />
          Phần còn lại, để Vietjourney lo.
        </p>
      </div>
      <div
        className="studio-presets"
        aria-label="Chọn nhanh phong cách chuyến đi"
      >
        <span>Bắt đầu với một ý tưởng</span>
        <button type="button" data-preset="weekend">
          <b>↗</b>
          <span>
            Trốn phố cuối tuần<small>2 người · 3 ngày · Ninh Bình</small>
          </span>
        </button>
        <button type="button" data-preset="family">
          <b>☀</b>
          <span>
            Cả nhà cùng đi<small>4 người · 4 ngày · Đà Nẵng</small>
          </span>
        </button>
        <button type="button" data-preset="food">
          <b>♧</b>
          <span>
            Hẹn với phố cổ<small>2 người · 3 ngày · Hội An</small>
          </span>
        </button>
      </div>
      <div className="studio-summary" aria-label="Tóm tắt lựa chọn">
        <div>
          <span className="summary-dot"></span>
          <strong id="summary-destination">Đà Nẵng</strong>
          <span id="summary-duration">3 ngày · 2 người</span>
        </div>
        <span id="summary-budget">Ngân sách 8.000.000 đ</span>
        <a href="#planner">Chỉnh thông tin ↗</a>
      </div>
      <div className="workspace">
        <form id="trip-form" className="planner-card">
          <div className="card-heading">
            <span className="step-number">01</span>
            <h3>Chuyến đi của bạn</h3>
            <span className="small-tag">CÁ NHÂN HÓA</span>
          </div>
          <div className="planner-voice">
            <div>
              <strong>Nói cho chúng mình nghe</strong>
              <small>Nhập ý tưởng bằng giọng nói, kiểm tra rồi áp dụng.</small>
            </div>
            <button
              type="button"
              id="planner-mic"
              aria-label="Nhập ý tưởng chuyến đi bằng giọng nói"
              aria-pressed="false"
            >
              ♫
            </button>
          </div>
          <details id="voice-review" className="voice-review">
            <summary>Ý tưởng chuyến đi</summary>
            <label htmlFor="planner-transcript" className="sr-only">
              Nội dung ý tưởng
            </label>
            <textarea
              id="planner-transcript"
              rows="3"
              maxLength="1000"
              placeholder="Ví dụ: Đi Hội An 3 ngày, 2 người, ngân sách 8 triệu"
            ></textarea>
            <button type="button" id="apply-voice">
              Áp dụng thông tin nhận được
            </button>
            <p id="planner-voice-note" role="status">
              Có thể nhập trực tiếp nếu trình duyệt chưa hỗ trợ micro.
            </p>
          </details>
          <label htmlFor="destination">
            Điểm đến{' '}
            <span className="field-hint">Bạn đang nghĩ đến nơi nào?</span>
          </label>
          <div className="select-wrap">
            <span>⌖</span>
            <select id="destination" name="destination">
              <option>Đà Nẵng</option>
              <option>Ninh Bình</option>
              <option>Đà Lạt</option>
              <option>Phú Quốc</option>
              <option>Hạ Long</option>
              <option>Hội An</option>
              <optgroup label="Miền Bắc">
                <option value="Hà Nội">Hà Nội · Phố cổ & di sản</option>
                <option value="Hải Phòng">Hải Phòng · Cát Bà & Lan Hạ</option>
                <option value="Lào Cai">Lào Cai · Sa Pa & bản làng</option>
                <option value="Tuyên Quang">
                  Tuyên Quang · Hà Giang & cao nguyên đá
                </option>
                <option value="Cao Bằng">
                  Cao Bằng · Thác nước & non xanh
                </option>
                <option value="Thanh Hóa">Thanh Hóa · Pù Luông xanh</option>
                <option value="Phú Thọ">Phú Thọ · Mai Châu & nhà sàn</option>
              </optgroup>
              <optgroup label="Miền Trung">
                <option value="Huế">Huế · Cố đô & sông Hương</option>
                <option value="Khánh Hòa">
                  Khánh Hòa · Nha Trang & biển xanh
                </option>
                <option value="Gia Lai">Gia Lai · Quy Nhơn & duyên hải</option>
                <option value="Quảng Trị">
                  Quảng Trị · Phong Nha & hang động
                </option>
                <option value="Đắk Lắk">Đắk Lắk · Cà phê & đại ngàn</option>
              </optgroup>
              <optgroup label="Miền Nam">
                <option value="TP. Hồ Chí Minh">
                  TP. Hồ Chí Minh · Nhịp sống Sài Gòn
                </option>
                <option value="Tây Ninh">
                  Tây Ninh · Núi Bà Đen & văn hóa
                </option>
                <option value="Cần Thơ">Cần Thơ · Chợ nổi & miệt vườn</option>
              </optgroup>
            </select>
          </div>
          <div className="form-grid">
            <div>
              <label htmlFor="startDate">Ngày khởi hành</label>
              <input id="startDate" name="startDate" type="date" />
            </div>
            <div>
              <label htmlFor="days">Số ngày</label>
              <select defaultValue="3" id="days" name="days">
                <option value="2">2 ngày 1 đêm</option>
                <option value="3">3 ngày 2 đêm</option>
                <option value="4">4 ngày 3 đêm</option>
                <option value="5">5 ngày 4 đêm</option>
                <option value="7">7 ngày 6 đêm</option>
                <option value="10">10 ngày 9 đêm</option>
                <option value="14">14 ngày 13 đêm</option>
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div>
              <label htmlFor="people">Số người</label>
              <select defaultValue="2" id="people" name="people">
                <option value="1">1 người</option>
                <option value="2">2 người</option>
                <option value="3">3 người</option>
                <option value="4">4 người</option>
                <option value="6">6 người</option>
                <option value="10">10 người</option>
                <option value="20">20 người</option>
              </select>
            </div>
            <div>
              <label htmlFor="transport">Di chuyển tại điểm đến</label>
              <select id="transport" name="transport">
                <option>Ô tô</option>
                <option>Xe máy</option>
                <option>Taxi / xe công nghệ</option>
                <option>Phương tiện công cộng</option>
              </select>
            </div>
          </div>
          <div className="budget-label">
            <label htmlFor="budget">Ngân sách cả nhóm</label>
            <output id="budget-value" htmlFor="budget">
              8.000.000 đ
            </output>
          </div>
          <input
            id="budget"
            name="budget"
            type="range"
            min="500000"
            max="50000000"
            step="500000"
            defaultValue="8000000"
          />
          <div className="range-labels">
            <span>500 nghìn</span>
            <span>50 triệu</span>
          </div>
          <details className="budget-settings">
            <summary>
              Dự toán đầy đủ <span>Đơn giá có thể điều chỉnh</span>
            </summary>
            <label htmlFor="origin">Điểm xuất phát</label>
            <input
              id="origin"
              name="origin"
              placeholder="Ví dụ: Hà Nội"
              maxLength="80"
            />
            <label htmlFor="arrivalPerPerson">
              Vé khứ hồi đến điểm đến · đ/người
            </label>
            <input
              id="arrivalPerPerson"
              name="arrivalPerPerson"
              type="number"
              min="0"
              max="100000000"
              step="1000"
              defaultValue="1500000"
            />
            <p className="form-footnote">
              Tạm dự trù 1,5 triệu/người; sửa theo điểm xuất phát và báo giá
              thực tế. Nhập 0 nếu không cần mua vé.
            </p>
            <label className="checkbox-label settings-check">
              <input id="arrivalKnown" name="arrivalKnown" type="checkbox" /> Đã
              nhập đủ vé khứ hồi (hoặc không cần mua vé)
            </label>
            <div className="form-grid">
              <div>
                <label htmlFor="roomPerNight">Phòng · đ/phòng/đêm</label>
                <input
                  id="roomPerNight"
                  name="roomPerNight"
                  type="number"
                  min="0"
                  max="100000000"
                  step="1000"
                  defaultValue="600000"
                />
              </div>
              <div>
                <label htmlFor="peoplePerRoom">Người/phòng</label>
                <select
                  defaultValue="2"
                  id="peoplePerRoom"
                  name="peoplePerRoom"
                >
                  <option value="1">1 người</option>
                  <option value="2">2 người</option>
                  <option value="3">3 người</option>
                  <option value="4">4 người</option>
                  <option value="6">6 người</option>
                </select>
              </div>
            </div>
            <label className="checkbox-label settings-check">
              <input
                id="accommodationIncluded"
                name="accommodationIncluded"
                type="checkbox"
              />{' '}
              Đã có chỗ ở · không cộng tiền phòng
            </label>
            <div className="form-grid">
              <div>
                <label htmlFor="foodPerPersonDay">Ăn · đ/người/ngày</label>
                <input
                  id="foodPerPersonDay"
                  name="foodPerPersonDay"
                  type="number"
                  min="1000"
                  max="100000000"
                  step="1000"
                  defaultValue="200000"
                />
              </div>
              <div>
                <label htmlFor="localTransportPerDay">
                  Di chuyển · đ/nhóm/ngày
                </label>
                <input
                  id="localTransportPerDay"
                  name="localTransportPerDay"
                  type="number"
                  min="0"
                  max="100000000"
                  step="1000"
                  defaultValue="300000"
                />
              </div>
            </div>
            <label htmlFor="activitiesPerPersonDay">
              Dự trù vé / trải nghiệm · đ/người/ngày
            </label>
            <input
              id="activitiesPerPersonDay"
              name="activitiesPerPersonDay"
              type="number"
              min="0"
              max="100000000"
              step="1000"
              defaultValue="150000"
            />
            <p className="form-footnote">
              Tạm dự trù 150.000đ/người/ngày. Tổng dùng mức cao hơn giữa khoản
              này và vé trong lịch trình, không cộng trùng. Có thể nhập 0 nếu
              không cần dự trù.
            </p>
            <label htmlFor="reservePercent">Dự phòng · % ngân sách</label>
            <input
              id="reservePercent"
              name="reservePercent"
              type="number"
              min="0"
              max="30"
              defaultValue="10"
            />
            <div
              className="budget-preview"
              id="budget-preview"
              aria-live="polite"
            ></div>
            <p className="form-footnote">
              Mức mặc định là giả định lập kế hoạch, không phải giá lấy từ nguồn
              du lịch.
            </p>
          </details>
          <div className="planner-section-divider">
            <span>02</span> Trải nghiệm yêu thích
          </div>
          <fieldset>
            <legend>Điều làm bạn hào hứng</legend>
            <div className="interest-chips">
              <label>
                <input
                  type="checkbox"
                  name="interests"
                  value="Thiên nhiên"
                  defaultChecked
                />
                <span>❋ Thiên nhiên</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  name="interests"
                  value="Ẩm thực"
                  defaultChecked
                />
                <span>♧ Ẩm thực</span>
              </label>
              <label>
                <input type="checkbox" name="interests" value="Văn hóa" />
                <span>⌂ Văn hóa</span>
              </label>
              <label>
                <input type="checkbox" name="interests" value="Nghỉ dưỡng" />
                <span>☀ Nghỉ dưỡng</span>
              </label>
              <label>
                <input type="checkbox" name="interests" value="Khám phá" />
                <span>⌖ Khám phá</span>
              </label>
              <label>
                <input type="checkbox" name="interests" value="Chụp ảnh" />
                <span>▣ Chụp ảnh</span>
              </label>
            </div>
          </fieldset>
          <label htmlFor="pace">Nhịp độ hành trình</label>
          <select defaultValue="Cân bằng" id="pace" name="pace">
            <option>Thư thả</option>
            <option>Cân bằng</option>
            <option>Năng động</option>
          </select>
          <div className="planner-section-divider">
            <span>03</span> Hoàn tất & nhận lịch trình
          </div>
          <div className="email-row">
            <label className="checkbox-label">
              <input type="checkbox" id="sendEmail" name="sendEmail" disabled /> Gửi lịch
              trình đến email của tài khoản
            </label>
            <small id="email-availability">Email chưa được cấu hình. Bạn có thể tải lịch trình sau khi tạo.</small>
            <small id="email-test-mode" hidden>Email thử nghiệm sẽ xuất hiện trong <a href="http://localhost:8025/" target="_blank" rel="noopener noreferrer">hộp thư Mailpit</a>.</small>
          </div>
          <div
            id="planner-feedback"
            className="planner-feedback"
            role="status"
            hidden
          ></div>
          <button type="submit" id="generate-btn" className="button green full">
            ✦ Tạo lịch trình bằng AI <span>↗</span>
          </button>
          <AccountHint />
          <div className="mode-row">
            <label className="checkbox-label">
              <input type="checkbox" id="demo-mode" defaultChecked /> Chế độ
              demo
            </label>
            <span id="connection-status">Đang kiểm tra kết nối…</span>
          </div>
          <div className="draft-tools">
            <span id="draft-status">Lựa chọn được lưu trên trình duyệt</span>
            <button type="button" id="restore-draft" hidden>
              Khôi phục
            </button>
            <button type="button" id="clear-draft">
              Xóa nháp
            </button>
          </div>
          <p className="form-footnote">
            Chi phí là dự toán. Vé đến điểm đến cần được nhập và xác nhận.
          </p>
        </form>

        <section
          className="result-panel"
          aria-labelledby="result-title"
          aria-live="polite"
          aria-busy="false"
          id="result-panel"
        >
          <div className="empty-state" id="empty-state">
            <div className="empty-visual">
              <span className="orbit orbit-one"></span>
              <span className="orbit orbit-two"></span>
              <span className="compass">✳</span>
              <span className="float-star">✦</span>
            </div>
            <span className="eyebrow">DÀNH RIÊNG CHO BẠN</span>
            <h3 id="result-title">
              Một chuyến đi đáng nhớ
              <br />
              đang chờ được viết nên.
            </h3>
            <p>
              Chọn điểm đến và những điều bạn yêu thích.
              <br />
              Chúng mình sẽ kết nối thành một hành trình.
            </p>
            <div className="result-roadmap">
              <span>
                <b>01</b> Chọn điểm đến
              </span>
              <span>
                <b>02</b> Thêm sở thích
              </span>
              <span>
                <b>03</b> Nhận hành trình
              </span>
            </div>
            <div className="empty-features">
              <span>⌖ Lộ trình từng ngày</span>
              <span>◷ Chi phí minh bạch</span>
              <span>♫ Bạn đồng hành ảo</span>
            </div>
            <div className="inspiration-note">
              <span>“</span>
              <p>
                Không cần đi thật xa.
                <br />
                Chỉ cần đi theo cách của bạn.
              </p>
            </div>
          </div>
          <div id="loading-state" className="loading-state" hidden>
            <div className="loader"></div>
            <h3>Đang viết câu chuyện của bạn…</h3>
            <p id="loading-label">Kết nối những điểm đến phù hợp</p>
            <div className="loading-steps">
              <span>01 Sở thích</span>
              <span>02 Ngân sách</span>
              <span>03 Lịch trình</span>
            </div>
          </div>
          <div id="trip-result" hidden />
        </section>
      </div>
    </section>
  );
}
