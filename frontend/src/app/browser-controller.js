import React from 'react';
import { createRoot } from 'react-dom/client';
import { TripResult, budgetNames } from '../features/trips/TripResult.jsx';
import { ChatMessages } from '../features/guide/ChatMessages.jsx';
import { activityVenue, mapsUrl } from '../features/trips/venue-details.js';
import { backendApi, currentUser, onAccountChange, accountConfig } from '../features/account/account.js';
import { money, makeDemo, demoAnswer, validTrip } from '../features/trips/trip-utils.js';
import { balanceTrip, finalizeTrip, normalizeRequest, validateRequest, planBudget, getContext, makeDemoProposal, jsonBytes, MAX_REQUEST_BYTES } from '../features/trips/tour-engine.js';
import {guideQuestions,voicePreferences,compactAnswer} from '../features/guide/guide-tools.js';
export function startPlanner() {
const $ = id => document.getElementById(id);
let current = null, chatHistory = [], chatBusy = false, generation = 0, speakingToken = 0, saved = [], recognition, voiceList = [], liveConfigured = false;
let previousTrip = null, pendingProposal = null;
let emailBusy = false, emailEnabled = false, emailTestMode = false;
const resultRoot = createRoot($('trip-result'));
function readRequest() {
  const f = new FormData($('trip-form'));
  const costSettings = Object.fromEntries(['activitiesPerPersonDay','arrivalPerPerson','roomPerNight','peoplePerRoom','foodPerPersonDay','localTransportPerDay','reservePercent'].map(k => [k, Number($(k).value)]));
  costSettings.arrivalKnown = f.has('arrivalKnown'); costSettings.accommodationIncluded = f.has('accommodationIncluded');
  return { destination: { name: f.get('destination') }, days: Number(f.get('days')), people: Number(f.get('people')), budget: Number(f.get('budget')), transport: f.get('transport'), interests: f.getAll('interests'), startDate: f.get('startDate'), pace: f.get('pace'), origin: f.get('origin'), costSettings, sendEmail: f.has('sendEmail') };
}
function previewBudget() {
  const r = normalizeRequest(readRequest()), audit = planBudget(r), errors = validateRequest({ ...r, sendEmail: false });
  $('roomPerNight').disabled = r.costSettings.accommodationIncluded;
  const details = Object.entries(audit.breakdown).map(([key, amount]) => `${budgetNames[key]} ${money(amount)}`).join(' · ');
  $('budget-preview').textContent = errors.length ? errors[0] : `Dự toán ${money(audit.total)} · ${audit.overBudget ? 'Thiếu ' : 'Còn '}${money(Math.abs(audit.remaining))}. ${details}. ${audit.complete ? '' : 'Chưa xác nhận vé khứ hồi.'}`;
  $('planner-feedback').hidden = true;
}
$('trip-form').addEventListener('input', previewBudget);
$('trip-form').addEventListener('change', previewBudget);
previewBudget();
try { saved = JSON.parse(localStorage.getItem('vietjourney-trips') || '[]'); if (!Array.isArray(saved)) saved = []; saved = saved.filter(validTrip).slice(0, 30); } catch { saved = []; }
const toast = message => { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').hidden = true, 4500); };
$('budget').addEventListener('input', () => $('budget-value').textContent = money($('budget').value));
function updateEmailInputs() {
  const available = emailEnabled && !$('demo-mode').checked;
  const toggle = $('sendEmail');
  toggle.disabled = !available;
  if (!available) toggle.checked = false;
}
const now = new Date(); now.setDate(now.getDate() + 7); $('startDate').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
let demoChanged = false;
$('demo-mode').addEventListener('change', () => { demoChanged = true; updateEmailInputs(); });
accountConfig().then(config => {
  liveConfigured = config.configured === true;
  emailEnabled = config.emailEnabled === true;
  emailTestMode = config.emailTestMode === true;
  $('email-availability').hidden = emailEnabled;
  $('email-test-mode').hidden = !emailTestMode;
  if (!demoChanged) $('demo-mode').checked = !liveConfigured;
  updateEmailInputs();
  $('connection-status').textContent = liveConfigured
    ? 'Đã kết nối dịch vụ tạo tour' : 'Chưa kết nối dịch vụ · Demo sẵn sàng';
}).catch(() => {
  $('connection-status').textContent = 'Chưa kết nối Spring Boot · Demo sẵn sàng';
});

async function api(path, body) { if (body !== undefined && jsonBytes(body) > MAX_REQUEST_BYTES) throw new Error('Yêu cầu vượt giới hạn 512 KiB.'); return backendApi(path,body); }
$('trip-form').addEventListener('submit', async event => {
  event.preventDefault(); if (!$('trip-form').reportValidity()) return;
  const demo = $('demo-mode').checked;
  if (!demo && !liveConfigured) return toast('Chế độ AI cần MongoDB, đăng nhập và n8n. Kiểm tra cấu hình hoặc chọn demo.');
  if (chatBusy || emailBusy) return toast('Đợi yêu cầu hiện tại hoàn thành trước khi tạo chuyến đi khác.');
  if (!demo && !currentUser()) { $('account-button').click(); return toast('Đăng nhập trước khi tạo tour AI.'); }
  const request = readRequest(), normalized = normalizeRequest({ ...request, sendEmail: false }), errors = validateRequest(normalized);
  if (errors.length) return toast(errors[0]);
  const preliminary = planBudget(normalized);
  const feedback = $('planner-feedback');
  feedback.hidden = true;
  if (preliminary.overBudget) {
    feedback.textContent = `Dự toán ban đầu ${money(preliminary.total)} · thiếu ${money(-preliminary.remaining)}. Hãy kiểm tra từng khoản hoặc tăng ngân sách.`;
    feedback.hidden = false;
    $('budget-preview').closest('details').open = true;
    return;
  }
  const token = ++generation; stopSpeech();
  $('generate-btn').disabled = true; $('result-panel').setAttribute('aria-busy', 'true'); $('empty-state').hidden = true; $('trip-result').hidden = true; $('loading-state').hidden = false;
  const messages = ['Kết nối những điểm đến phù hợp', 'Cân đối ngân sách cho cả nhóm', 'Sắp xếp lịch trình và câu chuyện hành trình']; let step = 0;
  const interval = setInterval(() => $('loading-label').textContent = messages[++step % messages.length], 3500);
  if (innerWidth < 780) $('result-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    let result;
    if (demo) {
      const sample = makeDemo(request);
      const balance = balanceTrip(sample);
      if (balance.status === 'not_feasible') throw new Error(balance.message);
      result = balance.proposal ? { ...balance.proposal, revision: 0, emailStatus: 'demo' } : sample;
    } else {
      result = await api('/api/trip', request);
    }
    if (!validTrip(result)) throw new Error('Dữ liệu lịch trình chưa đúng định dạng. Kiểm tra workflow n8n v3.');
    if (token !== generation) return; current = { ...result, demo }; previousTrip = null; resetChat(); renderTrip();
    toast(demo ? 'Đã tạo lịch trình mẫu. Demo không gọi AI hoặc gửi email.' : 'Lịch trình AI của bạn đã sẵn sàng.');
  } catch (error) {
    toast(error.message);
    feedback.textContent = error.message;
    feedback.hidden = false;
    if (current) { $('trip-result').hidden = false; } else { $('empty-state').hidden = false; }
  } finally {
    clearInterval(interval); if (token === generation) { $('generate-btn').disabled = false; $('loading-state').hidden = true; $('result-panel').setAttribute('aria-busy', 'false'); }
  }
});
function renderTrip() {
  refreshGuide();
  $('empty-state').hidden = true;
  $('loading-state').hidden = true;
  $('trip-result').hidden = false;
  const trip = current;
  resultRoot.render(React.createElement(TripResult, {
    key: generation,
    trip,
    canUndo: Boolean(previousTrip || trip.canUndo),
    emailBusy,
    emailEnabled,
    actions: {
      read: () => { openGuide(); speak(trip.narration || trip.itinerary.summary); },
      save: saveTrip,
      download: downloadTrip,
      edit: () => {
        openGuide();
        $('chat-mode').value = 'edit';
        $('chat-mode').onchange();
        $('chat-input').placeholder = 'Ví dụ: Giảm ngân sách 1 triệu…';
      },
      undo: undoTrip,
      email: openEmailDialog,
      editTickets: openTicketEditor,
      balance: proposeBalance,
    },
  }));
}

async function undoTrip() {
  if (chatBusy || emailBusy) return toast('Đợi yêu cầu hiện tại hoàn thành.');
  const token = generation;
  try {
    const undone = current.tripId && !current.demo
      ? await api('/api/trips/' + current.tripId + '/undo', { expectedRevision: current.revision })
      : previousTrip;
    if (token !== generation) return;
    current = undone;
    previousTrip = null;
    generation++;
    stopSpeech();
    resetChat();
    renderTrip();
    syncForm(current);
    toast('Đã hoàn tác về bản trước.');
  } catch (error) {
    toast(error.message);
  }
}

async function proposeBalance(balance) {
  if (chatBusy || emailBusy) return toast('Đợi yêu cầu hiện tại hoàn thành.');
  const token = generation;
  try {
    const result = current.tripId && !current.demo
      ? await api('/api/trips/' + current.tripId + '/balance', { expectedRevision: current.revision })
      : { proposal: balance.proposal };
    if (token !== generation) return;
    openGuide();
    addBubble('assistant', balance.message);
    showProposal({ ...result.proposal, proposalId: result.proposalId, expectedRevision: result.expectedRevision }, token);
  } catch (error) {
    toast(error.message);
  }
}

async function saveTrip() {
  if (current.tripId && !current.demo) return toast('Đã lưu trong tài khoản. Mở Chuyến đi đã lưu để xem.');
  if (!current.demo && currentUser()) { const token=generation,uid=currentUser().uid;try { const imported=await api('/api/trips/import',{trip:current});if(token!==generation||currentUser()?.uid!==uid)return;current=imported;renderTrip();return toast('Đã nhập tour vào tài khoản. Tour nhập chưa được xác minh để gửi email.'); } catch(error){return toast(error.message);} }
  const copy = structuredClone(current); delete copy.html; delete copy.request.email; delete copy.request.sendEmail;
  const next = [copy, ...saved.filter(t => t.requestId !== copy.requestId)].slice(0, 10);
  try { localStorage.setItem('vietjourney-trips', JSON.stringify(next)); saved = next;window.dispatchEvent(new Event('vietjourney:saved-changed')); toast('Đã lưu trên thiết bị. Bạn có thể đồng bộ trong Chuyến đi đã lưu.'); } catch { toast('Không thể lưu. Bộ nhớ trình duyệt có thể đã đầy hoặc bị tắt.'); }
}
function openEmailDialog() {
  if (!emailEnabled) return toast('Dịch vụ gửi email chưa được cấu hình. Bạn có thể tải lịch trình.');
  if (emailBusy || chatBusy || $('generate-btn').disabled) return toast('Đợi yêu cầu hiện tại hoàn thành.');
  if (!current || current.demo) return toast('Demo không gửi email.');
  if (!current.tripId) return toast('Cần nhập hoặc tạo tour trong tài khoản trước.');
  const accountEmail = currentUser()?.email;
  if (!accountEmail) return toast('Đăng nhập để gửi lịch trình đến email tài khoản.');
  const delivery = emailTestMode ? 'Thư thử nghiệm sẽ xuất hiện trong hộp thư Mailpit.' : 'Gửi phiên bản lịch trình đang hiển thị.';
  $('email-preview').textContent = `Bản ${current.revision || 0} · ${current.itinerary.title} · ${money(current.budgetAudit.total)}. Người nhận ${accountEmail}. ${delivery}`;
  $('email-feedback').textContent = '';
  $('email-dialog').showModal(); $('confirm-email').focus();
}
$('close-email').onclick = () => { if (!emailBusy) $('email-dialog').close(); };
$('email-dialog').addEventListener('cancel', event => { if (emailBusy) event.preventDefault(); });
$('email-current-form').onsubmit = async event => {
  event.preventDefault();
  if (emailBusy || !$('email-current-form').reportValidity()) return;
  const trip = current, token = generation;
  emailBusy = true; $('confirm-email').disabled = true; $('close-email').disabled = true;
  $('email-feedback').textContent = 'Đang gửi bản hiện tại…';
  try {
    const result = await api('/api/email', { tripId:trip.tripId, expectedRevision:trip.revision || 0 });
    if (result.emailSent !== true) throw new Error('Chưa xác nhận được email đã gửi.');
    if (current === trip && generation === token) {
      current.emailSent = true;
      current.emailStatus = 'sent';
      current.emailTestMode = result.emailTestMode === true;
      renderTrip();
    }
    $('email-dialog').close();
    toast(result.emailTestMode ? 'Đã chuyển thư thử nghiệm vào Mailpit.' : 'Đã gửi đúng bản lịch trình hiện tại.');
  } catch (error) { $('email-feedback').textContent = error.name === 'TimeoutError' ? 'Chưa xác nhận kết quả gửi. Hãy kiểm tra hộp thư trước khi gửi lại.' : error.message; }
  finally { emailBusy = false; $('confirm-email').disabled = false; $('close-email').disabled = false; if (current === trip && generation === token) renderTrip(); }
};
function syncForm(trip) {
  const r = trip.request;
  for (const k of ['days','people','budget','transport','pace','startDate','origin']) if ($(k) && r[k] !== undefined) {
    if ($(k).tagName === 'SELECT' && !Array.from($(k).options).some(o => o.value === String(r[k]))) $(k).append(new Option(String(r[k]), String(r[k])));
    if (k === 'budget') { $('budget').min = Math.min(500000, r.budget); $('budget').max = Math.max(50000000, r.budget); }
    $(k).value = r[k];
  }
  $('destination').value = trip.destination;
  for (const interest of r.interests || []) if (!Array.from(document.querySelectorAll('input[name="interests"]')).some(i => i.value === interest)) {
    const label = document.createElement('label'), input = document.createElement('input'), span = document.createElement('span');
    input.type = 'checkbox'; input.name = 'interests'; input.value = interest; span.textContent = interest; label.append(input, span); document.querySelector('.interest-chips').append(label);
  }
  document.querySelectorAll('input[name="interests"]').forEach(i => i.checked = (r.interests || []).includes(i.value));
  if (r.costSettings) for (const [k,v] of Object.entries(r.costSettings)) if ($(k)) { if (typeof v === 'boolean') $(k).checked = v; else $(k).value = v; }
  $('budget-value').textContent = money(r.budget); previewBudget();
}
function downloadTrip() {
  const trip = current;
  const itinerary = trip.itinerary;
  const days = itinerary.days.map(day => {
    const activities = day.activities.map(activity => {
      const venue = activityVenue(trip.destination, activity);
      const lines = [activity.time + ' · ' + activity.name, activity.description];
      if (venue) {
        lines.push((venue.suggested ? 'Gợi ý địa điểm: ' : 'Địa điểm: ') + venue.name + ' · ' + venue.address);
        lines.push('Bản đồ: ' + mapsUrl(venue));
        for (const price of venue.prices || []) {
          lines.push(price.label + ': ' + money(price.amount) + '/' + price.unit + ' · ' + price.sourceUrl);
        }
        if (venue.sourceUrl) lines.push('Nguồn địa điểm: ' + venue.sourceUrl);
      }
      const meal = activity.mealEstimate;
      const cost = meal ? 'Bữa ăn cả nhóm: ' + meal.quantity + ' × ' + money(meal.amount) + ' = ' + money(meal.total) :
        trip.schemaVersion === 3 && activity.category !== 'activities'
        ? 'Chi phí tính trong bảng ngân sách'
        : activity.cost > 0 ? 'Dự toán cả nhóm: ' + money(activity.cost) : 'Chưa có dự toán vé';
      return [...lines, cost].join('\n');
    });
    return ['NGÀY ' + day.day + ': ' + day.title, ...activities].join('\n\n');
  });
  const totals = Object.entries(trip.budgetAudit.breakdown).map(([key, value]) => (budgetNames[key] || key) + ': ' + money(value));
  const sources = getContext(trip.destination).sources.map(source => source.title + ': ' + source.url + ' (kiểm tra ' + source.checkedAt + ')');
  const title = (trip.demo ? '[DEMO MINH HỌA]\n' : '') + itinerary.title + '\n' + itinerary.summary;
  const text = [title, ...days, ['TỔNG DỰ TOÁN: ' + money(itinerary.totalEstimatedCost), ...totals].join('\n'),
    ['LƯU Ý', ...trip.warnings].join('\n'), ['HÀNH LÝ', ...trip.packing].join('\n'), ['NGUỒN ĐIỂM ĐẾN', ...sources].join('\n')].join('\n\n');
  download('Vietjourney-lich-trinh.txt', 'text/plain;charset=utf-8', '\ufeff' + text);
}
window.addEventListener('vietjourney:saved-changed',()=>{try{saved=JSON.parse(localStorage.getItem('vietjourney-trips')||'[]').filter(validTrip);}catch{}});

document.querySelectorAll('[data-destination]').forEach(b => b.onclick = () => { $('destination').value = b.dataset.destination; previewBudget(); $('planner').scrollIntoView({ behavior: 'smooth' }); toast(`Đã chọn ${b.dataset.destination}. Điều chỉnh sở thích rồi tạo lịch trình.`); });


function download(name,type,text){const url=URL.createObjectURL(new Blob([text],{type}));const link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
let historyLoading=false,historyLoaded=null,lastAnswer='',historyRequest=0;
let preferences;try{preferences=voicePreferences(localStorage.getItem('vietjourney-an-voice'));}catch{preferences=voicePreferences();}
$('voice-note').insertAdjacentHTML('beforebegin','<div class="voice-extra"><label for="voice-rate">Tốc độ</label><select id="voice-rate"><option value="0.8">Chậm</option><option value="0.95">Tự nhiên</option><option value="1.15">Nhanh</option></select><button type="button" id="pause-voice">Tạm dừng</button><button type="button" id="replay-voice">Nghe lại</button></div>');
$('chat-messages').insertAdjacentHTML('beforebegin','<div id="guide-context" class="guide-context"></div><div class="guide-actions"><button type="button" id="guide-day-summary">Lịch ngày</button><button type="button" id="guide-packing">Hành lý</button><button type="button" id="guide-budget">Ngân sách</button></div><div class="guide-tools"><span>Hội thoại theo từng tour</span><button type="button" id="export-chat">Tải hội thoại</button></div><p id="guide-history-note" class="guide-history-note" role="status"></p>');
const guideOptions=document.createElement('details');guideOptions.className='guide-options';const optionsTitle=document.createElement('summary');optionsTitle.textContent='Tùy chọn';guideOptions.append(optionsTitle);document.querySelector('.guide-top').after(guideOptions);for(const element of [document.querySelector('.voice-controls'),document.querySelector('.voice-extra'),$('voice-note'),document.querySelector('.guide-tools')])guideOptions.append(element);document.querySelector('.guide-tools span').remove();
$('voice-rate').value=String(preferences.rate);$('auto-speak').checked=preferences.autoSpeak;
function saveVoice(){preferences={rate:Number($('voice-rate').value),autoSpeak:$('auto-speak').checked,voiceURI:$('voice-select').value};try{localStorage.setItem('vietjourney-an-voice',JSON.stringify(preferences));}catch{}}
$('voice-rate').onchange=saveVoice;$('voice-select').onchange=saveVoice;
$('pause-voice').onclick=()=>{if(!('speechSynthesis'in window))return toast('Thiết bị chưa hỗ trợ giọng đọc.');if(speechSynthesis.paused){speechSynthesis.resume();$('pause-voice').textContent='Tạm dừng';}else if(speechSynthesis.speaking){speechSynthesis.pause();$('pause-voice').textContent='Tiếp tục';}};
$('replay-voice').onclick=()=>lastAnswer?speak(lastAnswer):toast('Chưa có câu trả lời để nghe lại.');
function selectedGuideDay(){return Number($('guide-day')?.value||1);}
function refreshGuide(){
  const box=$('guide-context');if(!box)return;
  const selected=selectedGuideDay();box.replaceChildren();
  if(!current){box.textContent='Tạo hoặc mở một tour để An đồng hành cùng bạn.';document.querySelector('.quick-questions').replaceChildren();return;}
  const title=document.createElement('strong');title.textContent=current.destination+' · '+current.request.days+' ngày';
  const info=document.createElement('span');info.className='guide-context-meta';info.textContent=current.demo?'Demo':'Tour của bạn';
  const label=document.createElement('label');label.textContent='Theo ngày';const select=document.createElement('select');select.id='guide-day';
  for(const day of current.itinerary.days)select.append(new Option('Ngày '+day.day,String(day.day)));
  if([...select.options].some(o=>Number(o.value)===selected))select.value=String(selected);
  select.onchange=refreshQuestions;label.append(select);box.append(title,info,label);refreshQuestions();
}
function refreshQuestions(){const container=document.querySelector('.quick-questions');container.replaceChildren();for(const item of guideQuestions(current,selectedGuideDay(),$('chat-mode')?.value==='edit')){const b=document.createElement('button');b.type='button';b.textContent=item.label;b.onclick=()=>ask(item.question);container.append(b);}}
function localGuideAnswer(question,answer){if(!current)return toast('Tạo hoặc mở tour trước.');if(chatBusy||historyLoading)return toast('Đợi An hoàn thành yêu cầu hiện tại.');stopSpeech();addBubble('user',question);addBubble('assistant',answer);chatHistory.push({role:'user',content:question},{role:'assistant',content:answer});chatHistory=chatHistory.slice(-40);if($('auto-speak').checked)speak(compactAnswer(answer).preview);}
$('guide-day-summary').onclick=()=>{if(!current)return toast('Tạo hoặc mở tour trước.');const day=current.itinerary.days.find(d=>d.day===selectedGuideDay());if(!day)return;localGuideAnswer('Tóm tắt lịch ngày '+day.day,'Ngày '+day.day+' · '+day.title+'\n'+day.activities.map(a=>a.time+' · '+a.name+'\n'+a.description+'\nĐịa điểm: '+a.location).join('\n\n')+'\n\nThông tin lấy từ lịch trình hiện tại; giờ và chi phí là dự kiến.');};
$('guide-packing').onclick=()=>current?localGuideAnswer('Danh sách hành lý của tour',current.packing.map(x=>'• '+x).join('\n')+'\nKiểm tra dự báo thời tiết gần ngày đi trước khi bổ sung hành lý.'):toast('Tạo hoặc mở tour trước.');
$('guide-budget').onclick=()=>current?localGuideAnswer('Tóm tắt ngân sách',Object.entries(current.budgetAudit.breakdown).map(([k,v])=>(budgetNames[k]||k)+': '+money(v)).join('\n')+'\nTổng dự toán: '+money(current.budgetAudit.total)+'\n'+(current.budgetAudit.overBudget?'Vượt ngân sách: ':'Còn trong ngân sách: ')+money(Math.abs(current.budgetAudit.remaining))+'\nCác đơn giá là giả định lập kế hoạch, cần xác minh.'):toast('Tạo hoặc mở tour trước.');
$('export-chat').onclick=()=>{if(!chatHistory.length)return toast('Chưa có hội thoại để tải.');download('hoi-thoai-an.txt','text/plain;charset=utf-8',(current?.itinerary.title||'An')+'\n\n'+chatHistory.map(m=>(m.role==='user'?'Bạn':'An')+': '+m.content).join('\n\n'));};
async function loadGuideHistory(){
  if(!current?.tripId||current.demo||historyLoading)return;
  const key=current.tripId+':'+current.revision;if(historyLoaded===key)return;
  const token=generation,tripId=current.tripId,request=++historyRequest;historyLoading=true;$('guide-history-note').hidden=false;$('guide-history-note').textContent='Đang tải…';
  try{const data=await api('/api/trips/'+encodeURIComponent(tripId)+'/messages');if(token!==generation||request!==historyRequest)return;
    if(data.messages.length&&!pendingProposal&&!chatHistory.length){chatEntries = [];chatHistory=data.messages.map(m=>({role:m.role,content:m.text}));for(const m of chatHistory)addBubble(m.role,m.content);}
    historyLoaded=key;$('guide-history-note').textContent='Đã tải '+data.messages.length;$('guide-history-note').hidden=true;
  }catch(error){if(token===generation&&request===historyRequest){$('guide-history-note').hidden=false;$('guide-history-note').textContent='Chưa tải được hội thoại: '+error.message;}}
  finally{if(request===historyRequest)historyLoading=false;}
}

const chat = $('chat-messages');
const chatRoot = createRoot(chat);
let chatEntries = [];
let entryId = 0;
const scrollChat = () => { chat.scrollTop = chat.scrollHeight; };

function renderChat() {
  chatRoot.render(React.createElement(ChatMessages, { entries: chatEntries, scroll: scrollChat, speak, toast }));
}

function appendChat(entry) {
  chatEntries = [...chatEntries, { ...entry, id: ++entryId }];
  renderChat();
}

function addBubble(role, text, error = false) {
  if (role === 'assistant' && !error) lastAnswer = compactAnswer(text).preview;
  appendChat({ kind: 'message', role, text, error });
}
function resetChat() { historyRequest++;historyLoading=false;historyLoaded=null;lastAnswer='';refreshGuide();if($('guide-history-note')){$('guide-history-note').textContent='';$('guide-history-note').hidden=true;}document.querySelectorAll('.edit-fields input,.edit-fields select').forEach(el=>el.value='');chatHistory = []; pendingProposal = null; chatEntries = []; addBubble('assistant', current ? `Mình là An. Bạn muốn khám phá gì ở ${current.destination}?${current.demo ? ' Đây là tour demo.' : ''}` : 'Chào bạn, mình là An. Tạo hoặc mở tour để bắt đầu nhé.'); }
$('chat-form').insertAdjacentHTML('beforebegin', '<div class="chat-mode-row"><label for="chat-mode">Bạn muốn</label><select id="chat-mode"><option value="ask">Hỏi An về chuyến đi</option><option value="edit">Chỉnh tour · xem đề xuất trước</option></select></div>');
$('chat-mode').onchange = () => { $('chat-input').placeholder = $('chat-mode').value === 'edit' ? 'Giảm ngân sách 1 triệu, thay điểm ngày 2…' : 'Hỏi An về chuyến đi…';if(document.querySelector('.edit-fields'))document.querySelector('.edit-fields').hidden=$('chat-mode').value!=='edit';refreshQuestions(); };
resetChat();
function openGuide() { refreshGuide();loadGuideHistory();$('guide-panel').hidden = false; $('guide-fab').setAttribute('aria-expanded', 'true'); $('chat-input').focus({ preventScroll: true }); }
$('guide-fab').onclick = () => $('guide-panel').hidden ? openGuide() : closeGuide();
$('banner-guide').onclick = openGuide;
function closeGuide() { $('guide-panel').hidden = true; $('guide-fab').setAttribute('aria-expanded', 'false'); stopSpeech(); if (recognition) recognition.abort(); $('guide-fab').focus({ preventScroll: true }); }
$('close-guide').onclick = closeGuide;
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('guide-panel').hidden) closeGuide(); });
async function ask(question) {
  if (!current) { toast('Hãy tạo lịch trình trước khi trò chuyện với An.'); return; }
  if ($('generate-btn').disabled) return toast('Vui lòng đợi tạo lịch trình xong.');
  if (emailBusy) return toast('Đợi gửi email hoàn thành.');
  if (!current.demo && !current.tripId) return toast('Bấm Lưu chuyến đi để nhập tour vào tài khoản trước khi chỉnh sửa.');
  if(historyLoading)return toast('Đợi tải hội thoại trước khi gửi câu hỏi.');if (chatBusy || !question.trim()) return;
  const mode = $('chat-mode').value;
  if (mode === 'edit' && current.schemaVersion !== 3) return toast('Cần tạo lịch trình bằng workflow v3 hoặc demo mới để chỉnh qua chat.');
  let desiredChanges={};try{if(mode==='edit')desiredChanges=readEditChanges();}catch(error){return toast(error.message);}stopSpeech(); const q = question.trim().slice(0, 1000), trip = current, token = generation;
  addBubble('user', q); $('chat-input').value = ''; chatBusy = true; $('chat-send').disabled = true; $('guide-status').textContent = 'An đang chuẩn bị câu trả lời…';
  try {
    const response = trip.demo ? (await new Promise(resolve => setTimeout(resolve, 450)), mode === 'edit' ? demoEdit(q,trip,desiredChanges) : { answer: demoAnswer(q, trip) }) : await api('/api/guide', { mode, question: q, tripId:trip.tripId, desiredChanges });
    if (mode === 'edit' && !validTrip(response.proposal)) throw new Error('Workflow chưa trả bản đề xuất v3 hợp lệ. Kiểm tra đã import và publish v3.');
    const answer = response.answer;
    if (typeof answer !== 'string' || !answer.trim()) throw new Error('Câu trả lời chưa hợp lệ. Hãy thử lại.');
    if (token !== generation) return;
    addBubble('assistant', answer); chatHistory.push({ role: 'user', content: q }, { role: 'assistant', content: answer }); chatHistory = chatHistory.slice(-40);
    if (mode === 'edit') showProposal({ ...response.proposal, demo: trip.demo, proposalId:response.proposalId, expectedRevision:response.expectedRevision }, token);
    if (Array.isArray(response.sources)) {
      const ids = new Set(response.sources.map(s => s.id)); const trusted = getContext(trip.destination).sources.filter(s => ids.has(s.id));
      if (trusted.length) appendChat({ kind: 'sources', sources: trusted });
    }
    if ($('auto-speak').checked && !$('guide-panel').hidden) speak(compactAnswer(answer).preview);
  } catch (error) { if (token === generation) addBubble('assistant', error.message, true); }
  finally { chatBusy = false; $('chat-send').disabled = false; if (!('speechSynthesis' in window) || !speechSynthesis.speaking) $('guide-status').textContent = 'Bạn đồng hành của bạn'; }
}
function showProposal(proposal, token) {
  pendingProposal = proposal;
  chatEntries = chatEntries.filter(entry => entry.kind !== 'proposal');
  appendChat({
    kind: 'proposal',
    before: current,
    proposal,
    async apply() {
      if (chatBusy || emailBusy || token !== generation || pendingProposal !== proposal) {
        toast('Đề xuất này đã cũ hoặc đang có yêu cầu chưa hoàn thành.');
        return false;
      }
      const before = current;
      try {
        const applied = before.tripId && !before.demo
          ? await api('/api/trips/' + before.tripId + '/proposals/' + proposal.proposalId + '/approve',
            { confirmed: true, expectedRevision: proposal.expectedRevision ?? before.revision })
          : proposal;
        if (token !== generation) return false;
        previousTrip = structuredClone(before);
        current = applied;
        pendingProposal = null;
        generation++;
        stopSpeech();
        renderTrip();
        syncForm(current);
        historyLoaded = current.tripId + ':' + current.revision;
        toast('Đã áp dụng. Bạn có thể hoàn tác hoặc lưu bản mới.');
        return true;
      } catch (error) {
        toast(error.message);
        return false;
      }
    },
    cancel() {
      if (pendingProposal === proposal) pendingProposal = null;
      chatEntries = chatEntries.filter(entry => entry.proposal !== proposal);
      renderChat();
      toast('Giữ nguyên lịch trình hiện tại.');
    },
  });
}
$('chat-form').onsubmit = event => { event.preventDefault(); ask($('chat-input').value); };
document.querySelectorAll('[data-question]').forEach(b => b.onclick = () => { $('chat-mode').value = 'ask'; $('chat-mode').onchange(); ask(b.dataset.question); });

