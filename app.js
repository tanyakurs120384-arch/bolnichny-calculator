/* Интерфейс онлайн-калькулятора пособия по временной нетрудоспособности. */
(function () {
  'use strict';

  const STORAGE_KEY = 'bolnichny_calc_online_v1';
  const MAX_COMMISSION_ROWS = 20;
  const BASE_COMMISSION_ROWS = 7;
  const MONTHS = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];
  const TYPE_LIST = (window.CALC_DATA && window.CALC_DATA.types) || [];
  const SERIAL_2025 = CalcEngine.parseDate('2025-01-01');
  const TABS = ['recommendations', 'employees', 'input', 'calc', 'form'];

  const CHOICE_MIN = 'не ниже минимального и не выше максимального';
  const CHOICE_AVG = 'из среднедневного заработка и не выше максимального';
  const CHOICE_BPM = '50% БПМ';
  const COMMISSION_PERCENTS = ['', '100%', '80%', '50%', '40%', 'пособие не назначается'];
  const EMPLOYEE_TYPES = ['трудовой', 'гражданско-правовой'];

  const DEFAULT_EMPLOYEES = [
    { id: 'emp-1', name: 'Иванов Иван Иванович', tabNumber: '001', employeeType: 'трудовой' },
    { id: 'emp-2', name: 'Морозова Анна Петровна', tabNumber: '002', employeeType: 'трудовой' },
    { id: 'emp-3', name: 'Никитин Михаил Михайлович', tabNumber: '003', employeeType: 'гражданско-правовой' }
  ];

  function exampleInput(overrides) {
    return Object.assign({
      employee: 'Иванов Иван Иванович',
      tabNumber: '001',
      employeeType: 'трудовой',
      docNumber: '',
      appealDate: '',
      assignDate: '',
      typeCode: '01',
      periodStart: '2026-02-03',
      periodEnd: '2026-02-11',
      vnStart: '2026-02-03',
      seniority: 'менее 10 лет',
      insurancePeriod: '6 и более месяцев',
      calcChoice: CHOICE_MIN,
      avgDaily: 0,
      rate: 1,
      benefit: '',
      violation: '',
      alcohol: '',
      absenteeism: '',
      selfIsolation: '',
      commission: []
    }, overrides || {});
  }

  const EXAMPLES = [
    {
      id: 'ilex_min_feb',
      label: '98519 · минимум из МЗП — 275,79',
      input: exampleInput({})
    },
    {
      id: 'ilex_min_half_rate',
      label: '98519 · ставка 0,5 — 137,89',
      input: exampleInput({ rate: 0.5 })
    },
    {
      id: 'ilex_care_oct_nov_min',
      label: '98519 · уход в окт.–нояб. — 282,31',
      input: exampleInput({
        periodStart: '2026-10-28',
        periodEnd: '2026-11-06',
        vnStart: '2026-10-28',
        typeCode: '03 (1)'
      })
    },
    {
      id: 'ilex_jul_aug_full',
      label: '96142 · июль–август — 304,45',
      input: exampleInput({
        periodStart: '2026-07-28',
        periodEnd: '2026-08-07',
        vnStart: '2026-07-28',
        seniority: '10 лет и более',
        avgDaily: 25.2
      })
    },
    {
      id: 'ilex_public_feb',
      label: 'Публичный пример · СДЗ 65,00 — 780,00',
      input: exampleInput({
        periodStart: '2026-02-10',
        periodEnd: '2026-02-24',
        vnStart: '2026-02-10',
        seniority: 'менее 10 лет',
        avgDaily: 65
      })
    },
    {
      id: 'ilex_alcohol_jan',
      label: '96256 · алкогольное опьянение — 416,00',
      input: exampleInput({
        periodStart: '2026-01-06',
        periodEnd: '2026-01-27',
        vnStart: '2026-01-06',
        seniority: '10 лет и более',
        avgDaily: 52,
        alcohol: 'да'
      })
    },
    {
      id: 'ilex_violation_jul',
      label: '97864 · нарушение режима — 221,42',
      input: exampleInput({
        periodStart: '2026-07-11',
        periodEnd: '2026-07-19',
        vnStart: '2026-07-11',
        seniority: 'менее 10 лет',
        avgDaily: 11,
        violation: 'да',
        commission: [
          { start: '2026-07-11', end: '2026-07-14', percent: '80%' },
          { start: '2026-07-15', end: '2026-07-15', percent: '40%' },
          { start: '2026-07-17', end: '2026-07-17', percent: '40%' },
          { start: '2026-07-18', end: '2026-07-19', percent: '80%' }
        ]
      })
    },
    {
      id: 'progul_jul',
      label: '97869 · ВН в период прогула — 480,00',
      input: exampleInput({
        periodStart: '2026-07-15',
        periodEnd: '2026-07-26',
        vnStart: '2026-07-15',
        seniority: 'менее 10 лет',
        avgDaily: 100,
        absenteeism: 'да'
      })
    }
  ];

  let state = null;
  let saveTimer = null;
  let toastTimer = null;

  /* ---------- Утилиты ---------- */

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/[&<>"']/g, function (ch) { return ESC_MAP[ch]; });
  }

  function attr(value) {
    return esc(value);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function trim(value) {
    return String(value === null || value === undefined ? '' : value).trim();
  }

  function num(value) {
    const n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function parseNum(value, fallback) {
    if (value === null || value === undefined || trim(value) === '') return fallback;
    const n = Number(String(value).replace(/\s+/g, '').replace(',', '.'));
    return isFinite(n) ? n : fallback;
  }

  function money(value) {
    return CalcEngine.formatMoney(CalcEngine.round2(num(value)));
  }

  function pct(rate) {
    const value = Math.round(num(rate) * 100000) / 1000;
    return String(value).replace('.', ',') + '%';
  }

  function dateText(value) {
    return CalcEngine.formatDate(value) || '—';
  }

  function findType(code) {
    return TYPE_LIST.find(function (t) { return t.code === code; }) || null;
  }

  function findEmployeeById(id) {
    return state.employees.find(function (e) { return e.id === id; }) || null;
  }

  function selectedEmployee() {
    let emp = state.input.employeeId ? findEmployeeById(state.input.employeeId) : null;
    if (!emp && state.input.employee) {
      emp = state.employees.find(function (e) { return e.name === state.input.employee; }) || null;
    }
    return emp;
  }

  function emptyCommissionRow() {
    return { start: '', end: '', percent: '' };
  }

  function ensureCommissionRows(input) {
    if (!Array.isArray(input.commission)) input.commission = [];
    while (input.commission.length < BASE_COMMISSION_ROWS) input.commission.push(emptyCommissionRow());
    if (input.commission.length > MAX_COMMISSION_ROWS) input.commission.length = MAX_COMMISSION_ROWS;
    input.commission = input.commission.map(function (r) {
      return {
        start: r && r.start ? String(r.start) : '',
        end: r && r.end ? String(r.end) : '',
        percent: r && r.percent !== null && r.percent !== undefined ? String(r.percent) : ''
      };
    });
  }

  function emptyInput() {
    return {
      employee: '',
      employeeId: '',
      tabNumber: '',
      employeeType: '',
      docNumber: '',
      appealDate: '',
      assignDate: '',
      typeCode: '01',
      periodStart: '',
      periodEnd: '',
      vnStart: '',
      seniority: 'менее 10 лет',
      insurancePeriod: '6 и более месяцев',
      calcChoice: CHOICE_MIN,
      avgDaily: '0',
      rate: '1',
      benefit: '',
      violation: '',
      alcohol: '',
      absenteeism: '',
      selfIsolation: '',
      commission: []
    };
  }

  function defaultPrintSettings() {
    return { payrollMonth: '', payrollYear: '', signer1: '', signer2: '' };
  }

  function markCustomized() {
    if (state.exampleId) {
      state.exampleId = null;
      const sel = document.getElementById('exampleSelect');
      if (sel) sel.value = '';
    }
  }

  function normalizeChoiceByDate(input) {
    if (input.calcChoice === CHOICE_BPM) {
      const start = CalcEngine.parseDate(input.vnStart);
      if (start !== null && start >= SERIAL_2025) {
        input.calcChoice = CHOICE_MIN;
        return true;
      }
    }
    return false;
  }

  function normalizeState(raw) {
    const base = {
      version: 1,
      activeTab: 'input',
      exampleId: null,
      employees: clone(DEFAULT_EMPLOYEES),
      printSettings: defaultPrintSettings(),
      input: emptyInput()
    };
    const out = base;
    if (!raw || typeof raw !== 'object') {
      out.input = EXAMPLES[0].input;
      out.input = clone(out.input);
      out.exampleId = EXAMPLES[0].id;
      out.input.employeeId = 'emp-1';
      ensureCommissionRows(out.input);
      return out;
    }

    if (Array.isArray(raw.employees)) {
      out.employees = raw.employees
        .filter(function (e) { return e && typeof e === 'object'; })
        .map(function (e, idx) {
          return {
            id: e.id ? String(e.id) : 'emp-restored-' + idx,
            name: e.name ? String(e.name) : '',
            tabNumber: e.tabNumber !== null && e.tabNumber !== undefined ? String(e.tabNumber) : '',
            employeeType: EMPLOYEE_TYPES.indexOf(e.employeeType) >= 0 ? e.employeeType : 'трудовой'
          };
        });
    }

    const inp = Object.assign(emptyInput(), raw.input && typeof raw.input === 'object' ? raw.input : {});
    // Поля дат и выпадающих списков всегда приводим к строкам.
    ['employee', 'employeeId', 'tabNumber', 'employeeType', 'docNumber', 'appealDate', 'assignDate',
      'typeCode', 'periodStart', 'periodEnd', 'vnStart', 'seniority', 'insurancePeriod', 'calcChoice',
      'benefit', 'violation', 'alcohol', 'absenteeism', 'selfIsolation'].forEach(function (key) {
      if (inp[key] === null || inp[key] === undefined) inp[key] = '';
      else inp[key] = String(inp[key]);
    });
    if (inp.avgDaily === null || inp.avgDaily === undefined) inp.avgDaily = '0';
    if (inp.rate === null || inp.rate === undefined) inp.rate = '1';
    if (inp.violation === 'да') ensureCommissionRows(inp);
    else inp.commission = [];
    if (!inp.employeeId && inp.employee) {
      const match = out.employees.find(function (e) { return e.name === inp.employee; });
      if (match) inp.employeeId = match.id;
    }
    normalizeChoiceByDate(inp);
    out.input = inp;

    if (raw.printSettings && typeof raw.printSettings === 'object') {
      out.printSettings = Object.assign(defaultPrintSettings(), raw.printSettings);
      ['payrollMonth', 'payrollYear', 'signer1', 'signer2'].forEach(function (key) {
        out.printSettings[key] = out.printSettings[key] === null || out.printSettings[key] === undefined
          ? '' : String(out.printSettings[key]);
      });
    }
    if (raw.exampleId && EXAMPLES.some(function (e) { return e.id === raw.exampleId; })) {
      out.exampleId = raw.exampleId;
    }
    if (raw.activeTab && TABS.indexOf(raw.activeTab) >= 0) out.activeTab = raw.activeTab;
    return out;
  }

  function loadState() {
    try {
      const rawText = window.localStorage ? window.localStorage.getItem(STORAGE_KEY) : null;
      if (!rawText) {
        const initial = normalizeState(null);
        return initial;
      }
      return normalizeState(JSON.parse(rawText));
    } catch (err) {
      return normalizeState(null);
    }
  }

  function saveState() {
    if (!window.localStorage) return;
    try {
      const payload = {
        version: 1,
        activeTab: state.activeTab,
        exampleId: state.exampleId,
        employees: state.employees,
        printSettings: state.printSettings,
        input: state.input
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      // Если localStorage недоступен (приватный режим, file:// в старом браузере) — просто работаем без сохранения.
    }
    const status = document.getElementById('saveStatus');
    if (status) {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      status.textContent = 'Сохранено в браузере · ' + hh + ':' + mm;
    }
  }

  function showToast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.classList.remove('show'); }, 3600);
  }

  function selectOptions(items, selected) {
    return items.map(function (item) {
      const value = typeof item === 'string' ? item : item.value;
      const label = typeof item === 'string' ? item : item.label;
      const isSelected = String(value) === String(selected === null || selected === undefined ? '' : selected);
      return '<option value="' + attr(value) + '"' + (isSelected ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
  }

  /* ---------- Расчёт ---------- */

  function calcNow() {
    try {
      return CalcEngine.calculate(state.input, window.CALC_DATA);
    } catch (err) {
      return {
        valid: false,
        warnings: ['Не удалось выполнить расчёт: ' + (err && err.message ? err.message : String(err))],
        months: [],
        totals: {},
        form: { rows: [], totals: {}, row8: '' },
        print: {},
        meta: {},
        improved: {}
      };
    }
  }

  function collectWarnings(result) {
    const list = [];
    const seen = Object.create(null);
    function add(text) {
      const value = trim(text);
      if (!value || seen[value]) return;
      seen[value] = true;
      list.push(value);
    }
    (result.warnings || []).forEach(add);

    const inp = state.input;
    const emp = selectedEmployee();
    if (!inp.employee) add('Сотрудник не выбран. Выберите сотрудника из списка или добавьте нового на вкладке «Список сотрудников».');
    else if (!emp) add('Сотрудник из расчёта отсутствует в текущем списке. Выберите его заново или добавьте в список сотрудников.');

    if (!inp.typeCode) add('Выберите вид нетрудоспособности.');
    if (!inp.calcChoice) add('Выберите способ исчисления пособия.');
    if (!inp.periodStart && !inp.periodEnd) add('Укажите период освобождения от работы (даты начала и окончания).');

    const rate = parseNum(inp.rate, NaN);
    if (!isFinite(rate) || rate <= 0) {
      add('Размер ставки не указан или равен нулю — минимальный размер из МЗП будет рассчитан как 0.');
    }

    if (inp.violation === 'да') {
      const rows = Array.isArray(inp.commission) ? inp.commission : [];
      let hasAny = false;
      rows.forEach(function (row, index) {
        const hasStart = !!row.start;
        const hasEnd = !!row.end;
        const hasPercent = !!row.percent;
        if (hasStart || hasEnd || hasPercent) hasAny = true;
        if ((hasStart || hasEnd || hasPercent) && !(hasStart && hasEnd && hasPercent)) {
          add('В строке ' + (index + 1) + ' решения комиссии заполнены не все поля: нужны период «с», «по» и размер пособия.');
        } else if (hasStart && hasEnd) {
          const s = CalcEngine.parseDate(row.start);
          const e = CalcEngine.parseDate(row.end);
          if (s !== null && e !== null && e < s) {
            add('В строке ' + (index + 1) + ' решения комиссии дата окончания раньше даты начала.');
          }
        }
      });
      if (!hasAny) {
        add('Отмечено нарушение режима, но решение комиссии не заполнено: начисление из среднедневного заработка будет равно нулю.');
      }
    }
    return list;
  }

  function renderWarnings(result) {
    const el = document.getElementById('warnings');
    if (!el) return;
    if (state.activeTab === 'recommendations' || state.activeTab === 'employees') {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    const list = collectWarnings(result);
    if (!list.length) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.innerHTML = list.map(function (text) {
      const isDanger = /не удалось|ошибк/i.test(text);
      return '<div class="warning-item' + (isDanger ? ' warning-danger' : '') + '">' + esc(text) + '</div>';
    }).join('');
    el.hidden = false;
  }

  /* ---------- Вкладка «Исходные данные» ---------- */

  function employeeOptions(selectedId) {
    return '<option value="">— выберите сотрудника —</option>' + state.employees.map(function (emp) {
      const label = (emp.name || 'Без ФИО') + ' · таб. ' + (emp.tabNumber || '—') + ' · ' + emp.employeeType;
      return '<option value="' + attr(emp.id) + '"' + (emp.id === selectedId ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
  }

  function commissionBlockHtml() {
    const rows = state.input.commission;
    const canRemove = rows.length > BASE_COMMISSION_ROWS;
    const canAdd = rows.length < MAX_COMMISSION_ROWS;
    const rowsHtml = rows.map(function (row, index) {
      const percent = row.percent ? String(row.percent) : '';
      const options = COMMISSION_PERCENTS.map(function (p) {
        return '<option value="' + attr(p) + '"' + (p === percent ? ' selected' : '') + '>' + (p === '' ? '— выберите —' : esc(p)) + '</option>';
      }).join('');
      return '<tr>' +
        '<td class="row-num">' + (index + 1) + '</td>' +
        '<td><input type="date" class="manual" data-commission-index="' + index + '" data-commission-part="start" value="' + attr(row.start) + '" aria-label="Период с, строка ' + (index + 1) + '"></td>' +
        '<td><input type="date" class="manual" data-commission-index="' + index + '" data-commission-part="end" value="' + attr(row.end) + '" aria-label="Период по, строка ' + (index + 1) + '"></td>' +
        '<td><select class="manual" data-commission-index="' + index + '" data-commission-part="percent" aria-label="Размер пособия, строка ' + (index + 1) + '">' + options + '</select></td>' +
        '</tr>';
    }).join('');
    return '<div class="commission-box">' +
      '<div class="commission-head">' +
        '<div><h4>Решение комиссии по нарушению режима</h4><div class="field-hint">Укажите периоды и процент пособия. Строки базовой таблицы соответствуют строкам 31–37 листа «Исходные данные».</div></div>' +
        '<div class="commission-actions">' +
          '<button type="button" class="btn btn-light btn-sm" data-action="add-commission"' + (canAdd ? '' : ' disabled') + '>+ Добавить строку</button>' +
          '<button type="button" class="btn btn-light btn-sm" data-action="remove-commission"' + (canRemove ? '' : ' disabled') + '>− Удалить последнюю</button>' +
        '</div>' +
      '</div>' +
      '<div class="commission-table-wrap"><table class="commission-table">' +
        '<thead><tr><th>№</th><th>Период с</th><th>Период по</th><th>Размер пособия (% среднедневного заработка)</th></tr></thead>' +
        '<tbody>' + rowsHtml + '</tbody>' +
      '</table></div>' +
      '<div class="commission-empty-note">Если строки не заполнены, начисление из среднедневного заработка будет нулевым. Дополнительные строки можно добавлять кнопкой «Добавить строку».</div>' +
    '</div>';
  }

  function quickSummaryHtml(result) {
    if (!result || !result.valid) {
      return '<div class="quick-label">Предварительный итог</div>' +
        '<div class="quick-amount">—</div>' +
        '<p class="quick-prop">Укажите корректный период нетрудоспособности, и здесь появится сумма к выплате.</p>';
    }
    const t = result.totals;
    const bug = Math.abs(result.months[2].eTotal - result.e42Original) > 0.004;
    return '<div class="quick-label">К выплате</div>' +
      '<div class="quick-amount">' + money(t.L43) + ' <small>руб.</small></div>' +
      '<div class="quick-prop">' + esc(t.sumprop) + '</div>' +
      '<ul class="quick-list">' +
        '<li><span class="ql-label">Дней нетрудоспособности</span><span class="ql-value">' + t.C43 + '</span></li>' +
        '<li><span class="ql-label">Из среднедневного заработка</span><span class="ql-value">' + money(t.E43) + '</span></li>' +
        '<li><span class="ql-label">Минимум из МЗП</span><span class="ql-value">' + money(t.F43) + '</span></li>' +
        '<li><span class="ql-label">Максимальный размер</span><span class="ql-value">' + money(t.H43) + '</span></li>' +
      '</ul>' +
      (bug ? '<div class="quick-prop">Особенность исходника: в E43 учтено E42 = ' + money(result.e42Original) + ' (только первая строка третьего месяца).</div>' : '') +
      '<div class="side-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="switch-tab" data-tab-target="calc">Открыть расчет</button>' +
        '<button type="button" class="btn btn-light btn-sm" data-action="switch-tab" data-tab-target="form">Выходная форма</button>' +
      '</div>';
  }

  function renderQuickSummary(result) {
    const el = document.getElementById('quickSummary');
    if (el) el.innerHTML = quickSummaryHtml(result);
  }

  function renderInput() {
    const panel = document.getElementById('panel-input');
    if (!panel) return;
    const inp = state.input;
    if (inp.violation === 'да') ensureCommissionRows(inp);

    const result = calcNow();
    const emp = selectedEmployee();
    const empId = emp ? emp.id : '';
    const type = findType(inp.typeCode);
    const typeHint = type
      ? '<strong>' + esc(type.code) + '</strong> — ' + esc(type.name)
      : 'Выберите код из листка нетрудоспособности — расшифровка появится здесь.';
    const k4Text = type ? ('К4 = ' + type.group) : '—';
    const k4Hint = type
      ? (type.group === 2
        ? 'Базовый размер 100%; доступен минимальный размер 50% БПМ (для периодов до 2025 года).'
        : 'Базовый размер 80% при стаже менее 10 лет; при стаже 10 лет и более — 100%.')
      : 'Группа определяется по виду нетрудоспособности.';

    const vnSerial = CalcEngine.parseDate(inp.vnStart);
    const allowBpm50 = !(vnSerial !== null && vnSerial >= SERIAL_2025);
    const choiceOptions = [
      { value: '', label: '— выберите способ —' },
      { value: CHOICE_MIN, label: CHOICE_MIN },
      { value: CHOICE_AVG, label: CHOICE_AVG }
    ];
    if (allowBpm50) {
      choiceOptions.push({ value: CHOICE_BPM, label: CHOICE_BPM });
    } else {
      choiceOptions.push({ value: CHOICE_BPM, label: '50% БПМ (недоступно с 2025 года)', disabled: true });
    }
    const choiceHtml = choiceOptions.map(function (o) {
      const sel = o.value === inp.calcChoice ? ' selected' : '';
      const dis = o.disabled ? ' disabled' : '';
      return '<option value="' + attr(o.value) + '"' + sel + dis + '>' + esc(o.label) + '</option>';
    }).join('');

    const contractText = emp
      ? (emp.employeeType === 'гражданско-правовой' ? 'гражданско-правовой договор · ГПД: минимум из МЗП не применяется' : 'трудовой договор')
      : '<span class="muted">не выбран</span>';

    const flagOptions = function (selected) {
      return selectOptions([
        { value: '', label: '— не указано —' },
        { value: 'да', label: 'да' },
        { value: 'нет', label: 'нет' }
      ], selected);
    };

    const seniorityOptions = selectOptions([
      { value: '', label: '— выберите —' },
      { value: 'менее 10 лет', label: 'менее 10 лет' },
      { value: '10 лет и более', label: '10 лет и более' }
    ], inp.seniority);
    const insuranceOptions = selectOptions([
      { value: '', label: '— выберите —' },
      { value: 'менее 6 месяцев', label: 'менее 6 месяцев' },
      { value: '6 и более месяцев', label: '6 и более месяцев' }
    ], inp.insurancePeriod);

    const commissionHtml = inp.violation === 'да' ? commissionBlockHtml() : '';

    panel.innerHTML =
      '<div class="page-heading">' +
        '<div><p class="kicker">Лист «Исходные данные»</p><h2>Исходные данные для расчёта</h2></div>' +
        '<span class="status-badge' + (result.valid ? ' status-ok' : ' status-warn') + '">' + (result.valid ? 'Расчёт выполнен' : 'Заполните период') + '</span>' +
      '</div>' +
      '<div class="input-layout">' +
        '<div class="form-card">' +
          '<div class="form-card-header">' +
            '<div><h2>Данные для расчёта пособия</h2><p>Поля с жёлтой заливкой заполняются вручную. Табельный номер подставляется из списка, но остаётся редактируемым.</p></div>' +
          '</div>' +
          '<div class="form-body">' +

            '<section class="form-section" aria-labelledby="sec-employee">' +
              '<h3 class="form-section-title" id="sec-employee"><span class="section-num">1</span> Сотрудник и листок нетрудоспособности</h3>' +
              '<div class="form-grid">' +
                '<div class="field col-6">' +
                  '<label for="employeeSelect">Сотрудник <span class="req" title="Обязательное поле">*</span></label>' +
                  '<select id="employeeSelect" class="manual" data-field="employeeSelect">' + employeeOptions(empId) + '</select>' +
                  '<span class="field-hint">Выберите сотрудника из списка — ФИО, вид договора и табельный номер подставятся автоматически. Табельный номер можно изменить вручную.</span>' +
                '</div>' +
                '<div class="field col-2">' +
                  '<label for="tabNumber">Таб. номер</label>' +
                  '<input id="tabNumber" type="text" class="manual" data-field="tabNumber" value="' + attr(inp.tabNumber) + '" placeholder="001" autocomplete="off">' +
                  '<span class="field-hint">Из списка, можно изменить.</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<span class="field-label">Вид договора</span>' +
                  '<div class="readonly-value' + (emp ? '' : ' empty') + '">' + contractText + '</div>' +
                  '<span class="field-hint">Определяется по списку сотрудников (лист «Список сотрудников»).</span>' +
                '</div>' +

                '<div class="field col-6">' +
                  '<label for="docNumber">Серия, номер листка нетрудоспособности</label>' +
                  '<input id="docNumber" type="text" class="manual" data-field="docNumber" value="' + attr(inp.docNumber) + '" placeholder="Например, 1234567890" autocomplete="off">' +
                  '<span class="field-hint">В печатной форме выводится только номер документа (ячейка E4 исходного Excel).</span>' +
                '</div>' +
                '<div class="field col-3">' +
                  '<label for="appealDate">Дата обращения за пособием</label>' +
                  '<input id="appealDate" type="date" class="manual" data-field="appealDate" value="' + attr(inp.appealDate) + '">' +
                '</div>' +
                '<div class="field col-3">' +
                  '<label for="assignDate">Дата назначения пособия</label>' +
                  '<input id="assignDate" type="date" class="manual" data-field="assignDate" value="' + attr(inp.assignDate) + '">' +
                  '<span class="field-hint">Используется в выходной форме как дата составления.</span>' +
                '</div>' +
              '</div>' +
            '</section>' +

            '<section class="form-section" aria-labelledby="sec-vn">' +
              '<h3 class="form-section-title" id="sec-vn"><span class="section-num">2</span> Нетрудоспособность</h3>' +
              '<div class="form-grid">' +
                '<div class="field col-8">' +
                  '<label for="typeCode">Вид нетрудоспособности <span class="req" title="Обязательное поле">*</span></label>' +
                  '<select id="typeCode" class="manual" data-field="typeCode">' +
                    '<option value="">— выберите код —</option>' +
                    TYPE_LIST.map(function (t) {
                      return '<option value="' + attr(t.code) + '"' + (t.code === inp.typeCode ? ' selected' : '') + '>' + esc(t.code + ' — ' + t.name) + '</option>';
                    }).join('') +
                  '</select>' +
                  '<span class="field-hint">' + typeHint + '</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<span class="field-label">Группа для расчёта</span>' +
                  '<div class="readonly-value' + (type ? '' : ' empty') + '">' + esc(k4Text) + '</div>' +
                  '<span class="field-hint">' + esc(k4Hint) + '</span>' +
                '</div>' +

                '<div class="field col-4">' +
                  '<label for="periodStart">Период освобождения от работы — с <span class="req" title="Обязательное поле">*</span></label>' +
                  '<input id="periodStart" type="date" class="manual" data-field="periodStart" value="' + attr(inp.periodStart) + '">' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="periodEnd">Период освобождения от работы — по <span class="req" title="Обязательное поле">*</span></label>' +
                  '<input id="periodEnd" type="date" class="manual" data-field="periodEnd" value="' + attr(inp.periodEnd) + '">' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="vnStart">Начало ВН <span class="req" title="Обязательное поле">*</span></label>' +
                  '<input id="vnStart" type="date" class="manual" data-field="vnStart" value="' + attr(inp.vnStart) + '">' +
                  '<span class="field-hint">Определяет месяц МЗП и месяц СЗП для максимального размера.</span>' +
                '</div>' +
              '</div>' +
            '</section>' +

            '<section class="form-section" aria-labelledby="sec-terms">' +
              '<h3 class="form-section-title" id="sec-terms"><span class="section-num">3</span> Условия расчёта</h3>' +
              '<div class="form-grid">' +
                '<div class="field col-6">' +
                  '<label for="seniority">Продолжительность уплаты взносов (стаж)</label>' +
                  '<select id="seniority" class="manual" data-field="seniority">' + seniorityOptions + '</select>' +
                  '<span class="field-hint">Используется для базового размера: менее 10 лет — 80%, 10 лет и более — 100% (для кодов с К4 = 1; льгота даёт 100%).</span>' +
                '</div>' +
                '<div class="field col-6">' +
                  '<label for="insurancePeriod">Период уплаты взносов</label>' +
                  '<select id="insurancePeriod" class="manual" data-field="insurancePeriod">' + insuranceOptions + '</select>' +
                  '<span class="field-hint">Выводится в пояснении к расчёту (ячейка A12). На сумму пособия не влияет.</span>' +
                '</div>' +

                '<div class="field col-8">' +
                  '<label for="calcChoice">Пособие следует исчислить <span class="req" title="Обязательное поле">*</span></label>' +
                  '<select id="calcChoice" class="manual" data-field="calcChoice">' + choiceHtml + '</select>' +
                  '<span class="field-hint">' + (allowBpm50
                    ? 'Способ «50% БПМ» доступен: начало ВН до 01.01.2025 или дата начала ВН ещё не указана. Применяется для видов нетрудоспособности с К4 = 2.'
                    : 'Способ «50% БПМ» недоступен: в исходном Excel он доступен только при начале ВН до 01.01.2025 (Лист1!C21).') + '</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="avgDaily">Среднедневной заработок</label>' +
                  '<div class="input-group">' +
                    '<input id="avgDaily" type="number" class="manual" data-field="avgDaily" value="' + attr(inp.avgDaily) + '" min="0" step="0.01" inputmode="decimal" placeholder="0,00">' +
                    '<span class="input-suffix">руб.</span>' +
                  '</div>' +
                  '<span class="field-hint">Для способа «не ниже минимального» при отсутствии заработка укажите 0.</span>' +
                '</div>' +

                '<div class="field col-4">' +
                  '<label for="rate">Размер ставки</label>' +
                  '<input id="rate" type="number" class="manual" data-field="rate" value="' + attr(inp.rate) + '" min="0" step="0.01" inputmode="decimal" placeholder="1">' +
                  '<span class="field-hint">Например: 1; 0,5; 0,75; 0,25. Применяется к минимуму из МЗП.</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="benefit">Наличие льготы</label>' +
                  '<select id="benefit" class="manual" data-field="benefit">' + flagOptions(inp.benefit) + '</select>' +
                  '<span class="field-hint">«да» — пособие исчисляется в размере 100% среднедневного заработка (отдельные категории по п. 18 Положения № 569).</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="violation">Нарушение режима</label>' +
                  '<select id="violation" class="manual" data-field="violation">' + flagOptions(inp.violation) + '</select>' +
                  '<span class="field-hint">При «да» появляется таблица решения комиссии; при выборе другого значения строки комиссии очищаются.</span>' +
                '</div>' +

                commissionHtml +
              '</div>' +
            '</section>' +

            '<section class="form-section" aria-labelledby="sec-special">' +
              '<h3 class="form-section-title" id="sec-special"><span class="section-num">4</span> Особые обстоятельства</h3>' +
              '<div class="form-grid">' +
                '<div class="field col-4">' +
                  '<label for="alcohol">Алкогольное опьянение</label>' +
                  '<select id="alcohol" class="manual" data-field="alcohol">' + flagOptions(inp.alcohol) + '</select>' +
                  '<span class="field-hint">Первые 6 дней не оплачиваются, последующие — 50% от исчисленного.</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="absenteeism">ВН наступила в период прогула</label>' +
                  '<select id="absenteeism" class="manual" data-field="absenteeism">' + flagOptions(inp.absenteeism) + '</select>' +
                  '<span class="field-hint">Прогул без уважительной причины — 50% от исчисленного (для кодов с К4 = 1; для К4 = 2 не применяется).</span>' +
                '</div>' +
                '<div class="field col-4">' +
                  '<label for="selfIsolation">Нарушение самоизоляции</label>' +
                  '<select id="selfIsolation" class="manual" data-field="selfIsolation">' + flagOptions(inp.selfIsolation) + '</select>' +
                  '<span class="field-hint">Пособие в размере 50% от исчисленного (для кодов с К4 = 1; для К4 = 2 не применяется).</span>' +
                '</div>' +
              '</div>' +
              '<div class="legend">' +
                '<span class="legend-swatch"><span class="legend-box manual"></span> заполняется вручную</span>' +
                '<span class="legend-swatch"><span class="legend-box auto"></span> рассчитывается / подставляется автоматически</span>' +
                '<span class="legend-swatch"><span class="legend-box total"></span> итоговые значения</span>' +
              '</div>' +
            '</section>' +

          '</div>' +
        '</div>' +

        '<aside class="side-stack" aria-label="Сводка и подсказки">' +
          '<div class="side-card quick-result"><div id="quickSummary">' + quickSummaryHtml(result) + '</div></div>' +
          '<div class="side-card">' +
            '<h3>Подсказка</h3>' +
            '<div class="side-note">' +
              '<ul>' +
                '<li>Обязательные поля отмечены <span class="req">*</span>: сотрудник, вид нетрудоспособности, период, начало ВН и способ исчисления.</li>' +
                '<li>Проверьте дату начала ВН: если она с 01.01.2025, способ «50% БПМ» недоступен, а минимальный размер 50% БПМ не применяется.</li>' +
                '<li>Для расчёта по минимуму из МЗП укажите среднедневной заработок 0 — минимальный размер будет рассчитан автоматически.</li>' +
                '<li>После заполнения откройте вкладку «Расчет пособия» — там видны все три месяца и служебные суммы, а на вкладке «Выходная форма» — готовый документ для печати.</li>' +
              '</ul>' +
            '</div>' +
          '</div>' +
        '</aside>' +
      '</div>';

    renderQuickSummary(result);
  }

  /* ---------- Вкладка «Список сотрудников» ---------- */

  function renderEmployees() {
    const panel = document.getElementById('panel-employees');
    if (!panel) return;
    const count = state.employees.length;
    const rowsHtml = state.employees.map(function (emp, index) {
      const isCurrent = state.input.employeeId === emp.id;
      return '<tr data-emp-row="' + attr(emp.id) + '">' +
        '<td class="center">' + (index + 1) + '</td>' +
        '<td><input type="text" class="manual" data-emp-id="' + attr(emp.id) + '" data-emp-field="name" value="' + attr(emp.name) + '" placeholder="Фамилия Имя Отчество" aria-label="ФИО сотрудника, строка ' + (index + 1) + '"></td>' +
        '<td><input type="text" class="manual" data-emp-id="' + attr(emp.id) + '" data-emp-field="tabNumber" value="' + attr(emp.tabNumber) + '" placeholder="001" aria-label="Табельный номер, строка ' + (index + 1) + '"></td>' +
        '<td><select class="manual" data-emp-id="' + attr(emp.id) + '" data-emp-field="employeeType" aria-label="Вид договора, строка ' + (index + 1) + '">' +
          selectOptions(EMPLOYEE_TYPES, emp.employeeType) +
        '</select></td>' +
        '<td class="nowrap">' +
          '<button type="button" class="btn btn-sm ' + (isCurrent ? 'btn-secondary' : 'btn-light') + '" data-action="select-employee" data-emp-id="' + attr(emp.id) + '">' + (isCurrent ? 'Выбран' : 'Выбрать для расчёта') + '</button> ' +
          '<button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-employee" data-emp-id="' + attr(emp.id) + '" title="Удалить сотрудника">Удалить</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    panel.innerHTML =
      '<div class="page-heading">' +
        '<div><p class="kicker">Лист «Список сотрудников»</p><h2>Список сотрудников</h2></div>' +
        '<span class="status-badge">Сотрудников: ' + count + '</span>' +
      '</div>' +
      '<div class="employees-layout">' +
        '<div class="panel-card employees-main">' +
          '<div class="form-card-header">' +
            '<div><h2>Сотрудники организации</h2><p>Список используется для выбора сотрудника на вкладке «Исходные данные». Изменения сразу сохраняются в браузере.</p></div>' +
          '</div>' +
          '<div class="form-body" style="padding-top:16px">' +
            (count
              ? '<div class="table-wrap"><table class="table employees-table">' +
                  '<thead><tr><th class="center" style="width:44px">№</th><th>Фамилия Имя Отчество</th><th style="width:130px">Табельный номер</th><th style="width:205px">Вид договора</th><th style="width:205px">Действия</th></tr></thead>' +
                  '<tbody>' + rowsHtml + '</tbody>' +
                '</table></div>'
              : '<div class="callout callout-warn">Список сотрудников пуст. Добавьте сотрудника в форме справа, чтобы выбрать его в расчёте.</div>') +
            '<p class="field-hint" style="margin-top:10px">Для сотрудников по гражданско-правовому договору минимальный размер из МЗП не применяется. Вид договора подставляется в расчёт при выборе сотрудника.</p>' +
          '</div>' +
        '</div>' +
        '<aside class="side-stack">' +
          '<div class="side-card employee-add-card">' +
            '<h3>Добавить сотрудника</h3>' +
            '<div class="field">' +
              '<label for="newEmpName">Фамилия Имя Отчество <span class="req">*</span></label>' +
              '<input id="newEmpName" type="text" class="manual" placeholder="Например, Петров Пётр Петрович" autocomplete="off">' +
            '</div>' +
            '<div class="field">' +
              '<label for="newEmpTab">Табельный номер</label>' +
              '<input id="newEmpTab" type="text" class="manual" placeholder="004" autocomplete="off">' +
            '</div>' +
            '<div class="field">' +
              '<label for="newEmpType">Вид договора</label>' +
              '<select id="newEmpType" class="manual">' + selectOptions(EMPLOYEE_TYPES, 'трудовой') + '</select>' +
            '</div>' +
            '<div class="side-actions"><button type="button" class="btn btn-primary" data-action="add-employee">Добавить в список</button></div>' +
          '</div>' +
          '<div class="side-card">' +
            '<h3>Как это работает</h3>' +
            '<div class="side-note">' +
              '<ul>' +
                '<li>В исходном Excel на листе «Список сотрудников» заполняются колонки A–C: ФИО, табельный номер и вид договора.</li>' +
                '<li>Флаг ГПД в колонке D определяется автоматически: 1 — для гражданско-правового договора, 0 — для трудового.</li>' +
                '<li>Кнопка «Выбрать для расчёта» переносит сотрудника в «Исходные данные» вместе с табельным номером. Номер можно поправить вручную.</li>' +
              '</ul>' +
            '</div>' +
          '</div>' +
        '</aside>' +
      '</div>';

    const countEl = document.getElementById('employeesCount');
    if (countEl) countEl.textContent = String(count);
  }

  /* ---------- Вкладка «Расчет пособия» ---------- */

  function calcMetaRow(label1, value1, label2, value2) {
    return '<tr><th>' + label1 + '</th><td class="value auto" colspan="' + (label2 ? '1' : '3') + '">' + value1 + '</td>' +
      (label2 ? '<th>' + label2 + '</th><td class="value auto">' + value2 + '</td>' : '') + '</tr>';
  }

  function monthBlockHtml(block, b, result) {
    const rowRanges = [[17, 23], [26, 32], [35, 41]];
    const totalRows = [24, 33, 42];
    const startRow = rowRanges[b][0];
    const endRow = rowRanges[b][1];
    const meta = result.meta;
    const rowsHtml = block.rows.map(function (row, i) {
      let pill = '';
      if (row.O > 0) {
        pill = '<span class="pill" title="Решение комиссии: ' + row.O + ' дн., ставка ' + esc(pct(row.P)) + '">комиссия</span>';
      } else if (row.L > 0 && meta.L16 === 'да') {
        pill = '<span class="pill" title="Дни, оплачиваемые в размере 50% (алкогольное опьянение)">алкоголь</span>';
      } else if (row.L > 0 && b === 2) {
        pill = '<span class="pill" title="L35 = L7: особенность формулы исходника">L7</span>';
      }
      const muted = (row.days === 0 && row.rate === 0 && row.earnings === 0) ? ' muted-cell' : '';
      return '<tr>' +
        '<td class="center' + muted + '">' + (i + 1) + '</td>' +
        '<td class="num' + muted + '">' + row.days + pill + '</td>' +
        '<td class="num' + muted + '">' + pct(row.rate) + '</td>' +
        '<td class="num' + muted + '">' + money(row.earnings) + '</td>' +
        '</tr>';
    }).join('');

    const monthE = b === 2 ? result.e42Original : block.eTotal;
    const eDiff = b === 2 && Math.abs(block.eTotal - monthE) > 0.004;
    const eCell = money(monthE) + (eDiff ? '<span class="cell-note">сумма строк блока: ' + money(block.eTotal) + '</span>' : '');
    const periodInfo = 'Дней в месяце: ' + block.daysInMonth + ' · период ВН: ' + block.rawDays + ' дн.' +
      (block.alcoholDays > 0 ? ' · алкоголь: ' + block.alcoholDays + ' дн.' : '');
    const rowsInfo = 'Строки ' + startRow + '–' + endRow + (block.rows.length > BASE_COMMISSION_ROWS ? ' + дополнительные' : '');

    return '<div class="month-block">' +
      '<div class="month-head">' +
        '<h4>' + esc(block.name) + ' ' + block.year + '</h4>' +
        '<div class="month-meta">' + esc(periodInfo) + ' · ' + esc(rowsInfo) + '</div>' +
      '</div>' +
      '<div class="month-scroll">' +
        '<table class="excel-table month-table">' +
          '<thead><tr>' +
            '<th style="width:38px">№</th>' +
            '<th>Дней нетрудоспособности<br>(C)</th>' +
            '<th>Размер, %<br>(D)</th>' +
            '<th>Начислено из СЗ, руб.<br>(E)</th>' +
          '</tr></thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
        '<table class="excel-table month-totals" style="margin-top:6px">' +
          '<thead><tr>' +
            '<th>Итого за месяц <span class="cell-note" style="display:inline;color:#3E5470">строка ' + totalRows[b] + '</span></th>' +
            '<th>Дней<br>(C)</th>' +
            '<th>Из СЗ, руб.<br>(E)</th>' +
            '<th>МЗП, руб.<br>(F)</th>' +
            '<th>50% БПМ, руб.<br>(G)</th>' +
            '<th>Максимум, руб.<br>(H)</th>' +
          '</tr></thead>' +
          '<tbody><tr class="total-row">' +
            '<td class="label">' + esc(block.name) + ' ' + block.year + '</td>' +
            '<td class="num">' + block.cTotal + '</td>' +
            '<td class="num">' + eCell + '</td>' +
            '<td class="num">' + money(block.fMin) + '</td>' +
            '<td class="num">' + money(block.gBpm) + '</td>' +
            '<td class="num">' + money(block.hMax) + '</td>' +
          '</tr></tbody>' +
        '</table>' +
      '</div>' +
    '</div>';
  }

  function renderCalc(resultArg) {
    const panel = document.getElementById('panel-calc');
    if (!panel) return;
    const result = resultArg || calcNow();
    const heading = '<div class="page-heading">' +
      '<div><p class="kicker">Лист «Расчет пособия»</p><h2>Расчёт пособия</h2></div>' +
      '<span class="status-badge' + (result.valid ? ' status-ok' : ' status-warn') + '">' + (result.valid ? 'Строгий режим Excel' : 'Нужны исходные данные') + '</span>' +
    '</div>';

    if (!result.valid) {
      panel.innerHTML = heading +
        '<div class="callout callout-warn">' +
          '<strong>Расчёт пока недоступен.</strong> Укажите корректный период нетрудоспособности и начало ВН на вкладке «Исходные данные» — после этого здесь появятся блоки по трём месяцам и итог к выплате.' +
          '<div style="margin-top:12px"><button type="button" class="btn btn-primary btn-sm" data-action="switch-tab" data-tab-target="input">Перейти к исходным данным</button></div>' +
        '</div>';
      return;
    }

    const inp = state.input;
    const t = result.totals;
    const meta = result.meta;
    const type = findType(inp.typeCode);
    const typeDisplay = type ? esc(type.code + ' — ' + type.name) : (inp.typeCode ? esc(inp.typeCode) : '—');
    const fio = inp.employee ? esc(inp.employee) : '—';
    const doc = inp.docNumber ? esc(inp.docNumber) : '<span class="muted">—</span>';
    const choiceText = inp.calcChoice ? esc(inp.calcChoice) : '—';
    const bug = Math.abs(result.months[2].eTotal - result.e42Original) > 0.004;
    const g42Quirk = result.months[2].gBpm > 0.004 && meta.k4 === 2 && !meta.c21active;
    const capped = t.K43 > t.H43 + 0.004;
    const kFormula = meta.k4 === 2 ? 'MAX(E43; F43; G43)' : 'MAX(F43; E43)';

    const notes = [];
    if (result.print.a10) notes.push({ ref: 'A10', text: result.print.a10 });
    if (result.print.a11) notes.push({ ref: 'A11', text: result.print.a11 });
    if (result.print.a12) notes.push({ ref: 'A12', text: result.print.a12 });
    if (result.print.a13) notes.push({ ref: 'A13', text: result.print.a13 });
    const notesHtml = notes.length
      ? '<div class="text-notes">' + notes.map(function (n) {
          return '<div class="note-row"><span class="cell-ref">' + n.ref + '</span><span class="pre-wrap">' + esc(n.text) + '</span></div>';
        }).join('') + '</div>'
      : '';

    const inputFlags = [];
    if (meta.K16 === 'да' && meta.L16 !== 'да') inputFlags.push('общий режим');
    if (meta.L16 === 'да') inputFlags.push('алкогольное опьянение');
    if (meta.O16 === 'да') inputFlags.push('нарушение режима (комиссия)');
    if (inp.benefit === 'да') inputFlags.push('льгота 100%');
    if (inp.absenteeism === 'да') inputFlags.push('прогул');
    if (inp.selfIsolation === 'да') inputFlags.push('нарушение самоизоляции');
    if (inp.employeeType === 'гражданско-правовой') inputFlags.push('ГПД');

    const monthBlocks = result.months.map(function (block, b) {
      return monthBlockHtml(block, b, result);
    }).join('');

    const bpmList = result.months.map(function (m) {
      return '<li><span>БПМ · ' + esc(m.name) + ' ' + m.year + '</span><strong>' + (m.bpm ? money(m.bpm) + ' руб.' : '—') + '</strong></li>';
    }).join('');

    panel.innerHTML = heading +
      '<div class="calc-layout">' +
        '<div class="sheet">' +
          '<h2 class="sheet-title">Расчет пособия по временной нетрудоспособности</h2>' +
          '<div class="month-scroll"><table class="sheet-meta">' +
            calcMetaRow('Таб. номер', inp.tabNumber ? esc(inp.tabNumber) : '&nbsp;', 'Сотрудник', fio) +
            '<tr><th>Вид нетрудоспособности</th><td class="value auto" colspan="3">' + typeDisplay + '</td></tr>' +
            '<tr><th>Листок нетрудоспособности</th><td class="value auto" colspan="3">' + doc + '</td></tr>' +
            calcMetaRow('Период нетрудоспособности', dateText(inp.periodStart) + ' — ' + dateText(inp.periodEnd), 'Начало ВН', dateText(inp.vnStart)) +
            calcMetaRow('Дата обращения за пособием', inp.appealDate ? dateText(inp.appealDate) : '—', 'Дата назначения пособия', inp.assignDate ? dateText(inp.assignDate) : '—') +
            '<tr><th>Пособие следует исчислить</th><td class="value auto" colspan="3">' + choiceText + '</td></tr>' +
          '</table></div>' +

          '<div class="result-hero">' +
            '<div class="payout-box">' +
              '<div class="label">К выплате (L43)</div>' +
              '<div class="amount">' + money(t.L43) + ' <small style="font-size:17px">руб.</small></div>' +
              '<div class="prop">' + esc(t.sumprop) + '</div>' +
            '</div>' +
            '<div class="summary-grid">' +
              '<div class="summary-item"><span class="si-label">Дней (C43)</span><span class="si-value">' + t.C43 + '</span></div>' +
              '<div class="summary-item"><span class="si-label">Из СЗ (E43)</span><span class="si-value">' + money(t.E43) + '</span></div>' +
              '<div class="summary-item"><span class="si-label">МЗП (F43)</span><span class="si-value">' + money(t.F43) + '</span></div>' +
              '<div class="summary-item highlight"><span class="si-label">Расчётная (K43)</span><span class="si-value">' + money(t.K43) + '</span></div>' +
              '<div class="summary-item"><span class="si-label">50% БПМ (G43)</span><span class="si-value">' + money(t.G43) + '</span></div>' +
              '<div class="summary-item cap"><span class="si-label">Максимум (H43)</span><span class="si-value">' + money(t.H43) + '</span></div>' +
            '</div>' +
          '</div>' +

          '<div class="flow-note">' +
            '<span><strong>K43</strong> = ' + kFormula + ' = ' + money(t.K43) + ' руб.</span>' +
            '<span>' + (capped
              ? 'Ограничено максимумом H43 = ' + money(t.H43) + ' руб.'
              : 'В пределах максимума H43 = ' + money(t.H43) + ' руб.') + ' → <strong>L43 = ' + money(t.L43) + ' руб.</strong></span>' +
          '</div>' +

          (bug
            ? '<div class="bug-note"><strong>Особенность исходного Excel (E42 = СУММ(E35:E35)).</strong> В третьем месяце в итог E42 попадает только первая строка блока — ' + money(result.e42Original) + ' руб. вместо суммы всех строк ' + money(result.months[2].eTotal) + ' руб. В итог E43 и K43 включено именно значение E42. Исправленный вариант дал бы E42 = ' + money(result.improved.E42fixed) + ' руб. и E43 = ' + money(result.improved.E43fixed) + ' руб.</div>'
            : '') +
          (g42Quirk
            ? '<div class="bug-note"><strong>Особенность исходного Excel (G42 без проверки C21).</strong> В третьем месяце минимальный размер 50% БПМ рассчитан как ' + money(result.months[2].gBpm) + ' руб., но итог G43 обнулён: проверка доступности способа есть только в G43.</div>'
            : '') +

          notesHtml +
          monthBlocks +
          '<p class="formula-note">Столбцы C, D, E — строки расчёта по месяцам (7 базовых строк на месяц); ниже — итоги месяца по строкам 24, 33 и 42 исходного листа. Значения F (МЗП), G (50% БПМ) и H (максимум) рассчитываются по каждому месяцу отдельно; итоговые E43, F43, G43, H43 и L43 — по строкам 43 исходного листа.</p>' +
        '</div>' +

        '<aside class="side-stack calc-side" aria-label="Справочная информация">' +
          '<div class="side-card">' +
            '<h3>Справочно</h3>' +
            '<ul class="ref-list">' +
              '<li><span>МЗП (месяц начала ВН)</span><strong>' + (meta.MZP ? money(meta.MZP) + ' руб.' : '—') + '</strong></li>' +
              '<li><span>СЗП предшествующего месяца</span><strong>' + (meta.SZPprev ? money(meta.SZPprev) + ' руб.' : '—') + '</strong></li>' +
              '<li><span>Группа К4</span><strong>' + (meta.k4 ? 'К4 = ' + meta.k4 : '—') + '</strong></li>' +
              '<li><span>Ставка</span><strong>' + esc(CalcEngine.formatNumber(parseNum(inp.rate, 0))) + '</strong></li>' +
              '<li><span>Среднедневной заработок</span><strong>' + money(inp.avgDaily) + ' руб.</strong></li>' +
            '</ul>' +
            '<ul class="ref-list">' + bpmList + '</ul>' +
            (inputFlags.length
              ? '<p class="side-note"><strong>Учтённые условия:</strong> ' + esc(inputFlags.join('; ')) + '.</p>'
              : '') +
          '</div>' +
          '<div class="side-card">' +
            '<h3>Печать и форма</h3>' +
            '<div class="side-actions">' +
              '<button type="button" class="btn btn-primary" data-action="print-current">Печать этого листа</button>' +
              '<button type="button" class="btn btn-light" data-action="switch-tab" data-tab-target="form">Открыть выходную форму</button>' +
              '<button type="button" class="btn btn-ghost" data-action="switch-tab" data-tab-target="input">Изменить исходные данные</button>' +
            '</div>' +
            '<p class="side-note" style="margin-top:10px">При печати боковая панель и предупреждения скрываются; выводится только лист расчёта в альбомной ориентации A4.</p>' +
          '</div>' +
          '<div class="side-card">' +
            '<h3>Строгий режим</h3>' +
            '<p class="side-note">Калькулятор намеренно повторяет формулы исходного Excel, включая E42 = СУММ(E35:E35), G42 без проверки C21, распределение процентов в выходной форме по D15/E15 и L35 = L7. Подробности и предложения по исправлению — на вкладке «Рекомендации» и в файлах Проверка.md и Улучшения.md.</p>' +
          '</div>' +
        '</aside>' +
      '</div>';

    renderQuickSummary(result);
  }

  /* ---------- Вкладка «Выходная форма» ---------- */

  function formSheetHtml(result) {
    const inp = state.input;
    const ps = state.printSettings;
    const form = result.form;
    const meta = result.meta;
    const type = findType(inp.typeCode);
    const typeDisplay = type ? esc(type.name) : (inp.typeCode ? esc(inp.typeCode) : '—');
    const monthRaw = ps.payrollMonth && MONTHS.indexOf(ps.payrollMonth) >= 0 ? ps.payrollMonth.toLowerCase() : '';
    const yearText = ps.payrollYear ? esc(ps.payrollYear) : '20__';
    const payrollPeriod = '<span class="underline">' + esc(monthRaw || '__________') + '</span> <span class="underline">' + yearText + ' г.</span>';
    const d15 = form.D15 !== undefined ? form.D15 : 0;
    const e15 = form.E15 !== undefined ? form.E15 : 0;

    const rowsHtml = form.rows.map(function (row) {
      return '<tr>' +
        '<td class="auto">' + esc(row.name) + '</td>' +
        '<td class="auto center">' + row.year + '</td>' +
        '<td class="auto num">' + row.cTotal + '</td>' +
        '<td class="auto num">' + money(row.d15Sum) + '</td>' +
        '<td class="auto num">' + money(row.e15Sum) + '</td>' +
        '<td class="auto num"><strong>' + money(row.total) + '</strong></td>' +
        '<td class="auto num">' + money(row.fMin) + '</td>' +
        '<td class="auto num">' + money(row.gBpm) + '</td>' +
        '<td class="auto num">' + money(row.hMax) + '</td>' +
        '<td class="placeholder">' + esc(row.iPlaceholder || 'х') + '</td>' +
        '</tr>';
    }).join('');

    const ft = form.totals;
    const bugNote = Math.abs(result.months[2].eTotal - result.e42Original) > 0.004
      ? '<div class="bug-note"><strong>Особенность исходника E42:</strong> в третьем месяце в сумму из СЗ попадает только первая строка блока (' + money(result.e42Original) + ' руб. вместо ' + money(result.months[2].eTotal) + ' руб.). Итог к выплате рассчитан по формулам Excel.</div>'
      : '';
    const percentNote = (function () {
      const rates = [];
      result.months.forEach(function (m) {
        m.rows.forEach(function (r) { if (r.rate > 0 && rates.indexOf(r.rate) < 0) rates.push(r.rate); });
      });
      if (rates.length > 1) {
        return '<div class="bug-note"><strong>Особенность D15/E15:</strong> в расчёте встречаются разные проценты (' + rates.map(pct).join(', ') + '). В исходном Excel колонки распределения в выходной форме определяются только по первому месяцу: D15 = MAX(Q17;S17) = ' + pct(d15) + ', E15 = MAX(T17;R17) = ' + pct(e15) + '. Поэтому колонки D/E могут не совпадать с построчным распределением подробного расчёта.</div>';
      }
      return '';
    })();

    const a8 = form.row8 || result.print.a8 || result.print.row8 || '';
    const signer1 = trim(ps.signer1);
    const signer2 = trim(ps.signer2);
    const signDate = inp.assignDate ? dateText(inp.assignDate) : '';
    const fio = inp.employee ? esc(inp.employee) : '—';

    return '<h2 class="sheet-title">Расчет пособия по временной нетрудоспособности</h2>' +
      '<div class="month-scroll"><table class="sheet-meta">' +
        '<tr><th>Таб. номер</th><td class="value auto">' + (inp.tabNumber ? esc(inp.tabNumber) : '&nbsp;') + '</td><th>Дата обращения за пособием</th><td class="value auto">' + (inp.appealDate ? dateText(inp.appealDate) : '—') + '</td></tr>' +
        '<tr><th>Сотрудник</th><td class="value auto">' + fio + '</td><th>Дата назначения пособия</th><td class="value auto">' + (inp.assignDate ? dateText(inp.assignDate) : '—') + '</td></tr>' +
        '<tr><th>Вид нетрудоспособности</th><td class="value auto" colspan="3">' + typeDisplay + '</td></tr>' +
        '<tr><th>Листок нетрудоспособности</th><td class="value auto" colspan="3">' + (inp.docNumber ? esc(inp.docNumber) : '—') + '</td></tr>' +
        '<tr><th>Период нетрудоспособности с</th><td class="value auto">' + dateText(inp.periodStart) + '</td><th>по</th><td class="value auto">' + dateText(inp.periodEnd) + '</td></tr>' +
      '</table></div>' +

      '<div class="employee-line">' + (a8 ? esc(a8) : '<span class="muted">Пояснение появится после выбора способа исчисления.</span>') + '</div>' +

      '<div class="month-scroll" style="margin-top:10px">' +
        '<table class="excel-table form-table">' +
          '<thead>' +
            '<tr>' +
              '<th rowspan="2">Месяцы</th>' +
              '<th rowspan="2">Год</th>' +
              '<th rowspan="2">Количество календ. дней нетрудоспособности</th>' +
              '<th colspan="3">Сумма рассчитанного пособия (руб.)</th>' +
              '<th rowspan="2">Размер пособия исходя из МЗП</th>' +
              '<th rowspan="2">Размер пособия исходя из 50% БПМ, руб.</th>' +
              '<th rowspan="2">Рассчитанная максимальная сумма пособия (руб.)</th>' +
              '<th rowspan="2">Сумма пособия к выплате (руб.)</th>' +
            '</tr>' +
            '<tr>' +
              '<th>В размере, %<br><span style="font-weight:700">' + pct(d15) + '</span> <span style="font-weight:400">(D15)</span></th>' +
              '<th>В размере, %<br><span style="font-weight:700">' + pct(e15) + '</span> <span style="font-weight:400">(E15)</span></th>' +
              '<th>Всего</th>' +
            '</tr>' +
          '</thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
          '<tfoot>' +
            '<tr class="total-row">' +
              '<td class="label" colspan="2">Итого</td>' +
              '<td class="num">' + (ft.cTotal || 0) + '</td>' +
              '<td class="placeholder">х</td>' +
              '<td class="placeholder">х</td>' +
              '<td class="num">' + money(ft.total) + '</td>' +
              '<td class="num">' + money(ft.fMin) + '</td>' +
              '<td class="num">' + money(ft.gBpm) + '</td>' +
              '<td class="num">' + money(ft.hMax) + '</td>' +
              '<td class="num">' + money(ft.jPayout) + '</td>' +
            '</tr>' +
          '</tfoot>' +
        '</table>' +
      '</div>' +

      '<div class="payout-box" style="margin-top:12px">' +
        '<div class="label">Всего к выплате</div>' +
        '<div class="amount">' + money(ft.jPayout) + ' <small style="font-size:17px">руб.</small></div>' +
        '<div class="prop">' + esc(ft.sumprop || result.totals.sumprop || '') + '</div>' +
      '</div>' +

      bugNote + percentNote +

      '<div class="payroll-line">Включено в платежную ведомость за ' + payrollPeriod + '</div>' +

      '<div class="signature-grid">' +
        '<div>' +
          '<div class="signature-line">' + (signer1 ? esc(signer1) : '&nbsp;') + '</div>' +
          '<div class="signature-label">Составил</div>' +
        '</div>' +
        '<div>' +
          '<div class="signature-line">' + (signer2 ? esc(signer2) : '&nbsp;') + '</div>' +
          '<div class="signature-label">Главный (старший) бухгалтер</div>' +
        '</div>' +
      '</div>' +
      '<div class="signature-grid" style="grid-template-columns:1fr;margin-top:16px">' +
        '<div>' +
          '<div class="signature-line" style="max-width:230px">' + (signDate ? esc(signDate) : '&nbsp;') + '</div>' +
          '<div class="signature-label">Дата назначения пособия</div>' +
        '</div>' +
      '</div>' +
      '<p class="form-footer-note">Форма соответствует листу «Выходная форма» исходного Excel-калькулятора. Поля «Включено в платежную ведомость», «Составил» и «Главный (старший) бухгалтер» заполняются в панели справа.</p>';
  }

  function renderForm(resultArg) {
    const panel = document.getElementById('panel-form');
    if (!panel) return;
    const result = resultArg || calcNow();
    const heading = '<div class="page-heading">' +
      '<div><p class="kicker">Лист «Выходная форма»</p><h2>Выходная форма расчёта</h2></div>' +
      '<span class="status-badge' + (result.valid ? ' status-ok' : ' status-warn') + '">' + (result.valid ? 'Готова к печати' : 'Нужны исходные данные') + '</span>' +
    '</div>';

    if (!result.valid) {
      panel.innerHTML = heading +
        '<div class="callout callout-warn">' +
          '<strong>Выходная форма пока не сформирована.</strong> Заполните исходные данные и укажите корректный период нетрудоспособности — после этого форма будет готова к печати.' +
          '<div style="margin-top:12px"><button type="button" class="btn btn-primary btn-sm" data-action="switch-tab" data-tab-target="input">Перейти к исходным данным</button></div>' +
        '</div>';
      return;
    }

    const ps = state.printSettings;
    const monthOptions = '<option value="">— не выбрано —</option>' + MONTHS.map(function (m) {
      return '<option value="' + attr(m) + '"' + (ps.payrollMonth === m ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');

    panel.innerHTML = heading +
      '<div class="form-layout">' +
        '<div class="sheet" id="formSheet">' + formSheetHtml(result) + '</div>' +
        '<aside class="side-stack form-side" aria-label="Параметры выходной формы">' +
          '<div class="side-card print-settings">' +
            '<h3>Параметры печати</h3>' +
            '<div class="field">' +
              '<label for="payrollMonth">Платёжная ведомость — месяц</label>' +
              '<select id="payrollMonth" class="manual" data-print-field="payrollMonth">' + monthOptions + '</select>' +
            '</div>' +
            '<div class="field">' +
              '<label for="payrollYear">Год</label>' +
              '<input id="payrollYear" type="text" class="manual" data-print-field="payrollYear" value="' + attr(ps.payrollYear) + '" inputmode="numeric" maxlength="4" placeholder="2026" autocomplete="off">' +
            '</div>' +
            '<div class="field">' +
              '<label for="signer1">Составил</label>' +
              '<input id="signer1" type="text" class="manual" data-print-field="signer1" value="' + attr(ps.signer1) + '" placeholder="Фамилия, инициалы" autocomplete="off">' +
            '</div>' +
            '<div class="field">' +
              '<label for="signer2">Главный (старший) бухгалтер</label>' +
              '<input id="signer2" type="text" class="manual" data-print-field="signer2" value="' + attr(ps.signer2) + '" placeholder="Фамилия, инициалы" autocomplete="off">' +
            '</div>' +
            '<div class="side-actions">' +
              '<button type="button" class="btn btn-primary" data-action="print-current">Печать выходной формы</button>' +
              '<button type="button" class="btn btn-light" data-action="switch-tab" data-tab-target="calc">Открыть подробный расчёт</button>' +
              '<button type="button" class="btn btn-ghost" data-action="switch-tab" data-tab-target="input">Изменить исходные данные</button>' +
            '</div>' +
            '<p class="side-note" style="margin-top:10px">Параметры печати сохраняются в браузере. При печати выводится только лист выходной формы в альбомной ориентации A4; боковая панель скрывается.</p>' +
          '</div>' +
          '<div class="side-card">' +
            '<h3>Что проверить перед печатью</h3>' +
            '<div class="side-note"><ul>' +
              '<li>Табельный номер, ФИО и вид нетрудоспособности совпадают с листком нетрудоспособности.</li>' +
              '<li>Сумма к выплате в строке «Итого» совпадает с суммой в подробном расчёте.</li>' +
              '<li>Если в третьем месяце есть комиссионные строки, проверьте предупреждение об особенности E42.</li>' +
            '</ul></div>' +
          '</div>' +
        '</aside>' +
      '</div>';

    renderQuickSummary(result);
  }

  function updateFormSheet(result) {
    const sheet = document.getElementById('formSheet');
    if (sheet) sheet.innerHTML = formSheetHtml(result);
  }

  /* ---------- Вкладки и переключение ---------- */

  function activateTabUI(tab) {
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      const active = btn.dataset.tab === tab;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.tabIndex = active ? 0 : -1;
    });
    TABS.forEach(function (name) {
      const panel = document.getElementById('panel-' + name);
      if (!panel) return;
      const active = name === tab;
      panel.hidden = !active;
      panel.classList.toggle('active', active);
    });
  }

  function switchTab(tab, opts) {
    opts = opts || {};
    if (TABS.indexOf(tab) < 0) return;
    state.activeTab = tab;
    activateTabUI(tab);
    if (!opts.skipRender) {
      const result = calcNow();
      if (tab === 'employees') renderEmployees();
      else if (tab === 'input') renderInput();
      else if (tab === 'calc') renderCalc(result);
      else if (tab === 'form') renderForm(result);
    }
    const result = calcNow();
    renderWarnings(result);
    if (!opts.skipSave) saveState();
  }

  /* ---------- Загрузка примера и новый расчёт ---------- */

  function populateExamples() {
    const sel = document.getElementById('exampleSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">— выберите пример —</option>' + EXAMPLES.map(function (ex) {
      return '<option value="' + attr(ex.id) + '">' + esc(ex.label) + '</option>';
    }).join('');
    sel.value = state.exampleId || '';
  }

  function loadExample(id) {
    const ex = EXAMPLES.find(function (e) { return e.id === id; });
    if (!ex) return;
    const inp = clone(ex.input);
    inp.employeeId = '';
    if (inp.employee) {
      const emp = state.employees.find(function (e) { return e.name === inp.employee; });
      if (emp) inp.employeeId = emp.id;
    }
    if (inp.violation === 'да') ensureCommissionRows(inp);
    else inp.commission = [];
    normalizeChoiceByDate(inp);
    state.input = inp;
    state.exampleId = ex.id;
    const sel = document.getElementById('exampleSelect');
    if (sel) sel.value = ex.id;
    switchTab('input');
    renderInput();
    const res = calcNow();
    renderCalc(res);
    renderForm(res);
    renderWarnings(res);
    saveState();
    showToast('Загружен пример: ' + ex.label);
    const first = document.getElementById('employeeSelect');
    if (first) first.focus();
  }

  function newCalculation() {
    state.input = emptyInput();
    state.exampleId = null;
    const sel = document.getElementById('exampleSelect');
    if (sel) sel.value = '';
    renderEmployees();
    renderInput();
    const res = calcNow();
    renderCalc(res);
    renderForm(res);
    switchTab('input', { skipRender: true });
    renderWarnings(res);
    saveState();
    showToast('Создан новый расчёт. Список сотрудников сохранён.');
    const first = document.getElementById('employeeSelect');
    if (first) first.focus();
  }

  /* ---------- События ---------- */

  function handlePrintCurrent() {
    const result = calcNow();
    if (!result.valid) {
      showToast('Сначала укажите корректный период нетрудоспособности.');
      switchTab('input');
      return;
    }
    window.print();
  }

  function handleHeaderPrint() {
    const result = calcNow();
    if (!result.valid) {
      showToast('Сначала укажите корректный период нетрудоспособности.');
      switchTab('input');
      return;
    }
    if (state.activeTab === 'calc' || state.activeTab === 'form') {
      window.print();
    } else {
      switchTab('form');
      window.setTimeout(function () { window.print(); }, 150);
    }
  }

  function bindGlobalEvents() {
    const tabButtons = Array.prototype.slice.call(document.querySelectorAll('.tab-btn'));
    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.tab !== state.activeTab) switchTab(btn.dataset.tab);
      });
    });

    const tabsInner = document.querySelector('.tabs-inner');
    if (tabsInner) {
      tabsInner.addEventListener('keydown', function (e) {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) < 0) return;
        const buttons = Array.prototype.slice.call(document.querySelectorAll('.tab-btn'));
        const idx = buttons.indexOf(document.activeElement);
        if (idx < 0) return;
        e.preventDefault();
        let next = idx;
        if (e.key === 'ArrowLeft') next = (idx - 1 + buttons.length) % buttons.length;
        else if (e.key === 'ArrowRight') next = (idx + 1) % buttons.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = buttons.length - 1;
        buttons[next].focus();
        switchTab(buttons[next].dataset.tab);
      });
    }

    const exampleSelect = document.getElementById('exampleSelect');
    if (exampleSelect) {
      exampleSelect.addEventListener('change', function () {
        if (exampleSelect.value) loadExample(exampleSelect.value);
      });
    }

    const btnNew = document.getElementById('btnNew');
    if (btnNew) {
      btnNew.addEventListener('click', function () {
        if (!window.confirm('Начать новый расчёт? Текущие исходные данные и решение комиссии будут очищены. Список сотрудников и параметры печати сохранятся.')) return;
        newCalculation();
      });
    }

    const btnPrint = document.getElementById('btnPrint');
    if (btnPrint) btnPrint.addEventListener('click', handleHeaderPrint);

    window.addEventListener('beforeprint', function () {
      if (!state) return;
      if (state.activeTab !== 'calc' && state.activeTab !== 'form' && calcNow().valid) {
        switchTab('form', { skipSave: true });
      }
    });

    document.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      const action = btn.dataset.action;

      if (action === 'switch-tab') {
        switchTab(btn.dataset.tabTarget);
      } else if (action === 'print-current') {
        handlePrintCurrent();
      } else if (action === 'add-commission') {
        ensureCommissionRows(state.input);
        if (state.input.commission.length >= MAX_COMMISSION_ROWS) return;
        state.input.commission.push(emptyCommissionRow());
        markCustomized();
        renderInput();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); saveState();
        const starts = document.querySelectorAll('#panel-input [data-commission-part="start"]');
        if (starts.length) starts[starts.length - 1].focus();
      } else if (action === 'remove-commission') {
        ensureCommissionRows(state.input);
        if (state.input.commission.length <= BASE_COMMISSION_ROWS) return;
        state.input.commission.pop();
        markCustomized();
        renderInput();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); saveState();
        showToast('Последняя строка решения комиссии удалена.');
      } else if (action === 'add-employee') {
        addEmployeeFromForm();
      } else if (action === 'select-employee') {
        const emp = findEmployeeById(btn.dataset.empId);
        if (!emp) return;
        markCustomized();
        state.input.employeeId = emp.id;
        state.input.employee = emp.name;
        state.input.employeeType = emp.employeeType;
        state.input.tabNumber = emp.tabNumber;
        saveState();
        switchTab('input');
        showToast('Сотрудник «' + emp.name + '» выбран для расчёта.');
        const sel = document.getElementById('employeeSelect');
        if (sel) sel.focus();
      } else if (action === 'delete-employee') {
        deleteEmployee(btn.dataset.empId);
      } else if (action === 'print-settings-reset') {
        state.printSettings = defaultPrintSettings();
        renderForm(calcNow());
        saveState();
      }
    });

    bindInputEvents();
    bindEmployeesEvents();
    bindFormEvents();
  }

  function bindInputEvents() {
    const panel = document.getElementById('panel-input');
    if (!panel) return;

    panel.addEventListener('input', function (e) {
      const target = e.target;
      if (target.matches('select')) return;
      if (target.dataset.commissionIndex !== undefined) {
        const idx = Number(target.dataset.commissionIndex);
        const part = target.dataset.commissionPart;
        ensureCommissionRows(state.input);
        if (state.input.commission[idx] && part) {
          state.input.commission[idx][part] = target.value;
          markCustomized();
          const res = calcNow();
          renderCalc(res); renderForm(res); renderWarnings(res); renderQuickSummary(res); saveState();
        }
        return;
      }
      const field = target.dataset.field;
      if (!field) return;
      state.input[field] = target.value;
      markCustomized();
      const res = calcNow();
      renderCalc(res); renderForm(res); renderWarnings(res); renderQuickSummary(res); saveState();
    });

    panel.addEventListener('change', function (e) {
      const target = e.target;
      const field = target.dataset.field;
      if (target.dataset.commissionIndex !== undefined) {
        const idx = Number(target.dataset.commissionIndex);
        const part = target.dataset.commissionPart;
        ensureCommissionRows(state.input);
        if (state.input.commission[idx] && part) {
          state.input.commission[idx][part] = target.value;
          markCustomized();
          const res = calcNow();
          renderCalc(res); renderForm(res); renderWarnings(res); renderQuickSummary(res); saveState();
        }
        return;
      }
      if (!field) return;

      if (field === 'employeeSelect') {
        const emp = findEmployeeById(target.value);
        markCustomized();
        if (emp) {
          state.input.employeeId = emp.id;
          state.input.employee = emp.name;
          state.input.employeeType = emp.employeeType;
          state.input.tabNumber = emp.tabNumber;
        } else {
          state.input.employeeId = '';
          state.input.employee = '';
          state.input.employeeType = '';
          state.input.tabNumber = '';
        }
        renderInput();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); saveState();
      } else if (field === 'vnStart') {
        state.input.vnStart = target.value;
        markCustomized();
        const changed = normalizeChoiceByDate(state.input);
        renderInput();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); saveState();
        if (changed) showToast('Способ исчисления изменён на «не ниже минимального и не выше максимального»: при начале ВН с 01.01.2025 способ «50% БПМ» в исходном Excel недоступен.');
      } else if (field === 'typeCode') {
        state.input.typeCode = target.value;
        markCustomized();
        renderInput();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); saveState();
      } else if (field === 'violation') {
        state.input.violation = target.value;
        markCustomized();
        if (target.value === 'да') ensureCommissionRows(state.input);
        else state.input.commission = [];
        renderInput();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); saveState();
      } else if (field === 'calcChoice') {
        state.input.calcChoice = target.value;
        markCustomized();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); renderQuickSummary(res); saveState();
      } else if (['seniority', 'insurancePeriod', 'benefit', 'alcohol', 'absenteeism', 'selfIsolation', 'periodStart', 'periodEnd'].indexOf(field) >= 0) {
        state.input[field] = target.value;
        markCustomized();
        const res = calcNow();
        renderCalc(res); renderForm(res); renderWarnings(res); renderQuickSummary(res); saveState();
      }
    });
  }

  function addEmployeeFromForm() {
    const nameEl = document.getElementById('newEmpName');
    const tabEl = document.getElementById('newEmpTab');
    const typeEl = document.getElementById('newEmpType');
    const name = trim(nameEl ? nameEl.value : '');
    const tab = trim(tabEl ? tabEl.value : '');
    const type = typeEl && EMPLOYEE_TYPES.indexOf(typeEl.value) >= 0 ? typeEl.value : 'трудовой';
    if (!name) {
      showToast('Укажите ФИО сотрудника.');
      if (nameEl) nameEl.focus();
      return;
    }
    const duplicate = state.employees.some(function (e) {
      return e.name.toLowerCase() === name.toLowerCase() && e.tabNumber === tab;
    });
    if (duplicate) {
      showToast('Сотрудник с таким ФИО и табельным номером уже есть в списке.');
      return;
    }
    const id = 'emp-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1000);
    state.employees.push({ id: id, name: name, tabNumber: tab, employeeType: type });
    renderEmployees();
    const res = calcNow();
    renderInput(); renderCalc(res); renderForm(res); renderWarnings(res); saveState();
    showToast('Сотрудник «' + name + '» добавлен в список.');
    const nextName = document.getElementById('newEmpName');
    if (nextName) nextName.focus();
  }

  function deleteEmployee(id) {
    const emp = findEmployeeById(id);
    if (!emp) return;
    if (!window.confirm('Удалить сотрудника «' + (emp.name || 'без ФИО') + '» из списка?')) return;
    state.employees = state.employees.filter(function (e) { return e.id !== id; });
    if (state.input.employeeId === id) {
      markCustomized();
      state.input.employeeId = '';
      state.input.employee = '';
      state.input.employeeType = '';
      state.input.tabNumber = '';
    }
    renderEmployees();
    renderInput();
    const res = calcNow();
    renderCalc(res); renderForm(res); renderWarnings(res); saveState();
    showToast('Сотрудник удалён из списка.');
  }

  function updateEmployeeField(el) {
    const id = el.dataset.empId;
    const field = el.dataset.empField;
    if (!id || !field) return;
    const emp = findEmployeeById(id);
    if (!emp) return;
    if (field === 'employeeType' && EMPLOYEE_TYPES.indexOf(el.value) < 0) return;
    emp[field] = el.value;
    if (state.input.employeeId === emp.id) {
      if (field === 'name') state.input.employee = emp.name;
      else if (field === 'tabNumber') state.input.tabNumber = emp.tabNumber;
      else if (field === 'employeeType') state.input.employeeType = emp.employeeType;
    }
    markCustomized();
    const res = calcNow();
    renderInput(); renderCalc(res); renderForm(res); renderWarnings(res); saveState();
  }

  function bindEmployeesEvents() {
    const panel = document.getElementById('panel-employees');
    if (!panel) return;

    panel.addEventListener('input', function (e) {
      if (e.target.matches('select')) return;
      if (e.target.dataset.empId === undefined) return;
      updateEmployeeField(e.target);
    });

    panel.addEventListener('change', function (e) {
      if (e.target.dataset.empId === undefined) return;
      if (!e.target.matches('select')) return;
      updateEmployeeField(e.target);
    });

    panel.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      if (e.target.closest && e.target.closest('.employee-add-card')) {
        e.preventDefault();
        addEmployeeFromForm();
      }
    });
  }

  function bindFormEvents() {
    const panel = document.getElementById('panel-form');
    if (!panel) return;

    function handleSetting(e) {
      const el = e.target.closest('[data-print-field]');
      if (!el) return;
      const field = el.dataset.printField;
      if (field === 'payrollYear') {
        el.value = el.value.replace(/\D/g, '').slice(0, 4);
      }
      state.printSettings[field] = el.value;
      const res = calcNow();
      updateFormSheet(res);
      saveState();
    }

    panel.addEventListener('input', handleSetting);
    panel.addEventListener('change', handleSetting);
  }

  /* ---------- Инициализация ---------- */

  function init() {
    state = loadState();
    populateExamples();
    renderEmployees();
    renderInput();
    const result = calcNow();
    renderCalc(result);
    renderForm(result);
    activateTabUI(state.activeTab);
    renderWarnings(result);
    const sel = document.getElementById('exampleSelect');
    if (sel) sel.value = state.exampleId || '';
    const status = document.getElementById('saveStatus');
    if (status) status.textContent = 'Сохранено в браузере';
    bindGlobalEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
