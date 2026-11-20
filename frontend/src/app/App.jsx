import React from 'react';
import { AccountDialogs, useAccount } from '../features/account/AccountDialogs.jsx';
import { Destinations, Hero, ProvinceTours } from '../features/destinations/DestinationSections.jsx';
import { GuideBanner, GuidePanel } from '../features/guide/GuidePanel.jsx';
import { Planner } from '../features/planner/Planner.jsx';
import { TripDialogs } from '../features/trips/TripDialogs.jsx';

function Header() {
  const user = useAccount();
  return (
    <header className="header">
      <a className="brand" href="/" aria-label="Vietjourney trang chủ">
        <span className="brand-icon">✳</span> vietjourney
        <span className="brand-dot">.</span>
      </a>
      <nav aria-label="Điều hướng chính">
        <a href="#destinations">Khám phá</a>
        <a href="#planner">Thiết kế chuyến đi</a>
        <button
          id="saved-btn"
          className="nav-button saved-nav"
          onClick={() =>
            window.dispatchEvent(new Event('vietjourney:show-saved'))
          }
        >
          Chuyến đi đã lưu{' '}
        </button>
        <button
          type="button"
          id="account-button"
          className="account-button"
          onClick={() =>
            window.dispatchEvent(new Event('vietjourney:show-account'))
          }
        >
          {user ? 'Tài khoản' : 'Đăng nhập'}
        </button>
      </nav>
      <a className="nav-cta" href="#planner">
        Bắt đầu hành trình <span>↗</span>
      </a>
    </header>
  );
}

export function App() {
  return (
    <>
      <a className="skip-link" href="#planner">
        Đến phần thiết kế chuyến đi
      </a>
      <Header />
      <main>
        <Hero />
        <div className="promise-strip">
          <span>✦ Lịch trình dành riêng cho bạn</span>
          <span>◷ Linh hoạt theo ngân sách</span>
          <span>♫ Hướng dẫn viên bằng giọng nói</span>
          <span>✓ Xem và duyệt trước khi thay đổi</span>
        </div>

        <Planner />

        <Destinations />
        <ProvinceTours />
        <GuideBanner />
      </main>
      <div className="mobile-jump">
        <a href="#planner">⌖ Thiết kế</a>
        <a href="#result-panel">✦ Lịch trình</a>
        <button type="button" id="mobile-guide">
          ♫ Hỏi An
        </button>
      </div>
      <footer className="footer section-wrap">
        <a className="brand" href="/">
          ✳ vietjourney.
        </a>
        <span>Khám phá Việt Nam, theo cách của bạn.</span>
        <small>AI Tourism · Được vận hành bằng n8n</small>
      </footer>
      <GuidePanel />
      <TripDialogs />
      <AccountDialogs />
      <div id="toast" role="status" hidden></div>
    </>
  );
}
