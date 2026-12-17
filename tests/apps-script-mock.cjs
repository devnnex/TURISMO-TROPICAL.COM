/* In-memory emulator for the Google services used by code.gs.
   Tests execute the actual doPost/setup/domain code, not a second business implementation.
   It verifies logic and failure recovery; it does not replace a deployment test on Google. */
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function createRuntime(options = {}) {
  const state = {
    clock: Date.parse('2026-12-12T15:00:00Z'),
    busy: false,
    lock: false,
    triggers: [],
    properties: {},
    cache: new Map(),
    writes: [],
    fault: null,
    logs: [],
    opened: 0,
  };
  class Range {
    constructor(sheet, row, col, rows = 1, cols = 1) {
      Object.assign(this, { sheet, row, col, rows, cols });
    }
    getRow() {
      return this.row;
    }
    getValue() {
      return this.getValues()[0][0];
    }
    getNextDataCell() {
      let row = this.row;
      while (row > 1 && !this.sheet.data[row - 1]?.[this.col - 1]) row--;
      return new Range(this.sheet, row, this.col);
    }
    getValues() {
      return Array.from({ length: this.rows }, (_, r) =>
        Array.from(
          { length: this.cols },
          (_, c) => this.sheet.data[this.row + r - 1]?.[this.col + c - 1] ?? '',
        ),
      );
    }
    getDisplayValues() {
      return this.getValues().map((r) =>
        r.map((v) => (typeof v === 'boolean' ? String(v).toUpperCase() : String(v))),
      );
    }
    getDisplayValue() {
      return this.getDisplayValues()[0][0];
    }
    setValues(rows) {
      if (rows.length !== this.rows || rows.some((r) => r.length !== this.cols))
        throw new Error('RANGE_DIMENSION_MISMATCH');
      if (state.fault && state.fault(this.sheet.name, this.row, rows)) {
        state.fault = null;
        throw new Error('INJECTED_TRANSIENT_WRITE_FAILURE');
      }
      state.writes.push({ sheet: this.sheet.name, row: this.row, rows: JSON.parse(JSON.stringify(rows)) });
      rows.forEach((values, r) =>
        values.forEach((value, c) => {
          const y = this.row + r - 1,
            x = this.col + c - 1;
          this.sheet.data[y] ??= [];
          this.sheet.data[y][x] = typeof value === 'string' && value.startsWith("'") ? value.slice(1) : value;
        }),
      );
      return this;
    }
    setValue(value) {
      new Range(this.sheet, this.row, this.col).setValues([[value]]);
      return this;
    }
    setFormula(formula) {
      return this.setValue(formula);
    }
    merge() {
      return this;
    }
    breakApart() {
      return this;
    }
    setBackground() {
      return this;
    }
    setFontColor() {
      return this;
    }
    setFontWeight() {
      return this;
    }
    setFontSize() {
      return this;
    }
    setWrap() {
      return this;
    }
    setVerticalAlignment() {
      return this;
    }
    setNumberFormat() {
      return this;
    }
    setDataValidation() {
      return this;
    }
    protect() {
      const p = {
        description: '',
        getDescription() {
          return this.description;
        },
        setDescription(s) {
          this.description = s;
          return this;
        },
        setWarningOnly() {
          return this;
        },
      };
      this.sheet.protections.push(p);
      return p;
    }
    createFilter() {
      if (this.sheet.filter) throw new Error('FILTER_EXISTS');
      this.sheet.filter = {};
      return this.sheet.filter;
    }
    createTextFinder(query) {
      let exact = false,
        caseSensitive = false;
      return {
        matchEntireCell(v) {
          exact = v;
          return this;
        },
        matchCase(v) {
          caseSensitive = v;
          return this;
        },
        findAll: () => {
          const matches = [];
          this.getDisplayValues().forEach((row, r) =>
            row.forEach((val, c) => {
              const a = caseSensitive ? val : val.toLowerCase(),
                b = caseSensitive ? query : query.toLowerCase();
              if (exact ? a === b : a.includes(b))
                matches.push(new Range(this.sheet, this.row + r, this.col + c));
            }),
          );
          return matches;
        },
      };
    }
  }
  class Sheet {
    constructor(name) {
      this.name = name;
      this.data = [];
      this.maxRows = 1000;
      this.maxCols = 26;
      this.protections = [];
      this.filter = null;
      this.hidden = false;
    }
    getName() {
      return this.name;
    }
    getRange(...args) {
      return new Range(this, ...args);
    }
    getLastRow() {
      for (let i = this.data.length - 1; i >= 0; i--)
        if (this.data[i]?.some((v) => v !== '' && v !== null && v !== undefined)) return i + 1;
      return 0;
    }
    getLastColumn() {
      return this.data.reduce(
        (max, row) =>
          Math.max(
            max,
            row?.reduce((n, v, i) => (v !== '' && v !== null && v !== undefined ? i + 1 : n), 0) || 0,
          ),
        0,
      );
    }
    getMaxRows() {
      return this.maxRows;
    }
    getMaxColumns() {
      return this.maxCols;
    }
    insertColumnsAfter(position, count) {
      this.maxCols += count;
      return this;
    }
    insertRowsAfter(position, count) {
      this.maxRows += count;
      return this;
    }
    setFrozenRows() {
      return this;
    }
    setTabColor() {
      return this;
    }
    setRowHeight() {
      return this;
    }
    setColumnWidths() {
      return this;
    }
    setColumnWidth() {
      return this;
    }
    getFilter() {
      return this.filter;
    }
    getProtections() {
      return this.protections;
    }
    hideSheet() {
      this.hidden = true;
      return this;
    }
  }
  const sheets = new Map();
  const ss = {
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet(name) {
      if (sheets.has(name)) throw new Error('SHEET_EXISTS');
      const sheet = new Sheet(name);
      sheets.set(name, sheet);
      return sheet;
    },
    getUrl: () => `https://docs.google.com/spreadsheets/d/1iWsziRUmpviFsm8GfMyOzMTZyOr4G90MwyWsBc6rpTM/edit`,
  };
  for (const [name, rows] of Object.entries(options.sheets || {})) {
    ss.insertSheet(name).data = JSON.parse(JSON.stringify(rows));
  }
  const props = {
    getProperty: (key) => state.properties[key] ?? null,
    setProperty(key, value) {
      state.properties[key] = String(value);
      return this;
    },
    setProperties(values) {
      for (const [k, v] of Object.entries(values)) this.setProperty(k, v);
      return this;
    },
  };
  const chain = new Proxy({}, { get: (o, k) => (k === 'build' ? () => ({}) : () => chain) });
  const ui = { ButtonSet: { OK: 'ok' }, alert() {}, createMenu: () => chain };
  class MockDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [state.clock]));
    }
    static now() {
      return state.clock;
    }
  }
  const context = vm.createContext({
    console: { log: (...x) => state.logs.push(x.join(' ')), error: (...x) => state.logs.push(x.join(' ')) },
    Date: MockDate,
    SpreadsheetApp: {
      openById(id) {
        if (id !== '1iWsziRUmpviFsm8GfMyOzMTZyOr4G90MwyWsBc6rpTM') throw new Error('WRONG_SPREADSHEET');
        state.opened++;
        return ss;
      },
      flush() {},
      getUi: () => ui,
      newDataValidation: () => chain,
      ProtectionType: { RANGE: 'range' },
      Direction: { UP: 'up' },
    },
    PropertiesService: { getScriptProperties: () => props },
    CacheService: {
      getScriptCache: () => ({
        get: (key) => state.cache.get(key) || null,
        put: (key, value) => state.cache.set(key, String(value)),
        remove: (key) => state.cache.delete(key),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          if (state.busy || state.lock) return false;
          state.lock = true;
          return true;
        },
        releaseLock() {
          state.lock = false;
        },
      }),
    },
    ScriptApp: {
      getProjectTriggers: () => state.triggers,
      deleteTrigger(t) {
        state.triggers = state.triggers.filter((x) => x !== t);
      },
      newTrigger(handler) {
        return {
          timeBased() {
            return this;
          },
          everyMinutes(minutes) {
            this.minutes = minutes;
            return this;
          },
          create() {
            const t = { handler, getHandlerFunction: () => handler };
            state.triggers.push(t);
            return t;
          },
        };
      },
    },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      DigestAlgorithm: { SHA_256: 'sha256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (algorithm, text) => [...crypto.createHash('sha256').update(text, 'utf8').digest()],
      computeHmacSha256Signature: (text, key) => [
        ...crypto.createHmac('sha256', key).update(text, 'utf8').digest(),
      ],
      newBlob: (text) => ({ getBytes: () => [...Buffer.from(text)] }),
      formatDate: (d, tz, format) =>
        new Intl.DateTimeFormat('en-CA', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(d),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) {
        return {
          text,
          setMimeType() {
            return this;
          },
        };
      },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../code.gs'), 'utf8'), context, {
    filename: 'code.gs',
  });
  let sequence = 0;
  const runtime = {
    state,
    ss,
    sheets,
    context,
    advance(ms) {
      state.clock += ms;
    },
    call(name, ...args) {
      return context[name](...args);
    },
    evaluate(source) {
      return vm.runInContext(source, context);
    },
    records(entity) {
      const spec = this.evaluate(`TT_SCHEMA_[${JSON.stringify(entity)}]`),
        sheet = ss.getSheetByName(spec.sheet);
      if (!sheet) return [];
      return sheet
        .getRange(2, 1, Math.max(0, sheet.getLastRow() - 1), spec.fields.length)
        .getValues()
        .map((values) => Object.fromEntries(spec.fields.map((key, i) => [key, values[i]])));
    },
    post(action, payload = {}, opts = {}) {
      const role = opts.role || 'workflow',
        id = opts.id || 'test-operation-' + ++sequence,
        timestamp = opts.timestamp ?? Math.floor(state.clock / 1000),
        payload_json = JSON.stringify(payload),
        secret = state.properties['TT_HMAC_' + role.toUpperCase()] || '';
      const envelope = {
        api_version: 'v1',
        key_id: role,
        request_id: id,
        action,
        timestamp,
        payload_json,
        signature:
          opts.signature ??
          crypto
            .createHmac('sha256', secret)
            .update(['v1', role, String(timestamp), id, action, payload_json].join('\n'))
            .digest('hex'),
      };
      return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(envelope) } }).text);
    },
  };
  return runtime;
}
module.exports = { createRuntime };