function loadVoices() {
  if (!('speechSynthesis' in window)) { $('voice-note').textContent = 'Trình duyệt này chưa hỗ trợ đọc giọng nói.'; return; }
  const selected = $('voice-select').value||preferences.voiceURI; voiceList = speechSynthesis.getVoices();
  const vietnamese = voiceList.filter(v => v.lang.toLowerCase().startsWith('vi'));
  const options = vietnamese.length ? vietnamese : voiceList;
  $('voice-select').replaceChildren(new Option('Giọng mặc định thiết bị', ''));
  options.forEach(v => $('voice-select').append(new Option(v.name + ' (' + v.lang + ')', v.voiceURI)));
  if (options.some(v => v.voiceURI === selected)) $('voice-select').value = selected;
  else if (vietnamese.length) $('voice-select').value = vietnamese[0].voiceURI;
  $('voice-note').textContent = vietnamese.length ? 'Giọng Việt có sẵn trên thiết bị · Không thu âm khi đọc.' : 'Chưa thấy giọng Việt. Thiết bị sẽ chọn giọng mặc định; có thể phát âm chưa chuẩn.';
}
loadVoices(); if ('speechSynthesis' in window) speechSynthesis.addEventListener('voiceschanged', loadVoices);
function stopSpeech() { if($('pause-voice'))$('pause-voice').textContent='Tạm dừng';speakingToken++; if ('speechSynthesis' in window) speechSynthesis.cancel(); $('guide-status').textContent = 'Bạn đồng hành của bạn'; }
function speak(text) {
  if (!('speechSynthesis' in window)) return toast('Thiết bị chưa hỗ trợ đọc giọng nói.');
  stopSpeech(); const token = speakingToken;
  const chunks = String(text).slice(0, 14000).match(/[^.!?\n]+[.!?\n]?/g)?.flatMap(s => s.match(/.{1,220}(?:\s|$)|.{1,220}/g) || []) || [];
  if (!chunks.length) return;
  const voice = voiceList.find(v => v.voiceURI === $('voice-select').value); let index = 0;
  function next() {
    if (token !== speakingToken) return;
    if (index >= chunks.length) { $('guide-status').textContent = 'Bạn đồng hành của bạn'; return; }
    const utterance = new SpeechSynthesisUtterance(chunks[index++]); utterance.lang = 'vi-VN'; if (voice) utterance.voice = voice; utterance.rate = Number($('voice-rate').value);
    utterance.onend = next; utterance.onerror = event => { if (token !== speakingToken || event.error === 'interrupted' || event.error === 'canceled') return; $('guide-status').textContent = 'Không phát được giọng đọc'; toast('Không phát được giọng đọc. Hãy chọn giọng khác trên thiết bị.'); };
    $('guide-status').textContent = '♫ An đang giới thiệu…'; speechSynthesis.speak(utterance);
  }
  next();
}
$('stop-speech').onclick = stopSpeech;
$('auto-speak').onchange = () => { saveVoice();if (!$('auto-speak').checked) stopSpeech(); };
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!Recognition) { $('mic-btn').disabled = true; $('mic-btn').title = 'Trình duyệt chưa hỗ trợ nhận dạng giọng nói. Hãy nhập câu hỏi.'; }
else {
  recognition = new Recognition(); recognition.lang = 'vi-VN'; recognition.interimResults = false; recognition.continuous = false;
  recognition.onstart = () => { $('mic-btn').setAttribute('aria-pressed','true');$('mic-btn').classList.add('listening'); $('mic-btn').setAttribute('aria-label', 'Dừng nghe'); $('guide-status').textContent = 'Đang nghe… Hãy nói câu hỏi của bạn'; };
  recognition.onresult = event => { $('chat-input').value = event.results[0][0].transcript.slice(0, 1000); toast('Đã nhận giọng nói. Kiểm tra câu hỏi rồi nhấn gửi.'); };
  recognition.onend = () => { $('mic-btn').setAttribute('aria-pressed','false');$('mic-btn').classList.remove('listening'); $('mic-btn').setAttribute('aria-label', 'Nhập câu hỏi bằng giọng nói'); $('guide-status').textContent = 'Bạn đồng hành của bạn'; };
  recognition.onerror = event => { toast(event.error === 'not-allowed' ? 'Micro chưa được cấp quyền. Bạn có thể nhập câu hỏi bằng bàn phím.' : event.error === 'no-speech' ? 'Chưa nghe rõ. Hãy thử lại hoặc nhập câu hỏi.' : 'Không nhận được giọng nói. Kiểm tra micro và kết nối mạng.'); };
  $('mic-btn').onclick = () => { if (chatBusy) return toast('Vui lòng đợi An trả lời xong.'); if ($('mic-btn').classList.contains('listening')) return recognition.stop(); stopSpeech(); try { recognition.start(); } catch { toast('Micro đang bận. Hãy thử lại sau.'); } };
}
window.addEventListener('pagehide', () => { stopSpeech(); if (recognition) recognition.abort(); });


