import React, { Fragment, lazy, Suspense, useMemo, useState } from 'react';
import { money } from './trip-utils.js';
import { balanceTrip, getContext } from './tour-engine.js';
import './day-map.css';
import { activityVenue, hasCoordinates, mapsUrl } from './venue-details.js';

const DayMap = lazy(() => import('./DayMap.jsx').then(module => ({ default: module.DayMap })));

export const budgetNames = {
  arrival: 'Vé khứ hồi',
  accommodation: 'Lưu trú',
  food: 'Ăn uống',
  transport: 'Di chuyển tại chỗ',
  activities: 'Vé / trải nghiệm',
  reserve: 'Dự phòng',
};

const emailLabels = {
  sent: '✓ Đã gửi lịch trình qua email.',
  failed: 'Không gửi được email. Bạn có thể tải lịch trình.',
  not_requested: 'Bạn chưa yêu cầu gửi email.',
  demo: 'Demo không gửi email.',
  unknown:
    'Tour đã lưu. Hãy kiểm tra hộp thư để xác nhận kết quả email.',
};

const menuLookupMessages = {
  not_configured: 'Tra cứu GrabFood chưa được cấu hình. Giá từ thực đơn có sẵn vẫn hiển thị.',
  unavailable: 'Nguồn GrabFood tạm thời chưa phản hồi. Những bữa thiếu giá dùng dự toán.',
  no_results: 'Lượt tra cứu GrabFood chưa tìm được thực đơn phù hợp với khu vực đã chọn.',
};

