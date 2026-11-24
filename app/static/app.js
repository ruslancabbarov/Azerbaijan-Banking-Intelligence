let samplesData = [];
let customersCache = [];
let currentBureau = {};
let currentRole = 'worker'; // 'worker' | 'customer'
let currentLang = 'az';     // 'az' | 'en'
let activeTab = 'assess';
let lastResult = null;
let lastApplicantPayload = null;

// Qayda kodlarının həm Analitik, həm də sadə Müştəri dilində izahı
const policyRulesDict = [
  {
    code: "R-INC-01",
    workerTitle: "Təsdiqsiz Gəlir (Unverified Income)",
    workerDesc: "verification_status == 'Not Verified' olduqda avtomatik təsdiq bloklanır və müraciət Review zonasına keçir.",
    custTitle: "Rəsmi Gəlir Təsdiqi Tələbi",
    custDesc: "Gəliriniz rəsmi arayış və ya bank kartı çıxarışı ilə təsdiqlənmədikdə müraciət avtomatik təsdiqlənmir, bank əməkdaşı tərəfindən əlavə yoxlanılır."
  },
  {
    code: "R-DTI-01",
    workerTitle: "Yüksək Borc Yükü (High DTI Threshold)",
    workerDesc: "DTI > 35% olduqda Mərkəzi Bankın məsuliyyətli kreditləşmə həddinə yaxınlaşdığı üçün Review/Reject bayrağı tetiklənir.",
    custTitle: "Aylıq Borc Yükü Limiti",
    custDesc: "Digər banklara olan aylıq kredit ödənişləriniz gəlirinizin 35%-dən çoxdursa, ödəniş çətinliyi yaranmaması üçün məbləğ məhdudlaşdırıla bilər."
  },
  {
    code: "R-REL-01",
    workerTitle: "Banka Aidiyyəti Şəxs (Related Party)",
    workerDesc: "related_party == True olduqda 'Banklar haqqında' Qanuna əsasən müraciət Kredit Komitəsinə yönləndirilir.",
    custTitle: "Bankla Əlaqəli Şəxslər Qaydası",
    custDesc: "Bankın əməkdaşı və ya aidiyyəti şəxsi olduğunuz halda müraciət standart avtomatik sistemlə deyil, xüsusi komitə qərarı ilə təsdiqlənir."
  },
  {
    code: "R-MISS-01",
    workerTitle: "Məcburi Sahə Çatışmazlığı (Missing Critical Data)",
    workerDesc: "DTI və ya digər kritik sahələr None olduqda ML hesablaması dayandırılır və Review zonasına ötürülür.",
    custTitle: "Məlumatların Tamlığı",
    custDesc: "Maliyyə göstəriciləriniz və ya kredit tarixçəniz tam olmadıqda sistem avtomatik qərar vermir və mütəxəssis yoxlaması təyin edir."
  }
];

