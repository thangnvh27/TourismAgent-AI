import React, { Fragment, useLayoutEffect, useState } from 'react';
import { money } from '../trips/trip-utils.js';
import { compactAnswer, tripChanges } from './guide-tools.js';

export function ChatMessages({ entries, scroll, speak, toast }) {
  useLayoutEffect(scroll, [entries, scroll]);
  return entries.map((entry) => {
    if (entry.kind === 'proposal')
      return <Proposal key={entry.id} entry={entry} />;
    if (entry.kind === 'sources')
      return (
        <div className="chat-citations" key={entry.id}>
          {entry.sources.map((source) => (
            <a
              key={source.id}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {source.title} ↗
            </a>
          ))}
        </div>
      );
    return <Bubble key={entry.id} entry={entry} speak={speak} toast={toast} />;
  });
}

function Bubble({ entry: { role, text, error }, speak, toast }) {
  const [expanded, setExpanded] = useState(false);
  const reply = role === 'assistant' && !error;
  const answer = reply ? compactAnswer(text) : { preview: text };
  const classes =
    'bubble' + (role === 'user' ? ' user' : '') + (error ? ' error' : '');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast('Đã sao chép câu trả lời.');
    } catch {
      toast('Bạn có thể chọn và sao chép nội dung.');
    }
  }

  return (
    <div className={classes}>
      <div className="bubble-label">{role === 'user' ? 'Bạn' : 'An'}</div>
      <div className="bubble-content">
        {expanded ? answer.full : answer.preview}
      </div>
      {answer.collapsed && (
        <button
          className="answer-more"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Thu gọn' : 'Xem thêm'}
        </button>
      )}
      {reply && (
        <div className="bubble-actions">
          <button type="button" onClick={() => speak(answer.preview)}>
            ♫ Nghe
          </button>
          <button type="button" onClick={copy}>
            Sao chép
          </button>
        </div>
      )}
    </div>
  );
}

function Proposal({ entry: { before, proposal, apply, cancel } }) {
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState(false);
  const old = before.budgetAudit.total;
  const total = proposal.budgetAudit.total;
  const delta = total - old;

  async function confirmProposal() {
    setBusy(true);
    try {
      if (await apply()) setApplied(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="proposal-card">
      <strong>
        {applied ? 'Bản đã áp dụng' : 'Bản đề xuất · chưa áp dụng'}
      </strong>
      <p>{proposal.itinerary.title}</p>
      <ul className="proposal-diff">
        {tripChanges(before, proposal).map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      <div>
        {money(old)} → <b>{money(total)}</b>
      </div>
      <small>
        {delta > 0 ? 'Tăng ' : delta < 0 ? 'Giảm ' : 'Không đổi '}
        {delta ? money(Math.abs(delta)) : 'tổng dự toán'}
        {' · Ngân sách mới ' + money(proposal.request.budget)}
      </small>
      <p>{proposal.warnings.join(' ')}</p>
      <details>
        <summary>Xem lịch trình đề xuất</summary>
        {proposal.itinerary.days.map((day) => (
          <p key={day.day}>
            <strong>
              Ngày {day.day} · {day.title}
            </strong>
            {day.activities.map((activity, i) => (
              <Fragment key={i}>
                <br />
                {activity.time} · {activity.name}
              </Fragment>
            ))}
          </p>
        ))}
      </details>
      <div className="proposal-actions">
        {applied ? (
          '✓ Đã áp dụng · chưa gửi email cho bản chỉnh sửa'
        ) : (
          <>
            <button
              type="button"
              data-apply
              disabled={busy}
              onClick={confirmProposal}
            >
              Áp dụng bản này
            </button>
            <button type="button" data-cancel disabled={busy} onClick={cancel}>
              Giữ bản hiện tại
            </button>
          </>
        )}
      </div>
    </div>
  );
}
