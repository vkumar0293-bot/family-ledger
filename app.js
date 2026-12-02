'use strict';
/* Family Ledger — rent, agreements, shop collections, bills, loans.
   All data stays on this device: records in localStorage, agreement files in IndexedDB. */

// ---------- storage ----------
const KEY = 'familyledger.v1';
const blank = () => ({
  buildings: [], tenants: [], rentPayments: [], collections: [], bills: [], billPayments: [],
  loans: [], loanPayments: [], settings: { remindDays: 5 },
});
let db = load();
function load() {
  try { const d = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); d.settings = Object.assign(blank().settings, d.settings); return d; }
  catch { return blank(); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }

const idb = new Promise((res, rej) => {
  const r = indexedDB.open('familyledger-docs', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('docs');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
function idbReq(mode, fn) {
  return idb.then(d => new Promise((res, rej) => {
    const tx = d.transaction('docs', mode); const st = tx.objectStore('docs');
    const r = fn(st); let out;
    if (r) r.onsuccess = () => { out = r.result; };
    tx.oncomplete = () => res(out); tx.onerror = () => rej(tx.error);
  }));
}
const docPut = (id, file) => idbReq('readwrite', s => s.put({ name: file.name, type: file.type, blob: file }, id));
const docGet = id => idbReq('readonly', s => s.get(id));
const docDel = id => idbReq('readwrite', s => s.delete(id));
const docKeys = () => idbReq('readonly', s => s.getAllKeys());

// ---------- helpers ----------
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const money = n => inr.format(Math.round(+n || 0));
const compact = n => {
  n = Math.round(n); const t = (v, s) => '₹' + (+v.toFixed(1)).toString() + s;
  return n >= 1e7 ? t(n / 1e7, 'Cr') : n >= 1e5 ? t(n / 1e5, 'L') : n >= 1e3 ? t(n / 1e3, 'k') : '₹' + n;
};
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const thisMonth = () => today().slice(0, 7);
const monthOf = s => (s || '').slice(0, 7);
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const daysInMonth = m => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
const addMonths = (s, n) => {
  const [y, m, d] = s.split('-').map(Number); const t = new Date(y, m - 1 + n, 1);
  t.setDate(Math.min(d || 1, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())); return iso(t);
};
const monthAdd = (m, n) => addMonths(m + '-01', n).slice(0, 7);
const monthLabel = m => parse(m + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const monthShort = m => parse(m + '-01').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
const dateLabel = s => s ? parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const dayLabel = s => parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const daysFromToday = s => Math.round((parse(s) - parse(today())) / 86400000);
const sum = (arr, f) => arr.reduce((t, x) => t + (+f(x) || 0), 0);
const dueDateIn = (m, day) => `${m}-${pad(Math.min(+day || 1, daysInMonth(m)))}`;
const byDate = k => (a, b) => (a[k] || '').localeCompare(b[k] || '');
const relDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const MODES = [['paytm', 'Paytm', 'var(--s1)'], ['phonepe', 'PhonePe', 'var(--s2)'], ['cash', 'Cash', 'var(--s3)']];
const PAY_MODES = ['Cash', 'UPI', 'Paytm', 'PhonePe', 'Bank transfer', 'Cheque'];
const REPEATS = { once: ['One-time', 0], monthly: ['Every month', 1], bimonthly: ['Every 2 months', 2], quarterly: ['Every 3 months', 3], halfyearly: ['Every 6 months', 6], yearly: ['Every year', 12] };
const BILL_CATS = ['Electricity', 'Water', 'Gas', 'Internet / Phone', 'Property tax', 'Insurance', 'Maintenance', 'School fees', 'Credit card', 'Subscription', 'Shop rent', 'Other'];

const ui = { month: thisMonth(), building: 'all' };
const BUILDING_TYPES = ['Residential', 'Commercial', 'Mixed (shops + homes)', 'Land / plot', 'Other'];
const buildingName = id => db.buildings.find(b => b.id === id)?.name || '';
const buildingOptions = () => [['', '— None —'], ...db.buildings.map(b => [b.id, b.name])];
// tenant/bill place label: "Building · unit"
const placeLabel = t => [buildingName(t.buildingId), t.unit].filter(Boolean).join(' · ');
function buildingStats(bId, m = thisMonth()) {
  const ts = db.tenants.filter(t => (bId === '' ? !buildingName(t.buildingId) : t.buildingId === bId));
  const active = ts.filter(t => tenantActiveIn(t, m));
  const st = active.map(t => rentStatus(t, m));
  return {
    tenants: active, occupied: active.length,
    rent: sum(active, t => t.rent), collected: sum(st, s => s.paid), pending: sum(st, s => s.bal),
    owed: sum(active, t => { const s = rentStatus(t, m); return arrears(t).total + (s.state !== 'overdue' ? s.bal : 0); }), deposits: sum(active, t => t.deposit),
    expiring: active.filter(t => t.agreementEnd && daysFromToday(t.agreementEnd) <= 60).length,
  };
}

// ---------- domain logic ----------
function tenantActiveIn(t, m) {
  if (t.start && monthOf(t.start) > m) return false;
  if (t.vacatedOn && monthOf(t.vacatedOn) < m) return false;
  return true;
}
function rentStatus(t, m) {
  const due = +t.rent || 0;
  const paid = sum(db.rentPayments.filter(p => p.tenantId === t.id && p.month === m), p => p.amount);
  const bal = Math.max(0, due - paid);
  const dueOn = dueDateIn(m, t.dueDay);
  let state = 'paid';
  if (bal > 0) state = today() > dueOn ? 'overdue' : paid > 0 ? 'partial' : 'due';
  return { due, paid, bal, dueOn, state };
}
function arrears(t) {
  // unpaid rent for months whose due date has passed (last 24 months)
  let total = 0, months = 0; const cur = thisMonth();
  for (let i = 23; i >= 0; i--) {
    const m = monthAdd(cur, -i);
    if (!tenantActiveIn(t, m)) continue;
    const s = rentStatus(t, m);
    if (s.bal > 0 && today() > s.dueOn) { total += s.bal; months++; }
  }
  return { total, months };
}
const STATUS_BADGE = {
  paid: '<span class="badge good">✓ Paid</span>',
  partial: '<span class="badge warn">◐ Partial</span>',
  due: '<span class="badge info">• Due</span>',
  overdue: '<span class="badge bad">! Overdue</span>',
  na: '<span class="badge mute">—</span>',
};

function calcEmi(P, ratePct, n) {
  P = +P; n = +n; const r = (+ratePct || 0) / 1200;
  if (!P || !n) return 0;
  if (!r) return P / n;
  return P * r * (1 + r) ** n / ((1 + r) ** n - 1);
}
function loanCalc(l) {
  const r = (+l.rate || 0) / 1200;
  const pays = db.loanPayments.filter(p => p.loanId === l.id).sort(byDate('date'));
  let bal = +l.principal || 0, paid = 0, i = 0, m = monthOf(l.start || today()), first = true;
  const end = thisMonth();
  while (m <= end) {
    const hasPay = pays.some(p => monthOf(p.date) === m);
    if (!first && (m < end || hasPay)) bal += bal * r;
    first = false;
    while (i < pays.length && monthOf(pays[i].date) <= m) { bal -= +pays[i].amount; paid += +pays[i].amount; i++; }
    m = monthAdd(m, 1);
  }
  for (; i < pays.length; i++) { bal -= +pays[i].amount; paid += +pays[i].amount; }
  const emi = +l.emi || calcEmi(l.principal, l.rate, l.tenure);
  const closed = bal <= 1;
  const paidThisMonth = pays.some(p => monthOf(p.date) === end);
  const nextDue = closed ? null : paidThisMonth ? dueDateIn(monthAdd(end, 1), l.emiDay) : dueDateIn(end, l.emiDay);
  const left = closed ? 0 : emi > 0 ? Math.ceil(r ? Math.log(emi / (emi - bal * r)) / Math.log(1 + r) : bal / emi) : null;
  return { bal: Math.max(0, bal), paid, emi, closed, nextDue, count: pays.length, left: Number.isFinite(left) ? left : null, paidThisMonth };
}

function monthSummary(m) {
  const col = db.collections.filter(c => monthOf(c.date) === m);
  const shop = { paytm: sum(col, c => c.paytm), phonepe: sum(col, c => c.phonepe), cash: sum(col, c => c.cash) };
  shop.total = shop.paytm + shop.phonepe + shop.cash;
  const rent = sum(db.rentPayments.filter(p => p.month === m), p => p.amount);
  const active = db.tenants.filter(t => tenantActiveIn(t, m));
  const rentDue = sum(active, t => t.rent);
  const rentPending = active.filter(t => rentStatus(t, m).bal > 0).length;
  const billsPaid = sum(db.billPayments.filter(p => monthOf(p.paidOn) === m), p => p.amount);
  const loanById = Object.fromEntries(db.loans.map(l => [l.id, l]));
  const lp = db.loanPayments.filter(p => monthOf(p.date) === m && loanById[p.loanId]);
  const emiPaid = sum(lp.filter(p => loanById[p.loanId].direction !== 'given'), p => p.amount);
  const loanIn = sum(lp.filter(p => loanById[p.loanId].direction === 'given'), p => p.amount);
  const inn = rent + shop.total + loanIn, out = billsPaid + emiPaid;
  return { shop, days: col.length, rent, rentDue, rentPending, billsPaid, emiPaid, loanIn, in: inn, out, net: inn - out };
}

function attentionItems() {
  const items = []; const rd = +db.settings.remindDays || 5; const m = thisMonth();
  for (const b of db.bills.filter(b => !b.done)) {
    const d = daysFromToday(b.dueDate);
    if (d <= rd) items.push({ lvl: d < 0 ? 'bad' : 'warn', date: b.dueDate, title: `${b.name} — ${money(b.amount)}`, sub: `${d < 0 ? 'Overdue, was due' : 'Due'} ${dateLabel(b.dueDate)} (${relDays(d)})`, act: `<button class="btn sm" data-a="payBill" data-id="${b.id}">Mark paid</button>` });
  }
  for (const t of db.tenants.filter(t => tenantActiveIn(t, m))) {
    const s = rentStatus(t, m); const d = daysFromToday(s.dueOn);
    if (s.bal > 0 && d <= rd) items.push({ lvl: d < 0 ? 'bad' : 'warn', date: s.dueOn, title: `Rent from ${t.name} — ${money(s.bal)}`, sub: `${placeLabel(t) ? placeLabel(t) + ' · ' : ''}${d < 0 ? 'Overdue since' : 'Due'} ${dateLabel(s.dueOn)} (${relDays(d)})`, act: `<button class="btn sm" data-a="payRent" data-id="${t.id}">Record</button>` });
    const a = arrears(t); const prev = a.total - (s.state === 'overdue' ? s.bal : 0);
    if (prev > 0) items.push({ lvl: 'bad', date: '0000', title: `${t.name}: older rent pending ${money(prev)}`, sub: `Unpaid from earlier months`, act: `<a class="btn sm" href="#tenants">View</a>` });
    if (t.agreementEnd && !t.vacatedOn) {
      const ad = daysFromToday(t.agreementEnd);
      if (ad <= 60) items.push({ lvl: ad < 0 ? 'bad' : 'info', date: t.agreementEnd, title: `Agreement ${ad < 0 ? 'expired' : 'expiring'} — ${t.name}`, sub: `${ad < 0 ? 'Ended' : 'Ends'} ${dateLabel(t.agreementEnd)} (${relDays(ad)}). Renew it.`, act: `<button class="btn sm" data-a="editTenant" data-id="${t.id}">Update</button>` });
    }
  }
  for (const l of db.loans) {
    const c = loanCalc(l); if (c.closed || !c.nextDue) continue;
    const d = daysFromToday(c.nextDue);
    if (d <= rd) {
      const given = l.direction === 'given';
      items.push({ lvl: d < 0 ? 'bad' : 'warn', date: c.nextDue, title: `${given ? 'Collect from' : 'EMI'} ${l.name} — ${money(c.emi)}`, sub: `${d < 0 ? 'Overdue since' : 'Due'} ${dateLabel(c.nextDue)} (${relDays(d)})`, act: `<button class="btn sm" data-a="payLoan" data-id="${l.id}">${given ? 'Received' : 'Paid'}</button>` });
    }
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  return items.sort((a, b) => rank[a.lvl] - rank[b.lvl] || a.date.localeCompare(b.date));
}

// ---------- forms ----------
function fieldHTML(f, v) {
  if (f.type === 'heading') return `<h3 class="fsec">${esc(f.label)}</h3>`;
  v = v ?? f.default ?? '';
  const req = f.required ? 'required' : '';
  let input;
  if (f.type === 'select') {
    input = `<select name="${f.k}" ${req}>${f.options.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea name="${f.k}" rows="2">${esc(v)}</textarea>`;
  } else if (f.type === 'file') {
    input = `<input type="file" name="${f.k}" accept="${f.accept || ''}">`;
  } else {
    const num = f.type === 'number' ? `step="${f.step || 'any'}" min="${f.min ?? 0}" ${f.max ? `max="${f.max}"` : ''} inputmode="decimal"` : '';
    input = `<input type="${f.type || 'text'}" name="${f.k}" value="${esc(v)}" ${req} ${num} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}>`;
  }
  return `<label class="field ${f.wide ? 'wide' : ''}"><span>${esc(f.label)}${f.required ? ' *' : ''}</span>${input}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;
}
function openForm({ title, fields, values = {}, onSave, onDelete, saveLabel = 'Save', intro = '', wide = false }) {
  const dlg = $('#dlg'); dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = `<form class="form" novalidate><h2>${esc(title)}</h2>${intro}<div class="grid">${fields.map(f => fieldHTML(f, values[f.k])).join('')}</div>
    <div class="actions">${onDelete ? '<button type="button" class="btn danger" data-x="del">Delete</button>' : ''}<span class="spacer"></span>
    <button type="button" class="btn" data-x="cancel">Cancel</button><button type="submit" class="btn primary">${esc(saveLabel)}</button></div></form>`;
  const form = $('form', dlg);
  form.onsubmit = async e => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const v = {};
    for (const f of fields) {
      const el = form.elements[f.k]; if (!el) continue;
      v[f.k] = f.type === 'number' ? (el.value === '' ? '' : +el.value) : f.type === 'file' ? (el.files[0] || null) : el.value.trim();
    }
    const r = await onSave(v);
    if (r !== false) { save(); dlg.close(); render(); }
  };
  $('[data-x=cancel]', dlg).onclick = () => dlg.close();
  if (onDelete) $('[data-x=del]', dlg).onclick = async () => {
    if (confirm('Delete this record? This cannot be undone.')) { await onDelete(); save(); dlg.close(); render(); toast('Deleted'); }
  };
  dlg.showModal();
  const first = form.querySelector('input:not([type=file]),select'); if (first) first.focus();
}
function openInfo(title, html) {
  const dlg = $('#dlg'); dlg.className = '';
  dlg.innerHTML = `<div class="form"><h2>${esc(title)}</h2>${html}<div class="actions"><span class="spacer"></span><button class="btn primary" data-x="close">Close</button></div></div>`;
  $('[data-x=close]', dlg).onclick = () => dlg.close();
  dlg.showModal();
}

// ---------- actions ----------
const buildingFields = () => [
  { k: 'name', label: 'Building name', required: true, placeholder: 'e.g. Main Road Complex' },
  { k: 'type', label: 'Type', type: 'select', options: BUILDING_TYPES },
  { k: 'address', label: 'Address', type: 'textarea', wide: true },
  { k: 'units', label: 'Number of units / shops', type: 'number', step: 1, hint: 'Used to show vacant units' },
  { k: 'propertyTaxId', label: 'Property tax / khata no.', placeholder: 'optional' },
  { k: 'electricityNo', label: 'Electricity consumer no(s).', placeholder: 'optional' },
  { k: 'waterNo', label: 'Water connection no.', placeholder: 'optional' },
  { k: 'ownerName', label: 'Owner / landlord name', placeholder: 'Used in rental agreements' },
  { k: 'ownerRelation', label: 'Owner S/o, D/o, W/o', placeholder: 'e.g. S/o Ram Kumar' },
  { k: 'ownerAddress', label: 'Owner address', type: 'textarea', wide: true },
  { k: 'notes', label: 'Notes', type: 'textarea', wide: true, placeholder: 'Caretaker, society, documents location…' },
];
const tenantFields = () => [
  { k: 'name', label: 'Tenant name', required: true },
  { k: 'phone', label: 'Mobile number', type: 'tel', placeholder: '98xxxxxxxx' },
  { k: 'buildingId', label: 'Building', type: 'select', options: buildingOptions() },
  { k: 'unit', label: 'Unit / shop / flat no.', placeholder: 'e.g. Shop 2, Ground floor' },
  { k: 'rent', label: 'Monthly rent (₹)', type: 'number', required: true },
  { k: 'dueDay', label: 'Rent due on day', type: 'number', min: 1, max: 31, step: 1, default: 5, required: true },
  { k: 'deposit', label: 'Security deposit (₹)', type: 'number' },
  { k: 'escalation', label: 'Yearly increase (%)', type: 'number', hint: 'As per agreement' },
  { k: 'start', label: 'Agreement start', type: 'date', required: true, default: today() },
  { k: 'agreementEnd', label: 'Agreement end', type: 'date' },
  { k: 'vacatedOn', label: 'Vacated on', type: 'date', hint: 'Leave empty while tenant stays' },
  { k: 'doc', label: 'Agreement document', type: 'file', accept: 'image/*,application/pdf', hint: 'PDF or photo — replaces any existing file' },
  { k: 'notes', label: 'Notes', type: 'textarea', wide: true },
];
async function saveTenantDoc(t, file) {
  if (!file) return;
  if (t.docId) await docDel(t.docId).catch(() => {});
  t.docId = uid(); t.docName = file.name;
  await docPut(t.docId, file);
}
const actions = {
  addBuilding() {
    openForm({ title: 'Add building', fields: buildingFields(), onSave: v => { db.buildings.push({ id: uid(), ...v }); toast('Building added'); } });
  },
  editBuilding(id) {
    const b = db.buildings.find(x => x.id === id);
    openForm({ title: 'Edit building', fields: buildingFields(), values: b,
      onSave: v => { Object.assign(b, v); toast('Saved'); },
      onDelete: () => {
        // tenants and bills stay; they just become "no building"
        for (const t of db.tenants) if (t.buildingId === id) t.buildingId = '';
        for (const x of db.bills) if (x.buildingId === id) x.buildingId = '';
        db.buildings = db.buildings.filter(x => x.id !== id);
        if (ui.building === id) ui.building = 'all';
      } });
  },
  filterBuilding(id) { ui.building = id; render(); },
  addTenant(bId) {
    const pre = typeof bId === 'string' ? bId : (ui.building !== 'all' ? ui.building : '');
    openForm({ title: 'Add tenant', fields: tenantFields(), values: { buildingId: pre }, onSave: async v => {
      const { doc, ...rest } = v; const t = { id: uid(), ...rest }; await saveTenantDoc(t, doc); db.tenants.push(t); toast('Tenant added');
    } });
  },
  editTenant(id) {
    const t = db.tenants.find(x => x.id === id);
    openForm({ title: 'Edit tenant', fields: tenantFields(), values: t,
      intro: t.docName ? `<div class="note">Agreement on file: ${esc(t.docName)}</div>` : '',
      onSave: async v => { const { doc, ...rest } = v; Object.assign(t, rest); await saveTenantDoc(t, doc); toast('Saved'); },
      onDelete: async () => {
        if (t.docId) await docDel(t.docId).catch(() => {});
        db.tenants = db.tenants.filter(x => x.id !== id); db.rentPayments = db.rentPayments.filter(p => p.tenantId !== id);
      } });
  },
  payRent(id, el) {
    const t = db.tenants.find(x => x.id === id);
    const m = el?.dataset.month || thisMonth(); const s = rentStatus(t, m);
    openForm({ title: `Record rent — ${t.name}`, saveLabel: 'Record payment',
      intro: `<div class="muted">Monthly rent ${money(t.rent)}${s.paid ? ` · already received ${money(s.paid)} for ${monthLabel(m)}` : ''}</div>`,
      fields: [
        { k: 'month', label: 'Rent for month', type: 'month', required: true, default: m },
        { k: 'amount', label: 'Amount received (₹)', type: 'number', required: true, default: s.bal || t.rent },
        { k: 'date', label: 'Received on', type: 'date', required: true, default: today() },
        { k: 'mode', label: 'Mode', type: 'select', options: PAY_MODES, default: 'UPI' },
        { k: 'note', label: 'Note', wide: true },
      ],
      onSave: v => { db.rentPayments.push({ id: uid(), tenantId: id, ...v }); toast('Rent recorded'); } });
  },
  rentHistory(id) {
    const t = db.tenants.find(x => x.id === id);
    const pays = db.rentPayments.filter(p => p.tenantId === id).sort(byDate('date')).reverse();
    openInfo(`Rent history — ${t.name}`, pays.length ? `<div class="table-wrap"><table><thead><tr><th>For</th><th>Received</th><th>Mode</th><th class="r">Amount</th><th></th></tr></thead><tbody>${pays.map(p => `<tr><td>${monthShort(p.month)}</td><td>${dateLabel(p.date)}</td><td>${esc(p.mode)}${p.note ? `<br><small>${esc(p.note)}</small>` : ''}</td><td class="r">${money(p.amount)}</td><td><button class="btn link" data-a="delRentPay" data-id="${p.id}">Remove</button></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="r">${money(sum(pays, p => p.amount))}</td><td></td></tr></tfoot></table></div>` : '<div class="empty">No payments yet.</div>');
  },
  delRentPay(id) {
    if (!confirm('Remove this payment?')) return;
    db.rentPayments = db.rentPayments.filter(p => p.id !== id); save(); $('#dlg').close(); render(); toast('Removed');
  },
  async openDoc(id) {
    const t = db.tenants.find(x => x.id === id); const d = t.docId && await docGet(t.docId);
    if (!d) return toast('No document stored on this device');
    const url = URL.createObjectURL(d.blob); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  whatsapp(id) {
    const t = db.tenants.find(x => x.id === id); const m = thisMonth(); const s = rentStatus(t, m);
    let ph = (t.phone || '').replace(/\D/g, ''); if (ph.length === 10) ph = '91' + ph;
    const msg = `Namaste ${t.name}, a gentle reminder that the rent of ${money(s.bal || t.rent)} for ${monthLabel(m)}${placeLabel(t) ? ` (${placeLabel(t)})` : ''} is due on ${dateLabel(s.dueOn)}. Thank you.`;
    window.open(`https://wa.me/${ph}?text=${encodeURIComponent(msg)}`, '_blank');
  },

  saveCollection() {
    const f = $('#entry'); if (!f.reportValidity()) return;
    const v = { date: f.date.value, paytm: +f.paytm.value || 0, phonepe: +f.phonepe.value || 0, cash: +f.cash.value || 0, note: f.note.value.trim() };
    const ex = db.collections.find(c => c.date === v.date);
    if (ex) Object.assign(ex, v); else db.collections.push({ id: uid(), ...v });
    save(); ui.month = monthOf(v.date); render(); toast(`Saved ${dayLabel(v.date)} — ${money(v.paytm + v.phonepe + v.cash)}`);
  },
  editCollection(id) {
    const c = db.collections.find(x => x.id === id);
    openForm({ title: `Collection — ${dayLabel(c.date)}`, values: c,
      fields: [{ k: 'date', label: 'Date', type: 'date', required: true }, { k: 'paytm', label: 'Paytm (₹)', type: 'number' }, { k: 'phonepe', label: 'PhonePe (₹)', type: 'number' }, { k: 'cash', label: 'Cash (₹)', type: 'number' }, { k: 'note', label: 'Note', wide: true }],
      onSave: v => {
        const clash = db.collections.find(x => x.date === v.date && x.id !== id);
        if (clash) { alert('There is already an entry for that date. Edit that one instead.'); return false; }
        Object.assign(c, v, { paytm: +v.paytm || 0, phonepe: +v.phonepe || 0, cash: +v.cash || 0 });
      },
      onDelete: () => { db.collections = db.collections.filter(x => x.id !== id); } });
  },
  exportCollections() {
    const rows = db.collections.filter(c => monthOf(c.date) === ui.month).sort(byDate('date'));
    const csv = ['Date,Paytm,PhonePe,Cash,Total,Note', ...rows.map(c => [c.date, c.paytm, c.phonepe, c.cash, c.paytm + c.phonepe + c.cash, `"${(c.note || '').replace(/"/g, '""')}"`].join(','))].join('\n');
    download(`shop-collection-${ui.month}.csv`, csv, 'text/csv');
  },

  addBill(id) {
    const b = id ? db.bills.find(x => x.id === id) : null;
    openForm({ title: b ? 'Edit bill' : 'Add bill reminder', values: b || {},
      fields: [
        { k: 'name', label: 'Bill name', required: true, placeholder: 'e.g. Shop electricity' },
        { k: 'category', label: 'Category', type: 'select', options: BILL_CATS },
        { k: 'buildingId', label: 'For building', type: 'select', options: [['', 'Home / shop / general'], ...db.buildings.map(x => [x.id, x.name])] },
        { k: 'amount', label: 'Usual amount (₹)', type: 'number', required: true },
        { k: 'dueDate', label: 'Next due date', type: 'date', required: true, default: today() },
        { k: 'repeat', label: 'Repeats', type: 'select', options: Object.entries(REPEATS).map(([k, [l]]) => [k, l]), default: 'monthly' },
        { k: 'account', label: 'Consumer / account no.', placeholder: 'optional' },
        { k: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ],
      onSave: v => { if (b) Object.assign(b, v, { done: false }); else db.bills.push({ id: uid(), ...v, done: false }); toast('Bill saved'); },
      onDelete: b ? () => { db.bills = db.bills.filter(x => x.id !== id); } : null });
  },
  editBill(id) { actions.addBill(id); },
  payBill(id) {
    const b = db.bills.find(x => x.id === id);
    openForm({ title: `Pay — ${b.name}`, saveLabel: 'Mark paid',
      intro: `<div class="muted">Due ${dateLabel(b.dueDate)} · ${REPEATS[b.repeat]?.[0] || ''}</div>`,
      fields: [{ k: 'amount', label: 'Amount paid (₹)', type: 'number', required: true, default: b.amount }, { k: 'paidOn', label: 'Paid on', type: 'date', required: true, default: today() }, { k: 'mode', label: 'Mode', type: 'select', options: PAY_MODES, default: 'UPI' }, { k: 'note', label: 'Note / reference' }],
      onSave: v => {
        db.billPayments.push({ id: uid(), billId: id, name: b.name, category: b.category, buildingId: b.buildingId || '', dueDate: b.dueDate, ...v });
        const step = REPEATS[b.repeat]?.[1] || 0;
        if (step) b.dueDate = addMonths(b.dueDate, step); else b.done = true;
        toast(step ? `Paid. Next due ${dateLabel(b.dueDate)}` : 'Paid');
      } });
  },
  delBillPay(id) {
    if (!confirm('Remove this payment record? (The bill’s next due date is not changed.)')) return;
    db.billPayments = db.billPayments.filter(p => p.id !== id); save(); render();
  },

  addLoan(id) {
    const l = id ? db.loans.find(x => x.id === id) : null;
    openForm({ title: l ? 'Edit loan' : 'Add loan', values: l || {},
      fields: [
        { k: 'direction', label: 'Type', type: 'select', options: [['taken', 'Loan I took (I pay EMI)'], ['given', 'Loan I gave (I receive)']], default: 'taken', wide: true },
        { k: 'name', label: 'Loan name', required: true, placeholder: 'e.g. Shop renovation loan' },
        { k: 'lender', label: 'Bank / person', placeholder: 'e.g. SBI, or Ramesh' },
        { k: 'principal', label: 'Loan amount (₹)', type: 'number', required: true },
        { k: 'rate', label: 'Interest rate (% per year)', type: 'number', default: 0 },
        { k: 'tenure', label: 'Tenure (months)', type: 'number', step: 1 },
        { k: 'emi', label: 'EMI (₹)', type: 'number', hint: 'Leave empty to calculate' },
        { k: 'start', label: 'Loan start date', type: 'date', required: true, default: today() },
        { k: 'emiDay', label: 'EMI due on day', type: 'number', min: 1, max: 31, step: 1, default: 5, required: true },
        { k: 'notes', label: 'Notes', type: 'textarea', wide: true },
      ],
      onSave: v => { if (l) Object.assign(l, v); else db.loans.push({ id: uid(), ...v }); toast('Loan saved'); },
      onDelete: l ? () => { db.loans = db.loans.filter(x => x.id !== id); db.loanPayments = db.loanPayments.filter(p => p.loanId !== id); } : null });
  },
  editLoan(id) { actions.addLoan(id); },
  payLoan(id) {
    const l = db.loans.find(x => x.id === id); const c = loanCalc(l); const given = l.direction === 'given';
    openForm({ title: `${given ? 'Payment received' : 'Pay EMI'} — ${l.name}`, saveLabel: 'Record',
      fields: [{ k: 'amount', label: 'Amount (₹)', type: 'number', required: true, default: Math.round(Math.min(c.emi || c.bal, c.bal) || 0) }, { k: 'date', label: 'Date', type: 'date', required: true, default: today() }, { k: 'note', label: 'Note', wide: true, placeholder: 'e.g. part-prepayment' }],
      onSave: v => { db.loanPayments.push({ id: uid(), loanId: id, ...v }); toast('Recorded'); } });
  },
  loanHistory(id) {
    const l = db.loans.find(x => x.id === id);
    const pays = db.loanPayments.filter(p => p.loanId === id).sort(byDate('date')).reverse();
    openInfo(`Payments — ${l.name}`, pays.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Note</th><th class="r">Amount</th><th></th></tr></thead><tbody>${pays.map(p => `<tr><td>${dateLabel(p.date)}</td><td>${esc(p.note)}</td><td class="r">${money(p.amount)}</td><td><button class="btn link" data-a="delLoanPay" data-id="${p.id}">Remove</button></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="2">Total</td><td class="r">${money(sum(pays, p => p.amount))}</td><td></td></tr></tfoot></table></div>` : '<div class="empty">No payments yet.</div>');
  },
  delLoanPay(id) {
    if (!confirm('Remove this payment?')) return;
    db.loanPayments = db.loanPayments.filter(p => p.id !== id); save(); $('#dlg').close(); render();
  },

  prevMonth() { ui.month = monthAdd(ui.month, -1); render(); },
  nextMonth() { ui.month = monthAdd(ui.month, 1); render(); },
  thisMonth() { ui.month = thisMonth(); render(); },

  async exportBackup() {
    const keys = await docKeys().catch(() => []); const docs = [];
    for (const k of keys) {
      const d = await docGet(k);
      const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(d.blob); });
      docs.push({ id: k, name: d.name, type: d.type, data });
    }
    download(`family-ledger-backup-${today()}.json`, JSON.stringify({ app: 'family-ledger', version: 1, exportedAt: new Date().toISOString(), data: db, docs }));
    db.settings.lastBackup = today(); save(); render();
  },
  importBackup() { $('#importFile').click(); },
  exportIcs() { download('family-ledger-reminders.ics', buildIcs(), 'text/calendar'); toast('Open the file to add reminders to your calendar'); },
  async notify() {
    if (!('Notification' in window)) return alert('This browser does not support notifications.');
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Notifications on' : 'Notifications not allowed'); render(); if (p === 'granted') maybeNotify(true);
  },
  sample() { if (!(db.tenants.length || db.collections.length) || confirm('Add sample data to your existing records?')) { loadSample(); save(); render(); toast('Sample data added'); } },
  async wipe() {
    if (!confirm('Delete ALL data on this device? Export a backup first. This cannot be undone.')) return;
    if (prompt('Type DELETE to confirm') !== 'DELETE') return;
    const keys = await docKeys().catch(() => []); for (const k of keys) await docDel(k);
    db = blank(); save(); render(); toast('All data deleted');
  },
};

async function importFile(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'family-ledger' || !j.data) throw new Error('Not a Family Ledger backup');
    if (!confirm(`Replace all current data with the backup from ${dateLabel((j.exportedAt || '').slice(0, 10))}?`)) return;
    for (const k of await docKeys().catch(() => [])) await docDel(k);
    for (const d of j.docs || []) { const blob = await (await fetch(d.data)).blob(); await docPut(d.id, new File([blob], d.name, { type: d.type })); }
    db = Object.assign(blank(), j.data); save(); render(); toast('Backup restored');
  } catch (e) { alert('Could not import: ' + e.message); }
}

// ---------- rental agreement generator ----------
function amountInWords(n) {
  n = Math.round(+n || 0); if (!n) return 'Zero';
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
  const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
  const cr = Math.floor(n / 1e7), l = Math.floor(n % 1e7 / 1e5), th = Math.floor(n % 1e5 / 1000), rest = n % 1000;
  return [cr && (cr >= 1000 ? amountInWords(cr) : three(cr)) + ' Crore', l && two(l) + ' Lakh', th && two(th) + ' Thousand', rest && three(rest)].filter(Boolean).join(' ');
}
const ordinal = n => { n = +n; const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const longDate = s => s ? `${ordinal(parse(s).getDate())} day of ${parse(s).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}` : '__________';
const rupees = n => `${money(n)} (Rupees ${amountInWords(n)} only)`;

const agreementFields = () => [
  { type: 'heading', label: 'Agreement' },
  { k: 'kind', label: 'Agreement type', type: 'select', options: [['residential', 'Residential rental agreement'], ['commercial', 'Commercial lease (shop / office / godown)']] },
  { k: 'place', label: 'Place of signing (city)', required: true, placeholder: 'e.g. Lucknow' },
  { k: 'execDate', label: 'Date of signing', type: 'date', required: true },
  { type: 'heading', label: 'Owner (first party)' },
  { k: 'ownerName', label: 'Owner name', required: true },
  { k: 'ownerRelation', label: 'S/o, D/o, W/o', placeholder: 'e.g. S/o Ram Kumar' },
  { k: 'ownerAddress', label: 'Owner address', type: 'textarea', wide: true, required: true },
  { type: 'heading', label: 'Tenant (second party)' },
  { k: 'tenantName', label: 'Tenant name', required: true },
  { k: 'tenantRelation', label: 'S/o, D/o, W/o', placeholder: 'e.g. S/o Mohan Lal' },
  { k: 'tenantAddress', label: 'Tenant permanent address', type: 'textarea', wide: true },
  { k: 'tenantId', label: 'ID proof (type & number)', placeholder: 'e.g. Aadhaar XXXX XXXX 1234' },
  { k: 'business', label: 'Business / trade name (commercial)', placeholder: 'e.g. Sharma Medical Store' },
  { type: 'heading', label: 'Premises' },
  { k: 'property', label: 'Premises description', type: 'textarea', wide: true, required: true },
  { k: 'area', label: 'Area (sq. ft.)', type: 'number' },
  { k: 'fixtures', label: 'Fittings & fixtures (Annexure)', type: 'textarea', placeholder: 'e.g. 4 fans, 6 tube lights, 1 geyser…' },
  { type: 'heading', label: 'Rent & deposit' },
  { k: 'rent', label: 'Monthly rent (₹)', type: 'number', required: true },
  { k: 'deposit', label: 'Security deposit (₹)', type: 'number' },
  { k: 'dueDay', label: 'Rent due by day', type: 'number', min: 1, max: 31, step: 1, required: true },
  { k: 'payMode', label: 'Payment mode', type: 'select', options: ['bank transfer / UPI', 'cash against receipt', 'cheque', 'bank transfer / UPI or cash against receipt'] },
  { k: 'escalation', label: 'Rent increase (%)', type: 'number', hint: 'Applied every 12 months / on renewal' },
  { k: 'maintenance', label: 'Maintenance charges', type: 'select', options: [['included', 'Included in rent'], ['tenant', 'Paid by tenant separately'], ['none', 'Not applicable']] },
  { k: 'maintenanceAmt', label: 'Maintenance amount (₹ / month)', type: 'number', hint: 'If paid separately' },
  { type: 'heading', label: 'Term & exit' },
  { k: 'start', label: 'Start date', type: 'date', required: true },
  { k: 'term', label: 'Term (months)', type: 'number', step: 1, min: 1, required: true, hint: '11 months is common; longer usually needs registration' },
  { k: 'lockin', label: 'Lock-in (months)', type: 'number', step: 1, default: 0 },
  { k: 'notice', label: 'Notice period (months)', type: 'number', step: 1, min: 0, default: 1 },
  { k: 'painting', label: 'Painting on vacating', type: 'select', options: [['tenant', 'Tenant pays painting / cleaning'], ['owner', 'Owner bears painting'], ['none', 'Not mentioned']] },
  { k: 'stampBy', label: 'Stamp duty & registration paid by', type: 'select', options: ['the Tenant', 'the Owner', 'both parties equally'] },
  { type: 'heading', label: 'Signatures & extras' },
  { k: 'witness1', label: 'Witness 1 (name, address)' },
  { k: 'witness2', label: 'Witness 2 (name, address)' },
  { k: 'extra', label: 'Additional clauses (one per line)', type: 'textarea', wide: true, placeholder: 'e.g. Tenant shall not keep pets.\nTwo-wheeler parking allotted in front.' },
  { k: 'updateTenant', label: 'Update tenant record with this rent, deposit & dates?', type: 'select', options: [['yes', 'Yes'], ['no', 'No'] ], wide: true },
];

function agreementDefaults(t) {
  const b = db.buildings.find(x => x.id === t.buildingId) || {};
  const last = db.settings.lastAgreement || {};
  const commercial = b.type === 'Commercial' || (b.type !== 'Residential' && /shop|godown|office|store|showroom/i.test((t.unit || '') + ' ' + t.name));
  const start = t.start || today();
  const term = t.agreementEnd ? Math.max(1, Math.round((parse(t.agreementEnd) - parse(start)) / (30.4375 * 86400000))) : 11;
  return {
    kind: commercial ? 'commercial' : 'residential', place: last.place || '', execDate: today(),
    ownerName: b.ownerName || last.ownerName || '', ownerRelation: b.ownerName ? (b.ownerRelation || '') : (last.ownerRelation || ''), ownerAddress: b.ownerAddress || last.ownerAddress || '',
    tenantName: t.name, tenantRelation: '', tenantAddress: '', tenantId: '', business: commercial ? t.name : '',
    property: [t.unit, b.name, b.address].filter(Boolean).join(', '), area: '', fixtures: '',
    rent: t.rent, deposit: t.deposit || '', dueDay: t.dueDay || 5, payMode: 'bank transfer / UPI', escalation: t.escalation ?? '',
    maintenance: 'included', maintenanceAmt: '', start, term, lockin: commercial ? 6 : 0, notice: commercial ? 3 : 1, painting: 'tenant', stampBy: 'the Tenant',
    witness1: '', witness2: '', extra: '', updateTenant: 'yes',
  };
}

function agreementHTML(v) {
  const e = esc; const com = v.kind === 'commercial';
  const O = com ? 'LESSOR' : 'OWNER', T = com ? 'LESSEE' : 'TENANT';
  const o = com ? 'Lessor' : 'Owner', tn = com ? 'Lessee' : 'Tenant';
  const end = addMonths(v.start, +v.term || 11); const endDate = iso(new Date(parse(end).getTime() - 86400000));
  const blank = s => s ? e(s) : '____________________';
  const cl = [];
  cl.push(`<b>Term.</b> The ${o} hereby lets the Premises to the ${tn} for a period of <b>${+v.term} (${amountInWords(+v.term).toLowerCase()}) months</b> commencing from <b>${longDate(v.start)}</b> and ending on <b>${longDate(endDate)}</b>. The term may be renewed by mutual consent in writing on such terms as may then be agreed.`);
  cl.push(`<b>Rent.</b> The ${tn} shall pay a monthly rent of <b>${rupees(v.rent)}</b>${v.maintenance === 'included' ? ', inclusive of maintenance charges,' : ''} in advance on or before the <b>${ordinal(v.dueDay)}</b> day of each English calendar month, by ${e(v.payMode)}. The ${o} shall issue a receipt for every cash payment.`);
  if (+v.escalation) cl.push(`<b>Increase in rent.</b> On completion of every twelve months, and on every renewal of this agreement, the monthly rent shall be increased by <b>${+v.escalation}%</b> over the last paid rent.`);
  cl.push(+v.deposit
    ? `<b>Security deposit.</b> The ${tn} has paid / shall pay to the ${o} an interest-free refundable security deposit of <b>${rupees(v.deposit)}</b>. The deposit shall be refunded at the time the ${tn} hands over vacant possession of the Premises, after deducting any unpaid rent, unpaid utility bills and the cost of repairing any damage beyond normal wear and tear.`
    : `<b>Security deposit.</b> No security deposit is payable under this agreement.`);
  cl.push(`<b>Utilities${v.maintenance === 'tenant' ? ' and maintenance' : ''}.</b> Electricity and water charges for the Premises shall be borne by the ${tn} as per actual consumption / meter readings and paid directly to the authorities or to the ${o}, as applicable, on time.${v.maintenance === 'tenant' ? ` In addition, the ${tn} shall pay maintenance charges of ${+v.maintenanceAmt ? rupees(v.maintenanceAmt) + ' per month' : 'such amount as is levied'}.` : ''} Property tax on the Premises shall be paid by the ${o}.`);
  cl.push(com
    ? `<b>Use.</b> The Premises shall be used only for the lawful business of the ${tn}${v.business ? ` carried on under the name <b>${e(v.business)}</b>` : ''}. The ${tn} shall obtain and maintain, at their own cost, all licences and registrations required for the business (such as shop &amp; establishment, trade licence and GST) and shall be solely responsible for all taxes and liabilities arising from the business. No hazardous, illegal or immoral activity shall be carried on, and no inflammable or hazardous goods shall be stored in the Premises.`
    : `<b>Use.</b> The Premises shall be used only for residential purposes by the ${tn} and their family members. No illegal, immoral or commercial activity shall be carried on in the Premises, and no inflammable or hazardous goods shall be stored there.`);
  cl.push(`<b>No subletting.</b> The ${tn} shall not sublet, assign, transfer or part with possession of the whole or any part of the Premises to anyone, in any manner.`);
  cl.push(`<b>Repairs and alterations.</b> Minor day-to-day repairs (such as replacing bulbs, fuses, tap washers and switches) shall be done by the ${tn} at their own cost. Major and structural repairs shall be the responsibility of the ${o}. The ${tn} shall not make any structural additions or alterations to the Premises without the prior written consent of the ${o}.`);
  cl.push(`<b>Care of premises.</b> The ${tn} shall keep the Premises and the fittings and fixtures in good and clean condition, and shall abide by the rules of the building / society / local authority.`);
  cl.push(`<b>Inspection.</b> The ${o} or their authorised representative may inspect the Premises at a reasonable time after giving prior notice to the ${tn}.`);
  if (+v.lockin) cl.push(`<b>Lock-in period.</b> The first <b>${+v.lockin} months</b> of the term shall be a lock-in period. If the ${tn} vacates during the lock-in period, the ${tn} shall pay rent for the remaining lock-in period. The ${o} shall not ask the ${tn} to vacate during the lock-in period except for breach of this agreement.`);
  cl.push(`<b>Termination by notice.</b> Either party may terminate this agreement${+v.lockin ? ' after the lock-in period' : ''} by giving <b>${+v.notice || 1} month${(+v.notice || 1) > 1 ? 's' : ''}</b> notice in writing to the other party, or rent for the notice period in lieu of notice.`);
  cl.push(`<b>Default.</b> If the rent remains unpaid for two consecutive months, or the ${tn} breaches any term of this agreement, the ${o} may terminate this agreement and take back possession of the Premises, without prejudice to the ${o}'s right to recover all dues.`);
  cl.push(`<b>Handing over.</b> On expiry or earlier termination of this agreement, the ${tn} shall hand over peaceful and vacant possession of the Premises to the ${o} in the same condition in which it was received, subject to normal wear and tear.${v.painting === 'tenant' ? ` The cost of painting and cleaning of the Premises at the time of vacating shall be borne by the ${tn}.` : v.painting === 'owner' ? ` Painting of the Premises after vacating shall be done by the ${o} at their own cost.` : ''} If the ${tn} fails to vacate, they shall be liable to pay double the monthly rent for the period of unauthorised occupation.`);
  cl.push(`<b>Verification.</b> The ${tn} has provided identity and address proof to the ${o} and shall co-operate in tenant verification with the local police as required by law.`);
  if (v.fixtures) cl.push(`<b>Fittings and fixtures.</b> The Premises are let out along with the fittings and fixtures listed in Annexure I, which the ${tn} shall return in good working condition.`);
  cl.push(`<b>Stamp duty and registration.</b> The stamp duty and registration charges (if any) for this agreement shall be borne by ${e(v.stampBy)}.`);
  for (const line of (v.extra || '').split('\n').map(s => s.trim()).filter(Boolean)) cl.push(e(line));
  cl.push(`<b>Jurisdiction.</b> Any dispute arising out of this agreement shall be subject to the jurisdiction of the courts at ${blank(v.place)}.`);

  return `<div class="stamp">[ Space for non-judicial stamp paper / e-stamp of appropriate value ]</div>
  <h1>${com ? 'LEASE AGREEMENT (COMMERCIAL PREMISES)' : 'RENTAL AGREEMENT'}</h1>
  <p>This ${com ? 'Lease' : 'Rental'} Agreement is made and executed at <b>${blank(v.place)}</b> on this <b>${longDate(v.execDate)}</b>,</p>
  <p class="c"><b>BETWEEN</b></p>
  <p><b>${blank(v.ownerName)}</b>${v.ownerRelation ? `, ${e(v.ownerRelation)}` : ''}, residing at ${blank(v.ownerAddress)} (hereinafter called the "<b>${O}</b>", which expression shall, unless repugnant to the context, include their heirs, legal representatives, executors and assigns) of the <b>FIRST PART</b>;</p>
  <p class="c"><b>AND</b></p>
  <p><b>${blank(v.tenantName)}</b>${v.tenantRelation ? `, ${e(v.tenantRelation)}` : ''}${com && v.business && v.business !== v.tenantName ? `, proprietor of <b>${e(v.business)}</b>` : ''}, having permanent address at ${blank(v.tenantAddress)}${v.tenantId ? `, holding ${e(v.tenantId)}` : ''} (hereinafter called the "<b>${T}</b>", which expression shall, unless repugnant to the context, include their heirs, legal representatives and permitted assigns) of the <b>SECOND PART</b>.</p>
  <p><b>WHEREAS</b> the ${o} is the absolute owner of, and is fully entitled to let out, the ${com ? 'commercial' : 'residential'} premises described as <b>${blank(v.property)}</b>${+v.area ? `, admeasuring approximately <b>${+v.area} sq. ft.</b>` : ''} (hereinafter called the "<b>Premises</b>");</p>
  <p><b>AND WHEREAS</b> the ${tn} has requested the ${o} to let out the Premises ${com ? 'for the purpose of their business' : 'for residential use'}, and the ${o} has agreed to do so on the terms and conditions set out below.</p>
  <p><b>NOW THIS AGREEMENT WITNESSETH AND IT IS HEREBY AGREED BY AND BETWEEN THE PARTIES AS FOLLOWS:</b></p>
  <ol>${cl.map(c => `<li>${c}</li>`).join('')}</ol>
  <p><b>IN WITNESS WHEREOF</b> the parties have signed this agreement at ${blank(v.place)} on the day, month and year first written above, in the presence of the witnesses below.</p>
  <table class="sig"><tr><td><div class="line"></div><b>${O}</b><br>${blank(v.ownerName)}</td><td><div class="line"></div><b>${T}</b><br>${blank(v.tenantName)}</td></tr></table>
  <p><b>WITNESSES:</b></p>
  <table class="sig"><tr><td><div class="line"></div>1. ${blank(v.witness1)}</td><td><div class="line"></div>2. ${blank(v.witness2)}</td></tr></table>
  ${v.fixtures ? `<div class="annex"><h2>ANNEXURE I — FITTINGS AND FIXTURES</h2><ol>${v.fixtures.split(/\n|,/).map(s => s.trim()).filter(Boolean).map(s => `<li>${e(s)}</li>`).join('')}</ol>
  <table class="sig"><tr><td><div class="line"></div><b>${O}</b></td><td><div class="line"></div><b>${T}</b></td></tr></table></div>` : ''}`;
}

const DOC_CSS = `.agr{font-family:"Times New Roman",Georgia,serif;font-size:12.5pt;line-height:1.6;color:#111;background:#fff}
.agr h1{font-size:16pt;text-align:center;text-decoration:underline;margin:10px 0 18px;letter-spacing:.03em}
.agr h2{font-size:13pt;text-align:center;text-decoration:underline;margin:0 0 12px}
.agr p{margin:0 0 10px;text-align:justify}.agr .c{text-align:center}
.agr ol{margin:0 0 12px;padding-left:24px}.agr li{margin-bottom:8px;text-align:justify}
.agr .stamp{border:1px dashed #999;color:#777;text-align:center;padding:50px 10px;margin-bottom:16px;font-size:10.5pt;font-style:italic}
.agr .sig{width:100%;border-collapse:collapse;margin:30px 0 14px}.agr .sig td{width:50%;vertical-align:top;padding:0 18px 0 0;border:0;font-size:12pt}
.agr .line{border-bottom:1px solid #111;height:44px;margin-bottom:4px;width:85%}
.agr .annex{page-break-before:always;break-before:page;margin-top:24px}`;

Object.assign(actions, {
  makeAgreement(id) {
    const t = db.tenants.find(x => x.id === id);
    const values = Object.assign(agreementDefaults(t), t.agreementData || {}, { execDate: today(), updateTenant: 'yes' });
    openForm({ title: `Rental agreement — ${t.name}`, fields: agreementFields(), values, wide: true, saveLabel: 'Preview agreement →',
      intro: `<div class="note">Fields are filled in from the tenant and building. Change anything you need, then preview. You can also edit the wording directly in the preview. This is a standard template, not legal advice — for long or high-value leases, have a lawyer check it and register it where required.</div>`,
      onSave: v => {
        t.agreementData = v;
        db.settings.lastAgreement = { place: v.place, ownerName: v.ownerName, ownerRelation: v.ownerRelation, ownerAddress: v.ownerAddress };
        const b = db.buildings.find(x => x.id === t.buildingId);
        if (b && !b.ownerName) Object.assign(b, { ownerName: v.ownerName, ownerRelation: v.ownerRelation, ownerAddress: v.ownerAddress });
        if (v.updateTenant === 'yes') {
          const end = iso(new Date(parse(addMonths(v.start, +v.term)).getTime() - 86400000));
          Object.assign(t, { rent: +v.rent, deposit: v.deposit, dueDay: +v.dueDay, escalation: v.escalation, start: v.start, agreementEnd: end });
        }
        setTimeout(() => showAgreement(t), 0);
      } });
  },
});

function showAgreement(t) {
  const v = t.agreementData; const dlg = $('#dlg'); dlg.className = 'doc';
  const file = `${v.kind === 'commercial' ? 'Lease' : 'Rental'}-Agreement-${(v.tenantName || 'tenant').replace(/[^\w]+/g, '-')}-${v.start}`;
  dlg.innerHTML = `<div class="doc-bar"><b>Preview — click any text to edit it</b><span class="spacer"></span>
    <button class="btn sm" data-x="back">← Edit fields</button><button class="btn sm" data-x="word">⬇ Word</button><button class="btn sm primary" data-x="print">🖨 Print / Save PDF</button><button class="btn sm" data-x="close" aria-label="Close">✕</button></div>
    <div class="doc-scroll"><article class="agr page" contenteditable="true" spellcheck="false">${agreementHTML(v)}</article></div>`;
  const art = $('article', dlg);
  $('[data-x=close]', dlg).onclick = () => dlg.close();
  $('[data-x=back]', dlg).onclick = () => { dlg.close(); actions.makeAgreement(t.id); };
  $('[data-x=word]', dlg).onclick = () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(file)}</title><style>@page{size:A4;margin:2cm}${DOC_CSS}</style></head><body class="agr">${art.innerHTML}</body></html>`;
    download(file + '.doc', '﻿' + html, 'application/msword'); toast('Downloaded — opens in Word / Google Docs');
  };
  $('[data-x=print]', dlg).onclick = () => {
    let p = $('#printArea'); if (!p) { p = document.createElement('div'); p.id = 'printArea'; document.body.appendChild(p); }
    p.innerHTML = `<article class="agr">${art.innerHTML}</article>`;
    const old = document.title; document.title = file;
    document.body.classList.add('printing'); window.print();
    setTimeout(() => { document.body.classList.remove('printing'); document.title = old; }, 500);
  };
  dlg.showModal();
}
(() => { const s = document.createElement('style'); s.textContent = DOC_CSS; document.head.appendChild(s); })();

// ---------- calendar export ----------
function buildIcs() {
  const ymd = s => s.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const escI = s => String(s).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const ev = (id, date, title, rrule, desc = '') => ['BEGIN:VEVENT', `UID:${id}@family-ledger`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(iso(new Date(parse(date).getFullYear(), parse(date).getMonth(), parse(date).getDate() + 1)))}`, `SUMMARY:${escI(title)}`, desc ? `DESCRIPTION:${escI(desc)}` : null, rrule ? `RRULE:${rrule}` : null, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escI(title)}`, 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT'].filter(Boolean).join('\r\n');
  const out = [];
  for (const b of db.bills.filter(b => !b.done)) {
    const step = REPEATS[b.repeat]?.[1] || 0;
    out.push(ev('bill-' + b.id, b.dueDate, `Pay ${b.name} (${money(b.amount)})`, step ? `FREQ=MONTHLY;INTERVAL=${step}` : '', b.account ? `Account: ${b.account}` : ''));
  }
  for (const t of db.tenants.filter(t => !t.vacatedOn)) {
    out.push(ev('rent-' + t.id, dueDateIn(thisMonth(), t.dueDay), `Collect rent: ${t.name} (${money(t.rent)})`, 'FREQ=MONTHLY', placeLabel(t)));
    if (t.agreementEnd) out.push(ev('agr-' + t.id, addMonths(t.agreementEnd, -1), `Agreement ends next month: ${t.name}`, '', `Ends ${dateLabel(t.agreementEnd)}`));
  }
  for (const l of db.loans) {
    const c = loanCalc(l); if (c.closed || !c.nextDue) continue;
    out.push(ev('loan-' + l.id, c.nextDue, `${l.direction === 'given' ? 'Collect' : 'EMI'}: ${l.name} (${money(c.emi)})`, c.left ? `FREQ=MONTHLY;COUNT=${c.left}` : 'FREQ=MONTHLY', l.lender || ''));
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Family Ledger//EN', 'CALSCALE:GREGORIAN', ...out, 'END:VCALENDAR'].join('\r\n');
}

// ---------- charts ----------
function niceMax(v) { // returns a max whose quarter is a round number (4 gridlines)
  if (v <= 0) return 1000; const q = v / 4; const p = 10 ** Math.floor(Math.log10(q)); const n = q / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p * 4;
}
const topRound = (x, y, w, h, r) => { r = Math.max(0, Math.min(r, w / 2, h)); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };
const tipRow = (color, label, val) => `<div class='row'><span><i style='background:${color}'></i>${esc(label)}</span><span>${money(val)}</span></div>`;
function axes(W, H, L, B, T, R, max) {
  let g = '<g class="grid">';
  for (let i = 0; i <= 4; i++) {
    const y = T + (H - T - B) * (1 - i / 4);
    if (i) g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/>`;
    g += `<text x="${L - 8}" y="${y + 4}" text-anchor="end">${compact(max * i / 4)}</text>`;
  }
  return g + `</g><line class="base" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`;
}
const legend = items => `<div class="legend">${items.map(([l, c]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('')}</div>`;

function dailyChart(m) {
  const n = daysInMonth(m); const byDay = {};
  for (const c of db.collections) if (monthOf(c.date) === m) byDay[+c.date.slice(8)] = c;
  const totals = Array.from({ length: n }, (_, i) => { const c = byDay[i + 1]; return c ? c.paytm + c.phonepe + c.cash : 0; });
  if (!totals.some(Boolean)) return '<div class="empty">No shop collection recorded this month.</div>';
  const W = 760, H = 230, L = 48, B = 24, T = 8, R = 6;
  const max = niceMax(Math.max(...totals)); const pw = (W - L - R) / n; const bw = Math.max(3, Math.min(18, pw * 0.6));
  const ys = v => (H - T - B) * v / max;
  let s = axes(W, H, L, B, T, R, max);
  for (let d = 1; d <= n; d++) {
    const cx = L + pw * (d - 0.5); const c = byDay[d];
    if (d === 1 || d % 5 === 0) s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${d}</text>`;
    if (!c) continue;
    let y = H - B; const segs = MODES.filter(([k]) => +c[k] > 0);
    segs.forEach(([k, , col], i) => {
      const h = ys(+c[k]); const gap = i ? 2 : 0; const top = i === segs.length - 1;
      const hh = Math.max(0, h - gap); y -= h;
      s += top ? `<path d="${topRound(cx - bw / 2, y, bw, hh, 4)}" fill="${col}"/>` : `<rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${hh}" fill="${col}"/>`;
    });
    const tip = `<b>${dayLabel(c.date)}</b>${MODES.map(([k, l, col]) => tipRow(col, l, c[k])).join('')}<div class='row'><b>Total</b><b>${money(totals[d - 1])}</b></div>${c.note ? `<small>${esc(c.note)}</small>` : ''}`;
    s += `<rect class="hit" x="${L + pw * (d - 1)}" y="${T}" width="${pw}" height="${H - T - B}" data-tip="${esc(tip)}"/>`;
  }
  return legend(MODES.map(([, l, c]) => [l, c])) + `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily shop collection by payment mode for ${monthLabel(m)}">${s}</svg>`;
}
function trendChart(m) {
  const months = Array.from({ length: 6 }, (_, i) => monthAdd(m, i - 5)); const data = months.map(x => ({ m: x, ...monthSummary(x) }));
  const W = 760, H = 220, L = 48, B = 24, T = 8, R = 6;
  const max = niceMax(Math.max(...data.flatMap(d => [d.in, d.out]))); const pw = (W - L - R) / 6; const bw = Math.min(34, pw * 0.28);
  const ys = v => (H - T - B) * v / max;
  let s = axes(W, H, L, B, T, R, max);
  data.forEach((d, i) => {
    const cx = L + pw * (i + 0.5);
    s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${monthShort(d.m)}</text>`;
    [[d.in, 'var(--s1)', -1], [d.out, 'var(--s2)', 1]].forEach(([v, col, side]) => {
      const h = ys(v); if (h > 0) s += `<path d="${topRound(cx + (side < 0 ? -bw - 1 : 1), H - B - h, bw, h, 4)}" fill="${col}"/>`;
    });
    const tip = `<b>${monthLabel(d.m)}</b>${tipRow('var(--s1)', 'Money in', d.in)}${tipRow('var(--s2)', 'Money out', d.out)}<div class='row'><b>Net</b><b>${money(d.net)}</b></div>`;
    s += `<rect class="hit" x="${L + pw * i}" y="${T}" width="${pw}" height="${H - T - B}" data-tip="${esc(tip)}"/>`;
  });
  const table = `<details class="tbl"><summary>Show as table</summary><div class="table-wrap"><table><thead><tr><th>Month</th><th class="r">Rent</th><th class="r">Shop</th><th class="r">Loans recd.</th><th class="r">Bills</th><th class="r">EMIs</th><th class="r">Net</th></tr></thead><tbody>${data.map(d => `<tr><td>${monthShort(d.m)}</td><td class="r">${money(d.rent)}</td><td class="r">${money(d.shop.total)}</td><td class="r">${money(d.loanIn)}</td><td class="r">${money(d.billsPaid)}</td><td class="r">${money(d.emiPaid)}</td><td class="r">${money(d.net)}</td></tr>`).join('')}</tbody></table></div></details>`;
  return legend([['Money in', 'var(--s1)'], ['Money out', 'var(--s2)']]) + `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Money in and out for the last six months">${s}</svg>` + table;
}

// ---------- views ----------
const monthBar = () => `<div class="monthbar"><button data-a="prevMonth" aria-label="Previous month">‹</button><span>${monthLabel(ui.month)}</span><button data-a="nextMonth" aria-label="Next month">›</button></div>${ui.month !== thisMonth() ? '<button class="btn sm" data-a="thisMonth">This month</button>' : ''}`;
const kpi = (label, value, sub, neg) => `<div class="kpi"><div class="label">${label}</div><div class="value ${neg ? 'neg' : ''}">${value}</div><div class="sub">${sub}</div></div>`;

function viewDashboard() {
  const m = ui.month; const s = monthSummary(m); const att = attentionItems();
  const empty = !db.tenants.length && !db.collections.length && !db.bills.length && !db.loans.length;
  const shopMax = Math.max(1, ...MODES.map(([k]) => s.shop[k]));
  const tenants = db.tenants.filter(t => tenantActiveIn(t, m));
  return `<div class="page-head"><h1>Dashboard</h1><div class="tools">${monthBar()}</div></div>
  ${empty ? `<div class="card"><h3>Welcome</h3><p class="muted">Start by adding a tenant, today's shop collection, a bill or a loan. Or load sample data to look around first — you can delete it later from Settings.</p><div class="btn-row"><a class="btn primary" href="#tenants">Add tenant</a><a class="btn" href="#collections">Add collection</a><button class="btn" data-a="sample">Load sample data</button></div></div>` : ''}
  <section class="kpis">
    ${kpi('Money in', money(s.in), `Rent ${compact(s.rent)} · Shop ${compact(s.shop.total)}${s.loanIn ? ` · Loans ${compact(s.loanIn)}` : ''}`)}
    ${kpi('Money out', money(s.out), `Bills ${compact(s.billsPaid)} · EMIs ${compact(s.emiPaid)}`)}
    ${kpi('Net for the month', money(s.net), s.net >= 0 ? 'In minus out' : 'More went out than came in', s.net < 0)}
    ${kpi('Rent collected', money(s.rent), `of ${money(s.rentDue)} · ${s.rentPending ? `${s.rentPending} tenant${s.rentPending > 1 ? 's' : ''} pending` : 'all received'}`)}
  </section>
  <section class="cols" style="margin-bottom:16px">
    <div class="card"><div class="card-head"><h3>Needs attention</h3><small>next ${db.settings.remindDays} days</small></div>
      ${att.length ? `<ul class="list">${att.slice(0, 8).map(a => `<li><span class="badge ${a.lvl}">${a.lvl === 'bad' ? '!' : a.lvl === 'warn' ? '◷' : 'i'}</span><div class="grow"><div class="title">${esc(a.title)}</div><div class="sub">${esc(a.sub)}</div></div>${a.act}</li>`).join('')}</ul>${att.length > 8 ? `<small>+${att.length - 8} more</small>` : ''}` : '<div class="empty">✓ Nothing due. You are all caught up.</div>'}
    </div>
    <div class="card"><div class="card-head"><h3>Shop collection</h3><b class="num">${money(s.shop.total)}</b></div>
      <div class="modes">${MODES.map(([k, l, c]) => `<div class="mode-row"><span>${l}</span><div class="bar"><i style="width:${s.shop[k] / shopMax * 100}%;background:${c}"></i></div><span class="amt">${money(s.shop[k])}</span></div>`).join('')}</div>
      <p class="muted" style="margin:14px 0 0;font-size:13px">${s.days} day${s.days === 1 ? '' : 's'} recorded${s.days ? ` · average ${money(s.shop.total / s.days)} per day` : ''}${s.shop.total ? ` · ${Math.round((s.shop.paytm + s.shop.phonepe) / s.shop.total * 100)}% digital` : ''}</p>
    </div>
  </section>
  <div class="card"><div class="card-head"><h3>Daily shop collection</h3><a href="#collections" class="btn sm">Add / edit</a></div>${dailyChart(m)}</div>
  <div class="card"><div class="card-head"><h3>Last 6 months — money in vs out</h3></div>${trendChart(m)}</div>
  ${db.buildings.length ? (() => {
    const ids = [...db.buildings.map(b => b.id), ...(db.tenants.some(t => !buildingName(t.buildingId)) ? [''] : [])];
    const rows = ids.map(id => {
      const s = buildingStats(id, m);
      const bills = sum(db.billPayments.filter(p => monthOf(p.paidOn) === m && id && p.buildingId === id), p => p.amount);
      return { id, name: id ? buildingName(id) : 'No building', units: id ? +db.buildings.find(b => b.id === id).units || 0 : 0, ...s, bills };
    });
    return `<div class="card"><div class="card-head"><h3>Rent by building — ${monthLabel(m)}</h3><a class="btn sm" href="#tenants">Buildings</a></div><div class="table-wrap"><table><thead><tr><th>Building</th><th class="r">Occupied</th><th class="r">Expected</th><th class="r">Collected</th><th class="r">Pending</th><th class="r">Bills paid</th><th class="r">Net</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td class="r">${r.occupied}${r.units ? ` / ${r.units}` : ''}</td><td class="r">${money(r.rent)}</td><td class="r">${money(r.collected)}</td><td class="r" style="${r.pending ? 'color:var(--bad)' : ''}">${money(r.pending)}</td><td class="r">${money(r.bills)}</td><td class="r"><b>${money(r.collected - r.bills)}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="r">${sum(rows, r => r.occupied)}</td><td class="r">${money(sum(rows, r => r.rent))}</td><td class="r">${money(sum(rows, r => r.collected))}</td><td class="r">${money(sum(rows, r => r.pending))}</td><td class="r">${money(sum(rows, r => r.bills))}</td><td class="r">${money(sum(rows, r => r.collected - r.bills))}</td></tr></tfoot></table></div></div>`;
  })() : ''}
  <div class="card"><div class="card-head"><h3>Rent status — ${monthLabel(m)}</h3></div>
    ${tenants.length ? `<div class="table-wrap"><table><thead><tr><th>Tenant</th><th>Due on</th><th class="r">Rent</th><th class="r">Received</th><th>Status</th><th></th></tr></thead><tbody>${tenants.map(t => { const r = rentStatus(t, m); return `<tr><td><b>${esc(t.name)}</b><br><small>${esc(placeLabel(t))}</small></td><td>${dateLabel(r.dueOn)}</td><td class="r">${money(r.due)}</td><td class="r">${money(r.paid)}</td><td>${STATUS_BADGE[r.state]}</td><td>${r.bal ? `<button class="btn sm" data-a="payRent" data-id="${t.id}" data-month="${m}">Record</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">No tenants for this month.</div>'}
  </div>`;
}

function viewTenants() {
  const cur = thisMonth();
  if (ui.building !== 'all' && ui.building !== '' && !buildingName(ui.building)) ui.building = 'all';
  const inView = t => ui.building === 'all' || (ui.building === '' ? !buildingName(t.buildingId) : t.buildingId === ui.building);
  const shown = db.tenants.filter(inView);
  const active = shown.filter(t => !t.vacatedOn); const past = shown.filter(t => t.vacatedOn);
  const months = Array.from({ length: 6 }, (_, i) => monthAdd(cur, i - 5));
  const unassigned = db.tenants.some(t => !buildingName(t.buildingId));
  const bCard = b => {
    const s = buildingStats(b.id); const units = +b.units || 0; const vacant = units ? Math.max(0, units - s.occupied) : null;
    const pct = s.rent ? s.collected / s.rent * 100 : 0;
    return `<div class="ecard ${ui.building === b.id ? 'selected' : ''}"><div class="top"><div><h3>${esc(b.name)}</h3><small>${esc(b.type || '')}${b.address ? ` · ${esc(b.address)}` : ''}</small></div>
      ${vacant ? `<span class="badge warn">${vacant} vacant</span>` : units ? '<span class="badge good">✓ Full</span>' : ''}</div>
      <div class="meta"><div><span>Occupied</span><b>${s.occupied}${units ? ` of ${units}` : ''} unit${(units || s.occupied) === 1 ? '' : 's'}</b></div><div><span>Monthly rent</span><b>${money(s.rent)}</b></div>
      <div><span>Collected this month</span><b>${money(s.collected)}</b></div><div><span>Pending (all months)</span><b style="${s.owed ? 'color:var(--bad)' : ''}">${money(s.owed)}</b></div>
      <div><span>Deposits held</span><b>${money(s.deposits)}</b></div><div><span>Agreements ending ≤60d</span><b>${s.expiring}</b></div></div>
      <div class="progress" title="${Math.round(pct)}% of this month's rent collected"><i style="width:${pct}%"></i></div>
      ${b.propertyTaxId || b.electricityNo || b.waterNo ? `<small>${[b.propertyTaxId && `Property tax: ${esc(b.propertyTaxId)}`, b.electricityNo && `Electricity: ${esc(b.electricityNo)}`, b.waterNo && `Water: ${esc(b.waterNo)}`].filter(Boolean).join(' · ')}</small>` : ''}
      ${b.notes ? `<small>${esc(b.notes)}</small>` : ''}
      <div class="btn-row"><button class="btn sm ${ui.building === b.id ? 'primary' : ''}" data-a="filterBuilding" data-id="${b.id}">Show tenants</button><button class="btn sm" data-a="addTenant" data-id="${b.id}">+ Tenant here</button><button class="btn sm" data-a="editBuilding" data-id="${b.id}">Edit</button></div></div>`;
  };
  const chip = (id, label) => `<button class="btn sm ${ui.building === id ? 'primary' : ''}" data-a="filterBuilding" data-id="${id}">${esc(label)}</button>`;
  const buildingsHTML = `<div class="page-head" style="margin-bottom:12px"><h2>Buildings</h2><div class="tools"><button class="btn" data-a="addBuilding">+ Add building</button></div></div>
    ${db.buildings.length ? `<div class="grid-cards">${db.buildings.map(bCard).join('')}</div>` : '<div class="card empty">Add your buildings to group tenants, see occupancy and rent per building.</div>'}
    <div class="page-head" style="margin:22px 0 12px"><h2>Tenants${ui.building !== 'all' ? ` — ${esc(ui.building === '' ? 'No building' : buildingName(ui.building))}` : ''}</h2><div class="tools"><button class="btn primary" data-a="addTenant">+ Add tenant</button></div></div>
    ${db.buildings.length ? `<div class="btn-row" style="margin-bottom:14px">${chip('all', 'All buildings')}${db.buildings.map(b => chip(b.id, b.name)).join('')}${unassigned ? chip('', 'No building') : ''}</div>` : ''}`;
  const card = t => {
    const s = rentStatus(t, cur); const a = arrears(t);
    const ad = t.agreementEnd ? daysFromToday(t.agreementEnd) : null;
    const agr = ad === null ? '<span class="badge mute">No end date</span>' : ad < 0 ? `<span class="badge bad">! Expired ${dateLabel(t.agreementEnd)}</span>` : ad <= 60 ? `<span class="badge warn">◷ Ends ${dateLabel(t.agreementEnd)}</span>` : `<span class="badge good">✓ Till ${dateLabel(t.agreementEnd)}</span>`;
    return `<div class="ecard"><div class="top"><div><h3>${esc(t.name)}</h3><small>${esc(placeLabel(t))}${t.phone ? ` · ${esc(t.phone)}` : ''}</small></div>${t.vacatedOn ? '<span class="badge mute">Vacated</span>' : STATUS_BADGE[s.state]}</div>
      <div class="meta"><div><span>Monthly rent</span><b>${money(t.rent)}</b></div><div><span>Due on</span><b>${t.dueDay}${['st', 'nd', 'rd'][((+t.dueDay + 90) % 100 - 10) % 10 - 1] || 'th'} of month</b></div>
      <div><span>This month received</span><b>${money(s.paid)}</b></div><div><span>Pending (all months)</span><b style="${a.total ? 'color:var(--bad)' : ''}">${money(a.total + (s.state !== 'overdue' ? s.bal : 0))}</b></div>
      <div><span>Deposit</span><b>${t.deposit ? money(t.deposit) : '—'}</b></div><div><span>Agreement from</span><b>${dateLabel(t.start)}</b></div></div>
      <div>${agr}${t.escalation ? ` <span class="badge mute">+${t.escalation}% / yr</span>` : ''}</div>
      ${t.notes ? `<small>${esc(t.notes)}</small>` : ''}
      <div class="btn-row">${t.vacatedOn ? '' : `<button class="btn sm primary" data-a="payRent" data-id="${t.id}">Record rent</button>`}<button class="btn sm" data-a="rentHistory" data-id="${t.id}">History</button>${t.docId ? `<button class="btn sm" data-a="openDoc" data-id="${t.id}">📄 Signed copy</button>` : ''}${t.vacatedOn ? '' : `<button class="btn sm" data-a="makeAgreement" data-id="${t.id}">📝 ${t.agreementData ? 'Agreement' : 'Make agreement'}</button>`}${t.phone && s.bal && !t.vacatedOn ? `<button class="btn sm" data-a="whatsapp" data-id="${t.id}">WhatsApp reminder</button>` : ''}<button class="btn sm" data-a="editTenant" data-id="${t.id}">Edit</button></div></div>`;
  };
  return `<div class="page-head"><h1>Buildings & tenants</h1></div>
  ${buildingsHTML}
  ${active.length ? `<div class="grid-cards">${active.map(card).join('')}</div>
  <div class="card"><div class="card-head"><h3>Rent register — last 6 months</h3></div><div class="table-wrap"><table class="reg"><thead><tr><th>Tenant</th>${months.map(m => `<th>${monthShort(m)}</th>`).join('')}</tr></thead><tbody>${active.map(t => `<tr><td><b>${esc(t.name)}</b></td>${months.map(m => tenantActiveIn(t, m) ? `<td><button class="btn link" data-a="payRent" data-id="${t.id}" data-month="${m}" title="Record rent for ${monthLabel(m)}">${STATUS_BADGE[rentStatus(t, m).state]}</button></td>` : `<td>${STATUS_BADGE.na}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`
    : `<div class="card empty">${ui.building === 'all' ? 'No tenants yet. Add your first tenant with their rent, due day and agreement.' : 'No current tenants in this building.'}</div>`}
  ${past.length ? `<h2 style="margin:22px 0 12px">Past tenants</h2><div class="grid-cards">${past.map(card).join('')}</div>` : ''}`;
}

function viewCollections() {
  const m = ui.month; const rows = db.collections.filter(c => monthOf(c.date) === m).sort(byDate('date')).reverse();
  const tot = k => sum(rows, r => r[k]); const tdy = db.collections.find(c => c.date === today()) || {};
  return `<div class="page-head"><h1>Shop collection</h1><div class="tools">${monthBar()}</div></div>
  <div class="card"><div class="card-head"><h3>Add day's collection</h3><small>One entry per day — saving the same date again updates it</small></div>
    <form id="entry" class="entry" onsubmit="event.preventDefault();actions.saveCollection()">
      <label class="field"><span>Date</span><input type="date" name="date" value="${today()}" max="${today()}" required onchange="fillEntry(this.value)"></label>
      ${MODES.map(([k, l]) => `<label class="field"><span>${l} (₹)</span><input type="number" name="${k}" min="0" step="any" inputmode="decimal" value="${tdy[k] ?? ''}" placeholder="0"></label>`).join('')}
      <label class="field"><span>Note</span><input name="note" value="${esc(tdy.note || '')}" placeholder="optional"></label>
      <button class="btn primary" type="submit">Save</button>
    </form></div>
  <section class="kpis">
    ${kpi('Total this month', money(tot('paytm') + tot('phonepe') + tot('cash')), `${rows.length} day${rows.length === 1 ? '' : 's'} recorded`)}
    ${MODES.map(([k, l]) => kpi(l, money(tot(k)), rows.length ? `avg ${money(tot(k) / rows.length)} / day` : '—')).join('')}
  </section>
  <div class="card"><div class="card-head"><h3>Daily chart</h3></div>${dailyChart(m)}</div>
  <div class="card"><div class="card-head"><h3>Entries — ${monthLabel(m)}</h3>${rows.length ? '<button class="btn sm" data-a="exportCollections">Export CSV</button>' : ''}</div>
    ${rows.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th class="r">Paytm</th><th class="r">PhonePe</th><th class="r">Cash</th><th class="r">Total</th><th>Note</th><th></th></tr></thead><tbody>${rows.map(c => `<tr><td>${dayLabel(c.date)}</td><td class="r">${money(c.paytm)}</td><td class="r">${money(c.phonepe)}</td><td class="r">${money(c.cash)}</td><td class="r"><b>${money(c.paytm + c.phonepe + c.cash)}</b></td><td><small>${esc(c.note)}</small></td><td><button class="btn link" data-a="editCollection" data-id="${c.id}">Edit</button></td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="r">${money(tot('paytm'))}</td><td class="r">${money(tot('phonepe'))}</td><td class="r">${money(tot('cash'))}</td><td class="r">${money(tot('paytm') + tot('phonepe') + tot('cash'))}</td><td colspan="2"></td></tr></tfoot></table></div>` : '<div class="empty">No entries for this month.</div>'}
  </div>`;
}
function fillEntry(date) {
  const c = db.collections.find(x => x.date === date) || {}; const f = $('#entry');
  for (const [k] of MODES) f[k].value = c[k] ?? ''; f.note.value = c.note || '';
}

function viewBills() {
  const open = db.bills.filter(b => !b.done).sort(byDate('dueDate'));
  const m = ui.month; const paid = db.billPayments.filter(p => monthOf(p.paidOn) === m).sort(byDate('paidOn')).reverse();
  const rd = +db.settings.remindDays || 5;
  const st = b => { const d = daysFromToday(b.dueDate); return d < 0 ? `<span class="badge bad">! Overdue ${-d}d</span>` : d <= rd ? `<span class="badge warn">◷ Due ${relDays(d)}</span>` : `<span class="badge mute">${relDays(d)}</span>`; };
  const monthlyLoad = sum(open, b => (REPEATS[b.repeat]?.[1] ? b.amount / REPEATS[b.repeat][1] : 0));
  return `<div class="page-head"><h1>Bills & reminders</h1><div class="tools"><button class="btn" data-a="exportIcs" title="Add all reminders to Google/Outlook/phone calendar">📅 Add to calendar</button><button class="btn primary" data-a="addBill">+ Add bill</button></div></div>
  <div class="card"><div class="card-head"><h3>Upcoming bills</h3><small>Average recurring bills ≈ ${money(monthlyLoad)} / month</small></div>
    ${open.length ? `<ul class="list">${open.map(b => `<li><div class="grow"><div class="title">${esc(b.name)} <small>· ${esc([b.category, buildingName(b.buildingId)].filter(Boolean).join(' · '))}</small></div><div class="sub">${money(b.amount)} · due ${dateLabel(b.dueDate)} · ${REPEATS[b.repeat]?.[0] || ''}${b.account ? ` · A/c ${esc(b.account)}` : ''}</div></div>${st(b)}<button class="btn sm primary" data-a="payBill" data-id="${b.id}">Paid</button><button class="btn sm" data-a="editBill" data-id="${b.id}">Edit</button></li>`).join('')}</ul>` : '<div class="empty">No bills yet. Add electricity, water, internet, property tax, insurance…</div>'}
  </div>
  <div class="card"><div class="card-head"><h3>Paid in</h3><div class="tools" style="display:flex;gap:8px;align-items:center">${monthBar()}</div></div>
    ${paid.length ? `<div class="table-wrap"><table><thead><tr><th>Bill</th><th>Paid on</th><th>Mode</th><th class="r">Amount</th><th></th></tr></thead><tbody>${paid.map(p => `<tr><td><b>${esc(p.name)}</b><br><small>${esc([p.category, buildingName(p.buildingId)].filter(Boolean).join(' · '))}${p.note ? ' · ' + esc(p.note) : ''}</small></td><td>${dateLabel(p.paidOn)}</td><td>${esc(p.mode || '')}</td><td class="r">${money(p.amount)}</td><td><button class="btn link" data-a="delBillPay" data-id="${p.id}">Remove</button></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Total</td><td class="r">${money(sum(paid, p => p.amount))}</td><td></td></tr></tfoot></table></div>` : '<div class="empty">No bills paid in this month.</div>'}
  </div>`;
}

function viewLoans() {
  const calc = db.loans.map(l => ({ l, c: loanCalc(l) }));
  const taken = calc.filter(x => x.l.direction !== 'given'), given = calc.filter(x => x.l.direction === 'given');
  const card = ({ l, c }) => {
    const g = l.direction === 'given'; const pct = c.paid + c.bal ? c.paid / (c.paid + c.bal) * 100 : 0;
    const nd = c.nextDue ? daysFromToday(c.nextDue) : null;
    const badge = c.closed ? '<span class="badge good">✓ Closed</span>' : nd < 0 ? `<span class="badge bad">! Overdue</span>` : c.paidThisMonth ? '<span class="badge good">✓ Paid this month</span>' : `<span class="badge info">Next ${dateLabel(c.nextDue)}</span>`;
    return `<div class="ecard"><div class="top"><div><h3>${esc(l.name)}</h3><small>${esc(l.lender || '')}${l.rate ? ` · ${l.rate}% p.a.` : ' · no interest'}</small></div>${badge}</div>
    <div class="meta"><div><span>Loan amount</span><b>${money(l.principal)}</b></div><div><span>${g ? 'Monthly instalment' : 'EMI'}</span><b>${c.emi ? money(c.emi) : '—'}</b></div>
    <div><span>${g ? 'Received so far' : 'Paid so far'}</span><b>${money(c.paid)}</b></div><div><span>Outstanding (approx.)</span><b>${money(c.bal)}</b></div>
    <div><span>Payments made</span><b>${c.count}${l.tenure ? ` of ${l.tenure}` : ''}</b></div><div><span>Months left (est.)</span><b>${c.left ?? '—'}</b></div></div>
    <div class="progress" title="${Math.round(pct)}% repaid"><i style="width:${pct}%"></i></div>
    ${l.notes ? `<small>${esc(l.notes)}</small>` : ''}
    <div class="btn-row">${c.closed ? '' : `<button class="btn sm primary" data-a="payLoan" data-id="${l.id}">${g ? 'Record received' : 'Record EMI'}</button>`}<button class="btn sm" data-a="loanHistory" data-id="${l.id}">History</button><button class="btn sm" data-a="editLoan" data-id="${l.id}">Edit</button></div></div>`;
  };
  return `<div class="page-head"><h1>Loans</h1><div class="tools"><button class="btn primary" data-a="addLoan">+ Add loan</button></div></div>
  <section class="kpis">
    ${kpi('I owe', money(sum(taken, x => x.c.bal)), `${taken.filter(x => !x.c.closed).length} active loan(s)`)}
    ${kpi('Monthly EMIs', money(sum(taken.filter(x => !x.c.closed), x => x.c.emi)), 'Loans I took')}
    ${kpi('Others owe me', money(sum(given, x => x.c.bal)), `${given.filter(x => !x.c.closed).length} active`)}
    ${kpi('Expected monthly', money(sum(given.filter(x => !x.c.closed), x => x.c.emi)), 'From loans I gave')}
  </section>
  <h2 style="margin:6px 0 12px">Loans I took</h2>${taken.length ? `<div class="grid-cards">${taken.map(card).join('')}</div>` : '<div class="card empty">None.</div>'}
  <h2 style="margin:22px 0 12px">Loans I gave</h2>${given.length ? `<div class="grid-cards">${given.map(card).join('')}</div>` : '<div class="card empty">None.</div>'}
  <p class="muted" style="font-size:13px">Outstanding is estimated with monthly reducing-balance interest from the start date and the payments you record. Check against your bank statement now and then.</p>`;
}

function viewSettings() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const lb = db.settings.lastBackup;
  return `<div class="page-head"><h1>Settings & backup</h1></div>
  <div class="card"><h3>Reminders</h3>
    <p class="muted">The dashboard lists anything due within the reminder window. This app cannot alert you while it is closed — for alerts on your phone, use <b>Add to calendar</b>: it creates repeating calendar events for every bill, rent due date and EMI.</p>
    <div class="btn-row" style="align-items:end">
      <label class="field" style="width:200px"><span>Remind me this many days before</span><input type="number" min="0" max="60" value="${db.settings.remindDays}" onchange="db.settings.remindDays=+this.value||0;save();toast('Saved')"></label>
      <button class="btn" data-a="exportIcs">📅 Add to calendar (.ics)</button>
      <button class="btn" data-a="notify" ${perm === 'granted' || perm === 'unsupported' ? 'disabled' : ''}>${perm === 'granted' ? '✓ Notifications on' : 'Notify me when I open the app'}</button>
    </div></div>
  <div class="card"><h3>Backup</h3>
    <p class="muted">Your data is stored only in this browser on this device. Export a backup regularly (for example into your OneDrive folder) — it includes agreement files. Use Import to restore it or move to another device.</p>
    <p>${lb ? `Last backup: <b>${dateLabel(lb)}</b> (${relDays(daysFromToday(lb))})` : '<span class="badge warn">◷ No backup yet</span>'}</p>
    <div class="btn-row"><button class="btn primary" data-a="exportBackup">⬇ Export backup</button><button class="btn" data-a="importBackup">⬆ Import backup</button><input type="file" id="importFile" accept="application/json,.json" class="hidden" onchange="this.files[0]&&importFile(this.files[0]);this.value=''"></div></div>
  <div class="card"><h3>Data</h3>
    <p class="muted">${db.buildings.length} buildings · ${db.tenants.length} tenants · ${db.rentPayments.length} rent payments · ${db.collections.length} collection days · ${db.bills.length} bills · ${db.loans.length} loans</p>
    <div class="btn-row"><button class="btn" data-a="sample">Load sample data</button><button class="btn danger" data-a="wipe">Delete all data</button></div></div>`;
}

// ---------- render ----------
const VIEWS = { dashboard: viewDashboard, tenants: viewTenants, collections: viewCollections, bills: viewBills, loans: viewLoans, settings: viewSettings };
function render() {
  const v = (location.hash.slice(1) || 'dashboard'); const fn = VIEWS[v] || viewDashboard;
  $('#main').innerHTML = fn();
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === v));
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  e.preventDefault(); actions[b.dataset.a]?.(b.dataset.id, b);
});
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// tooltip
const tip = $('#tip');
document.addEventListener('pointermove', e => {
  const t = e.target.closest?.('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  tip.innerHTML = t.getAttribute('data-tip'); tip.hidden = false;
  const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
});
document.addEventListener('pointerleave', () => { tip.hidden = true; });

function maybeNotify(force) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!force && localStorage.getItem('fl.notified') === today()) return;
  const items = attentionItems().filter(i => i.lvl !== 'info');
  localStorage.setItem('fl.notified', today());
  if (items.length) new Notification(`Family Ledger: ${items.length} item${items.length > 1 ? 's' : ''} need attention`, { body: items.slice(0, 4).map(i => i.title).join('\n') });
}

// ---------- sample data ----------
function loadSample() {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const t1 = { id: uid(), name: 'Sharma Medical Store', phone: '9800000001', unit: 'Ground floor shop 1', rent: 18000, dueDay: 5, deposit: 54000, escalation: 5, start: dueDateIn(monthAdd(thisMonth(), -5), 1), agreementEnd: addMonths(today(), 1), notes: 'Sample tenant' };
  const t2 = { id: uid(), name: 'Anil Verma', phone: '9800000002', unit: 'First floor flat', rent: 12500, dueDay: 1, deposit: 25000, escalation: 10, start: dueDateIn(monthAdd(thisMonth(), -5), 1), agreementEnd: addMonths(today(), 3), notes: 'Sample tenant' };
  const b1 = { id: uid(), name: 'Main Road Complex', type: 'Commercial', address: 'Sample address', units: 4, propertyTaxId: 'PT-0001', electricityNo: '', waterNo: '', notes: 'Sample building' };
  const b2 = { id: uid(), name: 'Green Park House', type: 'Residential', address: 'Sample address', units: 2, propertyTaxId: '', electricityNo: '', waterNo: '', notes: 'Sample building' };
  db.buildings.push(b1, b2);
  t1.buildingId = b1.id; t1.unit = 'Shop 1, Ground floor'; t2.buildingId = b2.id; t2.unit = 'First floor flat';
  db.tenants.push(t1, t2);
  for (let i = 5; i >= 1; i--) {
    const m = monthAdd(thisMonth(), -i);
    db.rentPayments.push({ id: uid(), tenantId: t1.id, month: m, amount: 18000, date: dueDateIn(m, 4), mode: 'UPI', note: '' });
    if (i > 1) db.rentPayments.push({ id: uid(), tenantId: t2.id, month: m, amount: 12500, date: dueDateIn(m, 2), mode: 'Cash', note: '' });
  }
  for (let i = 75; i >= 0; i--) {
    const d = iso(new Date(Date.now() - i * 86400000)); if (parse(d).getDay() === 0 || db.collections.some(c => c.date === d)) continue;
    db.collections.push({ id: uid(), date: d, paytm: Math.round(1500 + rnd() * 3000), phonepe: Math.round(1000 + rnd() * 2500), cash: Math.round(2000 + rnd() * 4000), note: '' });
  }
  const b = (name, category, amount, dueDate, repeat) => db.bills.push({ id: uid(), name, category, amount, dueDate, repeat, done: false });
  b('Shop electricity', 'Electricity', 3200, dueDateIn(thisMonth(), Math.min(28, new Date().getDate() + 2)), 'monthly');
  b('Home electricity', 'Electricity', 2100, dueDateIn(thisMonth(), 20), 'monthly');
  b('Broadband', 'Internet / Phone', 799, dueDateIn(monthAdd(thisMonth(), 1), 3), 'monthly');
  b('Property tax', 'Property tax', 8400, addMonths(today(), 4), 'yearly');
  b('Water bill', 'Water', 600, dueDateIn(thisMonth(), 1), 'bimonthly');
  for (let i = 4; i >= 1; i--) db.billPayments.push({ id: uid(), billId: '', name: 'Shop electricity', category: 'Electricity', dueDate: '', amount: Math.round(2800 + rnd() * 900), paidOn: dueDateIn(monthAdd(thisMonth(), -i), 12), mode: 'UPI' });
  const l1 = { id: uid(), direction: 'taken', name: 'Shop renovation loan', lender: 'Sample Bank', principal: 300000, rate: 11, tenure: 36, emi: '', start: addMonths(today(), -10), emiDay: 10, notes: '' };
  const l2 = { id: uid(), direction: 'given', name: 'Loan to cousin', lender: 'Cousin', principal: 50000, rate: 0, tenure: 10, emi: 5000, start: addMonths(today(), -4), emiDay: 15, notes: '' };
  db.loans.push(l1, l2);
  const e1 = Math.round(calcEmi(300000, 11, 36));
  for (let i = 9; i >= 1; i--) db.loanPayments.push({ id: uid(), loanId: l1.id, amount: e1, date: dueDateIn(monthAdd(thisMonth(), -i), 10), note: '' });
  for (let i = 3; i >= 1; i--) db.loanPayments.push({ id: uid(), loanId: l2.id, amount: 5000, date: dueDateIn(monthAdd(thisMonth(), -i), 15), note: '' });
}

render();
maybeNotify();

// Installable app: offline cache + ask the browser not to clear our data under storage pressure.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
