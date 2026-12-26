'use strict';
const $ = (id) => document.getElementById(id);
const CATEGORY_KEYWORDS = {
  餐飲: ['早餐', '午餐', '晚餐', '宵夜', '便當', '飲料', '咖啡', '吃', '餐', '麵', '飯', '火鍋', '茶', '甜點', '小吃', '零食'],
  交通: ['捷運', '公車', '計程車', '高鐵', '台鐵', '火車', '加油', '停車', 'uber', '機票', '車票', '悠遊卡'],
  居家: ['房租', '水費', '電費', '瓦斯', '網路', '管理費', '家具', '電話費'],
  日用: ['衛生紙', '洗衣', '全聯', '超市', '好市多', '買菜', '清潔', '牙膏', '洗髮'],
  娛樂: ['電影', '遊戲', 'ktv', '唱歌', '門票', '旅遊', '住宿', 'netflix', '展覽'],
  購物: ['衣服', '鞋', '蝦皮', 'momo', '包包', '禮物', '3c'],
  醫療: ['看醫生', '診所', '藥', '掛號', '牙醫', '醫院', '健檢'],
  其他: [],
};
const CATEGORIES = Object.keys(CATEGORY_KEYWORDS);
// 在自己電腦上開時，連到 dev/server.js 的模擬後端
const DEV = ['localhost', '127.0.0.1'].includes(location.hostname);

let state, month, invite, canNotify = false;
let form = null; // 編輯中的那筆帳
let requestNo = 0;

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const money = (n) => '$' + n.toLocaleString('en-US');
const other = () => state.members.find((m) => m.id !== state.me);
const nameOf = (id) => (id === state.me ? '我' : state.members.find((m) => m.id === id).name);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

// LINE 登入前後，邀請碼可能直接在網址上，也可能包在 liff.state 裡
function readInvite() {
  const params = new URLSearchParams(location.search);
  const state = params.get('liff.state') || '';
  const found = params.get('invite') || new URLSearchParams(state.slice(state.indexOf('?') + 1)).get('invite');
  if (found) sessionStorage.invite = found;
  return found || sessionStorage.invite || undefined;
}

function showMessage(text) {
  $('app').hidden = true;
  $('message').hidden = false;
  $('message').textContent = text;
}

async function api(action, extra = {}) {
  const token = DEV ? 'dev-' + (new URLSearchParams(location.search).get('as') || 'A') : liff.getAccessToken();
  let result;
  try {
    // 以純文字送出，Apps Script 不支援 CORS 預檢請求
    const res = await fetch(DEV ? '/api' : CONFIG.API_URL, { method: 'POST', body: JSON.stringify({ token, invite, month, action, ...extra }) });
    result = await res.json();
  } catch {
    throw new Error('連線失敗，請檢查網路後再試一次');
  }
  if (result.ok) return result.data;
  if (result.code === 'AUTH' && !DEV && !liff.isInClient() && liff.isLoggedIn() && !sessionStorage.relogin) {
    sessionStorage.relogin = '1';
    liff.logout();
    liff.login({ redirectUri: location.href });
  }
  const error = new Error(result.message);
  error.code = result.code;
  throw error;
}

async function load() {
  const no = ++requestNo;
  $('app').setAttribute('aria-busy', 'true');
  try {
    const next = await api('list');
    sessionStorage.removeItem('relogin');
    if (no === requestNo) { state = next; render(); }
  } catch (err) {
    if (no !== requestNo) return;
    if (state && err.code !== 'FORBIDDEN') { month = state.month; render(); toast(err.message); } else {
      showMessage(err.code === 'FORBIDDEN' && !invite
        ? '這個 LINE 帳號還沒加入記帳本。\n第一次使用，請點網址裡有「invite=」的邀請連結。' : err.message);
    }
  } finally {
    $('app').removeAttribute('aria-busy');
  }
}

function render() {
  $('message').hidden = true;
  $('app').hidden = false;
  const [y, m] = month.split('-').map(Number);
  $('month').textContent = `${y} 年 ${m} 月`;
  const expenses = state.entries.filter((e) => e.type === '支出');
  const sum = (list) => list.reduce((t, e) => t + e.amount, 0);
  $('total').textContent = money(sum(expenses));
  $('paid').textContent = state.members
    .map((p) => `${nameOf(p.id)}付了 ${money(sum(expenses.filter((e) => e.payerId === p.id)))}`).join('　');

  const partner = other() ? other().name : '對方';
  const b = state.balance;
  $('balance').textContent = b === 0 ? '目前互不相欠' : b > 0 ? `${partner}要給你 ${money(b)}` : `你要給${partner} ${money(-b)}`;
  $('settle').hidden = b === 0 || !other();
  $('invite').hidden = Boolean(other());
  $('share').hidden = !invite;
  $('skipped').hidden = !state.skipped;
  $('skipped').textContent = `試算表裡有 ${state.skipped} 列資料格式不正確，沒有算進來。`;
  renderList();
  renderStats(expenses, sum(expenses));
}

