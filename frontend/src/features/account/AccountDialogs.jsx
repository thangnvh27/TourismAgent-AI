import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  accountConfig,
  backendApi,
  currentUser,
  initAccount,
  onAccountChange,
  signInEmail,
  signOut,
} from './account.js';
import { validTrip } from '../trips/trip-utils.js';

const localKey = 'vietjourney-trips';

export function useAccount() {
  return useSyncExternalStore(onAccountChange, currentUser);
}

function listLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(localKey) || '[]');
    return Array.isArray(saved) ? saved.filter(validTrip).slice(0, 10) : [];
  } catch {
    return [];
  }
}

function removeLocal(trip) {
  const remaining = listLocal().filter(
    (item) =>
      item.requestId !== trip.requestId ||
      JSON.stringify(item.itinerary) !== JSON.stringify(trip.itinerary),
  );
  localStorage.setItem(localKey, JSON.stringify(remaining));
  window.dispatchEvent(new Event('vietjourney:saved-changed'));
}

export function AccountDialogs() {
  return (
    <>
      <SignInDialog />
      <SavedDialog />
    </>
  );
}

function SignInDialog() {
  const user = useAccount();
  const dialog = useRef(null);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [register, setRegister] = useState(false);

  useEffect(() => {
    const open = async () => {
      if (!dialog.current.open) dialog.current.showModal();
      setFeedback('');
      try {
        const config = await accountConfig();
        if (!config.backendReady)
          setFeedback(
            'MongoDB chưa sẵn sàng. Bạn vẫn có thể dùng demo.',
          );
      } catch (error) {
        setFeedback(error.message);
      }
    };
    initAccount().catch((error) => setFeedback(error.message));
    window.addEventListener('vietjourney:show-account', open);
    return () => window.removeEventListener('vietjourney:show-account', open);
  }, []);

  async function run(task) {
    setBusy(true);
    setFeedback('');
    try {
      await task();
      dialog.current.close();
    } catch (error) {
      setFeedback(error.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    run(async () => {
      await signInEmail(
        fields.get('email').trim(),
        fields.get('password'),
        fields.has('register'),
      );
      form.reset();
      setRegister(false);
    });
  }

  return (
    <dialog ref={dialog} id="account-dialog" className="account-dialog">
      <div className="dialog-heading">
        <h2>Tài khoản Vietjourney</h2>
        <button
          type="button"
          id="close-account"
          aria-label="Đóng"
          onClick={() => dialog.current.close()}
        >
          ×
        </button>
      </div>
      {user ? (
        <button
          id="logout-button"
          type="button"
          disabled={busy}
          onClick={() => run(signOut)}
        >
          Đăng xuất
        </button>
      ) : (
        <>
          <p>
            Đăng nhập để lưu tour và tiếp tục hành trình trên thiết bị khác.
          </p>
          <form id="account-form" onSubmit={submit}>
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
            />
            <label htmlFor="login-password">Mật khẩu</label>
            <input
              id="login-password"
              name="password"
              type="password"
              minLength={8}
              maxLength={128}
              autoComplete={register ? 'new-password' : 'current-password'}
              required
            />
            <label>
              <input
                id="register-account"
                name="register"
                type="checkbox"
                checked={register}
                onChange={(event) => setRegister(event.target.checked)}
              />{' '}
              Tạo tài khoản mới
            </label>
            <button id="email-login" type="submit" disabled={busy}>
              {register ? 'Đăng ký' : 'Đăng nhập'}
            </button>
          </form>
        </>
      )}
      <p id="account-feedback" role="status">
        {feedback}
      </p>
    </dialog>
  );
}

function SavedDialog() {
  const uid = useAccount()?.uid;
  const dialog = useRef(null);
  const [visible, setVisible] = useState(false);
  const [local, setLocal] = useState(listLocal);
  const [cloud, setCloud] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [loading, setLoading] = useState(false);
  const loadVersion = useRef(0);

  useEffect(() => {
    const open = () => {
      setLocal(listLocal());
      if (!dialog.current.open) dialog.current.showModal();
      setVisible(true);
    };
    const refresh = () => setLocal(listLocal());
    const storage = (event) => {
      if (event.key === localKey) refresh();
    };
    window.addEventListener('vietjourney:show-saved', open);
    window.addEventListener('vietjourney:saved-changed', refresh);
    window.addEventListener('storage', storage);
    return () => {
      window.removeEventListener('vietjourney:show-saved', open);
      window.removeEventListener('vietjourney:saved-changed', refresh);
      window.removeEventListener('storage', storage);
    };
  }, []);

  useEffect(() => {
    if (visible) load();
    return () => {
      loadVersion.current++;
    };
  }, [uid, visible]);

  async function load(after = null) {
    const version = ++loadVersion.current;
    if (!after) {
      setCloud([]);
      setCursor(null);
    }
    if (!uid) {
      setLoading(false);
      setFeedback('Đăng nhập để xem và đồng bộ tour trong tài khoản.');
      return;
    }
    setLoading(true);
    setFeedback('Đang tải…');
    try {
      const result = await backendApi(
        '/api/trips' + (after ? '?cursor=' + encodeURIComponent(after) : ''),
      );
      if (version !== loadVersion.current || uid !== currentUser()?.uid) return;
      setCloud((old) =>
        after
          ? [
              ...old,
              ...result.trips.filter(
                (trip) => !old.some((item) => item.id === trip.id),
              ),
            ]
          : result.trips,
      );
      setCursor(result.nextCursor);
      setFeedback('');
    } catch (error) {
      if (version === loadVersion.current)
        setFeedback('Chưa tải được tour tài khoản. ' + error.message);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }

  function openTrip(trip) {
    const opened = window.dispatchEvent(
      new CustomEvent('vietjourney:open-trip', {
        detail: trip,
        cancelable: true,
      }),
    );
    if (opened) dialog.current.close();
  }

  const cloudIds = new Set(cloud.map((trip) => trip.requestId));
  const deviceTrips = local.filter((trip) => !cloudIds.has(trip.requestId));

  return (
    <dialog id="cloud-dialog" ref={dialog} onClose={() => setVisible(false)}>
      <div className="dialog-heading">
        <h2>Chuyến đi đã lưu</h2>
        <button
          id="close-cloud"
          type="button"
          aria-label="Đóng"
          onClick={() => dialog.current.close()}
        >
          ×
        </button>
      </div>
      <p id="cloud-feedback" role="status">
        {feedback}
      </p>
      <div id="cloud-list">
        {cloud.map((trip) => (
          <SavedTrip
            key={uid + ':' + trip.id}
            trip={trip}
            uid={uid}
            openTrip={openTrip}
            report={setFeedback}
            removed={() =>
              setCloud((old) => old.filter((item) => item.id !== trip.id))
            }
          />
        ))}
        {deviceTrips.map((trip) => (
          <SavedTrip
            key={trip.requestId}
            trip={trip}
            uid={uid}
            local
            openTrip={openTrip}
            report={setFeedback}
            removed={() => removeLocal(trip)}
            synced={() => {
              removeLocal(trip);
              return load();
            }}
          />
        ))}
        {!cloud.length && !deviceTrips.length && !loading && (
          <p className="saved-empty">
            Chưa có chuyến đi. Tạo tour và chọn lưu để bắt đầu.
          </p>
        )}
      </div>
      {cursor && (
        <button
          type="button"
          id="cloud-more"
          disabled={loading}
          onClick={() => load(cursor)}
        >
          Tải thêm
        </button>
      )}
    </dialog>
  );
}

function SavedTrip({ trip, local, uid, openTrip, report, removed, synced }) {
  const [busy, setBusy] = useState(false);

  async function run(action) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (local || uid === currentUser()?.uid) report(error.message);
    } finally {
      setBusy(false);
    }
  }

  const endpoint = '/api/trips/' + encodeURIComponent(trip.id);
  return (
    <div className="cloud-item" data-source={local ? 'local' : 'cloud'}>
      <div>
        <span className="saved-source">
          {local ? (trip.demo ? 'Thiết bị · Demo' : 'Thiết bị') : 'Tài khoản'}
        </span>
        <strong>{local ? trip.itinerary.title : trip.title}</strong>
        <small>
          {trip.destination} · {local ? trip.request.days : trip.days} ngày ·{' '}
          {local ? trip.request.people : trip.people} người
        </small>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const result = local
              ? structuredClone(trip)
              : await backendApi(endpoint);
            if (local || uid === currentUser()?.uid) openTrip(result);
          })
        }
      >
        Mở
      </button>
      {local && (
        <button
          type="button"
          disabled={busy || !uid}
          title={uid ? 'Lưu vào tài khoản' : 'Đăng nhập để đồng bộ'}
          onClick={() =>
            run(async () => {
              const clean = structuredClone(trip);
              delete clean.html;
              delete clean.request.email;
              delete clean.request.sendEmail;
              const keyInput = new TextEncoder().encode(
                JSON.stringify([
                  clean.requestId,
                  clean.request,
                  clean.itinerary,
                ]),
              );
              const bytes = new Uint8Array(
                await crypto.subtle.digest('SHA-256', keyInput),
              );
              const key =
                'sync-' +
                Array.from(bytes, (byte) =>
                  byte.toString(16).padStart(2, '0'),
                ).join('');
              if (uid !== currentUser()?.uid) return;
              await backendApi('/api/trips/import', { trip: clean }, { key });
              if (uid === currentUser()?.uid) await synced();
            })
          }
        >
          Đồng bộ
        </button>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (
            !confirm(
              local
                ? 'Xóa bản lưu trên thiết bị?'
                : 'Xóa tour và lịch sử trong tài khoản?',
            )
          )
            return;
          run(async () => {
            if (!local) await backendApi(endpoint, {}, { method: 'DELETE' });
            if (local || uid === currentUser()?.uid) removed();
          });
        }}
      >
        Xóa
      </button>
    </div>
  );
}