const i18n = {
  az: {
    nav_assess: "Kredit Qiymətləndirmə",
    nav_data: "Müştəri Bazası (Data)",
    nav_matrix: "Risk Matrisi & Qaydalar",
    nav_standards: "Mərkəzi Bank Standartları",
    page_title: "Kredit Riski Qiymətləndirmə Mühərriki",
    page_sub: "ML (LightGBM) + SHAP İzahlılıq + Bank Siyasəti Qaydaları",
    cust_page_title: "Onlayn Kredit Uyğunluğu Yoxlanışı",
    cust_page_sub: "Məlumatlarınızı daxil edin və kredit müraciətinizin nəticəsini dərhal öyrənin",
    role_worker: "Worker (Analitik)",
    role_customer: "Customer (Müştəri)",
    form_title: "Müraciət Məlumatları",
    cust_form_title: "Şəxsi və Maliyyə Məlumatlarınız",
    cust_guide_pill: "Sadəcə aylıq gəlir və ödənişlərinizi yazın, sistem borc yükünüzü özü hesablayacaq.",
    upload_bureau: "Bürö JSON Yüklə",
    lbl_loan: "Kredit məbləği ($)",
    lbl_inc: "İllik gəlir ($)",
    lbl_dti: "Borc yükü / DTI (%)",
    lbl_monthly_inc: "Aylıq rəsmi gəlir ($)",
    lbl_monthly_debt: "Aylıq digər kredit ödənişləri ($)",
    calc_dti_lbl: "Hesablanan Borc Yükü (DTI):",
    calc_inc_lbl: "İllik gəlir:",
    lbl_emp: "İş stajı (il, 0-10)",
    lbl_home: "Mənzil statusu",
    lbl_verif: "Gəlir təsdiqi",
    lbl_purpose: "Kredit məqsədi",
    lbl_earliest: "İlk kredit tarixi (YYYY-MM)",
    lbl_appdate: "Müraciət tarixi (YYYY-MM)",
    lbl_related: "Banka aidiyyəti şəxs (Related Party)",
    btn_assess: "Qiymətləndir",
    cust_btn_assess: "Kredit İmkanımı Yoxla",
    empty_title: "Qiymətləndirmə gözlənilir",
    empty_desc: "Soldakı formadan nümunə müştəri seçin və ya məlumatları daxil edib 'Qiymətləndir' düyməsini sıxın.",
    cust_empty_desc: "Sol tərəfdəki məlumatları doldurub 'Kredit İmkanımı Yoxla' düyməsini sıxın.",
    kpi_pd: "Defolt Ehtimalı (PD)",
    kpi_final: "Yekun Qərar Zonası",
    kpi_bureau: "Bürö Tamlığı",
    kpi_bureau_sub: "Məlumat örtüyü",
    shap_title: "SHAP Risk Faktorları",
    shap_up: "▲ Riski Artıran Faktorlar",
    shap_down: "▼ Riski Azaldan Faktorlar",
    rules_title: "Qayda Mühərriki & Xəbərdarlıqlar",
    flags_lbl: "Aktiv Bayraqlar (Policy Flags)",
    warn_lbl: "Sistem Xəbərdarlıqları",
    cust_score_lbl: "Kredit Sağlamlıq Göstəricisi:",
    cust_why_title: "Qərarın Əsas Səbəbləri"
  },
  en: {
    nav_assess: "Credit Assessment",
    nav_data: "Customer Database (Data)",
    nav_matrix: "Risk Matrix & Rules",
    nav_standards: "Central Bank Standards",
    page_title: "Credit Risk Assessment Engine",
    page_sub: "ML (LightGBM) + SHAP Explainability + Bank Policy Rules",
    cust_page_title: "Online Loan Eligibility Check",
    cust_page_sub: "Enter your financial details to instantly check your loan eligibility",
    role_worker: "Worker (Analyst)",
    role_customer: "Customer",
    form_title: "Application Details",
    cust_form_title: "Your Financial Profile",
    cust_guide_pill: "Just enter your monthly income and current loan payments — we calculate your DTI automatically.",
    upload_bureau: "Upload Bureau JSON",
    lbl_loan: "Loan Amount ($)",
    lbl_inc: "Annual Income ($)",
    lbl_dti: "Debt-to-Income / DTI (%)",
    lbl_monthly_inc: "Monthly Net Income ($)",
    lbl_monthly_debt: "Monthly Existing Debt Payments ($)",
    calc_dti_lbl: "Calculated Debt Ratio (DTI):",
    calc_inc_lbl: "Annual Income:",
    lbl_emp: "Employment Length (yrs, 0-10)",
    lbl_home: "Home Ownership",
    lbl_verif: "Income Verification",
    lbl_purpose: "Loan Purpose",
    lbl_earliest: "Earliest Credit Line (YYYY-MM)",
    lbl_appdate: "Application Date (YYYY-MM)",
    lbl_related: "Bank Related Party",
    btn_assess: "Assess Risk",
    cust_btn_assess: "Check My Eligibility",
    empty_title: "Awaiting Assessment",
    empty_desc: "Select a sample applicant on the left or enter details and click 'Assess Risk'.",
    cust_empty_desc: "Fill in your details on the left and click 'Check My Eligibility'.",
    kpi_pd: "Probability of Default (PD)",
    kpi_final: "Final Decision Zone",
    kpi_bureau: "Bureau Completeness",
    kpi_bureau_sub: "Data coverage",
    shap_title: "SHAP Risk Drivers",
    shap_up: "▲ Risk-Increasing Factors",
    shap_down: "▼ Risk-Reducing Factors",
    rules_title: "Rules Engine & Warnings",
    flags_lbl: "Triggered Policy Flags",
    warn_lbl: "System Warnings",
    cust_score_lbl: "Credit Health Indicator:",
    cust_why_title: "Key Decision Reasons"
  }
};