function readEditChanges(){const patch={};for(const k of ['days','people','budget']){const el=$('edit-'+k);if(el.value.trim())patch[k]=Number(el.value);}for(const k of ['pace','transport'])if($('edit-'+k).value)patch[k]=$('edit-'+k).value;if($('edit-interests').value.trim()){patch.interests=$('edit-interests').value.split(',').map(s=>s.trim()).filter(Boolean);if(patch.interests.length>8||patch.interests.some(s=>s.length>50))throw Error('Chọn tối đa 8 sở thích, mỗi sở thích tối đa 50 ký tự.');}const errors=validateRequest(normalizeRequest({...current.request,...patch}));if(errors.length)throw Error(errors[0]);return patch;}
function demoEdit(question,trip,patch){if(!Object.keys(patch).length)return makeDemoProposal(question,trip);const proposal=makeDemo({...trip.request,...patch});proposal.revision=(trip.revision||0)+1;return {answer:'Bản demo mới theo thông tin đã chọn; hoạt động được tạo lại từ dữ liệu mẫu. Hãy xem và duyệt trước khi áp dụng.',proposal};}
const editFields=document.createElement('details');editFields.className='edit-fields';editFields.hidden=true;editFields.innerHTML='<summary>Chọn thông tin muốn thay đổi</summary><div class="form-grid"><div><label for="edit-days">Số ngày mới</label><input id="edit-days" type="number" min="1" max="14"></div><div><label for="edit-people">Số người mới</label><input id="edit-people" type="number" min="1" max="20"></div></div><label for="edit-budget">Ngân sách mới · đ</label><input id="edit-budget" type="number" min="500000" max="1000000000"><div class="form-grid"><div><label for="edit-pace">Nhịp độ mới</label><select id="edit-pace"><option value="">Giữ nguyên</option><option>Thư thả</option><option>Cân bằng</option><option>Năng động</option></select></div><div><label for="edit-transport">Phương tiện mới</label><select id="edit-transport"><option value="">Giữ nguyên</option><option>Ô tô</option><option>Xe máy</option><option>Taxi / xe công nghệ</option><option>Phương tiện công cộng</option></select></div></div><label for="edit-interests">Sở thích mới · phân cách bằng dấu phẩy</label><input id="edit-interests" maxlength="300" placeholder="Ẩm thực, Thiên nhiên"><p>Để trống để giữ thông tin hiện tại. Viết yêu cầu rồi gửi; lịch trình chỉ đổi sau khi bạn duyệt.</p>';$('chat-form').before(editFields);
window.addEventListener('vietjourney:open-trip',event=>{if(chatBusy||emailBusy||$('generate-btn').disabled){event.preventDefault();return toast('Đợi yêu cầu hiện tại hoàn thành.');}current=event.detail;previousTrip=null;generation++;stopSpeech();resetChat();renderTrip();syncForm(current);$('result-panel').scrollIntoView({behavior:'smooth'});});
let accountUid=currentUser()?.uid;
onAccountChange(user=>{if(accountUid&&accountUid!==user?.uid){generation++;$('ticket-dialog')?.close();previousTrip=null;pendingProposal=null;stopSpeech();resetChat();$('generate-btn').disabled=false;$('loading-state').hidden=true;$('result-panel').setAttribute('aria-busy','false');if(current?.tripId){current=null;resultRoot.render(null);resetChat();$('trip-result').hidden=true;$('empty-state').hidden=false;}closeGuide();}accountUid=user?.uid;});