function renderList() {
  const list = $('list');
  list.replaceChildren();
  if (!state.entries.length) return list.append(el('p', 'empty', '這個月還沒有帳目'));
  state.entries.forEach((e, i) => {
    if (i === 0 || state.entries[i - 1].date !== e.date) {
      const d = new Date(e.date + 'T00:00:00');
      list.append(el('h2', 'day', `${d.getMonth() + 1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`));
    }
    const last = !state.entries[i + 1] || state.entries[i + 1].date !== e.date;
    const row = el('button', 'entry' + (last ? ' last' : ''));
    const left = el('span', '', e.item);
    left.append(el('small', '', e.type === '還款' ? `${nameOf(e.payerId)}給${(e.payerId === state.me ? other()?.name ?? '對方' : '我')}`
      : `${e.category}・${nameOf(e.payerId)}付・${splitLabel(e.split, e.payerId)}`));
    row.append(left, el('span', 'money', money(e.amount)));
    row.onclick = () => openForm(e);
    list.append(row);
  });
}

function renderStats(expenses, total) {
  const box = $('stats');
  box.replaceChildren();
  if (!total) return box.append(el('p', 'empty', '這個月還沒有支出'));
  const sums = {};
  expenses.forEach((e) => { sums[e.category] = (sums[e.category] || 0) + e.amount; });
  Object.entries(sums).sort((a, b) => b[1] - a[1]).forEach(([name, amount]) => {
    const row = el('div', 'stat');
    const head = el('div');
    head.append(el('span', '', name), el('span', 'money', `${money(amount)}（${Math.round(amount / total * 100)}%）`));
    const track = el('div', 'track');
    const fill = el('i');
    fill.style.width = amount / total * 100 + '%';
    track.append(fill);
    row.append(head, track);
    box.append(row);
  });
}

function splitLabel(split, payerId) {
  if (split === '平分') return '平分';
  const mine = (split === '不分攤') === (payerId === state.me);
  return mine ? '算我的' : `算${other() ? other().name : '對方'}的`;
}

function chips(box, options, selected, onPick) {
  box.replaceChildren(...options.map(([value, label]) => {
    const b = el('button', '', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(value === selected));
    b.onclick = () => onPick(value);
    return b;
  }));
}

function renderForm() {
  const settle = form.type === '還款';
  $('form-title').textContent = (form.isNew ? '' : '修改') + (settle ? (form.isNew ? '記錄還款' : '還款') : form.isNew ? '記一筆' : '帳目');
  document.querySelectorAll('.expense-only').forEach((n) => { n.hidden = settle; });
  $('payer-label').textContent = settle ? '誰還錢' : '誰付的';
  chips($('categories'), CATEGORIES.map((c) => [c, c]), form.category, (v) => { form.category = v; form.categoryPicked = true; renderForm(); });
  chips($('payers'), state.members.map((m) => [m.id, nameOf(m.id)]), form.payerId, (v) => { form.payerId = v; renderForm(); });
  chips($('splits'), ['平分', '不分攤', '全算對方'].map((s) => [s, splitLabel(s, form.payerId)]), form.split, (v) => { form.split = v; renderForm(); });
}

