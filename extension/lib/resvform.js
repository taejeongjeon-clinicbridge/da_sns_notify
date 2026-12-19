(function (root, kst) {
  const CHANNELS = ['instagram_direct', 'wec'];
  const SOURCES = ['inbox_bubble', 'inbox_paste'];
  const ANSWERS = ['yes', 'no', 'unknown'];
  const GENDERS = ['female', 'male', 'unknown'];
  const REFERRALS = ['instagram', 'google', 'friend', 'tiktok', 'youtube', 'other', 'unknown'];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const MAX_TEXT = 20000;

  // 제목이 없는 폼은 반복되는 이름 항목을 기준으로 나눈다. 빈 줄은 한 사람의 폼 안에도 올 수 있다.
  function splitReservationForms(text) {
    const sections = text.split(/^[ \t]*-{3,}[ \t]*\r?$/m);
    const parts = sections.flatMap(section => {
      const lines = section.split(/\r?\n/);
      const headers = [];
      const names = [];
      lines.forEach((line, i) => {
        if (/^\s*(?:\d+[.)]\s*)?\[\s*(?:appointment|reservation)\s+(?:request|form)\s*\]/i.test(line)) headers.push(i);
        if (/^[\s*•\-–\d.)]*(?:(?:full |passport |english )?name|영문 이름|성함|이름|성명)\s*(?:\([^)]*\))?\s*[:：]/i.test(line)) names.push(i);
      });
      const cuts = headers.length >= 2 ? headers : names;
      return [0, ...cuts.slice(1)].map((start, i) => lines.slice(start, cuts[i + 1]).join('\n').trim());
    }).filter(Boolean);
    return parts.length > 1 ? parts : [text];
  }
  root.splitReservationForms = splitReservationForms;

  function blankFields() {
    return {
      name: '', nameKo: '', concernsKo: '', visitKind: '', companion: '', budget: '', treatmentHistory: '',
      nationality: '',
      birthDate: null,
      phone: '',
      gender: 'unknown',
      consultRequired: 'unknown',
      interpreterRequired: 'unknown',
      concerns: '',
      preferred: Array.from({ length: 3 }, () => ({ date: null, time: null, raw: '' })),
      referral: { category: 'unknown', raw: '' }
    };
  }

  function newForm({ id, source, text, channel }) {
    return {
      id,
      source,
      rawText: text ?? '',
      fields: blankFields(),
      flags: {},
      formLike: false,
      freeText: false,
      items: [],
      confirmedAtInput: '',
      memo: '',
      channel: CHANNELS.includes(channel) ? channel : '',
      busy: false,
      error: null
    };
  }

  function textValue(value, max, key, errors, multiline = false) {
    if (value == null) return '';
    if (typeof value !== 'string') {
      errors[key] = '글자를 넣으세요.';
      return '';
    }
    const text = multiline ? value : value.trim();
    if (text.length > max) errors[key] = max.toLocaleString('en-US') + '자까지 입력할 수 있습니다.';
    return text;
  }

  function choiceValue(value, allowed, key, errors) {
    if (value == null || value === '') return 'unknown';
    if (!allowed.includes(value)) errors[key] = '목록에서 값을 고르세요.';
    return value;
  }

  function dateValue(value, firstYear, key, errors) {
    if (value == null || value === '') return null;
    if (typeof value !== 'string' || value < firstYear + '-01-01' || value >= '2100-01-01' ||
        kst.kstWallToMs(value + 'T00:00') === null) {
      errors[key] = '올바른 날짜를 넣으세요.';
      return null;
    }
    return value;
  }

  function instantValue(wall, key, errors) {
    if (wall == null || wall === '') return null;
    const ms = kst.kstWallToMs(wall);
    if (ms === null || ms < Date.UTC(2000, 0, 1) || ms >= Date.UTC(2099, 11, 31)) {
      errors[key] = '올바른 날짜와 시각을 넣으세요.';
      return null;
    }
    return new Date(ms).toISOString();
  }

  function preferredValue(preferred, index, errors) {
    const key = 'preferred' + (index + 1);
    const { date, time, raw } = preferred ?? {};
    const checkedDate = dateValue(date, 2000, key, errors);
    let at = null;
    if (time != null && time !== '') {
      if (checkedDate) at = instantValue(checkedDate + 'T' + time, key, errors);
      else if (!errors[key]) errors[key] = '시각과 함께 날짜를 넣으세요.';
    }
    return { date: checkedDate, at, raw: textValue(raw, 1000, key, errors) };
  }

  function patchFields(form, errors) {
    const fields = form.fields;
    const name = textValue(fields.name, 200, 'name', errors);
    if (!name && !errors.name) errors.name = '이름을 넣으세요.';
    if (!CHANNELS.includes(form.channel)) errors.channel = '채널을 고르세요.';
    return {
      name,
      nameKo: textValue(fields.nameKo, 200, 'nameKo', errors),
      concernsKo: textValue(fields.concernsKo, MAX_TEXT, 'concernsKo', errors, true),
      visitKind: textValue(fields.visitKind, 100, 'visitKind', errors),
      companion: textValue(fields.companion, 1000, 'companion', errors),
      treatmentHistory: textValue(fields.treatmentHistory, 1000, 'treatmentHistory', errors),
      budget: textValue(fields.budget, 200, 'budget', errors),
      nationality: textValue(fields.nationality, 100, 'nationality', errors),
      birthDate: dateValue(fields.birthDate, 1900, 'birthDate', errors),
      phone: textValue(fields.phone, 100, 'phone', errors),
      gender: choiceValue(fields.gender, GENDERS, 'gender', errors),
      consultRequired: choiceValue(fields.consultRequired, ANSWERS, 'consultRequired', errors),
      interpreterRequired: choiceValue(fields.interpreterRequired, ANSWERS, 'interpreterRequired', errors),
      concerns: textValue(fields.concerns, MAX_TEXT, 'concerns', errors, true),
      preferred: [0, 1, 2].map(index => preferredValue(fields.preferred?.[index], index, errors)),
      referral: {
        category: choiceValue(fields.referral?.category, REFERRALS, 'referral', errors),
        raw: textValue(fields.referral?.raw, 1000, 'referral', errors)
      },
      channel: form.channel,
      confirmedAt: instantValue(form.confirmedAtInput, 'confirmedAt', errors),
      memo: textValue(form.memo, 5000, 'memo', errors, true)
    };
  }

  function itemValues(items, errors) {
    if (!Array.isArray(items) || items.length > 50 ||
        items.some(item => !item || typeof item !== 'object')) {
      errors.items = '시술 목록을 확인하세요. 최대 50개까지 넣을 수 있습니다.';
      return [];
    }
    return items.map(({ name, unitPrice, qty, eventMonth, custom, priceItemId }) => ({
      name, unitPrice, qty, eventMonth, custom, priceItemId
    }));
  }

  function result(input, errors) {
    const messages = Object.values(errors);
    return messages.length ? { ok: false, error: { message: messages[0], fields: errors } } : { ok: true, input };
  }

  function toCreateInput(form, context) {
    const errors = {};
    const fields = patchFields(form, errors);
    const assetId = textValue(context?.assetId, 100, 'assetId', errors);
    const threadId = textValue(context?.threadId, 200, 'threadId', errors);
    const threadCustomerName = textValue(form.threadCustomerName ?? context?.threadCustomerName, 200, 'threadCustomerName', errors);
    if (!assetId || !threadId) errors.threadId = '수신함에서 등록하려면 계정과 대화 번호가 필요합니다.';
    if (typeof form.id !== 'string' || !UUID.test(form.id)) errors.id = '예약 번호를 읽을 수 없습니다.';
    if (!SOURCES.includes(form.source)) errors.source = '예약을 등록한 위치를 확인하세요.';

    const rawText = textValue(form.rawText, MAX_TEXT, 'rawText', errors, true);
    if (typeof form.rawText === 'string' && form.rawText.length > MAX_TEXT) {
      errors.rawText = '글이 너무 깁니다. 20,000자까지 읽습니다.';
    }

    const input = {
      ...fields,
      id: form.id,
      source: form.source,
      assetId,
      threadId,
      rawText,
      items: itemValues(form.items, errors)
    };
    const registeredAt = instantValue(form.registeredAtInput, 'registeredAt', errors);
    if (registeredAt) input.registeredAt = registeredAt;
    if (threadCustomerName) input.threadCustomerName = threadCustomerName;
    return result(input, errors);
  }

  function toPatchInput(form) {
    const errors = {};
    const patch = patchFields(form, errors);
    if (form.threadCustomerName !== undefined) {
      patch.threadCustomerName = textValue(form.threadCustomerName, 200, 'threadCustomerName', errors) || null;
    }
    if (form.registeredAtInput) patch.registeredAt = instantValue(form.registeredAtInput, 'registeredAt', errors);
    else if (form.editing) errors.registeredAt = '등록 날짜와 시간을 확인하세요.';
    if (form.editing) {
      delete patch.confirmedAt;
      if (form.editing.status === 'visited') {
        patch.visitDate = dateValue(form.visitDate, 2000, 'visitDate', errors);
        if (!patch.visitDate) errors.visitDate = '방문일을 확인하세요.';
      }
      // 화면에 표시한 초기값과 비교해 다른 상담사가 바꾼 항목과 초 단위 시각을 보존한다.
      for (const [key, value] of Object.entries(form.initial || {})) {
        if (JSON.stringify(value) === JSON.stringify(patch[key])) delete patch[key];
      }
    }
    return result(patch, errors);
  }

  root.blankFields = blankFields;
  root.newForm = newForm;
  root.toCreateInput = toCreateInput;
  root.toPatchInput = toPatchInput;
})(typeof module !== 'undefined' && module.exports ? module.exports : (self.MBX = self.MBX || {}),
  typeof module !== 'undefined' && module.exports ? require('./kst.js') : self.MBX);