let ticketToken=null;
function openTicketEditor(){if(chatBusy||emailBusy||$('generate-btn').disabled)return toast('Đợi yêu cầu hiện tại hoàn thành.');ticketToken=generation;const s=current.request.costSettings;$('ticket-arrival').value=s.arrivalPerPerson;$('ticket-known').checked=s.arrivalKnown;$('ticket-activities').value=s.activitiesPerPersonDay||0;$('ticket-feedback').textContent='';$('ticket-dialog').showModal();}
$('close-ticket').onclick=()=>$('ticket-dialog').close();
$('ticket-form').onsubmit=async event=>{event.preventDefault();if(ticketToken!==generation)return $('ticket-feedback').textContent='Tour đã thay đổi. Đóng và mở lại để chỉnh.';if(chatBusy||emailBusy||$('generate-btn').disabled)return;const token=generation,trip=current;const settings={arrivalPerPerson:Number($('ticket-arrival').value),arrivalKnown:$('ticket-known').checked,activitiesPerPersonDay:Number($('ticket-activities').value)};const request=normalizeRequest({...trip.request,costSettings:{...trip.request.costSettings,...settings}}),errors=validateRequest(request);if(errors.length)return $('ticket-feedback').textContent=errors[0];$('ticket-preview').disabled=true;try{const result=trip.tripId&&!trip.demo?await api('/api/trips/'+trip.tripId+'/budget',{expectedRevision:trip.revision,costSettings:settings}):{proposal:finalizeTrip(request,trip.itinerary,{demo:trip.demo,revision:trip.revision+1,packing:trip.packing,emailStatus:trip.demo?'demo':'not_requested'})};if(token!==generation)return;$('ticket-dialog').close();openGuide();addBubble('assistant','Dự toán mới. Kiểm tra tổng chi phí rồi áp dụng.');showProposal({...result.proposal,proposalId:result.proposalId,expectedRevision:result.expectedRevision},token);}catch(error){if(token===generation)$('ticket-feedback').textContent=error.message;}finally{$('ticket-preview').disabled=false;}};

}