function openForm(entry) {
  const isNew = !entry.id;
  form = {
    id: isNew ? newId() : entry.id, isNew, type: entry.type || '支出', payerId: entry.payerId || state.me,
    category: entry.category || '其他', split: entry.split || '平分', categoryPicked: !isNew,
  };
  $('amount').value = entry.amount || '';
  $('item').value = entry.item || '';
  $('date').value = entry.date || today();
  $('form-error').textContent = '';
  $('delete').hidden = isNew;
  $('notify-row').hidden = !(isNew && canNotify);
  $('notify').checked = localStorage.notify !== 'off';
  renderForm();
  $('dialog').showModal();
  if (isNew) $('amount').focus();
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function setBusy(busy) {
  form.busy = busy;
  ['save', 'delete', 'close'].forEach((id) => { $(id).disabled = busy; });
  $('save').textContent = busy ? '處理中…' : '儲存';
}

async function commit(action, extra, done) {
  if (form.busy) return false;
  setBusy(true);
  $('form-error').textContent = '';
  try {
    const next = await api(action, extra);
    requestNo++; // 讓還在路上的舊查詢作廢
    state = next;
    month = next.month;
    render();
    $('dialog').close();
    toast(done);
    return true;
  } catch (err) {
    $('form-error').textContent = err.message;
    return false;
  } finally {
    setBusy(false);
  }
}

async function save(event) {
  event.preventDefault();
  const settle = form.type === '還款';
  const amount = Number($('amount').value);
  const date = $('date').value;
  if (!Number.isInteger(amount) || amount < 1) { $('form-error').textContent = '請輸入金額（整數）'; return $('amount').focus(); }
  if (!date) { $('form-error').textContent = '請選擇日期'; return; }
  const entry = {
    id: form.id, type: form.type, date, amount, payerId: form.payerId,
    item: settle ? '還款' : $('item').value.trim() || form.category, category: settle ? '' : form.category, split: settle ? '' : form.split,
  };
  const notify = form.isNew && canNotify && $('notify').checked;
  if (form.isNew && canNotify) localStorage.notify = notify ? 'on' : 'off';
  if (!await commit(form.isNew ? 'add' : 'update', { entry, month: date.slice(0, 7) }, '已儲存')) return;
  if (!notify) return;
  try {
    // 訊息兩個人都會看到，所以用名字，不用「我」
    const full = (id) => state.members.find((m) => m.id === id).name;
    const partner = state.members.find((m) => m.id !== entry.payerId);
    const how = { 平分: '平分', 不分攤: `算${full(entry.payerId)}的`, 全算對方: `算${partner ? partner.name : '對方'}的` }[entry.split];
    const text = settle ? `💰 ${full(entry.payerId)}還款 ${money(amount)}` : `📒 ${entry.item} ${money(amount)}\n${full(entry.payerId)}付・${how}`;
    await liff.sendMessages([{ type: 'text', text }]);
  } catch {
    toast('帳已存好，但訊息沒有傳出去');
  }
}

async function shareInvite() {
  const url = DEV ? `${location.origin}/?as=B&invite=${invite}` : `https://liff.line.me/${CONFIG.LIFF_ID}?invite=${invite}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('已複製，貼到你們的對話框');
  } catch {
    prompt('請複製這個連結', url);
  }
}

function changeMonth(step) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + step, 1);
  month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  load();
}

function showTab(stats) {
  $('list').hidden = stats;
  $('stats').hidden = !stats;
  $('tab-list').setAttribute('aria-pressed', String(!stats));
  $('tab-stats').setAttribute('aria-pressed', String(stats));
}

$('prev').onclick = () => changeMonth(-1);
$('next').onclick = () => changeMonth(1);
$('tab-list').onclick = () => showTab(false);
$('tab-stats').onclick = () => showTab(true);
$('add').onclick = () => openForm({});
$('settle').onclick = () => openForm({ type: '還款', amount: Math.abs(state.balance), payerId: state.balance < 0 ? state.me : other().id });
$('share').onclick = shareInvite;
$('close').onclick = () => $('dialog').close();
$('dialog').addEventListener('cancel', (e) => { if (form.busy) e.preventDefault(); });
$('form').onsubmit = save;
$('delete').onclick = () => { if (confirm('確定要刪除這筆嗎？')) commit('delete', { id: form.id }, '已刪除'); };
$('amount').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, ''); };
$('item').oninput = (e) => {
  if (form.categoryPicked) return;
  const text = e.target.value.toLowerCase();
  form.category = CATEGORIES.find((c) => CATEGORY_KEYWORDS[c].some((k) => text.includes(k))) || '其他';
  renderForm();
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && state && !$('dialog').open) load(); });

(async function start() {
  month = today().slice(0, 7);
  invite = readInvite(); // liff.init 可能改動網址，所以前後各讀一次
  if (!DEV) {
    if (!CONFIG.LIFF_ID || !CONFIG.API_URL) return showMessage('尚未設定完成。\n請在 config.js 填入 LIFF_ID 和 API_URL。');
    try {
      await liff.init({ liffId: CONFIG.LIFF_ID });
    } catch (err) {
      return showMessage('LINE 初始化失敗：' + err.message);
    }
    if (!liff.isLoggedIn()) return liff.login({ redirectUri: location.href });
    const context = liff.getContext();
    canNotify = liff.isInClient() && ['utou', 'group', 'room'].includes(context && context.type);
  }
  invite = readInvite();
  await load();
})();
