/*
 * Расчетная логика онлайн-версии Excel-калькулятора ILEX «Расчет пособия по временной нетрудоспособности».
 * Формулы перенесены с листов «Исходные данные», «календарь», «Расчет пособия», «Выходная форма»
 * без изменения методики. Особенности исходника (включая E42 = SUM(E35:E35)) сохранены намеренно.
 */
(function (global) {
  'use strict';

  const MONTHS = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
  ];
  const DAY_MS = 86400000;
  const SERIAL_2025_01_01 = daysFromCivil(2025, 1, 1);

  function round2(value) {
    return excelRound(value, 2);
  }

  // Excel ROUND для положительных/отрицательных чисел (округление половины от нуля).
  function excelRound(value, digits) {
    if (typeof digits === 'undefined') digits = 0;
    if (!isFinite(value)) return 0;
    const sign = value < 0 ? -1 : 1;
    const factor = Math.pow(10, digits);
    const abs = Math.abs(value);
    return sign * Math.round((abs + Number.EPSILON * Math.max(1, abs)) * factor) / factor;
  }

  function isLeapYear(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }

  function daysInMonth(y, m) {
    const table = [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return table[m - 1];
  }

  // Серийный номер дня (разность серий совпадает с разностью дат Excel; эпоха не важна).
  function daysFromCivil(y, m, d) {
    return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
  }

  function civilFromDays(serial) {
    const dt = new Date(serial * DAY_MS);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function isoFromParts(y, m, d) {
    return String(y).padStart(4, '0') + '-' + pad2(m) + '-' + pad2(d);
  }

  function parseDate(value) {
    if (value === null || typeof value === 'undefined' || value === '') return null;
    if (typeof value === 'number' && isFinite(value)) return Math.trunc(value);
    const s = String(value).trim();
    let y, m, d, mt;
    if ((mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) {
      y = +mt[1]; m = +mt[2]; d = +mt[3];
    } else if ((mt = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) {
      d = +mt[1]; m = +mt[2]; y = +mt[3];
    } else {
      return null;
    }
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
    return daysFromCivil(y, m, d);
  }

  function formatDate(value) {
    const serial = parseDate(value);
    if (serial === null) return '';
    const p = civilFromDays(serial);
    return pad2(p.d) + '.' + pad2(p.m) + '.' + String(p.y).padStart(4, '0');
  }

  function toNumber(value) {
    if (value === null || typeof value === 'undefined' || value === '') return 0;
    if (typeof value === 'number') return isFinite(value) ? value : 0;
    const n = parseFloat(String(value).replace(/\s+/g, '').replace(',', '.'));
    return isFinite(n) ? n : 0;
  }

  function normalizeSpace(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  function getTypes(data) {
    return (data && data.types) || [];
  }

  function findType(data, code) {
    if (!code) return null;
    const types = getTypes(data);
    for (let i = 0; i < types.length; i++) {
      if (types[i].code === code) return types[i];
    }
    return null;
  }

  // Аналог J18: код способа исчисления из выпадающего списка C18 (choose1).
  const CHOICE_CODES = {
    'не ниже минимального и не выше максимального': 1,
    'из среднедневного заработка и не выше максимального': 2,
    '50% БПМ': 4
  };

  function choiceCode(label) {
    if (label === null || typeof label === 'undefined') return null;
    const key = normalizeSpace(label);
    return Object.prototype.hasOwnProperty.call(CHOICE_CODES, key) ? CHOICE_CODES[key] : null;
  }

  const CHOICE_INFO = {
    1: { text: 'среднедневного заработка', full: 'не ниже минимального и не выше максимального' },
    2: { text: 'среднедневного заработка', full: 'из среднедневного заработка и не выше максимального' },
    4: { text: '50% БПМ', full: '50% БПМ' }
  };

  function monthKey(monthIndex, year) {
    return (MONTHS[monthIndex - 1] + year).toLowerCase();
  }

  function prevMonthKey(year, month) {
    if (month === 1) return ('декабрь' + (year - 1)).toLowerCase();
    return (MONTHS[month - 2] + year).toLowerCase();
  }

  function lookup(map, key) {
    if (!map || !key) return null;
    const k = String(key).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(map, k)) return map[k];
    // Excel VLOOKUP нечувствителен к регистру; ключи в data.js уже в нижнем регистре.
    return null;
  }

  function compactList(list, max) {
    const out = [];
    for (let i = 0; i < list.length && out.length < (max || 5); i++) {
      if (out.indexOf(list[i]) === -1) out.push(list[i]);
    }
    return out;
  }

  // ---------- Сумма прописью (аналог VBA fSUMprop) ----------
  const NUM_ONES = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
  const NUM_TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  const NUM_TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
  const NUM_HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
  const SCALES = [
    { one: 'тысяча', few: 'тысячи', many: 'тысяч', feminine: true },
    { one: 'миллион', few: 'миллиона', many: 'миллионов', feminine: false },
    { one: 'миллиард', few: 'миллиарда', many: 'миллиардов', feminine: false },
    { one: 'триллион', few: 'триллиона', many: 'триллионов', feminine: false }
  ];

  function pluralForm(n, one, few, many) {
    const n100 = n % 100;
    if (n100 >= 11 && n100 <= 14) return many;
    const n10 = n % 10;
    if (n10 === 1) return one;
    if (n10 >= 2 && n10 <= 4) return few;
    return many;
  }

  function triadWords(n, feminine) {
    const words = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h > 0) words.push(NUM_HUNDREDS[h]);
    if (rest >= 10 && rest <= 19) {
      words.push(NUM_TEENS[rest - 10]);
    } else {
      const t = Math.floor(rest / 10);
      const o = rest % 10;
      if (t > 0) words.push(NUM_TENS[t]);
      if (o > 0) {
        if (o === 1) words.push(feminine ? 'одна' : 'один');
        else if (o === 2) words.push(feminine ? 'две' : 'два');
        else words.push(NUM_ONES[o]);
      }
    }
    return words;
  }

  function sumprop(amount) {
    let value = round2(toNumber(amount));
    if (value === 0) value = 0;
    const negative = value < 0;
    const abs = Math.abs(value);
    const kopecks = Math.round(abs * 100 + 1e-7);
    const rubles = Math.floor(kopecks / 100);
    const kop = kopecks % 100;

    const groups = [];
    const words = [];
    if (rubles === 0) {
      words.push('ноль');
    } else {
      let rest = rubles;
      let idx = 0;
      while (rest > 0) {
        const tri = rest % 1000;
        if (tri > 0) groups.push({ value: tri, scale: idx === 0 ? null : SCALES[idx - 1] });
        rest = Math.floor(rest / 1000);
        idx++;
      }
      for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i];
        const scale = g.scale;
        const feminine = !!(scale && scale.feminine);
        const tw = triadWords(g.value, feminine);
        for (let j = 0; j < tw.length; j++) words.push(tw[j]);
        if (scale) words.push(pluralForm(g.value, scale.one, scale.few, scale.many));
      }
    }
    words.push(pluralForm(rubles, 'рубль', 'рубля', 'рублей'));
    let text = words.join(' ');
    text = text.charAt(0).toUpperCase() + text.slice(1);
    if (negative) text = 'Минус ' + text.charAt(0).toLowerCase() + text.slice(1);
    return text + ' ' + pad2(kop) + ' коп.';
  }

  // ---------- Основной расчет ----------
  function calculate(input, data) {
    data = data || (global && global.CALC_DATA) || {};
    input = input || {};

    const warnings = [];
    const pushWarning = function (msg) {
      if (warnings.indexOf(msg) === -1) warnings.push(msg);
    };

    const type = findType(data, input.typeCode);
    const k4 = type ? type.group : 0;
    const typeName = type ? type.name : '';

    const gpdFlag = input.employeeType === 'гражданско-правовой' ? 1 : 0;
    const j18 = choiceCode(input.calcChoice);
    const choiceText = j18 ? CHOICE_INFO[j18].full : '';

    const periodStart = parseDate(input.periodStart);
    const periodEnd = parseDate(input.periodEnd);
    const vnStart = parseDate(input.vnStart);
    const appealDate = parseDate(input.appealDate);
    const assignDate = parseDate(input.assignDate);

    const periodValid = periodStart !== null && periodEnd !== null && periodEnd >= periodStart;
    const hasStart = periodStart !== null;
    if (periodStart === null || periodEnd === null) {
      if (input.periodStart || input.periodEnd) pushWarning('Укажите обе даты периода нетрудоспособности (с и по).');
    } else if (periodEnd < periodStart) {
      pushWarning('Дата окончания периода нетрудоспособности раньше даты начала.');
    }
    if (periodValid && vnStart === null) {
      pushWarning('Укажите дату начала ВН — без нее в исходном Excel не определяются МЗП и максимальный размер.');
    }
    if (periodValid && vnStart !== null && vnStart > periodEnd) {
      pushWarning('Дата начала ВН позже даты окончания периода нетрудоспособности.');
    }
    if (!type && input.typeCode) pushWarning('Код вида нетрудоспособности не найден в справочнике.');
    if (!j18 && (input.calcChoice || '').trim() !== '') pushWarning('Способ исчисления пособия не распознан.');

    const seniority = normalizeSpace(input.seniority);          // C14
    const insurancePeriod = normalizeSpace(input.insurancePeriod); // C16
    const benefit = normalizeSpace(input.benefit);              // C24
    const violation = normalizeSpace(input.violation);          // C26
    const alcohol = normalizeSpace(input.alcohol);              // C39
    const absenteeism = normalizeSpace(input.absenteeism);      // C41
    const selfIsolation = normalizeSpace(input.selfIsolation);  // C43
    const avgDaily = toNumber(input.avgDaily);                  // C20
    const rateInput = toNumber(input.rate);                     // C22

    const c21active = vnStart === null || vnStart < SERIAL_2025_01_01;

    // Месяцы: всегда три месяца, начиная с месяца даты начала периода (D6 = C10).
    const monthBlocks = [];
    if (hasStart) {
      const sp = civilFromDays(periodStart);
      let y = sp.y;
      let m = sp.m;
      for (let i = 0; i < 3; i++) {
        monthBlocks.push({
          index: i,
          month: m,
          year: y,
          name: MONTHS[m - 1],
          daysInMonth: daysInMonth(y, m),
          startSerial: daysFromCivil(y, m, 1),
          endSerial: daysFromCivil(y, m, daysInMonth(y, m))
        });
        m++;
        if (m > 12) { m = 1; y++; }
      }
    } else {
      for (let i = 0; i < 3; i++) {
        monthBlocks.push({ index: i, month: 0, year: 0, name: '', daysInMonth: 0, startSerial: null, endSerial: null });
      }
    }

    // ===== календарь =====
    let H7 = 0, J7 = 0, L7 = 0;
    let H6 = 0, J6 = 0, L6 = 0;
    let H12 = 0, H13 = 0, H8 = 0, J8 = 0;
    let J10 = 0, K10 = 0, L10 = 0, M10 = 0, N10 = 0, O10 = 0;
    let raw1 = 0, raw2 = 0, raw3 = 0;
    if (periodValid) {
      const m1 = monthBlocks[0];
      const m2 = monthBlocks[1];
      const m3 = monthBlocks[2];
      H6 = Math.min(periodEnd, m1.endSerial);
      J6 = Math.min(periodEnd, m2.endSerial);
      L6 = Math.min(periodEnd, m3.endSerial);
      H7 = H6 - periodStart + 1;
      J7 = J6 - H6;
      L7 = L6 - J6;
      raw1 = H7; raw2 = J7; raw3 = L7;

      if (alcohol === 'да') {
        const H11 = periodStart - 1;
        const G11 = vnStart === null ? 0 : vnStart;
        H12 = H11 - G11 + 1; // C10 - C12
        if (G11 - 1 === H11) {
          H13 = 6;
        } else if (H12 > 0 && (6 - H12) >= 0 && (6 - H12) <= 6) {
          H13 = 6 - H12;
        } else {
          H13 = 0;
        }
        if (vnStart === null) H13 = 0; // как при пустой C12 в Excel
      } else {
        H13 = 0;
      }
      H8 = H13 > 0 ? H7 - H13 : H7;
      J8 = H8 < 0 ? J7 + H8 : J7;

      J10 = periodStart;
      K10 = H6;
      L10 = K10 + 1;
      M10 = J6;
      N10 = M10 + 1;
      O10 = L6;
    }

    // Флаги блоков
    const K16 = hasStart && (violation === 'нет' || violation === '') ? 'да' : '';
    const L16 = (violation === 'нет' || violation === '') && alcohol === 'да' ? 'да' : '';
    const O16 = hasStart && violation === 'да' ? 'да' : '';

    // ===== строки решения комиссии (31–37, при необходимости больше) =====
    const sourceCommission = Array.isArray(input.commission) ? input.commission : [];
    const nRows = Math.max(7, sourceCommission.length);
    const commission = [];
    for (let i = 0; i < nRows; i++) {
      const src = sourceCommission[i] || {};
      const a = parseDate(src.start);
      const b = parseDate(src.end);
      const rawPercent = src.percent;
      let m = 0;
      if (rawPercent === 'пособие не назначается' || rawPercent === null || typeof rawPercent === 'undefined' || rawPercent === '') {
        m = 0;
      } else if (typeof rawPercent === 'string' && rawPercent.trim().slice(-1) === '%') {
        m = parseFloat(rawPercent.replace(',', '.')) / 100;
        if (!isFinite(m)) m = 0;
      } else {
        m = toNumber(rawPercent);
        if (m > 1) m = m / 100;
      }

      let jv = 0, kv = 0, lv = 0;
      if (a !== null && b !== null) {
        // J31: месяцы 1
        if (a >= J10 && a <= K10) {
          if (b <= K10) jv = b - a + 1;
          else if (b > K10) jv = K10 - a + 1;
        }
        // K31: месяцы 2
        if (!(a >= N10)) {
          if (a <= L10 && b >= L10 && b <= M10) kv = b - L10 + 1;
          else if (a <= L10 && b >= L10 && b >= M10) kv = M10 - L10 + 1;
          else if (a >= L10 && b >= L10 && b >= M10) kv = M10 - a + 1;
          else if (a >= L10 && b >= L10 && b < M10) kv = b - a + 1;
        }
        // L31: месяцы 3
        if (a <= N10 && b >= N10) lv = b - N10 + 1;
        else if (a >= N10 && b <= O10) lv = b - a + 1;
      }
      commission.push({
        index: i,
        start: a,
        end: b,
        J: jv,
        K: kv,
        L: lv,
        M: m,
        // Для контроля/отладки
        raw: src
      });
    }

    // MZP и СЗП (одинаковые для всех трех месяцев, как в формулах $M$24 / $O$24)
    let MZP = 0;
    let szpPrev = 0;
    let mzpFound = false;
    let szpFound = false;
    if (vnStart !== null) {
      const vp = civilFromDays(vnStart);
      const mzpKey = monthKey(vp.m, vp.y);
      const mzpVal = lookup(data.mzp, mzpKey);
      if (mzpVal === null) {
        pushWarning('Для месяца начала ВН (' + MONTHS[vp.m - 1].toLowerCase() + ' ' + vp.y + ') нет значения МЗП в справочнике исходного файла.');
        MZP = 0;
      } else {
        MZP = mzpVal;
        mzpFound = true;
      }
    }
    if (periodStart !== null && vnStart !== null) {
      const vp = civilFromDays(vnStart);
      const szpKey = prevMonthKey(vp.y, vp.m);
      const szpVal = lookup(data.szp, szpKey);
      if (szpVal === null) {
        pushWarning('Для месяца, предшествующего месяцу начала ВН (' + szpKey + '), нет значения СЗП в справочнике исходного файла.');
        szpPrev = 0;
      } else {
        szpPrev = szpVal;
        szpFound = true;
      }
    }

    function blockBaseRate(days) {
      if (O16 === 'да' || days === 0) return 0;
      if (k4 === 2 || benefit === 'да' || seniority === '10 лет и более') return 1;
      if (k4 === 1 && seniority === 'менее 10 лет') return 0.8;
      return 0;
    }

    const months = [];

    for (let b = 0; b < 3; b++) {
      const mb = monthBlocks[b];
      const rows = [];
      let rawDays = 0;
      let alcoholDays = 0;
      if (b === 0) {
        rawDays = raw1;
        if (L16 === 'да') alcoholDays = H8 < 0 ? 0 : H8;
      } else if (b === 1) {
        rawDays = raw2;
        if (L16 === 'да') alcoholDays = J8 > 0 ? J8 : 0;
      } else {
        rawDays = raw3;
        if (L16 === 'да') alcoholDays = L7; // L8 в исходнике пуст, формула возвращает L7
      }

      for (let i = 0; i < nRows; i++) {
        const cr = commission[i];
        const crDay = b === 0 ? cr.J : (b === 1 ? cr.K : cr.L);
        let Kdays = 0, Ldays = 0, Odays = 0, Pval = 0;
        // В исходнике формулы K/L (обычные и «алкогольные» дни) есть только в первой строке
        // каждого месячного блока (17, 26, 35); остальные строки — только решение комиссии O/P.
        if (i === 0) {
          if (K16 === 'да' && L16 !== 'да') Kdays = rawDays;
          if (L16 === 'да') Ldays = alcoholDays;
          // Особенность исходника: L35 = IF(AND(L16="да";календарь!L8>0); L8; L7)
          // без проверки L16 перед L7, поэтому в третьем месяце L-дни равны L7 всегда.
          else if (b === 2) Ldays = raw3;
        }
        if (O16 === 'да' && crDay > 0) {
          Odays = crDay;
          Pval = cr.M;
        }
        const c = Math.max(Kdays, Ldays, Odays);
        let mRate = 0, nRate = 0, dRate = 0;
        if (i === 0) {
          mRate = blockBaseRate(c);
          nRate = (absenteeism === 'да' || selfIsolation === 'да' || L16 === 'да') ? mRate / 2 : 0;
          dRate = nRate === 0 ? Math.max(Pval, mRate) : nRate;
        } else {
          dRate = Pval;
        }
        const earnings = round2((j18 === 3 || j18 === 4) ? 0 : dRate * avgDaily * c);
        rows.push({
          days: c,
          K: Kdays,
          L: Ldays,
          O: Odays,
          baseRate: mRate,
          reducedRate: nRate,
          rate: dRate,
          P: Pval,
          percentFromCommission: Pval,
          earnings: earnings
        });
      }

      // C24 / C33 / C42: SUMIF($D$..:D..;">0";C..:C..)
      let cTotal = 0;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].rate > 0) cTotal += rows[i].days;
      }
      let eTotal = 0;
      for (let i = 0; i < rows.length; i++) eTotal += rows[i].earnings;
      eTotal = round2(eTotal);

      // F24 / F33 / F42 — минимальный размер из МЗП
      let fMin = 0;
      const hasMonth = !!mb.name;
      if (!hasMonth || gpdFlag === 1 || j18 === 2 || j18 === 4) {
        fMin = 0;
      } else if (!mzpFound) {
        fMin = 0;
      } else {
        fMin = round2(MZP * rateInput / mb.daysInMonth * cTotal);
      }

      // N24 / N33 / N42 — БПМ месяца (для 50% БПМ)
      let bpmVal = 0;
      let bpmFound = false;
      if (hasMonth) {
        const key = monthKey(mb.month, mb.year);
        const v = lookup(data.bpm, key);
        if (v === null) {
          pushWarning('В справочнике БПМ исходного файла нет значения на ' + mb.name.toLowerCase() + ' ' + mb.year + '.');
          bpmVal = 0;
        } else {
          bpmVal = v;
          bpmFound = true;
        }
      }

      // G24 / G33 / G42 — 50% БПМ (только для К4=2; в G42 в исходнике нет проверки C21)
      let gBpm = 0;
      if (hasMonth && k4 === 2 && bpmFound) {
        if (b === 0 || b === 1) {
          if (c21active) gBpm = round2(bpmVal / 2 / mb.daysInMonth * cTotal);
        } else {
          // Особенность исходника: G42 не проверяет Лист1!C21 (гейт только в G43).
          gBpm = round2(bpmVal / 2 / mb.daysInMonth * cTotal);
        }
      }

      // H24 / H33 / H42 — максимальный размер (3 × СЗП предыдущего месяца)
      let hMax = 0;
      if (hasMonth && szpFound) {
        hMax = round2(szpPrev * 3 / mb.daysInMonth * cTotal);
      }

      months.push({
        index: b,
        name: mb.name,
        year: mb.year || 0,
        daysInMonth: mb.daysInMonth || 0,
        rawDays: rawDays,
        alcoholDays: alcoholDays,
        bpm: bpmVal,
        mzpBpmKey: hasMonth ? monthKey(mb.month, mb.year) : '',
        rows: rows,
        cTotal: cTotal,
        eTotal: eTotal,
        fMin: fMin,
        gBpm: gBpm,
        hMax: hMax,
        // Суммы, которые в исходнике считаются по строкам (для Выходной формы)
        eSumForOutput: eTotal
      });
    }

    // E42 = SUM(E35:E35) — намеренно воспроизведённая ошибка исходника:
    // в E42 попадает только заработок первой строки третьего месяца.
    const e42Original = months[2].rows.length > 0 ? months[2].rows[0].earnings : 0;

    const C43 = round2(months[0].cTotal + months[1].cTotal + months[2].cTotal);
    // Хотя C24+C33+C42 — сумма дней, округление до целого не требуется.
    const C43int = Math.round(C43);
    const E43 = round2(months[0].eTotal + months[1].eTotal + e42Original);
    const F43 = round2(months[0].fMin + months[1].fMin + months[2].fMin);
    const G43 = c21active ? round2(months[0].gBpm + months[1].gBpm + months[2].gBpm) : 0;
    const H43 = round2(months[0].hMax + months[1].hMax + months[2].hMax);
    const K43 = round2(k4 === 2 ? Math.max(E43, F43, G43) : Math.max(F43, E43));
    const L43 = round2(K43 > H43 ? H43 : K43);
    const payout = L43;

    // Q17..T17 / Q26..T26 / Q35..T35
    const percentages = [1, 0.8, 0.5, 0.4];
    function hasRate(block, rate) {
      for (let i = 0; i < block.rows.length; i++) {
        if (Math.abs(block.rows[i].rate - rate) < 1e-9) return true;
      }
      return false;
    }
    const matchFlags = months.map(function (block) {
      return {
        q100: hasRate(block, 1) ? 1 : 0,
        r50: hasRate(block, 0.5) ? 0.5 : 0,
        s80: hasRate(block, 0.8) ? 0.8 : 0,
        t40: hasRate(block, 0.4) ? 0.4 : 0
      };
    });

    // D15 = MAX(Q17,S17) — смотрим только по первому блоку, как в исходнике
    const D15 = Math.max(matchFlags[0].q100, matchFlags[0].s80);
    // E15 = MAX(T17,R17)
    const E15 = Math.max(matchFlags[0].t40, matchFlags[0].r50);

    function sumIfRate(block, rate) {
      let sum = 0;
      for (let i = 0; i < block.rows.length; i++) {
        if (Math.abs(block.rows[i].rate - rate) < 1e-9) sum += block.rows[i].earnings;
      }
      return round2(sum);
    }

    const formRows = [];
    let formTotals = {
      cTotal: 0, d15: 0, e15: 0, total: 0,
      fMin: 0, gBpm: 0, hMax: 0
    };
    for (let b = 0; b < 3; b++) {
      const block = months[b];
      const dSum = sumIfRate(block, D15);
      const eSum = sumIfRate(block, E15);
      const total = round2(dSum + eSum);
      formRows.push({
        index: b,
        name: block.name,
        year: block.year,
        cTotal: block.cTotal,
        d15Sum: dSum,
        e15Sum: eSum,
        total: total,
        fMin: block.fMin,
        gBpm: block.gBpm,
        hMax: block.hMax,
        iPlaceholder: 'х'
      });
      formTotals.cTotal += block.cTotal;
      formTotals.d15 += dSum;
      formTotals.e15 += eSum;
      formTotals.total += total;
      formTotals.fMin += block.fMin;
      formTotals.gBpm += block.gBpm;
      formTotals.hMax += block.hMax;
    }
    formTotals.cTotal = Math.round(formTotals.cTotal);
    formTotals.d15 = round2(formTotals.d15);
    formTotals.e15 = round2(formTotals.e15);
    formTotals.total = round2(formTotals.total);
    formTotals.fMin = round2(formTotals.fMin);
    formTotals.gBpm = round2(formTotals.gBpm);
    formTotals.hMax = round2(formTotals.hMax);
    formTotals.iMax = H43;
    formTotals.jPayout = payout;

    // Тексты печатной формы «Расчет пособия»
    const fio = normalizeSpace(input.employee || '');
    const tabNumber = normalizeSpace(input.tabNumber || '');
    const docNumber = normalizeSpace(input.docNumber || '');

    let a10 = '';
    if (input.calcChoice && normalizeSpace(input.calcChoice) !== '') {
      a10 = 'Пособие исчисляется исходя из ' + normalizeSpace(input.calcChoice);
    }
    let a11 = '';
    if (j18 === 1 || j18 === 2) {
      // K18 & " - " & TEXT(C20;"0,00") & " " & M18
      a11 = 'Размер среднедневного заработка - ' + avgDaily.toFixed(2).replace('.', ',') + ' руб.';
    }
    let a12 = '';
    if (insurancePeriod !== '') {
      a12 = 'Продолжительность уплаты взносов ' + insurancePeriod;
    } else if (seniority !== '') {
      a12 = 'Продолжительность уплаты взносов ' + seniority;
    }
    let a13 = '';
    if (input.rate !== '' && input.rate !== null && typeof input.rate !== 'undefined') {
      // В формуле исходника после дефиса два пробела.
      a13 = 'Размер ставки -  ' + formatNumber(rateInput);
    }
    // L8 Выходной формы: IF(K8>0; "Размер ставки - "&C22; ""), где K8 — пустая строка
    // при J18<>3. В Excel пустая строка "">0 даёт ИСТИНА, поэтому ставка выводится всегда.
    const l8 = (input.rate !== '' && input.rate !== null && typeof input.rate !== 'undefined')
      ? 'Размер ставки - ' + formatNumber(rateInput)
      : '';
    const row8 = a10 + '.' + '\n' + a11 + ' ' + l8;

    const result = {
      valid: periodValid,
      warnings: warnings,
      input: input,
      meta: {
        k4: k4,
        typeName: typeName,
        typeCode: input.typeCode || '',
        gpdFlag: gpdFlag,
        j18: j18,
        choiceText: choiceText,
        c21active: c21active,
        hasStart: hasStart,
        K16: K16,
        L16: L16,
        O16: O16,
        periodStart: periodStart,
        periodEnd: periodEnd,
        vnStart: vnStart,
        appealDate: appealDate,
        assignDate: assignDate,
        avgDaily: avgDaily,
        rate: rateInput,
        MZP: MZP,
        SZPprev: szpPrev,
        fio: fio,
        tabNumber: tabNumber,
        docNumber: docNumber
      },
      calendar: {
        H6: H6, H7: H7, H8: H8, H12: H12, H13: H13,
        J6: J6, J7: J7, J8: J8,
        L6: L6, L7: L7,
        J10: J10, K10: K10, L10: L10, M10: M10, N10: N10, O10: O10
      },
      commission: commission,
      months: months,
      totals: {
        C43: C43int,
        E43: E43,
        F43: F43,
        G43: G43,
        H43: H43,
        K43: K43,
        I43: payout,
        L43: payout,
        sumprop: sumprop(payout)
      },
      // Отдельно: что было бы в E42 при исправленной формуле (для раздела улучшений)
      improved: {
        E42fixed: round2(months[2].eTotal),
        E43fixed: round2(months[0].eTotal + months[1].eTotal + months[2].eTotal)
      },
      form: {
        D15: D15,
        E15: E15,
        rows: formRows,
        totals: formTotals,
        // A8 выходной формы
        row8: row8
      },
      print: {
        tabNumber: tabNumber,
        fio: fio,
        typeName: typeName,
        docNumber: docNumber,
        startDate: formatDate(input.periodStart),
        endDate: formatDate(input.periodEnd),
        appealDate: formatDate(input.appealDate),
        assignDate: formatDate(input.assignDate),
        a10: a10,
        a11: a11,
        a12: a12,
        a13: a13,
        a8: row8,
        row8: row8,
        sumprop: sumprop(payout)
      },
      e42Original: e42Original
    };

    return result;
  }

  function formatNumber(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    const rounded = Math.round(n * 10000) / 10000;
    let s = String(rounded);
    if (s.indexOf('e') >= 0 || s.indexOf('E') >= 0) s = rounded.toFixed(4);
    return s.replace('.', ',');
  }

  function formatMoney(n) {
    const value = round2(toNumber(n));
    const parts = value.toFixed(2).split('.');
    const grouped = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return grouped + ',' + parts[1];
  }

  const api = {
    MONTHS: MONTHS,
    calculate: calculate,
    sumprop: sumprop,
    parseDate: parseDate,
    formatDate: formatDate,
    formatMoney: formatMoney,
    formatNumber: formatNumber,
    round2: round2,
    excelRound: excelRound,
    daysInMonth: daysInMonth,
    daysFromCivil: daysFromCivil
  };

  global.CalcEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