// Tab keçidləri (Sol menyu)
function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });

  if (tabName === 'data' && currentRole === 'worker') {
    loadCustomersTable();
  }
  if (tabName === 'matrix') {
    renderPolicyRulesPage();
  }
}

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Müştəri Bazası (Data) cədvəlini yüklə
async function loadCustomersTable() {
  const tbody = document.getElementById('customersTableBody');
  try {
    const res = await fetch('/api/customers');
    customersCache = await res.json();
    renderCustomersRows(customersCache);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="9">Məlumat yüklənərkən xəta baş verdi.</td></tr>`;
  }
}

function renderCustomersRows(list) {
  const tbody = document.getElementById('customersTableBody');
  if (!list || list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9">Hələ heç bir qeyd yoxdur.</td></tr>`;
    return;
  }
  tbody.innerHTML = '';
  list.forEach((row, idx) => {
    const pdText = row.pd !== null && row.pd !== undefined ? `${(row.pd * 100).toFixed(2)}%` : '-';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${row.id}</strong></td>
      <td>${row.source}</td>
      <td>$${Number(row.loan_amnt || 0).toLocaleString()}</td>
      <td>$${Number(row.annual_inc || 0).toLocaleString()}</td>
      <td>${row.dti ?? '-'}%</td>
      <td>${row.purpose || '-'}</td>
      <td>${pdText}</td>
      <td><span class="driver-strength">${row.zone}</span></td>
      <td><button type="button" class="btn-outline" onclick="loadCustomerToForm(${idx})">Yoxla</button></td>
    `;
    tbody.appendChild(tr);
  });
}

window.loadCustomerToForm = function(idx) {
  const item = customersCache[idx];
  if (!item) return;
  document.getElementById('loan_amnt').value = item.loan_amnt ?? 10000;
  document.getElementById('annual_inc').value = item.annual_inc ?? 50000;
  document.getElementById('dti').value = item.dti ?? 15;
  document.getElementById('emp_length').value = item.emp_length ?? '';
  document.getElementById('home_ownership').value = item.home_ownership || 'MORTGAGE';
  document.getElementById('verification_status').value = item.verification_status || 'Verified';
  document.getElementById('purpose').value = item.purpose || 'debt_consolidation';
  document.getElementById('earliest_cr_line').value = item.earliest_cr_line || '2015-05';
  document.getElementById('application_date').value = item.application_date || '2026-11';
  document.getElementById('related_party').checked = Boolean(item.related_party);
  currentBureau = item.bureau || {};
  document.getElementById('bureauStatus').textContent = `Seçilmiş müştəri: ${item.id} (${item.source})`;
  switchTab('assess');
  document.getElementById('assessForm').dispatchEvent(new Event('submit'));
};

document.getElementById('dataSearchInput').addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase();
  const filtered = customersCache.filter(r =>
    String(r.id).toLowerCase().includes(q) ||
    String(r.purpose).toLowerCase().includes(q) ||
    String(r.zone).toLowerCase().includes(q)
  );
  renderCustomersRows(filtered);
});

document.getElementById('refreshDataBtn').addEventListener('click', loadCustomersTable);

// Risk Matrisi & Qaydalar səhifəsini rola görə render et
function renderPolicyRulesPage() {
  const container = document.getElementById('policyRulesContainer');
  container.innerHTML = '';
  const isCust = currentRole === 'customer';

  document.getElementById('rulesCardTitle').textContent = isCust
    ? 'Kredit Verilməsinin Əsas Şərtləri'
    : 'Bankın Daxili Qayda Mühərriki (Policy Rules)';

  policyRulesDict.forEach(rule => {
    const title = isCust ? rule.custTitle : rule.workerTitle;
    const desc = isCust ? rule.custDesc : rule.workerDesc;
    const badgeHtml = isCust ? '' : `<span class="rule-code">${rule.code}</span>`;

    container.innerHTML += `
      <div class="rule-box">
        <div class="rule-box-header">
          <strong>${title}</strong>
          ${badgeHtml}
        </div>
        <p>${desc}</p>
      </div>
    `;
  });
}

// Customer üçün canlı DTI kalkulyatoru
function updateCustomerCalculator() {
  const mInc = parseFloat(document.getElementById('monthly_inc').value) || 0;
  const mDebt = parseFloat(document.getElementById('monthly_debt').value) || 0;
  const annualInc = mInc * 12;
  const dti = mInc > 0 ? Math.min(100, (mDebt / mInc) * 100) : 0;

  document.getElementById('calcDtiVal').textContent = `${dti.toFixed(1)}%`;
  document.getElementById('calcAnnualVal').textContent = `$${annualInc.toLocaleString()}`;
  return { annualInc, dti: parseFloat(dti.toFixed(2)) };
}

document.getElementById('monthly_inc').addEventListener('input', updateCustomerCalculator);
document.getElementById('monthly_debt').addEventListener('input', updateCustomerCalculator);

// Nümunələri yüklə
async function loadSamples() {
  try {
    const res = await fetch('/api/samples');
    samplesData = await res.json();
    const sel = document.getElementById('sampleSelect');
    const cp = document.getElementById('custProfile');
    samplesData.forEach((item, idx) => {
      const opt = document.createElement('option');
      opt.value = idx;
      opt.textContent = `${idx + 1}. ${item.label} ($${item.applicant.loan_amnt.toLocaleString()})`;
      sel.appendChild(opt);
      if (cp) cp.appendChild(opt.cloneNode(true));
    });
  } catch (err) {
    console.error("Nümunələr yüklənmədi:", err);
  }
}

document.getElementById('sampleSelect').addEventListener('change', (e) => {
  const idx = e.target.value;
  if (idx === '') return;
  const sample = samplesData[idx];
  const app = sample.applicant;
  currentBureau = sample.bureau || {};

  document.getElementById('loan_amnt').value = app.loan_amnt ?? '';
  document.getElementById('annual_inc').value = app.annual_inc ?? '';
  document.getElementById('dti').value = app.dti ?? '';
  document.getElementById('emp_length').value = app.emp_length ?? '';
  document.getElementById('home_ownership').value = app.home_ownership || 'MORTGAGE';
  document.getElementById('verification_status').value = app.verification_status || 'Verified';
  document.getElementById('purpose').value = app.purpose || 'debt_consolidation';
  document.getElementById('earliest_cr_line').value = app.earliest_cr_line || '';
  document.getElementById('application_date').value = app.application_date || '';
  document.getElementById('related_party').checked = Boolean(app.related_party);

  const nonNullCount = Object.values(currentBureau).filter(v => v !== null).length;
  document.getElementById('bureauStatus').textContent =
    currentLang === 'az'
      ? `Bürö məlumatı: "${sample.label}" (${nonNullCount} aktiv göstərici)`
      : `Bureau data: "${sample.label}" (${nonNullCount} active fields)`;
});

document.getElementById('bureauFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      currentBureau = parsed.bureau ? parsed.bureau : parsed;
      document.getElementById('bureauStatus').textContent = `Bürö faylı yükləndi: ${file.name}`;
    } catch {
      alert("Yanlış JSON formatı!");
    }
  };
  reader.readAsText(file);
});

document.getElementById('assessForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorBox = document.getElementById('errorBox');
  errorBox.classList.add('hidden');

  const empVal = document.getElementById('emp_length').value;
  let annualInc, dti, appDate, relatedParty, bureauPayload;

  if (currentRole === 'customer') {
    const calc = updateCustomerCalculator();
    if (calc.annualInc <= 0) {
      errorBox.textContent = 'Zəhmət olmasa aylıq gəlirinizi düzgün daxil edin.';
      errorBox.classList.remove('hidden');
      return;
    }
    annualInc = calc.annualInc;
    dti = calc.dti;
    const now = new Date();
    appDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    relatedParty = false;
    const cpIdx = document.getElementById('custProfile')?.value;
    bureauPayload = (samplesData[cpIdx] || {}).bureau || {};
  } else {
    annualInc = parseFloat(document.getElementById('annual_inc').value);
    dti = parseFloat(document.getElementById('dti').value);
    appDate = document.getElementById('application_date').value.trim();
    relatedParty = document.getElementById('related_party').checked;
    bureauPayload = currentBureau;
  }

  const payload = {
    applicant: {
      loan_amnt: parseFloat(document.getElementById('loan_amnt').value),
      annual_inc: annualInc,
      dti: dti,
      emp_length: empVal === '' ? null : parseFloat(empVal),
      home_ownership: document.getElementById('home_ownership').value,
      verification_status: document.getElementById('verification_status').value,
      purpose: document.getElementById('purpose').value,
      earliest_cr_line: document.getElementById('earliest_cr_line').value.trim(),
      application_date: appDate,
      related_party: relatedParty
    },
    bureau: bureauPayload
  };

  try {
    const res = await fetch('/api/assess', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Qiymətləndirmə xətası');
    lastResult = data;
    lastApplicantPayload = payload.applicant;
    updateChatContextBadge();
    renderResult();
  } catch (err) {
    errorBox.textContent = `Xəta: ${err.message}`;
    errorBox.classList.remove('hidden');
  }
});

function updateChatContextBadge() {
  const badge = document.getElementById('chatCustomerBadge');
  if (!badge) return;
  if (lastResult && lastApplicantPayload) {
    const pdPct = lastResult.pd !== null && lastResult.pd !== undefined
      ? `${(lastResult.pd * 100).toFixed(1)}%`
      : 'N/A';
    badge.textContent = `Aktiv müştəri konteksti: ${lastResult.zone_final} (PD: ${pdPct}, DTI: ${lastApplicantPayload.dti}%)`;
  } else {
    badge.textContent = '';
  }
}

function getZoneClass(zone) {
  const z = (zone || '').toLowerCase();
  if (z.includes('approve') || z.includes('low')) return 'zone-approve';
  if (z.includes('reject') || z.includes('decline') || z.includes('high')) return 'zone-reject';
  return 'zone-review';
}

function renderResult() {
  if (!lastResult) return;
  document.getElementById('emptyState').classList.add('hidden');
  document.getElementById('resultContainer').classList.remove('hidden');

  const workerView = document.getElementById('workerView');
  const customerView = document.getElementById('customerView');

  if (currentRole === 'worker') {
    workerView.classList.remove('hidden');
    customerView.classList.add('hidden');
    renderWorkerView(lastResult);
  } else {
    workerView.classList.add('hidden');
    customerView.classList.remove('hidden');
    renderCustomerView(lastResult);
  }
}

function renderWorkerView(r) {
  const pdPercent = r.pd !== null && r.pd !== undefined ? `${(r.pd * 100).toFixed(2)}%` : 'N/A';
  document.getElementById('resPd').textContent = pdPercent;
  document.getElementById('resModelZone').textContent = `Model: ${r.zone_model || 'N/A'}`;

  const finalBadge = document.getElementById('resFinalZone');
  finalBadge.textContent = r.zone_final || 'Review';
  finalBadge.className = `zone-badge-lg ${getZoneClass(r.zone_final)}`;
  document.getElementById('resReqId').textContent = `Req ID: ${r.request_id || '-'}`;

  const comp = r.bureau_completeness !== undefined ? `${Math.round(r.bureau_completeness * 100)}%` : '--';
  document.getElementById('resBureau').textContent = comp;

  const upList = document.getElementById('driversUpList');
  const downList = document.getElementById('driversDownList');
  upList.innerHTML = '';
  downList.innerHTML = '';

  Object.entries(r.drivers_up || {}).forEach(([k, v]) => {
    upList.innerHTML += `<div class="driver-item"><span>${k}</span><span class="driver-strength">${v.guc || v}</span></div>`;
  });
  if (!upList.innerHTML) upList.innerHTML = '<div class="driver-item"><span>—</span></div>';

  Object.entries(r.drivers_down || {}).forEach(([k, v]) => {
    downList.innerHTML += `<div class="driver-item"><span>${k}</span><span class="driver-strength">${v.guc || v}</span></div>`;
  });
  if (!downList.innerHTML) downList.innerHTML = '<div class="driver-item"><span>—</span></div>';

  const flagsList = document.getElementById('flagsList');
  flagsList.innerHTML = '';
  if (!r.flags || r.flags.length === 0) {
    flagsList.innerHTML = `<span class="flag-ok">Qayda pozuntusu yoxdur</span>`;
  } else {
    r.flags.forEach(f => {
      const label = typeof f === 'string' ? f : `${f.rule_id}: ${f.description || f.reason || ''}`;
      flagsList.innerHTML += `<span class="flag-chip">${label}</span>`;
    });
  }

  const warnList = document.getElementById('warningsList');
  warnList.innerHTML = '';
  if (!r.warnings || r.warnings.length === 0) {
    warnList.innerHTML = `<li>Xəbərdarlıq yoxdur</li>`;
  } else {
    r.warnings.forEach(w => { warnList.innerHTML += `<li>${w}</li>`; });
  }
}

// Qayda kodunu müştəri üçün sadə cümləyə çevirən funksiya
function translateFlagForCustomer(flagObj) {
  const code = typeof flagObj === 'string' ? flagObj : (flagObj.rule_id || '');
  const found = policyRulesDict.find(x => code.includes(x.code));
  if (found) return found.custDesc;
  return "Bankın daxili kredit siyasəti qaydalarına əsasən əlavə dəyərləndirmə tələb olunur.";
}

function renderCustomerView(r) {
  const zone = (r.zone_final || 'Review').toLowerCase();
  const pill = document.getElementById('custStatusPill');
  const headline = document.getElementById('custHeadline');
  const summary = document.getElementById('custSummaryText');
  const heroCard = document.getElementById('customerHeroCard');

  heroCard.className = `card customer-hero ${getZoneClass(r.zone_final)}`;
  pill.className = `cust-status-pill ${getZoneClass(r.zone_final)}`;

  if (zone.includes('approve')) {
    pill.textContent = 'TƏSDİQLƏNDİ';
    headline.textContent = 'Təbriklər! Siz kredit götürə bilərsiniz.';
    summary.textContent = 'Gəlir göstəriciləriniz, borc yükünüz və kredit tarixçəniz bankımızın standartlarına tam uyğundur.';
  } else if (zone.includes('reject') || zone.includes('decline')) {
    pill.textContent = 'RƏDD EDİLDİ';
    headline.textContent = 'Təəssüf ki, hazırda bu kredit müraciəti təsdiqlənmədi.';
    summary.textContent = 'Aylıq ödəniş qabiliyyətiniz və mövcud maliyyə göstəricilərinizə əsasən bu məbləğ üzrə risk yüksək qiymətləndirilib.';
  } else {
    pill.textContent = 'ƏLAVƏ YOXLAMA';
    headline.textContent = 'Müraciətiniz kredit mütəxəssisi tərəfindən dəyərləndiriləcək.';
    summary.textContent = 'İlkin göstəriciləriniz qəbul edilib, lakin yekun qərar üçün sənədlərinizə fərdi qaydada baxılmalıdır.';
  }

  const health = r.pd !== null && r.pd !== undefined ? `${Math.max(5, Math.round((1 - r.pd) * 100))} / 100` : 'Yoxlanılır';
  document.getElementById('custHealthScore').textContent = health;

  const reasonsList = document.getElementById('custReasonsList');
  reasonsList.innerHTML = '';

  const downKeys = Object.keys(r.drivers_down || {});
  const upKeys = Object.keys(r.drivers_up || {});

  if (downKeys.length > 0) {
    reasonsList.innerHTML += `<li><strong>Üstünlükləriniz:</strong> ${downKeys.join(', ')} göstəriciləriniz müraciətinizə müsbət təsir edib.</li>`;
  }
  if (upKeys.length > 0) {
    reasonsList.innerHTML += `<li><strong>Diqqət edilməli sahələr:</strong> ${upKeys.join(', ')} göstəriciləri kredit riskini artıran əsas amillərdir.</li>`;
  }
  if (r.flags && r.flags.length > 0) {
    r.flags.forEach(f => {
      reasonsList.innerHTML += `<li>${translateFlagForCustomer(f)}</li>`;
    });
  }
}

function updateRoleUI() {
  const isCustomer = currentRole === 'customer';

  document.querySelectorAll('.worker-only').forEach(el => {
    el.classList.toggle('hidden', isCustomer);
  });
  document.querySelectorAll('.customer-only').forEach(el => {
    el.classList.toggle('hidden', !isCustomer);
  });

  if (isCustomer && activeTab === 'data') {
    switchTab('assess');
  }

  document.getElementById('currentRoleLabel').textContent = isCustomer ? 'Customer' : 'Risk Analyst';
  applyLanguage();
  if (isCustomer) updateCustomerCalculator();
  if (activeTab === 'matrix') renderPolicyRulesPage();
  renderResult();
}

document.querySelectorAll('#roleSwitch .seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#roleSwitch .seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentRole = btn.dataset.role;
    updateRoleUI();
  });
});

document.querySelectorAll('#langSwitch .seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#langSwitch .seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentLang = btn.dataset.lang;
    applyLanguage();
    renderResult();
  });
});

function applyLanguage() {
  const dict = i18n[currentLang];
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (dict[key]) el.textContent = dict[key];
  });

  const isCustomer = currentRole === 'customer';
  document.getElementById('pageTitle').textContent = isCustomer ? dict.cust_page_title : dict.page_title;
  document.getElementById('pageSub').textContent = isCustomer ? dict.cust_page_sub : dict.page_sub;
  document.getElementById('formHeading').textContent = isCustomer ? dict.cust_form_title : dict.form_title;
  document.getElementById('submitBtn').textContent = isCustomer ? dict.cust_btn_assess : dict.btn_assess;
  document.getElementById('emptyDesc').textContent = isCustomer ? dict.cust_empty_desc : dict.empty_desc;
}

document.getElementById('chatbotToggle').addEventListener('click', () => {
  document.getElementById('chatbotDrawer').classList.toggle('hidden');
});
document.getElementById('chatClose').addEventListener('click', () => {
  document.getElementById('chatbotDrawer').classList.add('hidden');
});

loadSamples();
updateCustomerCalculator();

// RAG Chatbot funksionallığı
async function loadRagSources() {
  try {
    const res = await fetch('/api/rag/sources');
    const data = await res.json();
    const count = (data.sources || []).length;
    document.getElementById('ragSourcesCount').textContent =
      count > 0 ? `Aktiv sənədlər (${count}): ${data.sources.join(', ')}` : 'Sənəd yüklənməyib';
  } catch {
    document.getElementById('ragSourcesCount').textContent = 'RAG hazırdır';
  }
}

function addMsg(cls, text, sources) {
  const d = document.createElement('div');
  d.className = 'chat-msg ' + cls;
  d.textContent = text;
  if (sources && sources.length) {
    const s = document.createElement('div');
    s.className = 'chat-sources';
    s.textContent = 'Mənbə: ' + sources.join(', ');
    d.appendChild(s);
  }
  const body = document.getElementById('chatBody');
  body.appendChild(d);
  body.scrollTop = body.scrollHeight;
  return d;
}

document.getElementById('ragPdfInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const token = prompt('Admin token:');
  e.target.value = '';
  if (!token) return;

  const formData = new FormData();
  formData.append('file', file);
  const status = addMsg('bot', `"${file.name}" yüklənir və indekslənir...`);

  try {
    const res = await fetch('/api/rag/upload', {
      method: 'POST',
      headers: { 'X-Admin-Token': token },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Yükləmə xətası');
    status.textContent = `${data.filename} uğurla əlavə edildi. İndi bu sənədlə bağlı sual verə bilərsiniz.`;
    loadRagSources();
  } catch (err) {
    status.textContent = 'Xəta: ' + err.message;
  }
});

document.getElementById('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const question = input.value.trim();
  if (!question) return;

  addMsg('user', question);
  input.value = '';
  const loading = addMsg('bot', 'Sənədlər yoxlanılır...');

  // Aktiv müştəri qiymətləndirilibsə, nəticəni RAG kontekstinə əlavə et
  const customerContext = (lastResult && lastApplicantPayload)
    ? {
        applicant: lastApplicantPayload,
        assessment: {
          pd: lastResult.pd,
          zone_model: lastResult.zone_model,
          zone_final: lastResult.zone_final,
          drivers_up: lastResult.drivers_up,
          drivers_down: lastResult.drivers_down,
          flags: lastResult.flags,
          warnings: lastResult.warnings
        }
      }
    : null;

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        role: currentRole,
        lang: currentLang,
        customer_context: customerContext
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Xəta');
    loading.remove();
    addMsg('bot', data.answer, data.sources);
  } catch (err) {
    loading.textContent = 'Xəta baş verdi: ' + err.message;
  }
});

loadRagSources();