function VenueDetails({ venue }) {
  const prices = venue.prices || [];
  const isRestaurant = venue.category === 'food';
  const priceHint = venue.category === 'accommodation'
    ? 'Giá phòng phụ thuộc ngày nhận phòng và loại phòng.'
    : 'Chưa có giá niêm yết được đối chiếu.';
  const priceList = (
    <ul>
      {prices.map((price) => (
        <li key={price.label + '-' + price.amount + '-' + price.unit}>
          {price.label} · <strong>{money(price.amount)}</strong>/{price.unit}
          {!isRestaurant && <> · <a href={price.sourceUrl} target="_blank" rel="noopener noreferrer">Giá niêm yết ↗</a></>}
          {price.effectiveFrom && ' · Áp dụng từ ' + price.effectiveFrom.split('-').reverse().join('/')}
          {!isRestaurant && price.checkedAt && ' · Đối chiếu ' + price.checkedAt.split('-').reverse().join('/')}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="trip-venue">
      <strong>{venue.suggested ? 'Gợi ý địa điểm · ' : ''}{venue.name}</strong>
      <span>{venue.address}</span>
      {prices.length === 0 ? <span>{priceHint}</span> : isRestaurant ? (
        <details className="trip-menu">
          <summary>Giá từng món · {prices.length} lựa chọn</summary>
          {priceList}
          <div>{venue.priceNote || 'Giá theo thực đơn tại thời điểm đối chiếu.'}</div>
          <a href={prices[0].sourceUrl} target="_blank" rel="noopener noreferrer">
            {venue.priceType === 'delivery' ? 'Thực đơn GrabFood ↗' : 'Thực đơn nhà hàng ↗'}
          </a>
          {prices[0].checkedAt && ' · Đối chiếu ' + prices[0].checkedAt.split('-').reverse().join('/')}
        </details>
      ) : priceList}
      {venue.sourceUrl && (
        <a href={venue.sourceUrl} target="_blank" rel="noopener noreferrer">
          {venue.category === 'accommodation' ? 'Kiểm tra giá phòng theo ngày ↗' : 'Nguồn địa điểm ↗'}
        </a>
      )}
      {venue.coordinateSourceUrl && venue.coordinateSourceUrl !== venue.sourceUrl && (
        <a href={venue.coordinateSourceUrl} target="_blank" rel="noopener noreferrer">Nguồn tọa độ ↗</a>
      )}
    </div>
  );
}

function Day({ day, trip, print = false }) {
  const sources = getContext(trip.destination).sources;
  const venues = useMemo(() => day.activities.map((activity, index) => ({
    number: index + 1, venue: activityVenue(trip.destination, activity),
  })), [day, trip.destination]);
  return (
    <section className={print ? 'print-day' : undefined}>
      {!print && (
        <Suspense fallback={<p className="trip-map-empty">Đang tải bản đồ…</p>}>
          <DayMap day={day.day} venues={venues} />
        </Suspense>
      )}
      <h4 className="day-title">
        Ngày {day.day} · {day.title}
      </h4>
      <ol className="timeline">
        {day.activities.map((activity, index) => {
          const venue = venues[index].venue;
          const location =
            (activity.location || activity.name) + ' ' + trip.destination;
          const refs = sources.filter((source) =>
            activity.sourceIds?.includes(source.id),
          );
          const meal = activity.mealEstimate;
          const costLabel = meal ? 'Bữa ăn · ' + money(meal.total) + ' cả nhóm' :
            trip.schemaVersion === 3 && activity.category !== 'activities'
              ? 'Trong bảng ngân sách'
              : activity.cost
                ? 'Dự toán ' + money(activity.cost)
                : 'Chưa có dự toán vé';
          return (
            <li key={index}>
              <span className="activity-time">{activity.time}</span>
              <div className="activity-heading">
                <h4>{activity.name}</h4>
                <span>{costLabel}</span>
              </div>
              <p>{activity.description}</p>
              {meal && <p>{meal.quantity} × {money(meal.amount)}/{meal.unit} · {meal.listedAmount
                ? 'Dự toán gồm VAT và phí phục vụ' : meal.priceType === 'delivery' ? 'Giá trên GrabFood' : 'Giá thực đơn'}</p>}
              {venue && <VenueDetails venue={venue} />}
              {!venue && activity.location && activity.location !== activity.name && (
                <div className="trip-venue">Địa điểm trong lịch trình · {activity.location}</div>
              )}
              {!venue && ['accommodation', 'food'].includes(activity.category) && (
                <div className="trip-venue">{activity.category === 'food'
                  ? 'Bữa ăn dùng mức dự trù vì chưa ghép được thực đơn với địa điểm này.'
                  : 'Địa chỉ và giá chỗ ở chờ đối chiếu.'}</div>
              )}
              <a
                className="map-link"
                target="_blank"
                rel="noopener noreferrer"
                href={mapsUrl(venue, location)}
              >
                {hasCoordinates(venue) || venue?.mapUrl ? '⌖ Mở vị trí trên Google Maps ↗' : '⌕ Tìm địa điểm theo tên ↗'}
              </a>
              {trip.schemaVersion === 3 && (
                <div className="activity-sources">
                  {refs.map((source) => (
                    <a
                      key={source.id}
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Nguồn: {source.title} ↗
                    </a>
                  ))}
                  {!refs.length && activity.category === 'activities' && (
                    <span>Chưa đối chiếu nguồn cho hoạt động này</span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Budget({ trip, editTickets }) {
  const audit = trip.budgetAudit;
  const costClass = 'cost-box' + (audit.overBudget ? ' over' : '');
  if (trip.schemaVersion !== 3) {
    const percent = Math.max(
      0,
      Math.min(100, (audit.total / audit.budget) * 100 || 0),
    );
    return (
      <div className={costClass}>
        <div className="cost-box-top">
          <span>Tổng ước tính · cả nhóm</span>
          <strong>{money(audit.total)}</strong>
        </div>
        <div className="cost-track">
          <div style={{ width: percent + '%' }} />
        </div>
        <div className="cost-note">
          {audit.overBudget ? 'Vượt ngân sách ' : 'Còn trong ngân sách '}
          {money(Math.abs(audit.remaining))}
        </div>
        <div className="breakdown">
          {Object.entries(audit.breakdown || {}).map(([key, value]) => (
            <span key={key}>
              {budgetNames[key] || key}: {money(value)}
            </span>
          ))}
        </div>
      </div>
    );
  }

  const { people, days, costSettings: settings } = trip.request;
  const meals = audit.mealBudget;
  const formulas = {
    arrival: money(settings.arrivalPerPerson) + ' × ' + people + ' người',
    accommodation: settings.accommodationIncluded
      ? 'Đã có chỗ ở'
      : money(settings.roomPerNight) +
        ' × ' +
        audit.rooms +
        ' phòng × ' +
        audit.nights +
        ' đêm',
    food: meals ? (
      `${meals.pricedMeals} bữa theo thực đơn (${money(meals.menuTotal)}) + dự trù ${meals.totalMeals - meals.pricedMeals} bữa (${money(meals.remainingEstimate)})`
    ) :
      money(settings.foodPerPersonDay) +
      ' × ' +
      people +
      ' người × ' +
      days +
      ' ngày',
    transport: money(settings.localTransportPerDay) + ' × ' + days + ' ngày',
    activities:
      audit.activityBuffer > 0
        ? 'Vé ' +
          money(audit.activityTickets) +
          ' + dự trù chưa phân bổ ' +
          money(audit.activityBuffer)
        : 'Tổng vé / trải nghiệm trong lịch trình',
    reserve: settings.reservePercent + '% ngân sách · khoản để dành',
  };
  return (
    <div className={costClass}>
      <div className="cost-box-top">
        <span>
          Tổng dự toán gồm dự phòng ·{' '}
          {audit.complete ? 'Đã tính vé khứ hồi' : 'Chưa xác nhận vé khứ hồi'}
        </span>
        <strong>{money(audit.total)}</strong>
      </div>
      <table className="budget-table">
        <thead>
          <tr>
            <th>Khoản chi</th>
            <th>Cách tính</th>
            <th>Cả nhóm</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(audit.breakdown).map(([key, value]) => {
            let amount = money(value);
            if (key === 'arrival' && value === 0 && !settings.arrivalKnown)
              amount = 'Chưa nhập';
            if (key === 'activities' && value === 0) amount = 'Chưa dự trù';
            return (
              <tr key={key}>
                <td>{budgetNames[key]}</td>
                <td>{formulas[key]}</td>
                <td>{amount}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="cost-note">
        Ngân sách ban đầu {money(audit.budget)} · {audit.overBudget ? 'Vượt ' : 'Còn lại '}
        {money(Math.abs(audit.remaining))} · {money(audit.perPerson)}/người · dự
        toán
      </div>
      <button type="button" id="edit-tickets" onClick={editTickets}>
        Chỉnh dự toán vé
      </button>
    </div>
  );
}

function Sources({ destination }) {
  const { sources, places } = getContext(destination);
  return (
    <section className="source-panel">
      <h4>⌖ Dữ liệu điểm đến có nguồn</h4>
      <p>
        Nguồn xác nhận thông tin nền về điểm đến. Giá vé, giờ mở cửa, quãng
        đường và đơn giá dự toán cần kiểm tra riêng.
      </p>
      <div>
        {sources.map((source) => (
          <a
            key={source.id}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {source.title} ↗{' '}
            <small>
              Kiểm tra {source.checkedAt.split('-').reverse().join('/')}
            </small>
          </a>
        ))}
      </div>
      <details>
        <summary>Xem thông tin đã đối chiếu</summary>
        {places.map((place) => (
          <p key={place.id}>
            <strong>{place.name}</strong> · {place.summary}
          </p>
        ))}
      </details>
    </section>
  );
}

export function TripResult({ trip, actions, canUndo, emailBusy, emailEnabled }) {
  const [index, setIndex] = useState(0);
  const { itinerary, budgetAudit } = trip;
  const count = itinerary.days.length;
  const selected = Math.min(index, count - 1);
  const full = trip.schemaVersion === 3;
  const savedTrip = Boolean(trip.tripId && !trip.demo);
  const balance = !full ? null : savedTrip
    ? budgetAudit.overBudget && { message: 'Tính phương án tiết kiệm từ dự toán của bản đang xem.' }
    : balanceTrip(trip);

  function selectDay(target) {
    setIndex(target);
    document
      .getElementById('day-tab-' + target)
      ?.focus({ preventScroll: true });
  }

  function navigate(event) {
    const targets = {
      ArrowRight: (selected + 1) % count,
      ArrowLeft: (selected + count - 1) % count,
      Home: 0,
      End: count - 1,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    selectDay(targets[event.key]);
  }

  return (
    <div className="result-content">
      <div className="result-topline">
        <span className="eyebrow">HÀNH TRÌNH CỦA BẠN</span>
        <span className="result-badge">
          {trip.demo
            ? 'DEMO MINH HỌA'
            : trip.origin === 'imported'
              ? 'TOUR NHẬP TỪ THIẾT BỊ'
              : '✦ TẠO BẰNG AI'}
        </span>
      </div>
      <h3>{itinerary.title}</h3>
      <p className="result-summary">{itinerary.summary}</p>
      <div className="trip-meta">
        <span>⌖ {trip.destination}</span>
        <span>◷ {count} ngày</span>
        <span>♧ {trip.request.people} người</span>
        <span>{trip.request.transport}</span>
        {trip.request.startDate && (
          <span>{trip.request.startDate.split('-').reverse().join('/')}</span>
        )}
      </div>
      <div className="result-actions">
        <button className="primary" id="read-trip" onClick={actions.read}>
          ♫ Nghe An giới thiệu
        </button>
        <button id="save-trip" onClick={actions.save}>
          ♡ Lưu chuyến đi
        </button>
        <button id="download-trip" onClick={actions.download}>
          ↓ Tải lịch trình
        </button>
        <button id="print-trip" onClick={() => window.print()}>
          ▣ In / PDF
        </button>
        {full && (
          <button id="edit-trip" onClick={actions.edit}>
            ✦ Chỉnh qua chat
          </button>
        )}
        {full && canUndo && (
          <button id="undo-trip" onClick={actions.undo}>
            ↶ Hoàn tác
          </button>
        )}
        {full && emailEnabled && !trip.demo && trip.origin === 'ai' && (
          <button
            id="email-current"
            onClick={actions.email}
            disabled={emailBusy}
          >
            ✉ Gửi email bản này
          </button>
        )}
      </div>
      <Budget trip={trip} editTickets={actions.editTickets} />
      {menuLookupMessages[trip.menuLookup] && <p className="cost-note">{menuLookupMessages[trip.menuLookup]}</p>}
      {balance && balance.status !== 'within_budget' && (
        <section className="balance-panel">
          <h4>Cân đối ngân sách</h4>
          <p>{balance.message}</p>
          {balance.proposal && (
            <>
              <p>
                Tiết kiệm dự toán {money(balance.saved)} · Tổng mới{' '}
                {money(balance.proposal.budgetAudit.total)}
              </p>
            </>
          )}
          {(savedTrip || balance.proposal) && (
            <button type="button" onClick={() => actions.balance(balance)}>Xem phương án</button>
          )}
        </section>
      )}
      {!full && (
        <p className="warning-note">
          Dùng workflow v3 để xem ngân sách đầy đủ, nguồn đối chiếu và chỉnh
          tour qua chat.
        </p>
      )}
      <div
        className="day-tabs"
        role="tablist"
        aria-label="Các ngày trong lịch trình"
        onKeyDown={navigate}
      >
        {itinerary.days.map((day, position) => (
          <button
            type="button"
            role="tab"
            aria-selected={position === selected}
            aria-controls="day-content"
            id={'day-tab-' + position}
            tabIndex={position === selected ? 0 : -1}
            key={day.day}
            className={position === selected ? 'active' : ''}
            onClick={() => selectDay(position)}
          >
            Ngày {day.day}
          </button>
        ))}
      </div>
      <div
        id="day-content"
        role="tabpanel"
        aria-labelledby={'day-tab-' + selected}
      >
        <Day day={itinerary.days[selected]} trip={trip} />
      </div>
      <div className="all-print-days">
        {itinerary.days.map((day) => (
          <Day key={day.day} day={day} trip={trip} print />
        ))}
      </div>
      <div className="extras">
        <div>
          <h4>✦ Ghi chú từ An</h4>
          <ul>
            {(itinerary.tips || []).map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>
        <div>
          <h4>✓ Hành lý gợi ý</h4>
          <ul>
            {trip.packing.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
      {full && <Sources destination={trip.destination} />}
      <div className="warning-note">
        {trip.warnings.map((warning, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            {warning}
          </Fragment>
        ))}
      </div>
      <div className="email-status">
        {trip.emailStatus === 'sent' && trip.emailTestMode
          ? <>✓ Thư thử nghiệm đã đến <a href="http://localhost:8025/" target="_blank" rel="noopener noreferrer">hộp thư Mailpit</a>.</>
          : emailLabels[trip.emailStatus] || 'Chưa có trạng thái gửi email.'}
      </div>
    </div>
  );
}
