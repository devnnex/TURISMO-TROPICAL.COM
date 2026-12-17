/**
 * TURISMO TROPICAL — Backend Apps Script, API v1.
 *
 * INSTALL: paste this entire file into Apps Script and run instalarTurismoTropical().
 * Target spreadsheet is fixed below. No libraries or advanced Google services required.
 * Publish as a Web App, executing as the owner. Only the authenticated workflow calls it.
 * Browser -> authenticated workflow gateway -> signed request -> this API -> private Sheets.
 *
 * Important: Sheets is not a transactional database. The operation journal and script lock
 * provide recoverable, idempotent multi-sheet writes for writers using this API. They do
 * not make concurrent manual spreadsheet edits transactional. Never edit system tables.
 * Signed mail operations send transactional email through MailApp.
 */
const TT_BACKEND_ = Object.freeze({
  spreadsheetId: '1iWsziRUmpviFsm8GfMyOzMTZyOr4G90MwyWsBc6rpTM',
  version: '1.0.0',
  schema: '1',
  timezone: 'America/Bogota',
  maxBodyBytes: 250000,
  maxPlanChars: 42000,
  maxResultChars: 12000,
  maxPage: 100,
  scanPage: 500,
  lockMs: 8000,
  clockSkewSeconds: 300,
  currencies: ['COP', 'USD', 'EUR'],
  sections: ['inspiration', 'national', 'international', 'getaways', 'flights', 'bookings'],
});
const TT_COMMON_ = ['id', 'created_at', 'updated_at', 'version', 'deleted'];
function ttDefinition_(sheet, fields) {
  return { sheet: sheet, fields: TT_COMMON_.concat(fields) };
}
const TT_SCHEMA_ = {
  config: ttDefinition_('TT_CONFIG', ['value_json', 'description']),
  catalogs: ttDefinition_('TT_CATALOGOS', ['category', 'value', 'label', 'position']),
  sections: ttDefinition_('TT_SECCIONES', ['label', 'description', 'instructions', 'active', 'position']),
  destinations: ttDefinition_('TT_DESTINOS', [
    'name',
    'country',
    'section',
    'description',
    'image_url',
    'duration',
    'currency',
    'price_minor',
    'active',
  ]),
  policies: ttDefinition_('TT_CONDICIONES', [
    'name',
    'policy_version',
    'price_basis',
    'accommodation',
    'meals',
    'transport',
    'baggage',
    'includes',
    'excludes',
    'required_documents',
    'child_policy',
    'payment_terms',
    'changes',
    'cancellation',
    'withdrawal_and_refunds',
    'force_majeure',
    'privacy_notice',
    'assistance',
    'disclaimer',
    'demo',
    'active',
  ]),
  trips: ttDefinition_('TT_VIAJES', [
    'name',
    'destination_id',
    'section',
    'country',
    'days',
    'nights',
    'description',
    'itinerary_json',
    'policy_id',
    'image_url',
    'demo',
    'active',
    'passenger_names_required',
  ]),
  departures: ttDefinition_('TT_SALIDAS', [
    'trip_id',
    'origin',
    'departure_date',
    'return_date',
    'capacity',
    'seats_held',
    'seats_reserved',
    'status',
    'currency',
    'sales_close_at',
    'hold_minutes',
    'demo',
    'departure_time',
    'meeting_point',
    'return_time',
  ]),
  fares: ttDefinition_('TT_TARIFAS', [
    'departure_id',
    'code',
    'category',
    'label',
    'amount_minor',
    'currency',
    'min_age',
    'max_age',
    'min_party',
    'accommodation',
    'valid_until',
    'active',
    'demo',
  ]),
  inventory: ttDefinition_('TT_MOVIMIENTOS_CUPO', [
    'departure_id',
    'booking_id',
    'kind',
    'held_delta',
    'reserved_delta',
    'reason',
    'operation_id',
  ]),
  suppliers: ttDefinition_('TT_PROVEEDORES', [
    'name',
    'type',
    'email',
    'phone',
    'external_reference',
    'notes',
    'active',
  ]),
  prospects: ttDefinition_('TT_PROSPECTOS', [
    'name',
    'email',
    'email_key',
    'phone',
    'phone_key',
    'document_type',
    'document_number',
    'document_key',
    'city',
    'source',
    'session_id',
    'section',
    'status',
    'budget_minor',
    'currency',
    'assigned_to',
    'consent_at',
    'consent_reference',
    'last_contact_at',
    'next_followup_at',
    'customer_id',
    'converted_at',
    'notes',
  ]),
  customers: ttDefinition_('TT_CLIENTES', [
    'prospect_id',
    'name',
    'email',
    'email_key',
    'phone',
    'phone_key',
    'document_type',
    'document_number',
    'document_key',
    'city',
    'source',
    'consent_at',
    'consent_reference',
    'notes',
  ]),
  requests: ttDefinition_('TT_SOLICITUDES', [
    'prospect_id',
    'customer_id',
    'session_id',
    'conversation_id',
    'section',
    'destination',
    'origin',
    'departure_date',
    'return_date',
    'adults',
    'children',
    'budget_minor',
    'currency',
    'status',
    'assigned_to',
    'booking_id',
    'notes',
  ]),
  conversations: ttDefinition_('TT_CONVERSACIONES', [
    'prospect_id',
    'customer_id',
    'session_id',
    'section',
    'channel',
    'status',
    'assigned_to',
    'last_message_at',
    'message_count',
    'summary',
  ]),
  messages: ttDefinition_('TT_MENSAJES', [
    'conversation_id',
    'external_id',
    'role',
    'content',
    'sent_at',
    'metadata_json',
  ]),
  followups: ttDefinition_('TT_SEGUIMIENTOS', [
    'prospect_id',
    'customer_id',
    'request_id',
    'conversation_id',
    'due_at',
    'channel',
    'status',
    'assigned_to',
    'purpose',
    'completed_at',
    'result',
    'task_id',
  ]),
  quotes: ttDefinition_('TT_COTIZACIONES', [
    'prospect_id',
    'customer_id',
    'request_id',
    'departure_id',
    'policy_id',
    'policy_version',
    'policy_snapshot_json',
    'destination',
    'section',
    'origin',
    'departure_date',
    'return_date',
    'travelers',
    'child_ages_json',
    'currency',
    'subtotal_minor',
    'tax_minor',
    'discount_minor',
    'total_minor',
    'status',
    'valid_until',
    'accepted_at',
    'acceptance_reference',
    'terms',
    'notes',
  ]),
  quote_items: ttDefinition_('TT_ITEMS_COTIZACION', [
    'quote_id',
    'fare_id',
    'supplier_id',
    'type',
    'description',
    'category',
    'quantity',
    'unit_amount_minor',
    'tax_minor',
    'discount_minor',
    'total_minor',
  ]),
  bookings: ttDefinition_('TT_RESERVAS', [
    'reference',
    'quote_id',
    'prospect_id',
    'customer_id',
    'request_id',
    'departure_id',
    'policy_id',
    'policy_version',
    'policy_snapshot_json',
    'destination',
    'section',
    'origin',
    'departure_date',
    'return_date',
    'travelers',
    'seats',
    'inventory_state',
    'currency',
    'total_minor',
    'amount_due_minor',
    'paid_minor',
    'balance_minor',
    'credit_minor',
    'payment_status',
    'status',
    'supplier_id',
    'provider_reference',
    'accepted_at',
    'acceptance_reference',
    'confirmed_at',
    'hold_expires_at',
    'cancelled_at',
    'cancellation_reason',
    'cancellation_fee_minor',
    'notes',
  ]),
  travelers: ttDefinition_('TT_VIAJEROS', [
    'booking_id',
    'name',
    'birth_date',
    'document_type',
    'document_number',
    'nationality',
    'document_expiry',
    'email',
    'phone',
    'emergency_contact',
    'notes',
  ]),
  services: ttDefinition_('TT_SERVICIOS', [
    'booking_id',
    'supplier_id',
    'type',
    'description',
    'provider_reference',
    'starts_at',
    'ends_at',
    'currency',
    'sale_minor',
    'cost_minor',
    'status',
    'details_json',
  ]),
  payments: ttDefinition_('TT_PAGOS', [
    'booking_id',
    'customer_id',
    'kind',
    'amount_minor',
    'currency',
    'method',
    'external_reference',
    'reference_key',
    'paid_at',
    'status',
    'voided_at',
    'void_reason',
    'notes',
  ]),
  documents: ttDefinition_('TT_DOCUMENTOS', [
    'booking_id',
    'traveler_id',
    'kind',
    'label',
    'url',
    'expires_at',
    'notes',
  ]),
  team: ttDefinition_('TT_EQUIPO', ['name', 'email', 'role', 'active']),
  tasks: ttDefinition_('TT_TAREAS', [
    'kind',
    'entity',
    'entity_id',
    'available_at',
    'status',
    'attempts',
    'max_attempts',
    'worker_id',
    'lease_token',
    'lease_until',
    'completed_at',
    'last_error',
    'result_json',
  ]),
  events: {
    sheet: 'TT_EVENTOS',
    fields: ['id', 'seq', 'at', 'operation_id', 'entity', 'entity_id', 'entity_version', 'kind'],
  },
  audit: {
    sheet: 'TT_AUDITORIA',
    fields: ['id', 'at', 'actor', 'action', 'request_id', 'entity', 'entity_id', 'changed_fields_json'],
  },
  operations: {
    sheet: 'TT_OPERACIONES',
    fields: [
      'id',
      'hash',
      'action',
      'actor',
      'state',
      'created_at',
      'updated_at',
      'plan_json',
      'result_json',
      'error_code',
    ],
  },
};
const TT_ENUMS_ = {
  'prospects.status': ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'archived'],
  'requests.status': ['new', 'in_progress', 'quoted', 'booked', 'cancelled'],
  'conversations.status': ['open', 'assigned', 'resolved', 'archived'],
  'messages.role': ['user', 'assistant', 'operator', 'system'],
  'followups.status': ['pending', 'completed', 'cancelled'],
  'quotes.status': ['draft', 'sent', 'accepted', 'expired', 'cancelled'],
  'bookings.status': ['pending', 'confirmed', 'in_travel', 'completed', 'cancelled', 'expired'],
  'bookings.payment_status': ['unpaid', 'partial', 'paid', 'credit_balance', 'refunded'],
  'services.type': ['flight', 'hotel', 'transfer', 'tour', 'insurance', 'package', 'other'],
  'services.status': ['pending', 'confirmed', 'cancelled', 'completed'],
  'suppliers.type': ['airline', 'hotel', 'operator', 'transport', 'insurance', 'other'],
  'payments.kind': ['receipt', 'refund'],
  'payments.status': ['posted', 'voided'],
  'payments.method': ['bank_transfer', 'cash', 'card', 'payment_link', 'other'],
  'documents.kind': ['ticket', 'voucher', 'insurance', 'receipt', 'consent', 'other'],
  'team.role': ['admin', 'advisor', 'coordinator'],
  'tasks.status': ['scheduled', 'ready', 'leased', 'completed', 'failed', 'cancelled'],
  'departures.status': ['available', 'full', 'closed', 'cancelled'],
  'fares.category': ['adult', 'child'],
  'inventory.kind': ['hold', 'release_hold', 'confirm', 'release_reservation'],
};
const TT_AVAILABLE_HEADER_ = 'cupos_disponibles';

function ttHeaderMismatch_(sheet, entity) {
  const fields = TT_SCHEMA_[entity].fields;
  const actual = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  return actual.some(function (header, index) {
    return header !== (entity === 'departures' && index === fields.length ? TT_AVAILABLE_HEADER_ : fields[index]);
  });
}

function ttInstallSeatColumn_(sheet) {
  const fields = TT_SCHEMA_.departures.fields, column = fields.length + 1;
  if (sheet.getMaxColumns() < column) sheet.insertColumnsAfter(sheet.getMaxColumns(), column - sheet.getMaxColumns());
  const capacity = ttColumn_(fields.indexOf('capacity')+1), reserved = ttColumn_(fields.indexOf('seats_reserved')+1);
  sheet.getRange(1, column).setValue(TT_AVAILABLE_HEADER_);
  sheet.getRange(2, column).setFormula('=ARRAYFORMULA(IF(A2:A="","",' + capacity + '2:' + capacity +
    '-' + reserved + '2:' + reserved + '))');
}

/** One-time installation; safe to run again. Never clears existing records or rotates keys. */
function instalarTurismoTropical() {
  return ttWithLock_(function () {
    const ss = ttSpreadsheet_();
    const props = PropertiesService.getScriptProperties();
    // Preflight ALL owned names before making changes to an existing workbook.
    Object.keys(TT_SCHEMA_).forEach(function (entity) {
      const spec = TT_SCHEMA_[entity],
        sheet = ss.getSheetByName(spec.sheet);
      if (!sheet || sheet.getLastRow() === 0) return;
      if (ttHeaderMismatch_(sheet, entity)) {
        ttFail_(
          'SCHEMA_CONFLICT',
          'La hoja ' + spec.sheet + ' tiene una estructura distinta. No se modificó su contenido.',
          409,
          false,
        );
      }
    });
    const existingPanel = ss.getSheetByName('TT_PANEL');
    if (
      existingPanel &&
      existingPanel.getLastRow() > 0 &&
      existingPanel.getRange(1, 1).getDisplayValue() !== 'TURISMO TROPICAL · OPERACIONES'
    ) {
      ttFail_('SCHEMA_CONFLICT', 'TT_PANEL ya contiene información ajena al instalador.', 409, false);
    }
    props.setProperty('TT_INSTALL_STATE', 'installing');
    const created = [];
    Object.keys(TT_SCHEMA_).forEach(function (entity) {
      const spec = TT_SCHEMA_[entity];
      let sheet = ss.getSheetByName(spec.sheet);
      if (!sheet) {
        sheet = ss.insertSheet(spec.sheet);
        created.push(spec.sheet);
      }
      if (sheet.getMaxColumns() < spec.fields.length)
        sheet.insertColumnsAfter(sheet.getMaxColumns(), spec.fields.length - sheet.getMaxColumns());
      sheet.getRange(1, 1, 1, spec.fields.length).setValues([spec.fields]);
      ttStyleSheet_(sheet, entity);
    });
    ttInstallSeatColumn_(ss.getSheetByName(TT_SCHEMA_.departures.sheet));
    const repo = new TTRepository_(ss);
    const defaults = {
      'agency.name': 'Turismo Tropical',
      'agency.tagline': 'Te acercamos al mundo',
      'agency.color': '#087fc4',
      'agency.logo_url': '',
      'agency.email': '',
      'agency.phone': '',
      'agency.address': '',
      'agency.registration': '',
      'agency.timezone': TT_BACKEND_.timezone,
      'agency.currency': 'COP',
      'booking.require_deposit': false,
      'booking.default_hold_minutes': 30,
      'environment.mode': 'sandbox',
      'followup.default_channel': 'chat',
      'tasks.max_attempts': 8,
      'privacy.policy_url': '',
    };
    Object.keys(defaults).forEach(function (key) {
      if (!repo.get('config', key)) {
        repo.directInsert(
          'config',
          ttNewRecord_(key, {
            value_json: JSON.stringify(defaults[key]),
            description: 'Configurable por el administrador; no guardar secretos aquí.',
          }),
        );
      }
    });
    const sectionNames = [
      'Inspírame',
      'Viajes nacionales',
      'Viajes internacionales',
      'Planes y escapadas',
      'Vuelos',
      'Mis reservas',
    ];
    TT_BACKEND_.sections.forEach(function (id, i) {
      if (!repo.get('sections', id))
        repo.directInsert(
          'sections',
          ttNewRecord_(id, {
            label: sectionNames[i],
            description: 'Contexto independiente para ' + sectionNames[i],
            instructions:
              'Asiste sobre ' +
              sectionNames[i] +
              '. Solicita información faltante. No inventes precios, disponibilidad, pagos ni confirmaciones del proveedor.',
            active: true,
            position: i + 1,
          }),
        );
    });
    ttSeedAgencyExamples_(repo);
    Object.keys(TT_ENUMS_).forEach(function (category) {
      TT_ENUMS_[category].forEach(function (value, i) {
        const id = category + '.' + value;
        if (!repo.get('catalogs', id))
          repo.directInsert(
            'catalogs',
            ttNewRecord_(id, { category: category, value: value, label: value, position: i + 1 }),
          );
      });
    });
    ['workflow', 'admin', 'reader'].forEach(function (role) {
      const key = 'TT_HMAC_' + role.toUpperCase();
      if (!props.getProperty(key)) props.setProperty(key, ttSecret_());
    });
    if (!props.getProperty('TT_CURSOR_EPOCH')) props.setProperty('TT_CURSOR_EPOCH', Utilities.getUuid());
    ttBuildPanel_(ss);
    const maintenance = ScriptApp.getProjectTriggers().filter(function (t) {
      return t.getHandlerFunction() === 'mantenimientoTurismoTropical';
    });
    if (!maintenance.length)
      ScriptApp.newTrigger('mantenimientoTurismoTropical').timeBased().everyMinutes(5).create();
    // Remove duplicate triggers for OUR handler only; preserve unrelated automations.
    maintenance.slice(1).forEach(function (t) {
      ScriptApp.deleteTrigger(t);
    });
    SpreadsheetApp.flush();
    props.setProperties({
      TT_SCHEMA_VERSION: TT_BACKEND_.schema,
      TT_INSTALL_STATE: 'ready',
      TT_COMMERCIAL_CATALOG: '2',
      TT_INSTALLED_AT: props.getProperty('TT_INSTALLED_AT') || ttNow_(),
    });
    ['operations', 'events', 'audit'].forEach(function (entity) {
      try {
        ss.getSheetByName(TT_SCHEMA_[entity].sheet).hideSheet();
      } catch (ignore) {}
    });
    const result = {
      ok: true,
      version: TT_BACKEND_.version,
      created_sheets: created,
      total_tables: Object.keys(TT_SCHEMA_).length,
      panel: 'TT_PANEL',
      maintenance: 'cada 5 minutos',
      spreadsheet_url: ss.getUrl(),
    };
    console.log(JSON.stringify(result)); // No keys, message contents or customer data.
    return result;
  });
}

function ttUpgradeCommercialCatalog_(repo) {
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty('TT_COMMERCIAL_CATALOG') === '2') return;
  const entities = ['trips', 'departures'];
  entities.forEach(function (entity) {
    const spec = TT_SCHEMA_[entity], sheet = repo.ss.getSheetByName(spec.sheet);
    if (ttHeaderMismatch_(sheet, entity))
      ttFail_('SCHEMA_CONFLICT', 'Revisa los encabezados de ' + spec.sheet + '.', 409, false);
  });
  ttInstallSeatColumn_(repo.ss.getSheetByName(TT_SCHEMA_.departures.sheet));
  entities.forEach(function (entity) {
    const spec = TT_SCHEMA_[entity], sheet = repo.ss.getSheetByName(spec.sheet);
    if (sheet.getMaxColumns() < spec.fields.length)
      sheet.insertColumnsAfter(sheet.getMaxColumns(), spec.fields.length - sheet.getMaxColumns());
    sheet.getRange(1, 1, 1, spec.fields.length).setValues([spec.fields]);
    ttStyleSheet_(sheet, entity);
  });
  ttRecover_(repo);
  ttSeedAgencyExamples_(repo);
  SpreadsheetApp.flush();
  properties.setProperty('TT_COMMERCIAL_CATALOG', '2');
}

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Turismo Tropical')
      .addItem('Instalar / actualizar estructura', 'instalarTurismoTropical')
      .addItem('Diagnóstico del backend', 'mostrarDiagnosticoTurismoTropical')
      .addItem('Credenciales privadas para el workflow', 'mostrarCredencialesTurismoTropical')
      .addItem('Ejecutar mantenimiento', 'mantenimientoTurismoTropical')
      .addToUi();
  } catch (ignore) {}
}
function mostrarCredencialesTurismoTropical() {
  ttAssertInstalled_();
  const props = PropertiesService.getScriptProperties();
  const values = ['workflow', 'admin', 'reader']
    .map(function (role) {
      return role + ': ' + props.getProperty('TT_HMAC_' + role.toUpperCase());
    })
    .join('\n\n');
  // Only visible to an editor running this function in the spreadsheet UI, never public HTTP.
  SpreadsheetApp.getUi().alert(
    'Claves privadas HMAC — solo servidor',
    values + '\n\nGuárdalas como credenciales del workflow. Nunca en HTML, Git ni localStorage.',
    SpreadsheetApp.getUi().ButtonSet.OK,
  );
}
function mostrarDiagnosticoTurismoTropical() {
  const result = diagnosticoTurismoTropical();
  try {
    SpreadsheetApp.getUi().alert(
      'Diagnóstico',
      JSON.stringify(result, null, 2),
      SpreadsheetApp.getUi().ButtonSet.OK,
    );
  } catch (ignore) {
    console.log(JSON.stringify(result));
  }
  return result;
}
function diagnosticoTurismoTropical() {
  return ttWithLock_(function () {
    ttAssertInstalled_();
    const ss = ttSpreadsheet_();
    return {
      ok: true,
      version: TT_BACKEND_.version,
      install_state: PropertiesService.getScriptProperties().getProperty('TT_INSTALL_STATE'),
      tables: Object.keys(TT_SCHEMA_).map(function (e) {
        const s = ss.getSheetByName(TT_SCHEMA_[e].sheet);
        return {
          name: TT_SCHEMA_[e].sheet,
          exists: !!s,
          headers_ok:
            !!s &&
            JSON.stringify(s.getRange(1, 1, 1, TT_SCHEMA_[e].fields.length).getDisplayValues()[0]) ===
              JSON.stringify(TT_SCHEMA_[e].fields),
          rows: s ? Math.max(0, s.getLastRow() - 1) : 0,
        };
      }),
      maintenance_triggers: ScriptApp.getProjectTriggers().filter(function (t) {
        return t.getHandlerFunction() === 'mantenimientoTurismoTropical';
      }).length,
    };
  });
}
function ttStyleSheet_(sheet, entity) {
  const spec = TT_SCHEMA_[entity],
    width = spec.fields.length;
  sheet.setFrozenRows(1);
  sheet.setTabColor(entity === 'prospects' ? '#36a3bd' : entity === 'bookings' ? '#087fc4' : '#326c91');
  sheet
    .getRange(1, 1, 1, width)
    .setBackground('#07517c')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(12)
    .setWrap(true);
  sheet.setRowHeight(1, 40);
  sheet.setColumnWidths(1, width, 155);
  const dataRows = Math.max(1, sheet.getMaxRows() - 1);
  sheet.getRange(2, 1, dataRows, width).setFontSize(11).setVerticalAlignment('top');
  spec.fields.forEach(function (field, i) {
    if (/(^id$|_id$|_at$|_date$|_time$|_until$|reference|phone|document_number|_key$)/.test(field))
      sheet.getRange(2, i + 1, dataRows, 1).setNumberFormat('@');
    if (/(_minor$|^version$|^seq$|^attempts$)/.test(field))
      sheet.getRange(2, i + 1, dataRows, 1).setNumberFormat('0');
    if (/(notes|content|instructions|description|purpose)/.test(field)) sheet.setColumnWidth(i + 1, 330);
    const list =
      TT_ENUMS_[entity + '.' + field] ||
      (field === 'section' ? TT_BACKEND_.sections : field === 'currency' ? TT_BACKEND_.currencies : null);
    if (list)
      sheet
        .getRange(2, i + 1, dataRows, 1)
        .setDataValidation(
          SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(),
        );
  });
  if (!sheet.getFilter()) sheet.getRange(1, 1, sheet.getMaxRows(), width).createFilter();
  const protections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  if (
    !protections.some(function (p) {
      return p.getDescription() === 'TT_SCHEMA_HEADER';
    })
  )
    sheet.getRange(1, 1, 1, width).protect().setDescription('TT_SCHEMA_HEADER').setWarningOnly(true);
}
function ttBuildPanel_(ss) {
  const sheet = ss.getSheetByName('TT_PANEL') || ss.insertSheet('TT_PANEL');
  sheet
    .getRange(1, 1, 1, 3)
    .merge()
    .setValue('TURISMO TROPICAL · OPERACIONES')
    .setBackground('#07517c')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(17);
  const rangeFor = function (entity, field) {
    return (
      "'" +
      TT_SCHEMA_[entity].sheet +
      "'!" +
      ttColumn_(TT_SCHEMA_[entity].fields.indexOf(field) + 1) +
      '2:' +
      ttColumn_(TT_SCHEMA_[entity].fields.indexOf(field) + 1)
    );
  };
  const count = function (e, status) {
    return '=COUNTIFS(' + rangeFor(e, 'status') + ',"' + status + '",' + rangeFor(e, 'deleted') + ',FALSE)';
  };
  const rows = [
    ['Indicador', 'Valor', 'Alcance'],
    ['Prospectos nuevos', count('prospects', 'new'), 'Contactos que todavía no son clientes'],
    ['Seguimientos pendientes', count('followups', 'pending'), 'No implica envío automático'],
    ['Solicitudes abiertas', count('requests', 'new'), 'Pendientes de gestión'],
    ['Cotizaciones enviadas', count('quotes', 'sent'), 'No son reservas confirmadas'],
    ['Pre-reservas', count('bookings', 'pending'), 'Pendientes de confirmación'],
    ['Reservas confirmadas', count('bookings', 'confirmed'), 'Aceptación del viajero y cupos de la agencia'],
    ['Viajes en curso', count('bookings', 'in_travel'), 'Estados registrados por la agencia'],
    [
      'Clientes',
      '=COUNTIFS(' + rangeFor('customers', 'id') + ',"<>",' + rangeFor('customers', 'deleted') + ',FALSE)',
      'Titulares registrados; viajeros en TT_VIAJEROS',
    ],
    [
      'Cobros registrados COP',
      '=(SUMIFS(' +
        rangeFor('payments', 'amount_minor') +
        ',' +
        rangeFor('payments', 'currency') +
        ',"COP",' +
        rangeFor('payments', 'kind') +
        ',"receipt",' +
        rangeFor('payments', 'status') +
        ',"posted")-SUMIFS(' +
        rangeFor('payments', 'amount_minor') +
        ',' +
        rangeFor('payments', 'currency') +
        ',"COP",' +
        rangeFor('payments', 'kind') +
        ',"refund",' +
        rangeFor('payments', 'status') +
        ',"posted"))/100',
      'COP; no combina otras monedas',
    ],
    ['Sistema', 'API ' + TT_BACKEND_.version, 'Las claves privadas están en Propiedades del script.'],
  ];
  sheet.getRange(3, 1, rows.length, 3).setValues(rows);
  sheet.getRange(3, 1, 1, 3).setBackground('#e5f3fc').setFontWeight('bold');
  sheet
    .getRange(4, 2, rows.length - 1, 1)
    .setFontWeight('bold')
    .setFontSize(14);
  sheet.getRange(12, 2).setNumberFormat('#,##0.00');
  sheet.setColumnWidth(1, 280);
  sheet.setColumnWidth(2, 190);
  sheet.setColumnWidth(3, 480);
  sheet.getRange(1, 1, rows.length + 2, 3).setWrap(true);
  sheet.setFrozenRows(3);
  sheet.setTabColor('#087fc4');
}

// ————— HTTP, authentication and envelope —————
function doGet() {
  return ttJSON_({ ok: true, service: 'turismo-tropical', api_version: 'v1', version: TT_BACKEND_.version });
}
function doPost(event) {
  const start = Date.now();
  let requestId = '';
  try {
    if (!event || !event.postData || !event.postData.contents)
      ttFail_('INVALID_BODY', 'Se requiere un cuerpo JSON.', 400, false);
    const raw = event.postData.contents;
    if (Utilities.newBlob(raw).getBytes().length > TT_BACKEND_.maxBodyBytes)
      ttFail_('PAYLOAD_TOO_LARGE', 'El cuerpo supera el límite permitido.', 413, false);
    let envelope;
    try {
      envelope = JSON.parse(raw);
    } catch (ignore) {
      ttFail_('INVALID_JSON', 'JSON no válido.', 400, false);
    }
    ttAssertPlain_(envelope, 'envelope');
    requestId = ttId_(envelope.request_id, 'request_id', true);
    if (requestId.length < 8)
      ttFail_('VALIDATION_ERROR', 'request_id requiere al menos 8 caracteres.', 400, false);
    const actor = ttAuthenticate_(envelope);
    ttAssertInstalled_();
    let payload;
    try {
      payload = JSON.parse(envelope.payload_json);
    } catch (ignore) {
      ttFail_('INVALID_JSON', 'payload_json no es JSON válido.', 400, false);
    }
    ttAssertPlain_(payload, 'payload');
    const response = ttWithLock_(function () {
      const repo = new TTRepository_(ttSpreadsheet_());
      const ctx = { repo: repo, requestId: requestId, actor: actor, action: envelope.action, now: ttNow_() };
      ttUpgradeCommercialCatalog_(repo);
      ttRecover_(repo);
      if (ttIsRead_(ctx.action)) return { ok: true, data: ttReadAction_(ctx, payload) };
      if (actor === 'reader') ttFail_('FORBIDDEN', 'Esta credencial solo permite lectura.', 403, false);
      const hash = ttDigest_(ctx.action + '\n' + envelope.payload_json + '\n' + actor);
      const existing = repo.get('operations', requestId);
      if (existing) {
        if (existing.hash !== hash)
          ttFail_(
            'IDEMPOTENCY_CONFLICT',
            'Ese request_id ya se usó con otra operación o contenido.',
            409,
            false,
          );
        if (existing.state === 'committed')
          return { ok: true, data: JSON.parse(existing.result_json), replayed: true };
        ttFail_(
          'OPERATION_PENDING',
          'La operación requiere recuperación; reintenta con el mismo request_id.',
          503,
          true,
        );
      }
      ctx.tx = new TTTransaction_(ctx);
      const data = ttWriteAction_(ctx, payload) || {};
      const committed = ttCommit_(ctx, data, hash);
      return { ok: true, data: committed };
    });
    response.request_id = requestId;
    response.api_version = 'v1';
    response.duration_ms = Date.now() - start;
    return ttJSON_(response);
  } catch (error) {
    const known = !!error.ttCode;
    if (!known)
      console.error('TT_BACKEND_ERROR ' + (requestId || 'no-id') + ' ' + String(error.name || 'Error')); // No stack payloads or PII.
    return ttJSON_({
      ok: false,
      request_id: requestId,
      api_version: 'v1',
      error: {
        code: known ? error.ttCode : 'INTERNAL_ERROR',
        message: known
          ? error.message
          : 'No fue posible completar la operación. Reintenta con el mismo request_id.',
        http_status: known ? error.httpStatus : 500,
        retryable: known ? error.retryable : true,
      },
      duration_ms: Date.now() - start,
    });
  }
}
function ttAuthenticate_(e) {
  const role = e.key_id;
  if (
    ['workflow', 'admin', 'reader'].indexOf(role) < 0 ||
    e.api_version !== 'v1' ||
    typeof e.payload_json !== 'string' ||
    typeof e.action !== 'string' ||
    !/^[a-z][a-z0-9_.]{2,70}$/.test(e.action)
  )
    ttFail_('UNAUTHORIZED', 'Firma no válida.', 401, false);
  const timestamp = Number(e.timestamp);
  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(Math.floor(Date.now() / 1000) - timestamp) > TT_BACKEND_.clockSkewSeconds
  )
    ttFail_('SIGNATURE_EXPIRED', 'La firma expiró o el reloj está desfasado.', 401, true);
  const secret = PropertiesService.getScriptProperties().getProperty('TT_HMAC_' + role.toUpperCase());
  if (!secret) ttFail_('UNAUTHORIZED', 'Firma no válida.', 401, false);
  const signed = ['v1', role, String(timestamp), e.request_id, e.action, e.payload_json].join('\n');
  const expected = ttHex_(Utilities.computeHmacSha256Signature(signed, secret, Utilities.Charset.UTF_8));
  if (typeof e.signature !== 'string' || !ttConstantTime_(e.signature, expected))
    ttFail_('UNAUTHORIZED', 'Firma no válida.', 401, false);
  return role;
}
function ttJSON_(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}
function ttAssertInstalled_() {
  if (
    PropertiesService.getScriptProperties().getProperty('TT_SCHEMA_VERSION') !== TT_BACKEND_.schema ||
    PropertiesService.getScriptProperties().getProperty('TT_INSTALL_STATE') !== 'ready'
  )
    ttFail_('NOT_INSTALLED', 'Ejecuta instalarTurismoTropical desde Apps Script.', 503, false);
}
function ttSpreadsheet_() {
  return SpreadsheetApp.openById(TT_BACKEND_.spreadsheetId);
}
function ttWithLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(TT_BACKEND_.lockMs))
    ttFail_(
      'BUSY',
      'El backend está procesando otra operación. Reintenta con el mismo identificador.',
      503,
      true,
    );
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
function ttFail_(code, message, status, retryable) {
  const err = new Error(message);
  err.ttCode = code;
  err.httpStatus = status || 400;
  err.retryable = !!retryable;
  throw err;
}
function ttNow_() {
  return new Date().toISOString();
}
function ttSecret_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}
function ttHex_(bytes) {
  return bytes
    .map(function (b) {
      return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
    })
    .join('');
}
function ttDigest_(text) {
  return ttHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}
function ttConstantTime_(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}
function ttColumn_(n) {
  let out = '';
  while (n > 0) {
    n--;
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

// ————— Repository: exact IDs, cached row locations, bounded reads, batched writes —————
class TTRepository_ {
  constructor(ss) {
    this.ss = ss;
    this.sheets = {};
    this.memo = {};
  }
  sheet(entity) {
    ttEntity_(entity);
    if (!this.sheets[entity]) {
      const spec = TT_SCHEMA_[entity],
        s = this.ss.getSheetByName(spec.sheet);
      if (!s) ttFail_('SCHEMA_MISSING', 'Falta ' + spec.sheet + '. Ejecuta el instalador.', 503, false);
      if (
        JSON.stringify(s.getRange(1, 1, 1, spec.fields.length).getDisplayValues()[0]) !==
        JSON.stringify(spec.fields)
      )
        ttFail_(
          'SCHEMA_CONFLICT',
          'Cambió la estructura de ' + spec.sheet + '. Revisa los encabezados antes de continuar.',
          409,
          false,
        );
      this.sheets[entity] = s;
    }
    return this.sheets[entity];
  }
  lastRow(entity) {
    const sheet = this.sheet(entity);
    if (entity !== 'departures') return sheet.getLastRow();
    const lastId = sheet.getRange(sheet.getMaxRows(), 1);
    return lastId.getValue() ? lastId.getRow() : lastId.getNextDataCell(SpreadsheetApp.Direction.UP).getRow();
  }
  decode(entity, values, row) {
    const record = {};
    TT_SCHEMA_[entity].fields.forEach(function (k, i) {
      record[k] = values[i] === undefined ? '' : values[i];
    });
    record._row = row;
    return record;
  }
  encode(entity, record) {
    return TT_SCHEMA_[entity].fields.map(function (key) {
      return ttCell_(record[key]);
    });
  }
  get(entity, id) {
    if (!id) return null;
    const memoKey = entity + ':' + id;
    if (Object.prototype.hasOwnProperty.call(this.memo, memoKey)) return this.memo[memoKey];
    const sheet = this.sheet(entity),
      last = this.lastRow(entity);
    if (last < 2) return (this.memo[memoKey] = null);
    const cache = CacheService.getScriptCache(),
      cacheKey = 'row:' + entity + ':' + ttDigest_(String(id)).slice(0, 30);
    let row = Number(cache.get(cacheKey));
    if (row >= 2 && row <= last) {
      const values = sheet.getRange(row, 1, 1, TT_SCHEMA_[entity].fields.length).getValues()[0];
      if (String(values[0]) === id) return (this.memo[memoKey] = this.decode(entity, values, row));
    }
    const found = sheet
      .getRange(2, 1, last - 1, 1)
      .createTextFinder(String(id))
      .matchEntireCell(true)
      .matchCase(true)
      .findAll();
    if (found.length > 1)
      ttFail_(
        'DUPLICATE_ID',
        'Hay IDs duplicados en ' + TT_SCHEMA_[entity].sheet + '. Requiere revisión.',
        409,
        false,
      );
    if (!found.length) return (this.memo[memoKey] = null);
    row = found[0].getRow();
    cache.put(cacheKey, String(row), 300);
    return (this.memo[memoKey] = this.decode(
      entity,
      sheet.getRange(row, 1, 1, TT_SCHEMA_[entity].fields.length).getValues()[0],
      row,
    ));
  }
  find(entity, field, value) {
    const spec = TT_SCHEMA_[entity],
      col = spec.fields.indexOf(field) + 1;
    if (col < 1) ttFail_('INVALID_FIELD', 'Campo de búsqueda no permitido.', 400, false);
    const sheet = this.sheet(entity),
      last = this.lastRow(entity);
    if (last < 2) return [];
    const matches = sheet
      .getRange(2, col, last - 1, 1)
      .createTextFinder(typeof value === 'boolean' ? String(value).toUpperCase() : String(value))
      .matchEntireCell(true)
      .matchCase(true)
      .findAll();
    if (matches.length > 1000)
      ttFail_(
        'RESULT_LIMIT',
        'Demasiadas coincidencias; usa lectura paginada para esta entidad.',
        413,
        false,
      );
    if (!matches.length) return [];
    const rows = matches.map(function (cell) { return cell.getRow(); });
    const first = rows[0], width = spec.fields.length;
    if (rows.every(function (row, i) { return row === first + i; }))
      return sheet.getRange(first, 1, rows.length, width).getValues().map(function (values, i) {
        return this.decode(entity, values, first + i);
      }, this);
    return rows.map(function (row) {
      return this.decode(entity, sheet.getRange(row, 1, 1, width).getValues()[0], row);
    }, this);
  }
  page(entity, cursor, limit) {
    const sheet = this.sheet(entity),
      last = this.lastRow(entity),
      offset = cursor || 0,
      start = offset + 2,
      count = Math.max(0, Math.min(limit, last - start + 1));
    return count
      ? sheet
          .getRange(start, 1, count, TT_SCHEMA_[entity].fields.length)
          .getValues()
          .map(function (v, i) {
            return this.decode(entity, v, start + i);
          }, this)
      : [];
  }
  ensureRows(entity, last) {
    const sheet = this.sheet(entity);
    if (last > sheet.getMaxRows()) {
      sheet.insertRowsAfter(sheet.getMaxRows(), Math.max(500, last - sheet.getMaxRows()));
      ttStyleSheet_(sheet, entity);
    }
  }
  directInsert(entity, record) {
    const sheet = this.sheet(entity),
      row = this.lastRow(entity) + 1;
    this.ensureRows(entity, row);
    sheet.getRange(row, 1, 1, TT_SCHEMA_[entity].fields.length).setValues([this.encode(entity, record)]);
    record._row = row;
    this.memo[entity + ':' + record.id] = record;
    return record;
  }
}
function ttCell_(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number' && !Number.isFinite(value))
    ttFail_('INVALID_NUMBER', 'Número no finito.', 400, false);
  if (typeof value === 'object')
    ttFail_('INVALID_CELL', 'Los objetos deben serializarse como JSON.', 400, false);
  if (typeof value === 'string') {
    if (value.length > 45000) ttFail_('CELL_TOO_LARGE', 'Un campo supera el tamaño permitido.', 413, false);
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(value)) return "'" + value;
  }
  return value;
}
function ttRawRecord_(record) {
  if (!record) return null;
  const out = Object.assign({}, record);
  delete out._row;
  return out;
}
function ttNewRecord_(id, fields) {
  const now = ttNow_();
  return Object.assign({ id: id, created_at: now, updated_at: now, version: 1, deleted: false }, fields);
}
function ttEntity_(entity) {
  if (!Object.prototype.hasOwnProperty.call(TT_SCHEMA_, entity))
    ttFail_('INVALID_ENTITY', 'Entidad desconocida.', 400, false);
}

// ————— Unit of work + write-ahead journal. One operation, one immutable plan. —————
class TTTransaction_ {
  constructor(ctx) {
    this.ctx = ctx;
    this.repo = ctx.repo;
    this.staged = {};
    this.counter = 0;
  }
  id(prefix) {
    this.counter++;
    return prefix + '-' + ttDigest_(this.ctx.requestId + ':' + this.counter).slice(0, 24);
  }
  get(entity, id) {
    const entry = this.staged[entity + ':' + id];
    return entry ? entry.after : this.repo.get(entity, id);
  }
  require(entity, id) {
    const record = this.get(entity, id);
    if (!record || record.deleted) ttFail_('NOT_FOUND', 'No existe ' + entity + ' / ' + id + '.', 404, false);
    return record;
  }
  find(entity, field, value) {
    const rows = this.repo.find(entity, field, value);
    const map = {};
    rows.forEach(function (r) {
      map[r.id] = r;
    });
    Object.keys(this.staged).forEach(function (key) {
      const item = this.staged[key];
      if (item.entity === entity) {
        delete map[item.after.id];
        if (String(item.after[field]) === String(value)) map[item.after.id] = item.after;
      }
    }, this);
    return Object.keys(map)
      .map(function (id) {
        return map[id];
      })
      .filter(function (r) {
        return !r.deleted;
      });
  }
  save(entity, id, patch, expectedVersion, options) {
    options = options || {};
    ttEntity_(entity);
    const key = entity + ':' + id,
      stagedEntry = this.staged[key],
      original = stagedEntry ? stagedEntry.before : this.repo.get(entity, id),
      current = this.get(entity, id);
    if (current && !options.internal) {
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion !== Number(current.version))
        ttFail_(
          'VERSION_CONFLICT',
          'La versión de ' + entity + ' cambió. Lee el registro y vuelve a evaluar el cambio.',
          409,
          false,
        );
    }
    if (current && current.deleted && !options.restore)
      ttFail_('RECORD_ARCHIVED', 'El registro está archivado.', 409, false);
    const fields = TT_SCHEMA_[entity].fields;
    Object.keys(patch).forEach(function (field) {
      if (
        fields.indexOf(field) < 0 ||
        ['_row', 'id', 'created_at', 'version', 'updated_at'].indexOf(field) >= 0
      )
        ttFail_('INVALID_FIELD', 'Campo no permitido: ' + field, 400, false);
    });
    const after = Object.assign({}, current ? ttRawRecord_(current) : ttNewRecord_(id, {}), patch, {
      id: id,
      created_at: original ? original.created_at : this.ctx.now,
      updated_at: this.ctx.now,
      version: original ? Number(original.version) + 1 : 1,
    });
    this.staged[key] = {
      entity: entity,
      before: original ? ttRawRecord_(original) : null,
      beforeRow: stagedEntry ? stagedEntry.beforeRow : original ? original._row : null,
      after: after,
    };
    return after;
  }
}
function ttCommit_(ctx, data, hash) {
  const entries = Object.keys(ctx.tx.staged).map(function (k) {
    return ctx.tx.staged[k];
  });
  const next = {},
    plan = [],
    changes = [];
  const allocate = function (entity) {
    if (next[entity] === undefined) next[entity] = ctx.repo.lastRow(entity) + 1;
    return next[entity]++;
  };
  entries.forEach(function (entry) {
    const row = entry.beforeRow || allocate(entry.entity);
    const before = entry.before ? ctx.repo.encode(entry.entity, entry.before) : null,
      after = ctx.repo.encode(entry.entity, entry.after);
    plan.push({ entity: entry.entity, row: row, before: before, after: after });
    const changed = TT_SCHEMA_[entry.entity].fields
      .filter(function (k) {
        return !entry.before || entry.before[k] !== entry.after[k];
      })
      .filter(function (k) {
        return k !== 'updated_at' && k !== 'version';
      });
    changes.push({ entity: entry.entity, id: entry.after.id, version: entry.after.version });
    if (entry.entity !== 'tasks') {
      const eventRow = allocate('events');
      plan.push({
        entity: 'events',
        row: eventRow,
        before: null,
        after: ctx.repo.encode('events', {
          id: 'event-' + ctx.requestId + '-' + changes.length,
          seq: eventRow - 1,
          at: ctx.now,
          operation_id: ctx.requestId,
          entity: entry.entity,
          entity_id: entry.after.id,
          entity_version: entry.after.version,
          kind: entry.after.deleted ? 'archived' : entry.before ? 'updated' : 'created',
        }),
      });
    }
    plan.push({
      entity: 'audit',
      row: allocate('audit'),
      before: null,
      after: ctx.repo.encode('audit', {
        id: 'audit-' + ctx.requestId + '-' + changes.length,
        at: ctx.now,
        actor: ctx.actor,
        action: ctx.action,
        request_id: ctx.requestId,
        entity: entry.entity,
        entity_id: entry.after.id,
        changed_fields_json: JSON.stringify(changed),
      }),
    });
  });
  const result = Object.assign({}, data, {
    committed: true,
    changes: changes,
    server_cursor: (next.events || ctx.repo.sheet('events').getLastRow() + 1) - 2,
    cursor_epoch: PropertiesService.getScriptProperties().getProperty('TT_CURSOR_EPOCH'),
  });
  const serialized = JSON.stringify(plan),
    resultJSON = JSON.stringify(result);
  if (serialized.length > TT_BACKEND_.maxPlanChars || resultJSON.length > TT_BACKEND_.maxResultChars)
    ttFail_(
      'TRANSACTION_TOO_LARGE',
      'Divide esta operación en lotes más pequeños. No se escribió ningún dato de negocio.',
      413,
      false,
    );
  const operation = ctx.repo.directInsert('operations', {
    id: ctx.requestId,
    hash: hash,
    action: ctx.action,
    actor: ctx.actor,
    state: 'prepared',
    created_at: ctx.now,
    updated_at: ctx.now,
    plan_json: serialized,
    result_json: resultJSON,
    error_code: '',
  });
  SpreadsheetApp.flush(); // Durable journal BEFORE domain writes.
  ttApplyPlan_(ctx.repo, plan);
  ttFinishOperation_(ctx.repo, operation);
  return result;
}
function ttApplyPlan_(repo, plan) {
  // Validate EVERY row first. Replayed rows may already equal the after-image.
  const pending = [];
  plan.forEach(function (item) {
    repo.ensureRows(item.entity, item.row);
    const sheet = repo.sheet(item.entity),
      width = TT_SCHEMA_[item.entity].fields.length;
    const current = sheet.getRange(item.row, 1, 1, width).getValues()[0];
    const normalize = function (values) {
      return values.map(function (v) {
        return typeof v === 'string' && v.charAt(0) === "'" ? v.slice(1) : v;
      });
    };
    const same = function (a, b) {
      return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
    };
    if (same(current, item.after)) return;
    if (
      item.before
        ? !same(current, item.before)
        : current.some(function (v) {
            return v !== '';
          })
    )
      ttFail_(
        'RECOVERY_CONFLICT',
        'Un registro fue modificado fuera de la API. Revisa TT_OPERACIONES antes de continuar.',
        409,
        false,
      );
    pending.push(item);
  });
  pending.sort(function (a, b) {
    return a.entity.localeCompare(b.entity) || a.row - b.row;
  });
  let group = [];
  const flush = function () {
    if (!group.length) return;
    repo
      .sheet(group[0].entity)
      .getRange(group[0].row, 1, group.length, group[0].after.length)
      .setValues(
        group.map(function (p) {
          return p.after;
        }),
      );
    group = [];
  };
  pending.forEach(function (item) {
    if (group.length && (item.entity !== group[0].entity || item.row !== group[group.length - 1].row + 1))
      flush();
    group.push(item);
  });
  flush();
  SpreadsheetApp.flush();
}
function ttFinishOperation_(repo, operation) {
  const final = Object.assign({}, operation, {
    state: 'committed',
    updated_at: ttNow_(),
    plan_json: '',
    error_code: '',
  });
  repo
    .sheet('operations')
    .getRange(operation._row, 1, 1, TT_SCHEMA_.operations.fields.length)
    .setValues([repo.encode('operations', final)]);
  SpreadsheetApp.flush();
  repo.memo = {};
}
function ttRecover_(repo) {
  const sheet = repo.sheet('operations'),
    start = Math.max(2, sheet.getLastRow() - 49),
    count = sheet.getLastRow() - start + 1;
  if (count <= 0) return;
  const rows = sheet.getRange(start, 1, count, TT_SCHEMA_.operations.fields.length).getValues();
  rows.forEach(function (values, i) {
    const op = repo.decode('operations', values, start + i);
    if (op.state === 'prepared') {
      let plan;
      try {
        plan = JSON.parse(op.plan_json);
      } catch (ignore) {
        ttFail_('CORRUPT_JOURNAL', 'El diario de operaciones requiere revisión.', 503, false);
      }
      ttApplyPlan_(repo, plan);
      ttFinishOperation_(repo, op);
    }
  });
}

// ————— Validation primitives. All external data crosses these boundaries. —————
function ttAssertPlain_(value, label) {
  if (!value || Object.prototype.toString.call(value) !== '[object Object]')
    ttFail_('VALIDATION_ERROR', label + ' debe ser un objeto JSON.', 400, false);
  Object.keys(value).forEach(function (k) {
    if (['__proto__', 'constructor', 'prototype'].indexOf(k) >= 0)
      ttFail_('VALIDATION_ERROR', 'Clave no permitida.', 400, false);
  });
}
function ttString_(value, label, min, max, required) {
  if (value === undefined || value === null || value === '') {
    if (required) ttFail_('VALIDATION_ERROR', 'Falta ' + label + '.', 400, false);
    return '';
  }
  if (typeof value !== 'string') ttFail_('VALIDATION_ERROR', label + ' debe ser texto.', 400, false);
  const s = value.trim();
  if (s.length < (min || 0) || s.length > (max || 1000))
    ttFail_('VALIDATION_ERROR', 'Longitud no válida para ' + label + '.', 400, false);
  return s;
}
function ttId_(value, label, required) {
  const s = ttString_(value, label || 'id', 1, 120, required);
  if (s && !/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,119}$/.test(s))
    ttFail_('VALIDATION_ERROR', 'Identificador no válido: ' + label, 400, false);
  return s;
}
function ttInt_(value, label, min, max, required) {
  if (value === undefined || value === null || value === '') {
    if (required) ttFail_('VALIDATION_ERROR', 'Falta ' + label + '.', 400, false);
    return 0;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    ttFail_('VALIDATION_ERROR', label + ' debe ser entero entre ' + min + ' y ' + max + '.', 400, false);
  return value;
}
function ttMoney_(value, label, required) {
  return ttInt_(value, label, 0, 1000000000000, required);
}
function ttEnum_(value, allowed, label, required) {
  const s = ttString_(value, label, 0, 100, required);
  if (s && allowed.indexOf(s) < 0)
    ttFail_('VALIDATION_ERROR', 'Valor no permitido para ' + label + '.', 400, false);
  return s;
}
function ttDate_(value, label, required) {
  const s = ttString_(value, label, 0, 10, required);
  if (!s) return '';
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    !Number.isFinite(Date.parse(s + 'T12:00:00Z')) ||
    new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) !== s
  )
    ttFail_('VALIDATION_ERROR', label + ' requiere YYYY-MM-DD.', 400, false);
  return s;
}
function ttTimestamp_(value, label, required) {
  const s = ttString_(value, label, 0, 40, required);
  if (!s) return '';
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(s) ||
    !Number.isFinite(Date.parse(s))
  )
    ttFail_('VALIDATION_ERROR', label + ' requiere fecha ISO con zona horaria.', 400, false);
  return new Date(s).toISOString();
}
function ttBool_(value, label) {
  if (typeof value !== 'boolean') ttFail_('VALIDATION_ERROR', label + ' debe ser booleano.', 400, false);
  return value;
}
function ttEmail_(value) {
  const s = ttString_(value, 'email', 0, 180, false);
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
    ttFail_('VALIDATION_ERROR', 'Correo electrónico no válido.', 400, false);
  return s;
}
function ttPhone_(value) {
  const s = ttString_(value, 'phone', 0, 30, false);
  if (s && !/^\+[1-9][0-9]{7,14}$/.test(s))
    ttFail_(
      'VALIDATION_ERROR',
      'Usa teléfono internacional E.164, por ejemplo +573001234567. No se infiere el país.',
      400,
      false,
    );
  return s;
}
function ttURL_(value, label, required) {
  const s = ttString_(value, label, 0, 1800, required);
  if (s && !/^https:\/\/[a-z0-9.-]+(?::443)?(?:[/?#][^\s]*)?$/i.test(s))
    ttFail_('VALIDATION_ERROR', label + ' requiere URL HTTPS.', 400, false);
  return s;
}
function ttKeys_(payload, allowed) {
  Object.keys(payload).forEach(function (k) {
    if (allowed.indexOf(k) < 0) ttFail_('UNKNOWN_FIELD', 'Campo no permitido: ' + k, 400, false);
  });
}
function ttRequireAdmin_(ctx) {
  if (ctx.actor !== 'admin')
    ttFail_('FORBIDDEN', 'Esta acción requiere la credencial de administración.', 403, false);
}
function ttVersion_(payload) {
  return payload.expected_version;
}
function ttPublicRecord_(record) {
  return ttRawRecord_(record);
}

// ————— Explicit API surface. No dynamic evaluation or arbitrary sheet/range access. —————
const TT_READ_ACTIONS_ = [
  'mail.status',
  'system.describe',
  'system.health',
  'settings.get',
  'catalog.get',
  'catalog.admin',
  'availability.search',
  'availability.get',
  'dashboard.get',
  'records.get',
  'records.list',
  'identity.resolve',
  'sync.pull',
  'operations.get',
];
const TT_WRITE_ACTIONS_ = [
  'mail.reset',
  'mail.booking',
  'prospects.upsert',
  'prospects.session_contact',
  'customers.upsert',
  'requests.upsert',
  'conversations.upsert',
  'messages.append',
  'followups.upsert',
  'quotes.upsert',
  'quotes.accept',
  'bookings.create',
  'bookings.confirm',
  'bookings.transition',
  'bookings.cancel',
  'travelers.upsert',
  'services.upsert',
  'payments.record',
  'payments.void',
  'documents.upsert',
  'catalog.upsert',
  'catalog.manage',
  'settings.patch',
  'records.archive',
  'records.hide',
  'tasks.claim',
  'tasks.complete',
  'tasks.fail',
];
const TT_RECORD_ENTITIES_ = [
  'sections',
  'destinations',
  'policies',
  'trips',
  'departures',
  'fares',
  'inventory',
  'suppliers',
  'prospects',
  'customers',
  'requests',
  'conversations',
  'messages',
  'followups',
  'quotes',
  'quote_items',
  'bookings',
  'travelers',
  'services',
  'payments',
  'documents',
  'team',
];
function ttIsRead_(action) {
  return TT_READ_ACTIONS_.indexOf(action) >= 0;
}
function ttReadAction_(ctx, p) {
  const r = ctx.repo;
  switch (ctx.action) {
    case 'mail.status':
      return {available: MailApp.getRemainingDailyQuota()>0};
    case 'system.describe':
      return {
        version: TT_BACKEND_.version,
        timezone: TT_BACKEND_.timezone,
        read_actions: TT_READ_ACTIONS_,
        write_actions: TT_WRITE_ACTIONS_,
        schemas: TT_SCHEMA_,
        enums: TT_ENUMS_,
        money: 'integer minor units; COP 890000 pesos = 89000000',
        authentication: 'HMAC-SHA256; key never sent to the browser',
      };
    case 'system.health':
      return {
        ready: true,
        version: TT_BACKEND_.version,
        server_time: ctx.now,
        server_cursor: r.sheet('events').getLastRow() - 1,
        cursor_epoch: PropertiesService.getScriptProperties().getProperty('TT_CURSOR_EPOCH'),
      };
    case 'settings.get':
      ttRequireAdmin_(ctx);
      ttKeys_(p, []);
      return {
        records: r
          .page('config', 0, 200)
          .filter(function (row) {
            return !row.deleted;
          })
          .map(ttPublicRecord_),
      };
    case 'catalog.get': {
      ttKeys_(p, []);
      const config = {};
      r.page('config', 0, 200).forEach(function (row) {
        if (!row.deleted && row.id.indexOf('agency.') === 0)
          config[row.id.slice(7)] = JSON.parse(row.value_json);
      });
      const sandbox = ttConfig_(r, 'environment.mode', 'sandbox') === 'sandbox';
      return {
        agency: config,
        environment: sandbox ? 'sandbox' : 'production',
        sections: r
          .page('sections', 0, 50)
          .filter(function (s) {
            return s.active && !s.deleted;
          })
          .map(ttPublicRecord_),
        destinations: r
          .page('destinations', 0, 100)
          .filter(function (d) {
            return d.active && !d.deleted && r.find('trips', 'destination_id', d.id).some(function (trip) {
              return trip.active && !trip.deleted && ttCommercialPackage_(trip) && (sandbox || !trip.demo);
            });
          })
          .map(ttPublicRecord_),
      };
    }
    case 'catalog.admin':
      ttRequireAdmin_(ctx);
      ttKeys_(p,[]);
      return ttAdminCatalog_(ctx.repo);
    case 'dashboard.get':
      return ttDashboard_(ctx);
    case 'availability.search':
      return ttSearchAvailability_(ctx, p);
    case 'availability.get':
      ttKeys_(p, ['departure_id']);
      return ttAvailability_(ctx.repo, ttId_(p.departure_id, 'departure_id', true));
    case 'records.get': {
      ttKeys_(p, ['entity', 'id']);
      const entity = ttReadableEntity_(p.entity),
        record = r.get(entity, ttId_(p.id, 'id', true));
      if (!record || record.deleted) ttFail_('NOT_FOUND', 'Registro no encontrado.', 404, false);
      return { record: ttPublicRecord_(record) };
    }
    case 'records.list': {
      ttKeys_(p, ['entity', 'cursor', 'limit', 'filters', 'query', 'include_archived']);
      const entity = ttReadableEntity_(p.entity),
        cursor = ttInt_(p.cursor, 'cursor', 0, 10000000, false),
        limit = p.limit === undefined ? 25 : ttInt_(p.limit, 'limit', 1, TT_BACKEND_.maxPage, true),
        filters = p.filters || {};
      ttAssertPlain_(filters, 'filters');
      Object.keys(filters).forEach(function (k) {
        if (TT_SCHEMA_[entity].fields.indexOf(k) < 0 || typeof filters[k] === 'object')
          ttFail_('INVALID_FILTER', 'Filtro no permitido.', 400, false);
      });
      if (entity === 'prospects' && !p.query && !cursor && Object.keys(filters).length === 1 && filters.session_id) {
        const matches = r.find('prospects','session_id',filters.session_id).filter(function (row) {
          return !row.deleted;
        });
        return {records:matches.slice(0,limit).map(ttPublicRecord_),next_cursor:0,has_more:false,scan_limit:TT_BACKEND_.scanPage};
      }
      const q = ttString_(p.query, 'query', 0, 100, false).toLowerCase();
      if (q && entity === 'bookings' && /^tt-[a-f0-9]{10}$/.test(q) && !cursor && !Object.keys(filters).length) {
        const matches = r.find('bookings', 'reference', q.toUpperCase()).filter(function (row) {
          return p.include_archived || !row.deleted;
        });
        return {records:matches.slice(0,limit).map(ttPublicRecord_),next_cursor:0,has_more:false,scan_limit:TT_BACKEND_.scanPage};
      }
      const batch = r.page(entity, cursor, TT_BACKEND_.scanPage),
        records = [];
      let scanned = 0;
      for (let i = 0; i < batch.length; i++) {
        scanned++;
        const rec = batch[i];
        if (!rec.id) continue;
        if (!p.include_archived && rec.deleted) continue;
        if (
          Object.keys(filters).some(function (k) {
            return String(rec[k]) !== String(filters[k]);
          })
        )
          continue;
        if (
          q &&
          !TT_SCHEMA_[entity].fields.some(function (k) {
            return String(rec[k]).toLowerCase().indexOf(q) >= 0;
          })
        )
          continue;
        records.push(ttPublicRecord_(rec));
        if (records.length === limit) break;
      }
      const next = cursor + scanned;
      return {
        records: records,
        next_cursor: next,
        has_more: next < r.sheet(entity).getLastRow() - 1,
        scan_limit: TT_BACKEND_.scanPage,
      };
    }
    case 'identity.resolve': {
      ttKeys_(p, ['email', 'phone', 'document_type', 'document_number']);
      const fields = ttContact_(p);
      if (!fields.email_key && !fields.phone_key && !fields.document_key)
        ttFail_(
          'VALIDATION_ERROR',
          'Indica correo, teléfono E.164 o documento para identificar.',
          400,
          false,
        );
      const finder = {
        find: function (e, k, v) {
          return r.find(e, k, v).filter(function (rec) {
            return !rec.deleted;
          });
        },
      };
      const prospect = ttIdentity_(finder, 'prospects', fields),
        customer = ttIdentity_(finder, 'customers', fields);
      return {
        prospect: prospect ? { id: prospect.id, version: prospect.version } : null,
        customer: customer ? { id: customer.id, version: customer.version } : null,
      };
    }
    case 'sync.pull': {
      ttKeys_(p, ['cursor', 'cursor_epoch', 'limit', 'include_records', 'entities']);
      const cursor = ttInt_(p.cursor, 'cursor', 0, 10000000, false),
        epoch = PropertiesService.getScriptProperties().getProperty('TT_CURSOR_EPOCH');
      if (cursor > 0 && p.cursor_epoch !== epoch)
        ttFail_(
          'CURSOR_RESET',
          'El cursor pertenece a otra versión del registro de cambios. Repite la carga inicial.',
          409,
          false,
        );
      const highwater = r.sheet('events').getLastRow() - 1;
      if (cursor > highwater)
        ttFail_('INVALID_CURSOR', 'El cursor está por delante del servidor.', 409, false);
      const limit = p.limit === undefined ? 50 : ttInt_(p.limit, 'limit', 1, 100, true),
        entities = p.entities || TT_RECORD_ENTITIES_;
      if (
        !Array.isArray(entities) ||
        entities.some(function (e) {
          return TT_RECORD_ENTITIES_.indexOf(e) < 0;
        })
      )
        ttFail_('INVALID_ENTITY', 'Filtro de entidades no permitido.', 400, false);
      const batch = r.page('events', cursor, limit),
        events = batch
          .filter(function (e) {
            return entities.indexOf(e.entity) >= 0;
          })
          .map(ttPublicRecord_),
        records = [];
      if (p.include_records) {
        const seen = {};
        events.forEach(function (e) {
          const key = e.entity + ':' + e.entity_id;
          if (!seen[key]) {
            seen[key] = true;
            const row = r.get(e.entity, e.entity_id);
            if (row) records.push({ entity: e.entity, record: ttPublicRecord_(row) });
          }
        });
      }
      const next = batch.length ? Number(batch[batch.length - 1].seq) : cursor;
      return {
        events: events,
        records: records,
        next_cursor: next,
        cursor_epoch: epoch,
        has_more: next < highwater,
      };
    }
    case 'operations.get': {
      ttKeys_(p, ['request_id']);
      const op = r.get('operations', ttId_(p.request_id, 'request_id', true));
      if (!op) ttFail_('NOT_FOUND', 'Operación no encontrada.', 404, false);
      if (ctx.actor !== 'admin' && op.actor !== ctx.actor)
        ttFail_('FORBIDDEN', 'Operación no accesible para esta credencial.', 403, false);
      return {
        request_id: op.id,
        state: op.state,
        result: op.state === 'committed' ? JSON.parse(op.result_json) : null,
      };
    }
    default:
      ttFail_('UNKNOWN_ACTION', 'Acción no disponible.', 404, false);
  }
}
function ttReadableEntity_(value) {
  const entity = ttString_(value, 'entity', 1, 40, true);
  if (TT_RECORD_ENTITIES_.indexOf(entity) < 0)
    ttFail_('FORBIDDEN', 'Entidad no disponible por esta ruta.', 403, false);
  return entity;
}
function ttWriteAction_(ctx, p) {
  switch (ctx.action) {
    case 'mail.reset':
    case 'mail.booking':
      return ttMail_(ctx,p);
    case 'prospects.upsert':
      return ttSaveProspect_(ctx, p);
    case 'prospects.session_contact':
      return ttSaveSessionContact_(ctx,p);
    case 'customers.upsert':
      ttRequireAdmin_(ctx);
      return ttSaveCustomer_(ctx, p);
    case 'requests.upsert':
      return ttSaveRequest_(ctx, p);
    case 'conversations.upsert':
      return ttSaveConversation_(ctx, p);
    case 'messages.append':
      return ttAppendMessages_(ctx, p);
    case 'followups.upsert':
      return ttSaveFollowup_(ctx, p);
    case 'quotes.upsert':
      return ttSaveQuote_(ctx, p);
    case 'quotes.accept':
      return ttAcceptQuote_(ctx, p);
    case 'bookings.create':
      return ttCreateBooking_(ctx, p);
    case 'bookings.confirm':
      return ttConfirmBooking_(ctx, p);
    case 'bookings.transition':
      return ttTransitionBooking_(ctx, p);
    case 'bookings.cancel':
      return ttCancelBooking_(ctx, p);
    case 'travelers.upsert':
      return ttSaveTraveler_(ctx, p);
    case 'services.upsert':
      return ttSaveService_(ctx, p);
    case 'payments.record':
      return ttRecordPayment_(ctx, p);
    case 'payments.void':
      ttRequireAdmin_(ctx);
      return ttVoidPayment_(ctx, p);
    case 'documents.upsert':
      return ttSaveDocument_(ctx, p);
    case 'catalog.upsert':
      ttRequireAdmin_(ctx);
      return ttSaveCatalog_(ctx, p);
    case 'catalog.manage':
      ttRequireAdmin_(ctx);
      return ttManageCatalog_(ctx,p);
    case 'settings.patch':
      ttRequireAdmin_(ctx);
      return ttPatchSettings_(ctx, p);
    case 'records.archive':
      ttRequireAdmin_(ctx);
      return ttArchive_(ctx, p);
    case 'records.hide':
      ttRequireAdmin_(ctx);
      return ttHide_(ctx,p);
    case 'tasks.claim':
      return ttClaimTasks_(ctx, p);
    case 'tasks.complete':
      return ttFinishTask_(ctx, p, false);
    case 'tasks.fail':
      return ttFinishTask_(ctx, p, true);
    default:
      ttFail_('UNKNOWN_ACTION', 'Acción no disponible.', 404, false);
  }
}
function ttDashboard_(ctx) {
  const cursor = ctx.repo.sheet('events').getLastRow() - 1,
    key = 'dashboard:' + cursor,
    cache = CacheService.getScriptCache(),
    cached = cache.get(key);
  if (cached) return JSON.parse(cached);
  const out = {
    prospects: {},
    requests: {},
    bookings: {},
    followups: {},
    customers: 0,
    money_by_currency: {},
    server_cursor: cursor,
  };
  ['prospects', 'requests', 'bookings', 'followups', 'customers', 'payments'].forEach(function (entity) {
    const count = ctx.repo.sheet(entity).getLastRow() - 1;
    if (count > 25000)
      ttFail_(
        'AGGREGATE_LIMIT',
        'Este volumen requiere indicadores materializados o migración de almacenamiento.',
        503,
        false,
      );
    const rows = ctx.repo.page(entity, 0, count).filter(function (r) {
      return !r.deleted;
    });
    if (entity === 'customers') out.customers = rows.length;
    else if (entity === 'payments') {
      rows
        .filter(function (p) {
          return p.status === 'posted';
        })
        .forEach(function (p) {
          if (!out.money_by_currency[p.currency])
            out.money_by_currency[p.currency] = { received_minor: 0, refunded_minor: 0, net_minor: 0 };
          const m = out.money_by_currency[p.currency];
          m[p.kind === 'refund' ? 'refunded_minor' : 'received_minor'] += Number(p.amount_minor);
          m.net_minor = m.received_minor - m.refunded_minor;
        });
    } else
      rows.forEach(function (r) {
        out[entity][r.status] = (out[entity][r.status] || 0) + 1;
      });
  });
  const raw = JSON.stringify(out);
  if (raw.length < 90000) cache.put(key, raw, 30);
  return out;
}

// ————— Prospects and clients: deterministic identity, no name-only merges. —————
function ttContact_(p) {
  const out = {};
  ['name', 'city', 'source'].forEach(function (k) {
    if (p[k] !== undefined) out[k] = ttString_(p[k], k, 0, k === 'name' ? 150 : 120, false);
  });
  if (p.email !== undefined) {
    out.email = ttEmail_(p.email);
    out.email_key = out.email.toLowerCase();
  }
  if (p.phone !== undefined) {
    out.phone = ttPhone_(p.phone);
    out.phone_key = out.phone;
  }
  if (p.document_type !== undefined)
    out.document_type = ttEnum_(
      p.document_type,
      ['CC', 'CE', 'TI', 'RC', 'PASSPORT', 'OTHER'],
      'document_type',
      false,
    );
  if (p.document_number !== undefined) {
    out.document_number = ttString_(p.document_number, 'document_number', 0, 40, false);
    if (out.document_number && !/^[A-Za-z0-9 .-]+$/.test(out.document_number))
      ttFail_('VALIDATION_ERROR', 'Documento no válido.', 400, false);
    if (out.document_number && !out.document_type)
      ttFail_('VALIDATION_ERROR', 'Indica document_type junto con document_number.', 400, false);
    out.document_key = out.document_number
      ? out.document_type + ':' + out.document_number.replace(/[^a-z0-9]/gi, '').toUpperCase()
      : '';
  }
  if (p.consent_at !== undefined) out.consent_at = ttTimestamp_(p.consent_at, 'consent_at', false);
  if (p.consent_reference !== undefined)
    out.consent_reference = ttString_(p.consent_reference, 'consent_reference', 0, 300, false);
  if (out.consent_at && !out.consent_reference)
    ttFail_(
      'VALIDATION_ERROR',
      'Indica evidencia de consentimiento; no se presume autorización.',
      400,
      false,
    );
  if (p.notes !== undefined) out.notes = ttString_(p.notes, 'notes', 0, 2500, false);
  return out;
}
function ttIdentity_(repo, entity, fields, excludeId) {
  const matches = {};
  ['email_key', 'phone_key', 'document_key'].forEach(function (key) {
    if (fields[key])
      repo.find(entity, key, fields[key]).forEach(function (r) {
        if (r.id !== excludeId) matches[r.id] = r;
      });
  });
  const ids = Object.keys(matches);
  if (ids.length > 1)
    ttFail_(
      'IDENTITY_CONFLICT',
      'Los datos de contacto coinciden con personas distintas. Requiere revisión; no se fusionaron registros.',
      409,
      false,
    );
  return ids.length ? matches[ids[0]] : null;
}
function ttScopeContact_(fields, session, current) {
  const inherited = current && ['email_key','phone_key','document_key'].map(function (key) {
    return String(current[key] || '').match(/^(session:[a-f0-9]{20}:)/);
  }).find(Boolean);
  const prefix = inherited ? inherited[1] : session ? 'session:' + ttDigest_(session).slice(0,20) + ':' : '';
  if (prefix) ['email_key','phone_key','document_key'].forEach(function (key) {
    if (fields[key]) fields[key] = prefix + fields[key];
  });
}
function ttSaveSessionContact_(ctx,p) {
  ttKeys_(p,['id','session_id','section','name','email','phone','source','consent_at','consent_reference']);
  const session=ttId_(p.session_id,'session_id',true),id=ttId_(p.id,'id',true);
  if(!/^web-[a-f0-9]{36}$/.test(session))
    ttFail_('INVALID_CONTEXT','Falta una sesión comercial válida.',400,false);
  const owned=ctx.tx.get('prospects',id);
  if(owned&&owned.session_id!==session)
    ttFail_('IDENTITY_CONFLICT','El prospecto pertenece a otra sesión.',409,false);
  const current=owned||ctx.tx.find('prospects','session_id',session)[0];
  const payload=Object.assign({},p,current?{id:current.id,expected_version:Number(current.version)}:{});
  try{return ttSaveProspect_(ctx,payload);}
  catch(error){
    if(error.ttCode!=='IDENTITY_CONFLICT')throw error;
    return ttSaveProspect_(ctx,Object.assign({},payload,{isolate_contact:true}));
  }
}
function ttSaveProspect_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'name',
    'email',
    'phone',
    'document_type',
    'document_number',
    'city',
    'source',
    'session_id',
    'isolate_contact',
    'section',
    'status',
    'budget_minor',
    'currency',
    'assigned_to',
    'consent_at',
    'consent_reference',
    'last_contact_at',
    'next_followup_at',
    'notes',
  ]);
  const fields = ttContact_(p), requested = ttId_(p.id, 'id', false);
  const existing = requested && ctx.tx.get('prospects', requested);
  const session = p.isolate_contact === true ? ttId_(p.session_id,'session_id',true) : '';
  if (session && existing && existing.session_id !== session)
    ttFail_('IDENTITY_CONFLICT','El prospecto pertenece a otra sesión.',409,false);
  ttScopeContact_(fields,session,existing);
  const identity = ttIdentity_(ctx.tx,'prospects',fields);
  if (requested && identity && identity.id !== requested)
    ttFail_('IDENTITY_CONFLICT', 'Ya existe un prospecto con esos datos. Usa su ID y versión.', 409, false);
  let current = requested ? ctx.tx.get('prospects', requested) : identity;
  if (!current && p.session_id) {
    const matches = ctx.tx.find('prospects', 'session_id', ttId_(p.session_id, 'session_id', true));
    if (matches.length > 1)
      ttFail_('IDENTITY_CONFLICT', 'La sesión tiene más de un prospecto; indica su ID.', 409, false);
    current = matches[0] || null;
    if (requested && current && requested !== current.id)
      ttFail_('IDENTITY_CONFLICT', 'Esta sesión ya tiene otro prospecto.', 409, false);
  }
  if (!current) {
    fields.status = 'new';
    fields.section = ttEnum_(p.section || 'inspiration', TT_BACKEND_.sections, 'section', true);
    fields.source = fields.source || 'web';
    fields.currency = p.currency || 'COP';
  }
  if (p.session_id !== undefined) fields.session_id = ttId_(p.session_id, 'session_id', false);
  if (p.section !== undefined) fields.section = ttEnum_(p.section, TT_BACKEND_.sections, 'section', true);
  if (p.status !== undefined) {
    fields.status = ttEnum_(p.status, TT_ENUMS_['prospects.status'], 'status', true);
    if (fields.status === 'won' && (!current || current.status !== 'won'))
      ttFail_('INVALID_TRANSITION', 'El prospecto pasa a won al confirmar una reserva.', 409, false);
    if (current && current.status === 'won' && fields.status !== 'won')
      ttFail_('INVALID_TRANSITION', 'Un prospecto convertido no vuelve a una etapa anterior.', 409, false);
  }
  if (p.budget_minor !== undefined) fields.budget_minor = ttMoney_(p.budget_minor, 'budget_minor', true);
  if (p.currency !== undefined)
    fields.currency = ttEnum_(p.currency, TT_BACKEND_.currencies, 'currency', true);
  if (p.assigned_to !== undefined) fields.assigned_to = ttTeamReference_(ctx, p.assigned_to);
  ['last_contact_at', 'next_followup_at'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttTimestamp_(p[k], k, false);
  });
  if (!current && !fields.email_key && !fields.phone_key && !fields.document_key && !fields.session_id)
    ttFail_('VALIDATION_ERROR', 'Un prospecto requiere contacto o identificador de sesión.', 400, false);
  const row = ctx.tx.save(
    'prospects',
    current ? current.id : requested || ctx.tx.id('prospect'),
    fields,
    ttVersion_(p),
  );
  return { prospect_id: row.id, version: row.version };
}
function ttSaveCustomer_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'prospect_id',
    'name',
    'email',
    'phone',
    'document_type',
    'document_number',
    'city',
    'source',
    'consent_at',
    'consent_reference',
    'notes',
  ]);
  const fields = ttContact_(p), id = ttId_(p.id, 'id', false);
  ttScopeContact_(fields,'',id && ctx.tx.get('customers',id));
  const identity = ttIdentity_(ctx.tx,'customers',fields);
  if (id && identity && id !== identity.id)
    ttFail_('IDENTITY_CONFLICT', 'El contacto ya pertenece a otro cliente.', 409, false);
  const current = id ? ctx.tx.get('customers', id) : identity;
  if (!current) {
    if (!fields.name) ttFail_('VALIDATION_ERROR', 'El cliente requiere nombre.', 400, false);
    if (!fields.email_key && !fields.phone_key && !fields.document_key)
      ttFail_('VALIDATION_ERROR', 'El cliente requiere un identificador de contacto.', 400, false);
  }
  if (p.prospect_id) {
    ctx.tx.require('prospects', p.prospect_id);
    fields.prospect_id = p.prospect_id;
  }
  const row = ctx.tx.save(
    'customers',
    current ? current.id : id || ctx.tx.id('customer'),
    fields,
    ttVersion_(p),
  );
  return { customer_id: row.id, version: row.version };
}
function ttTeamReference_(ctx, value) {
  const id = ttId_(value, 'assigned_to', false);
  if (id) {
    const member = ctx.tx.require('team', id);
    if (!member.active) ttFail_('VALIDATION_ERROR', 'El integrante no está activo.', 400, false);
  }
  return id;
}
function ttPartyReferences_(ctx, p, current) {
  const fields = {};
  ['prospect_id', 'customer_id'].forEach(function (k) {
    if (p[k] !== undefined) {
      const id = ttId_(p[k], k, false);
      if (id) ctx.tx.require(k === 'prospect_id' ? 'prospects' : 'customers', id);
      fields[k] = id;
    }
  });
  const combined = Object.assign({}, current || {}, fields);
  if (!combined.prospect_id && !combined.customer_id)
    ttFail_('VALIDATION_ERROR', 'Se requiere prospect_id o customer_id.', 400, false);
  if (combined.prospect_id && combined.customer_id) {
    const prospect = ctx.tx.require('prospects', combined.prospect_id);
    if (prospect.customer_id && prospect.customer_id !== combined.customer_id)
      ttFail_('IDENTITY_CONFLICT', 'El prospecto está vinculado a otro cliente.', 409, false);
  }
  return fields;
}
function ttTripFields_(p) {
  const fields = {};
  ['destination', 'origin'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttString_(p[k], k, 0, 200, false);
  });
  if (p.section !== undefined) fields.section = ttEnum_(p.section, TT_BACKEND_.sections, 'section', true);
  ['departure_date', 'return_date'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttDate_(p[k], k, false);
  });
  if (p.currency !== undefined)
    fields.currency = ttEnum_(p.currency, TT_BACKEND_.currencies, 'currency', true);
  if (p.notes !== undefined) fields.notes = ttString_(p.notes, 'notes', 0, 2500, false);
  return fields;
}
function ttCheckTripDates_(record) {
  if (record.return_date && record.departure_date && record.return_date < record.departure_date)
    ttFail_('VALIDATION_ERROR', 'El regreso no puede ser anterior a la salida.', 400, false);
}
function ttSaveRequest_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'prospect_id',
    'customer_id',
    'session_id',
    'conversation_id',
    'section',
    'destination',
    'origin',
    'departure_date',
    'return_date',
    'adults',
    'children',
    'budget_minor',
    'currency',
    'status',
    'assigned_to',
    'notes',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('request');
  ttRequireOpenRequest_(ctx.repo,id);
  const old = ctx.tx.get('requests', id),
    fields = Object.assign({}, ttPartyReferences_(ctx, p, old), ttTripFields_(p));
  if (!old) {
    fields.status = 'new';
    fields.currency = fields.currency || 'COP';
    fields.adults = 1;
    fields.children = 0;
    fields.section = fields.section || 'inspiration';
  }
  ['adults', 'children'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttInt_(p[k], k, k === 'adults' ? 1 : 0, 100, true);
  });
  if (p.budget_minor !== undefined) fields.budget_minor = ttMoney_(p.budget_minor, 'budget_minor', true);
  if (p.session_id !== undefined) fields.session_id = ttId_(p.session_id, 'session_id', false);
  if (p.conversation_id !== undefined) {
    fields.conversation_id = ttId_(p.conversation_id, 'conversation_id', false);
    if (fields.conversation_id) {
      const conv = ctx.tx.require('conversations', fields.conversation_id);
      if (fields.section && fields.section !== conv.section)
        ttFail_(
          'CONTEXT_CONFLICT',
          'La solicitud y la conversación pertenecen a secciones diferentes.',
          409,
          false,
        );
    }
  }
  if (p.status !== undefined) {
    fields.status = ttEnum_(p.status, TT_ENUMS_['requests.status'], 'status', true);
    if (fields.status === 'booked' && (!old || !old.booking_id))
      ttFail_('INVALID_TRANSITION', 'booked se asigna al confirmar una reserva.', 409, false);
  }
  if (p.assigned_to !== undefined) fields.assigned_to = ttTeamReference_(ctx, p.assigned_to);
  ttCheckTripDates_(Object.assign({}, old || {}, fields));
  const row = ctx.tx.save('requests', id, fields, ttVersion_(p));
  return { request_id: row.id, version: row.version };
}

// ————— Conversations remain bound to their original section. —————
function ttSaveConversation_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'prospect_id',
    'customer_id',
    'session_id',
    'section',
    'channel',
    'status',
    'assigned_to',
    'summary',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('conversation'),
    old = ctx.tx.get('conversations', id),
    fields = {};
  if (!old) {
    fields.section = ttEnum_(p.section, TT_BACKEND_.sections, 'section', true);
    fields.session_id = ttId_(p.session_id, 'session_id', true);
    fields.channel = ttEnum_(
      p.channel || 'web',
      ['web', 'whatsapp', 'email', 'phone', 'other'],
      'channel',
      true,
    );
    fields.status = 'open';
    fields.message_count = 0;
  }
  if (old && p.section !== undefined && p.section !== old.section)
    ttFail_('CONTEXT_CONFLICT', 'Crea otra conversación para cambiar de sección.', 409, false);
  if (old && p.session_id !== undefined && p.session_id !== old.session_id)
    ttFail_('CONTEXT_CONFLICT', 'No se puede cambiar la sesión de una conversación.', 409, false);
  ['prospect_id', 'customer_id'].forEach(function (k) {
    if (p[k] !== undefined) {
      fields[k] = ttId_(p[k], k, false);
      if (fields[k]) ctx.tx.require(k === 'prospect_id' ? 'prospects' : 'customers', fields[k]);
    }
  });
  if (p.status !== undefined)
    fields.status = ttEnum_(p.status, TT_ENUMS_['conversations.status'], 'status', true);
  if (p.assigned_to !== undefined) fields.assigned_to = ttTeamReference_(ctx, p.assigned_to);
  if (p.summary !== undefined) fields.summary = ttString_(p.summary, 'summary', 0, 4000, false);
  const row = ctx.tx.save('conversations', id, fields, ttVersion_(p));
  return { conversation_id: row.id, version: row.version };
}
function ttAppendMessages_(ctx, p) {
  ttKeys_(p, ['conversation_id', 'section', 'messages']);
  const conv = ctx.tx.require('conversations', ttId_(p.conversation_id, 'conversation_id', true));
  if (p.section !== conv.section)
    ttFail_('CONTEXT_CONFLICT', 'La sección enviada no corresponde a esta conversación.', 409, false);
  if (!Array.isArray(p.messages) || p.messages.length < 1 || p.messages.length > 12)
    ttFail_('VALIDATION_ERROR', 'Envía entre 1 y 12 mensajes por operación.', 400, false);
  let inserted = 0;
  const ids = [];
  let last = conv.last_message_at || '';
  p.messages.forEach(function (m) {
    ttAssertPlain_(m, 'message');
    ttKeys_(m, ['external_id', 'role', 'content', 'sent_at', 'metadata']);
    const external = ttId_(m.external_id, 'external_id', true),
      id = 'message-' + ttDigest_(conv.id + ':' + external).slice(0, 32),
      role = ttEnum_(m.role, TT_ENUMS_['messages.role'], 'role', true),
      content = ttString_(m.content, 'content', 1, 6000, true),
      at = ttTimestamp_(m.sent_at || ctx.now, 'sent_at', true);
    if (Date.parse(at) > Date.now() + 300000)
      ttFail_('VALIDATION_ERROR', 'sent_at está en el futuro.', 400, false);
    const existing = ctx.tx.get('messages', id);
    if (existing) {
      if (existing.content !== content || existing.role !== role)
        ttFail_('MESSAGE_ID_REUSED', 'El ID de mensaje ya contiene otro contenido.', 409, false);
      ids.push(id);
      return;
    }
    const meta = m.metadata || {};
    ttAssertPlain_(meta, 'metadata');
    const metadata = JSON.stringify(meta);
    if (metadata.length > 2000) ttFail_('VALIDATION_ERROR', 'Metadata demasiado extensa.', 400, false);
    ctx.tx.save(
      'messages',
      id,
      {
        conversation_id: conv.id,
        external_id: external,
        role: role,
        content: content,
        sent_at: at,
        metadata_json: metadata,
      },
      undefined,
    );
    inserted++;
    ids.push(id);
    if (at > last) last = at;
  });
  if (inserted)
    ctx.tx.save(
      'conversations',
      conv.id,
      {
        message_count: Number(conv.message_count || 0) + inserted,
        last_message_at: last,
        status: conv.status === 'archived' ? 'archived' : 'open',
      },
      undefined,
      { internal: true },
    );
  return { conversation_id: conv.id, message_ids: ids, inserted: inserted };
}

// ————— Follow-ups are durable tasks; the workflow decides whether/how to send. —————
function ttSaveFollowup_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'prospect_id',
    'customer_id',
    'request_id',
    'conversation_id',
    'due_at',
    'channel',
    'status',
    'assigned_to',
    'purpose',
    'result',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('followup'),
    old = ctx.tx.get('followups', id),
    fields = ttPartyReferences_(ctx, p, old);
  if (!old) {
    fields.status = 'pending';
    fields.channel = ttConfig_(ctx.repo, 'followup.default_channel', 'chat');
    fields.due_at = ttTimestamp_(p.due_at, 'due_at', true);
  }
  if (p.due_at !== undefined) fields.due_at = ttTimestamp_(p.due_at, 'due_at', true);
  if (p.channel !== undefined)
    fields.channel = ttEnum_(p.channel, ['chat', 'whatsapp', 'email', 'phone', 'other'], 'channel', true);
  if (p.status !== undefined)
    fields.status = ttEnum_(p.status, TT_ENUMS_['followups.status'], 'status', true);
  if (p.assigned_to !== undefined) fields.assigned_to = ttTeamReference_(ctx, p.assigned_to);
  ['request_id', 'conversation_id'].forEach(function (k) {
    if (p[k] !== undefined) {
      fields[k] = ttId_(p[k], k, false);
      if (fields[k]) ctx.tx.require(k === 'request_id' ? 'requests' : 'conversations', fields[k]);
    }
  });
  if (p.purpose !== undefined) fields.purpose = ttString_(p.purpose, 'purpose', 0, 1500, false);
  if (p.result !== undefined) fields.result = ttString_(p.result, 'result', 0, 1500, false);
  if (fields.status === 'completed') fields.completed_at = ctx.now;
  fields.task_id = old && old.task_id ? old.task_id : 'task-' + ttDigest_('followup:' + id).slice(0, 24);
  const row = ctx.tx.save('followups', id, fields, ttVersion_(p)),
    task = ctx.tx.get('tasks', row.task_id);
  if (task && task.status === 'leased' && row.status === 'pending')
    ttFail_(
      'TASK_LEASED',
      'El workflow está atendiendo este seguimiento. Reintenta tras liberar la tarea.',
      409,
      true,
    );
  ctx.tx.save(
    'tasks',
    row.task_id,
    {
      kind: 'followup.due',
      entity: 'followups',
      entity_id: row.id,
      available_at: row.due_at,
      status: row.status === 'pending' ? (row.due_at <= ctx.now ? 'ready' : 'scheduled') : 'cancelled',
      attempts: 0,
      max_attempts: ttConfig_(ctx.repo, 'tasks.max_attempts', 8),
      worker_id: '',
      lease_token: '',
      lease_until: '',
      last_error: '',
      result_json: '',
    },
    undefined,
    { internal: true },
  );
  return { followup_id: row.id, task_id: row.task_id, version: row.version };
}

// ————— Colombian agency examples. These are fixtures, never live offers. —————
function ttFutureDate_(days) {
  return Utilities.formatDate(new Date(Date.now() + days * 86400000), TT_BACKEND_.timezone, 'yyyy-MM-dd');
}
const TT_COMMERCIAL_DEMOS_ = [
  ['P001', 'S001', 'Cartagena de Indias', 'Cartagena Caribe y Playas', 4, 3, 'Hotel Caribe Demo', 'Hotel turístico con piscina', 'Bus turístico ida y regreso', 'Desayunos, almuerzos y cenas', 'Centro histórico; Torre del Reloj; Castillo de San Felipe; Playa Blanca; recorrido panorámico', 950000, '2027-01-15', '06:00', 40, 'assets/cartagena.jpg'],
  ['P002', 'S002', 'Santa Marta', 'Santa Marta Sol y Naturaleza', 4, 3, 'Hotel Bahía Demo', 'Hotel turístico', 'Bus turístico ida y regreso', 'Desayunos, almuerzos y cenas', 'El Rodadero; Playa Blanca; centro histórico; Taganga; recorrido panorámico', 890000, '2027-01-22', '05:30', 35, 'assets/beach.jpg'],
  ['P003', 'S003', 'San Andrés Islas', 'San Andrés Experiencia Caribe', 5, 4, 'Hotel Coral Demo', 'Hotel turístico', 'Transporte aéreo ida y regreso', 'Desayunos y cenas', 'Bahía; Johnny Cay; Acuario; vuelta a la isla; playas principales', 1850000, '2027-01-29', '08:00', 20, 'assets/caribe.jpg'],
  ['P004', 'S004', 'Eje Cafetero', 'Eje Cafetero Naturaleza y Aventura', 4, 3, 'Hotel Montaña Demo', 'Hotel campestre', 'Bus turístico ida y regreso', 'Desayunos, almuerzos y cenas', 'Parque del Café; Salento; Valle de Cocora; Filandia; experiencia cafetera', 1100000, '2027-02-05', '05:00', 30, ''],
  ['P005', 'S005', 'Medellín y Guatapé', 'Medellín y Encanto de Guatapé', 3, 2, 'Hotel Urbano Demo', 'Hotel turístico', 'Bus turístico ida y regreso', 'Desayunos y almuerzos', 'Piedra del Peñol; Guatapé; Zócalos; recorrido panorámico por Medellín; lugares turísticos programados', 780000, '2027-02-12', '06:00', 35, ''],
];

function ttSeedAgencyExamples_(repo) {
  const insert = function (entity, id, fields) {
    if (!repo.get(entity, id)) repo.directInsert(entity, ttNewRecord_(id, fields));
  };
  TT_COMMERCIAL_DEMOS_.forEach(function (item) {
    const [packageId, departureId, destination, name, days, nights, hotel, category, transport, meals, activities, cop, date, time, capacity, image] = item;
    const destinationId = 'DEST-' + packageId, policyId = 'POL-' + packageId;
    insert('destinations', destinationId, {
      name: destination, country: 'Colombia', section: 'national', description: name,
      image_url: image, duration: days + ' días / ' + nights + ' noches', currency: 'COP', active: true,
    });
    insert('policies', policyId, {
      name: 'Condiciones DEMO · ' + destination, policy_version: 'DEMO-2027-01',
      price_basis: 'Tarifa de demostración por pasajero en COP.',
      accommodation: hotel + ' · ' + category, meals: meals, transport: transport,
      includes: 'Alojamiento, transporte, alimentación indicada y actividades programadas.',
      excludes: 'Gastos personales y servicios ajenos a las inclusiones indicadas.',
      required_documents: 'La agencia verificará los requisitos antes de operar una salida validada.',
      child_policy: 'Tarifa DEMO de 2 a 11 años con un adulto. Menores de 2 requieren revisión.',
      payment_terms: 'Esta prueba no genera cobros. La agencia debe publicar las condiciones vigentes antes de comercializar.',
      changes: 'Solicita los cambios al equipo de Turismo Tropical.',
      cancellation: 'El equipo de la agencia revisa la solicitud de cancelación.',
      withdrawal_and_refunds: 'La agencia gestiona las cancelaciones y determina las condiciones aplicables.',
      privacy_notice: 'Solicitar únicamente los datos necesarios con autorización del titular.',
      disclaimer: 'DEMO / EJEMPLO. No constituye una oferta real ni una contratación con proveedores.',
      demo: true, active: true,
    });
    insert('trips', packageId, {
      name: name, destination_id: destinationId, section: 'national', country: 'Colombia', days: days, nights: nights,
      description: name + ' · DEMO', itinerary_json: JSON.stringify(activities.split('; ').map(function (activity) {
        return {activity: activity};
      })),
      policy_id: policyId, image_url: image, demo: true, active: true, passenger_names_required: true,
    });
    insert('departures', departureId, {
      trip_id: packageId, origin: 'Por confirmar', departure_date: date, departure_time: time,
      meeting_point: 'Terminal de transporte (ubicación por confirmar).',
      return_date: new Date(Date.parse(date) + (days - 1) * 86400000).toISOString().slice(0, 10),
      capacity: capacity, seats_held: 0, seats_reserved: 0, status: 'available', currency: 'COP', demo: true,
    });
    [
      ['ADULTO', 'adult', 12, 130, 2, 'double_or_triple'],
      ['NINO', 'child', 2, 11, 1, 'double_or_triple'],
      ['INDIVIDUAL', 'adult', 12, 130, 1, 'single'],
    ].forEach(function (fare) {
      const [code, type, min, max, party, accommodation] = fare;
      insert('fares', departureId + '-' + code, {
        departure_id: departureId, code: code, category: type, label: code + ' · DEMO', amount_minor: cop * 100,
        currency: 'COP', min_age: min, max_age: max, min_party: party, accommodation: accommodation, active: true, demo: true,
      });
    });
  });
}

function ttCommercialPackage_(trip) {
  return !trip.demo || /^PLAN-[a-z0-9-]+$/i.test(trip.id) || TT_COMMERCIAL_DEMOS_.some(function (item) { return item[0] === trip.id; });
}
function ttCatalogRows_(repo,entity) {
  const rows=[],size=TT_BACKEND_.scanPage,last=repo.lastRow(entity)-1;
  for(let cursor=0;cursor<last;cursor+=size) {
    repo.page(entity,cursor,size).forEach(function (row) { if(row.id&&!row.deleted)rows.push(row); });
  }
  return rows;
}
function ttAdminCatalog_(repo) {
  const destinations=new Map(ttCatalogRows_(repo,'destinations').map(function (row) { return [row.id,ttPublicRecord_(row)]; }));
  const policies=new Map(ttCatalogRows_(repo,'policies').map(function (row) { return [row.id,ttPublicRecord_(row)]; }));
  const groupedFares=new Map();
  ttCatalogRows_(repo,'fares').forEach(function (fare) {
    if(!groupedFares.has(fare.departure_id))groupedFares.set(fare.departure_id,[]);
    groupedFares.get(fare.departure_id).push(ttPublicRecord_(fare));
  });
  const departures=new Map();
  ttCatalogRows_(repo,'departures').sort(function (a,b) {
    return String(a.departure_date).localeCompare(String(b.departure_date));
  }).forEach(function (row) {
    if(!departures.has(row.trip_id))departures.set(row.trip_id,[]);
    departures.get(row.trip_id).push({departure:ttPublicRecord_(row),fares:groupedFares.get(row.id)||[]});
  });
  return {destinations:Array.from(destinations.values()),packages:ttCatalogRows_(repo,'trips').map(function (trip) {
    return {trip:ttPublicRecord_(trip),destination:destinations.get(trip.destination_id)||null,
      policy:policies.get(trip.policy_id)||null,departures:departures.get(trip.id)||[]};
  })};
}

function ttManageCatalog_(ctx,p) {
  ttKeys_(p,['entity','record','expected_version','copy_from']);
  const entity=ttEnum_(p.entity,['trips','destinations','policies','departures','fares'],'entity',true);
  ttAssertPlain_(p.record,'record');
  const input=p.record;
  const id=ttId_(input.id,'id',true);
  const save=function (kind,record,version) {
    ttSaveCatalog_(ctx,{entity:kind,record:record,expected_version:version});
    return ttPublicRecord_(ctx.tx.require(kind,record.id));
  };
  if(!p.copy_from) return {entity:entity,record:save(entity,input,p.expected_version)};
  const source=ctx.tx.require(entity,ttId_(p.copy_from,'copy_from',true));
  if(ctx.tx.get(entity,id))ttFail_('ID_EXISTS','Ya existe un registro con esta referencia.',409,false);
  const copy=function (row) {
    return Object.fromEntries(Object.entries(ttPublicRecord_(row)).filter(function (pair) {
      return TT_COMMON_.indexOf(pair[0])<0&&pair[1]!=='';
    }));
  };
  if(entity==='trips'){
    if(!/^PLAN-[a-z0-9-]+$/i.test(id))ttFail_('INVALID_ID','Referencia de plan inválida.',400,false);
    const place=ctx.tx.require('destinations',source.destination_id);
    const policy=ctx.tx.require('policies',source.policy_id);
    const destination=save('destinations',Object.assign(copy(place),{id:'DEST-'+id}));
    const terms=save('policies',Object.assign(copy(policy),{id:'COND-'+id}));
    const trip=save(entity,Object.assign(copy(source),input,{id:id,destination_id:destination.id,policy_id:terms.id,active:false}));
    return {entity:entity,package:{trip:trip,destination:destination,policy:terms,departures:[]}};
  }
  if(entity==='departures'){
    const trip=ctx.tx.require('trips',ttId_(input.trip_id||source.trip_id,'trip_id',true));
    const original=copy(source);
    ['seats_held','seats_reserved','sales_close_at'].forEach(function (key) {delete original[key];});
    const departure=save(entity,Object.assign(original,input,{id:id,trip_id:trip.id,demo:!!trip.demo}));
    const fares=ctx.tx.find('fares','departure_id',source.id).filter(function (fare) { return fare.active; }).map(function (fare) {
      const rate=copy(fare);
      delete rate.valid_until;
      return save('fares',Object.assign(rate,{id:id+'-'+fare.code,departure_id:id,demo:departure.demo}));
    });
    return {entity:entity,departure:{departure:departure,fares:fares}};
  }
  ttFail_('INVALID_CONTEXT','Solo se pueden duplicar planes y salidas.',400,false);
}

function ttConfig_(repo, id, fallback) {
  const r = repo.get('config', id);
  if (!r || r.deleted) return fallback;
  try {
    return JSON.parse(r.value_json);
  } catch (ignore) {
    ttFail_('CONFIG_ERROR', 'Valor de configuración no válido: ' + id, 503, false);
  }
}
function ttAvailability_(repo, id, matchedDeparture, matchedTrip) {
  const departure = matchedDeparture || repo.get('departures', id);
  if (!departure || departure.deleted) ttFail_('NOT_FOUND', 'Salida no encontrada.', 404, false);
  const trip = matchedTrip || repo.get('trips', departure.trip_id),
    policy = trip && repo.get('policies', trip.policy_id);
  if (!trip || trip.deleted || !trip.active || !policy || policy.deleted || !policy.active)
    ttFail_('UNAVAILABLE', 'El plan no está disponible.', 409, false);
  const sandbox = ttConfig_(repo, 'environment.mode', 'sandbox') === 'sandbox';
  if ((trip.demo || departure.demo || policy.demo) && !sandbox)
    ttFail_('DEMO_INVENTORY', 'El inventario de ejemplo no se usa en producción.', 409, false);
  if (
    !Number.isSafeInteger(Number(departure.capacity)) ||
    Number(departure.capacity) < 0 ||
    Number(departure.seats_held) < 0 ||
    Number(departure.seats_reserved) < 0 ||
    Number(departure.seats_held) + Number(departure.seats_reserved) > Number(departure.capacity)
  )
    ttFail_('INVENTORY_CORRUPT', 'Los contadores de cupo requieren revisión.', 409, false);
  const now = ttNow_(),
    holds = (Number(departure.seats_held) > 0 ? repo.find('bookings', 'departure_id', id) : []).filter(function (b) {
      return !b.deleted && b.inventory_state === 'held';
    }),
    expired = holds
      .filter(function (b) {
        return b.hold_expires_at <= now;
      })
      .reduce(function (sum, b) {
        return sum + Number(b.seats || 0);
      }, 0);
  const held = Math.max(0, Number(departure.seats_held || 0) - expired),
    reserved = Number(departure.seats_reserved || 0),
    available = Math.max(0, Number(departure.capacity) - held - reserved);
  const onSale =
    ['available', 'full'].indexOf(departure.status) >= 0 &&
    departure.departure_date >= ttFutureDate_(0) &&
    (!departure.sales_close_at || departure.sales_close_at > now);
  return {
    departure: ttPublicRecord_(departure),
    trip: ttPublicRecord_(trip),
    policy: ttPublicRecord_(policy),
    fares: repo
      .find('fares', 'departure_id', id)
      .filter(function (f) {
        return !f.deleted && f.active && (sandbox || !f.demo) && (!f.valid_until || f.valid_until > now);
      })
      .map(ttPublicRecord_),
    capacity: Number(departure.capacity),
    held: held,
    reserved: reserved,
    available: onSale ? available : 0,
    on_sale: onSale,
    demo: !!(trip.demo || departure.demo),
    as_of: now,
    notice: trip.demo
      ? 'Inventario y precios simulados; no es disponibilidad de proveedores reales.'
      : 'Cupos administrados por la agencia; no consulta inventarios externos.',
  };
}
function ttSearchAvailability_(ctx, p) {
  ttKeys_(p, ['section', 'destination', 'origin', 'from_date', 'to_date', 'travelers', 'cursor', 'limit', 'include_full']);
  const fold = function (value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  };
  const cursor = ttInt_(p.cursor, 'cursor', 0, 10000000, false),
    limit = p.limit === undefined ? 10 : ttInt_(p.limit, 'limit', 1, 30, true),
    travelers = p.travelers === undefined ? 1 : ttInt_(p.travelers, 'travelers', 1, 100, true),
    section = p.section ? ttEnum_(p.section, TT_BACKEND_.sections, 'section', true) : '',
    from = ttDate_(p.from_date, 'from_date', false),
    to = ttDate_(p.to_date, 'to_date', false),
    destination = fold(ttString_(p.destination, 'destination', 0, 150, false)),
    origin = fold(ttString_(p.origin, 'origin', 0, 150, false));
  if (from && to && to < from) ttFail_('VALIDATION_ERROR', 'Rango de fechas no válido.', 400, false);
  const departures = [];
  const destinations = new Map(ctx.repo.page('destinations', 0, 100).map(function (item) {
    return [item.id, item];
  }));
  ttCatalogRows_(ctx.repo,'trips').forEach(function (trip) {
    if (!trip.active || !ttCommercialPackage_(trip) || (section && trip.section !== section)) return;
    const place = destinations.get(trip.destination_id) || ctx.repo.get('destinations', trip.destination_id);
    const name = place ? place.name : '';
    if (destination && !fold(trip.name).includes(destination) && !fold(name).includes(destination)) return;
    ctx.repo.find('departures', 'trip_id', trip.id).forEach(function (departure) {
      if (!departure.deleted && (!from || departure.departure_date >= from) &&
        (!to || departure.departure_date <= to) && (!origin || fold(departure.origin).indexOf(origin) >= 0))
        departures.push({departure: departure, trip: trip, destination_name: name});
    });
  });
  departures.sort(function (a, b) {
    return String(a.departure.departure_date).localeCompare(String(b.departure.departure_date)) ||
      a.departure.id.localeCompare(b.departure.id);
  });
  const batch = departures.slice(cursor, cursor + 100), results = [];
  let scanned = 0;
  for (let i = 0; i < batch.length; i++) {
    scanned++;
    try {
      const match = batch[i], availability = ttAvailability_(ctx.repo, match.departure.id, match.departure, match.trip);
      if (availability.available >= travelers || (p.include_full === true && availability.on_sale)) {
        availability.destination_name = match.destination_name;
        results.push(availability);
      }
    } catch (e) {
      if (['DEMO_INVENTORY', 'UNAVAILABLE'].indexOf(e.ttCode) < 0) throw e;
    }
    if (results.length >= limit) break;
  }
  return {
    results: results,
    next_cursor: cursor + scanned,
    has_more: cursor + scanned < departures.length,
    as_of: ctx.now,
  };
}

// ————— Pricing is server-side. The agent chooses fare IDs, never invents totals. —————
function ttSaveQuote_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'prospect_id',
    'customer_id',
    'request_id',
    'departure_id',
    'items',
    'child_ages',
    'valid_until',
    'status',
    'terms',
    'notes',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('quote'),
    old = ctx.tx.get('quotes', id);
  if (old && ['accepted', 'expired', 'cancelled'].indexOf(old.status) >= 0)
    ttFail_('QUOTE_LOCKED', 'Crea una cotización nueva; esta ya no puede editarse.', 409, false);
  if (
    old &&
    ctx.tx.find('bookings', 'quote_id', id).some(function (booking) {
      return ['pending', 'confirmed', 'in_travel', 'completed'].indexOf(booking.status) >= 0;
    })
  )
    ttFail_(
      'QUOTE_IN_USE',
      'La cotización respalda una reserva. Gestiona el cambio de reserva antes de editar sus condiciones.',
      409,
      false,
    );
  const fields = ttPartyReferences_(ctx, p, old),
    departureId = ttId_(p.departure_id || (old && old.departure_id), 'departure_id', true),
    a = ttAvailability_(ctx.repo, departureId);
  if (!a.on_sale) ttFail_('UNAVAILABLE', 'La salida no está a la venta.', 409, false);
  if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 12)
    ttFail_('VALIDATION_ERROR', 'Incluye entre 1 y 12 tarifas.', 400, false);
  let total = 0,
    travelers = 0,
    adults = 0,
    children = 0;
  const items = [],
    seen = {};
  p.items.forEach(function (item, i) {
    ttAssertPlain_(item, 'item');
    ttKeys_(item, ['fare_id', 'quantity']);
    const fare = ctx.tx.require('fares', ttId_(item.fare_id, 'fare_id', true)),
      quantity = ttInt_(item.quantity, 'quantity', 1, 100, true);
    if (
      fare.departure_id !== departureId ||
      !fare.active ||
      !a.fares.some(function (f) {
        return f.id === fare.id;
      }) ||
      (fare.valid_until && fare.valid_until <= ctx.now)
    )
      ttFail_('FARE_UNAVAILABLE', 'Tarifa no válida para esta salida.', 409, false);
    if (fare.currency !== a.departure.currency)
      ttFail_('CURRENCY_MISMATCH', 'La tarifa no coincide con la moneda de la salida.', 409, false);
    if (seen[fare.id]) ttFail_('VALIDATION_ERROR', 'Agrupa cada tarifa en un único ítem.', 400, false);
    seen[fare.id] = true;
    const amount = ttMoney_(Number(fare.amount_minor), 'fare.amount_minor', true) * quantity;
    ttMoney_(amount, 'item.total_minor', true);
    total += amount;
    travelers += quantity;
    adults += fare.category === 'adult' ? quantity : 0;
    children += fare.category === 'child' ? quantity : 0;
    items.push({
      id: 'quote-item-' + ttDigest_(id + ':' + fare.id).slice(0, 28),
      quote_id: id,
      fare_id: fare.id,
      type: 'package',
      description: fare.label,
      category: fare.category,
      quantity: quantity,
      unit_amount_minor: Number(fare.amount_minor),
      tax_minor: 0,
      discount_minor: 0,
      total_minor: amount,
      min_party: Number(fare.min_party || 1),
    });
  });
  ttMoney_(total, 'total_minor', true);
  if (
    travelers > 100 ||
    !adults ||
    items.some(function (i) {
      return travelers < i.min_party;
    })
  )
    ttFail_(
      'PARTY_RULE',
      'Revisa el número de viajeros, la acomodación y el acompañamiento de menores.',
      400,
      false,
    );
  const childAges = p.child_ages || [];
  if (!Array.isArray(childAges) || childAges.length !== children)
    ttFail_('CHILD_AGES_REQUIRED', 'Indica la edad de cada menor en child_ages.', 400, false);
  const childFareSlots = items
    .filter(function (item) {
      return item.category === 'child';
    })
    .map(function (item) {
      const fare = ctx.tx.require('fares', item.fare_id);
      return { min: Number(fare.min_age), max: Number(fare.max_age), remaining: item.quantity };
    })
    .sort(function (a, b) {
      return a.max - b.max;
    });
  childAges
    .slice()
    .sort(function (a, b) {
      return a - b;
    })
    .forEach(function (age) {
      ttInt_(age, 'child_age', 0, 17, true);
      const match = childFareSlots.find(function (slot) {
        return slot.remaining > 0 && age >= slot.min && age <= slot.max;
      });
      if (!match)
        ttFail_(
          'CHILD_AGE_UNSUPPORTED',
          'La edad no corresponde a una tarifa seleccionada. Requiere cotización especial.',
          400,
          false,
        );
      match.remaining--;
    });
  if (travelers > a.available)
    ttFail_('INSUFFICIENT_CAPACITY', 'No hay cupos suficientes para este grupo.', 409, false);
  const validUntil = ttTimestamp_(
    p.valid_until ||
      new Date(
        Math.min(Date.now() + 86400000, Date.parse(a.departure.sales_close_at) || Date.now() + 86400000),
      ).toISOString(),
    'valid_until',
    true,
  );
  if (validUntil <= ctx.now || (a.departure.sales_close_at && validUntil > a.departure.sales_close_at))
    ttFail_('VALIDATION_ERROR', 'La vigencia debe ser futura y anterior al cierre de ventas.', 400, false);
  const status = ttEnum_(p.status || (old ? old.status : 'draft'), ['draft', 'sent'], 'status', true);
  Object.assign(fields, {
    departure_id: departureId,
    policy_id: a.policy.id,
    policy_version: a.policy.policy_version,
    policy_snapshot_json: JSON.stringify(ttPublicRecord_(a.policy)),
    destination: a.trip.name,
    section: a.trip.section,
    origin: a.departure.origin,
    departure_date: a.departure.departure_date,
    return_date: a.departure.return_date,
    travelers: travelers,
    child_ages_json: JSON.stringify(childAges),
    currency: a.departure.currency,
    subtotal_minor: total,
    tax_minor: 0,
    discount_minor: 0,
    total_minor: total,
    status: status,
    valid_until: validUntil,
    terms: ttString_(p.terms, 'terms', 0, 1800, false),
    notes: ttString_(p.notes, 'notes', 0, 1800, false),
  });
  if (p.request_id) {
    const req = ctx.tx.require('requests', ttId_(p.request_id, 'request_id', true));
    ttSameParty_(fields, req);
    fields.request_id = req.id;
    ctx.tx.save('requests', req.id, { status: 'quoted' }, undefined, { internal: true });
  }
  const row = ctx.tx.save('quotes', id, fields, ttVersion_(p));
  if (status === 'sent' && row.prospect_id) {
    const prospect = ctx.tx.require('prospects', row.prospect_id);
    if (['new', 'contacted', 'qualified', 'quoted'].indexOf(prospect.status) >= 0)
      ctx.tx.save('prospects', prospect.id, { status: 'quoted' }, undefined, { internal: true });
  }
  if (old)
    ctx.tx.find('quote_items', 'quote_id', id).forEach(function (item) {
      if (
        !items.some(function (n) {
          return n.id === item.id;
        })
      )
        ctx.tx.save('quote_items', item.id, { deleted: true }, undefined, { internal: true });
    });
  items.forEach(function (item) {
    const min = item.min_party;
    delete item.min_party;
    const itemId = item.id;
    delete item.id;
    ctx.tx.save('quote_items', itemId, Object.assign({ deleted: false }, item), undefined, {
      internal: true,
      restore: true,
    });
  });
  return {
    quote_id: row.id,
    version: row.version,
    total_minor: total,
    currency: row.currency,
    travelers: travelers,
    departure_id: departureId,
    available_at_quote: a.available,
    demo: a.demo,
  };
}
function ttSameParty_(a, b) {
  if (
    (a.prospect_id && b.prospect_id && a.prospect_id !== b.prospect_id) ||
    (a.customer_id && b.customer_id && a.customer_id !== b.customer_id)
  )
    ttFail_('IDENTITY_CONFLICT', 'Los registros pertenecen a titulares diferentes.', 409, false);
}
function ttAcceptance_(p, ctx) {
  ttAssertPlain_(p, 'acceptance');
  ttKeys_(p, ['accepted', 'accepted_at', 'reference', 'policy_version']);
  if (p.accepted !== true)
    ttFail_('ACCEPTANCE_REQUIRED', 'Se requiere aceptación explícita del viajero.', 400, false);
  const at = ttTimestamp_(p.accepted_at, 'accepted_at', true);
  if (Date.parse(at) > Date.now() + 300000)
    ttFail_('VALIDATION_ERROR', 'La aceptación no puede estar en el futuro.', 400, false);
  return {
    accepted_at: at,
    acceptance_reference: ttString_(p.reference, 'acceptance.reference', 1, 500, true),
    policy_version: ttString_(p.policy_version, 'acceptance.policy_version', 1, 100, true),
  };
}
function ttAcceptQuote_(ctx, p) {
  ttKeys_(p, ['quote_id', 'expected_version', 'acceptance']);
  const quote = ctx.tx.require('quotes', ttId_(p.quote_id, 'quote_id', true));
  ttRequireOpenRequest_(ctx.repo,quote.request_id);
  if (['draft', 'sent'].indexOf(quote.status) < 0 || quote.valid_until <= ctx.now)
    ttFail_('QUOTE_EXPIRED', 'La cotización no admite aceptación. Solicita otra.', 409, false);
  const accept = ttAcceptance_(p.acceptance, ctx);
  if (accept.policy_version !== quote.policy_version)
    ttFail_('POLICY_CHANGED', 'La aceptación no corresponde a las condiciones cotizadas.', 409, false);
  delete accept.policy_version;
  const row = ctx.tx.save('quotes', quote.id, Object.assign({ status: 'accepted' }, accept), ttVersion_(p));
  return { quote_id: row.id, version: row.version, accepted: true };
}

// ————— Atomic capacity under the same script lock and journal as the booking. —————
function ttInventoryMove_(ctx, booking, kind, heldDelta, reservedDelta, reason) {
  const d = ctx.tx.require('departures', booking.departure_id),
    held = Number(d.seats_held || 0) + heldDelta,
    reserved = Number(d.seats_reserved || 0) + reservedDelta;
  if (held < 0 || reserved < 0 || held + reserved > Number(d.capacity))
    ttFail_(
      'CAPACITY_CONFLICT',
      'Los cupos cambiaron o requieren revisión; no se confirmó la reserva.',
      409,
      false,
    );
  const status = ['available', 'full'].indexOf(d.status) >= 0
    ? (reserved === Number(d.capacity) ? 'full' : 'available')
    : d.status;
  const updated = ctx.tx.save('departures', d.id, { seats_held: held, seats_reserved: reserved, status: status }, undefined, {
    internal: true,
  });
  ctx.tx.save(
    'inventory',
    ctx.tx.id('capacity'),
    {
      departure_id: d.id,
      booking_id: booking.id,
      kind: kind,
      held_delta: heldDelta,
      reserved_delta: reservedDelta,
      reason: reason,
      operation_id: ctx.requestId,
    },
    undefined,
  );
  return {departure_id:d.id, version:updated.version, status:status, available:Number(d.capacity)-held-reserved, checked_at:ctx.now};
}
function ttExpireHolds_(ctx, departureId) {
  const holds = ctx.tx.find('bookings', 'departure_id', departureId).filter(function (b) {
    return b.inventory_state === 'held' && b.hold_expires_at && b.hold_expires_at <= ctx.now;
  });
  if (holds.length > 10)
    ttFail_(
      'MAINTENANCE_REQUIRED',
      'Hay varios bloqueos vencidos. Ejecuta mantenimiento y reintenta.',
      503,
      true,
    );
  holds.forEach(function (b) {
    ttInventoryMove_(ctx, b, 'release_hold', -Number(b.seats), 0, 'Bloqueo temporal vencido');
    ctx.tx.save(
      'bookings',
      b.id,
      Object.assign(
        { status: 'expired', inventory_state: 'released', hold_expires_at: '', amount_due_minor: 0 },
        ttBalance_(0, Number(b.paid_minor || 0)),
      ),
      undefined,
      { internal: true },
    );
  });
}
function ttValidateDeparture_(ctx, departureId, seats, ownHold) {
  ttExpireHolds_(ctx, departureId);
  const d = ctx.tx.require('departures', departureId),
    trip = ctx.tx.require('trips', d.trip_id);
  if (!trip.active || ['available', 'full'].indexOf(d.status) < 0 ||
    d.departure_date < ttFutureDate_(0) || (d.sales_close_at && d.sales_close_at <= ctx.now))
    ttFail_('UNAVAILABLE', 'Esta salida no admite reservas.', 409, false);
  if ((trip.demo || d.demo) && ttConfig_(ctx.repo, 'environment.mode', 'sandbox') !== 'sandbox')
    ttFail_('DEMO_INVENTORY', 'No se confirma inventario simulado en producción.', 409, false);
  const available =
    Number(d.capacity) - Number(d.seats_held || 0) - Number(d.seats_reserved || 0) + Number(ownHold || 0);
  if (seats > available)
    ttFail_(
      'INSUFFICIENT_CAPACITY',
      'Quedan ' + Math.max(0, available) + ' cupos; el grupo requiere ' + seats + '.',
      409,
      false,
    );
  return d;
}
function ttCreateBooking_(ctx, p) {
  ttKeys_(p, ['id', 'quote_id', 'expected_quote_version', 'hold', 'hold_minutes', 'notes']);
  const quote = ctx.tx.require('quotes', ttId_(p.quote_id, 'quote_id', true));
  ttRequireOpenRequest_(ctx.repo,quote.request_id);
  if (!Number.isSafeInteger(p.expected_quote_version) || p.expected_quote_version !== Number(quote.version))
    ttFail_('VERSION_CONFLICT', 'Lee la cotización actual antes de crear la pre-reserva.', 409, false);
  if (['sent', 'accepted'].indexOf(quote.status) < 0 || quote.valid_until <= ctx.now)
    ttFail_('QUOTE_EXPIRED', 'La cotización debe estar enviada o aceptada y vigente.', 409, false);
  const existing = ctx.tx.find('bookings', 'quote_id', quote.id).filter(function (b) {
    return ['cancelled', 'expired'].indexOf(b.status) < 0;
  });
  if (existing.length)
    ttFail_('BOOKING_EXISTS', 'Esta cotización ya tiene una reserva: ' + existing[0].id, 409, false);
  const d = ttValidateDeparture_(ctx, quote.departure_id, Number(quote.travelers), 0),
    id = ttId_(p.id, 'id', false) || ctx.tx.id('booking');
  if (ctx.tx.get('bookings', id)) ttFail_('ID_EXISTS', 'Ese ID de reserva ya existe.', 409, false);
  const hold = p.hold === undefined ? true : ttBool_(p.hold, 'hold'),
    minutes =
      p.hold_minutes === undefined
        ? Number(d.hold_minutes || ttConfig_(ctx.repo, 'booking.default_hold_minutes', 30))
        : ttInt_(p.hold_minutes, 'hold_minutes', 1, 1440, true);
  const fields = {
    reference: 'TT-' + ttDigest_(id).slice(0, 10).toUpperCase(),
    quote_id: quote.id,
    prospect_id: quote.prospect_id || '',
    customer_id: quote.customer_id || '',
    request_id: quote.request_id || '',
    departure_id: quote.departure_id,
    policy_id: quote.policy_id,
    policy_version: quote.policy_version,
    policy_snapshot_json: quote.policy_snapshot_json,
    destination: quote.destination,
    section: quote.section,
    origin: quote.origin,
    departure_date: quote.departure_date,
    return_date: quote.return_date,
    travelers: Number(quote.travelers),
    seats: Number(quote.travelers),
    inventory_state: hold ? 'held' : 'none',
    currency: quote.currency,
    total_minor: Number(quote.total_minor),
    amount_due_minor: Number(quote.total_minor),
    paid_minor: 0,
    balance_minor: Number(quote.total_minor),
    credit_minor: 0,
    payment_status: 'unpaid',
    status: 'pending',
    hold_expires_at: hold
      ? new Date(
          Math.min(
            Date.now() + minutes * 60000,
            Date.parse(d.sales_close_at) || Infinity,
            Date.parse(quote.valid_until),
          ),
        ).toISOString()
      : '',
    notes: ttString_(p.notes, 'notes', 0, 1800, false),
  };
  const row = ctx.tx.save('bookings', id, fields, undefined);
  if (hold) ttInventoryMove_(ctx, row, 'hold', row.seats, 0, 'Pre-reserva con bloqueo temporal');
  return {
    booking_id: row.id,
    reference: row.reference,
    version: row.version,
    status: row.status,
    hold_expires_at: row.hold_expires_at,
    total_minor: row.total_minor,
    currency: row.currency,
  };
}
function ttConfirmBooking_(ctx, p) {
  ttKeys_(p, ['booking_id', 'expected_version', 'acceptance', 'supplier_id', 'provider_reference', 'passenger_names', 'contact']);
  let b = ctx.tx.require('bookings', ttId_(p.booking_id, 'booking_id', true));
  ttRequireOpenRequest_(ctx.repo,b.request_id);
  if (b.status !== 'pending')
    ttFail_('INVALID_TRANSITION', 'Solo una pre-reserva pendiente puede confirmarse.', 409, false);
  if (p.expected_version !== Number(b.version))
    ttFail_('VERSION_CONFLICT', 'Lee la pre-reserva actual.', 409, false);
  const quote = ctx.tx.require('quotes', b.quote_id);
  if (quote.valid_until <= ctx.now || ['cancelled', 'expired'].indexOf(quote.status) >= 0)
    ttFail_('QUOTE_EXPIRED', 'La cotización ya no está vigente.', 409, false);
  let accept;
  if (p.acceptance) accept = ttAcceptance_(p.acceptance, ctx);
  else if (quote.status === 'accepted')
    accept = {
      accepted_at: quote.accepted_at,
      acceptance_reference: quote.acceptance_reference,
      policy_version: quote.policy_version,
    };
  else ttFail_('ACCEPTANCE_REQUIRED', 'Falta aceptación explícita del viajero.', 400, false);
  if (accept.policy_version !== b.policy_version)
    ttFail_('POLICY_CHANGED', 'El viajero debe aceptar las condiciones de esta cotización.', 409, false);
  if (b.inventory_state === 'held' && b.hold_expires_at <= ctx.now)
    ttFail_('HOLD_EXPIRED', 'El bloqueo venció. Revisa cupos y crea una nueva pre-reserva.', 409, false);
  const departure = ttValidateDeparture_(
    ctx,
    b.departure_id,
    Number(b.seats),
    b.inventory_state === 'held' ? Number(b.seats) : 0,
  );
  const trip = ctx.tx.require('trips', departure.trip_id);
  const existingTravelers = ctx.tx.find('travelers', 'booking_id', b.id);
  let passengerNames = [];
  if (p.passenger_names !== undefined) {
    if (!Array.isArray(p.passenger_names) || p.passenger_names.length !== Number(b.travelers) - existingTravelers.length)
      ttFail_('PASSENGER_COUNT_MISMATCH', 'Indica un nombre por cada pasajero que falta registrar.', 400, false);
    passengerNames = p.passenger_names.map(function (name) { return ttString_(name, 'nombre del pasajero', 2, 150, true); });
  }
  if (trip.passenger_names_required === true && existingTravelers.length + passengerNames.length !== Number(b.travelers))
    ttFail_('PASSENGER_NAMES_REQUIRED', 'Faltan los nombres de los pasajeros de esta reserva.', 400, false);
  if (
    ['departure_date', 'return_date', 'origin', 'currency'].some(function (k) {
      return departure[k] !== b[k];
    })
  )
    ttFail_(
      'TRIP_CHANGED',
      'La salida cambió desde la cotización. Se requiere nueva cotización y aceptación.',
      409,
      false,
    );
  if (ttConfig_(ctx.repo, 'booking.require_deposit', false) && Number(b.paid_minor || 0) <= 0)
    ttFail_('DEPOSIT_REQUIRED', 'La configuración actual requiere un abono registrado.', 409, false);
  const fields = {
    status: 'confirmed',
    inventory_state: 'reserved',
    hold_expires_at: '',
    accepted_at: accept.accepted_at,
    acceptance_reference: accept.acceptance_reference,
    confirmed_at: ctx.now,
  };
  if (p.supplier_id) {
    const supplier = ctx.tx.require('suppliers', ttId_(p.supplier_id, 'supplier_id', true));
    if (!supplier.active) ttFail_('VALIDATION_ERROR', 'Proveedor inactivo.', 400, false);
    fields.supplier_id = supplier.id;
  }
  if (p.provider_reference !== undefined)
    fields.provider_reference = ttString_(p.provider_reference, 'provider_reference', 0, 150, false);
  // The owner explicitly chose acceptance + our inventory, not a deposit or supplier locator.
  let customer = b.customer_id ? ctx.tx.require('customers', b.customer_id) : null;
  let receiptEmail = '';
  if (b.prospect_id) {
    const prospect = ctx.tx.require('prospects', b.prospect_id);
    if (!prospect.name || (!prospect.email_key && !prospect.phone_key && !prospect.document_key))
      ttFail_(
        'CUSTOMER_DETAILS_REQUIRED',
        'Completa nombre y contacto del titular antes de confirmar.',
        400,
        false,
      );
    if (/^web-[a-f0-9]{36}$/.test(prospect.session_id || '') || p.contact !== undefined) {
      receiptEmail = ttEmail_(prospect.email);
      const phone = ttPhone_(prospect.phone);
      if (!receiptEmail || !phone || /[,;<>]/.test(receiptEmail))
        ttFail_('BOOKING_CONTACT_REQUIRED', 'Falta un correo válido y un teléfono del titular para confirmar.', 400, false);
      if (p.contact !== undefined) {
        ttAssertPlain_(p.contact,'contact');
        ttKeys_(p.contact, ['email', 'phone']);
        if (receiptEmail !== ttEmail_(p.contact.email) || phone !== ttPhone_(p.contact.phone))
          ttFail_('BOOKING_CONTACT_CHANGED', 'El contacto del titular cambió antes de confirmar.', 409, false);
      }
    }
    const identity = ttIdentity_(ctx.tx, 'customers', prospect);
    if (customer && identity && customer.id !== identity.id)
      ttFail_('IDENTITY_CONFLICT', 'El titular coincide con otro cliente.', 409, false);
    customer =
      customer ||
      identity ||
      (prospect.customer_id ? ctx.tx.require('customers', prospect.customer_id) : null);
    if (!customer) {
      const contact = { prospect_id: prospect.id };
      [
        'name',
        'email',
        'email_key',
        'phone',
        'phone_key',
        'document_type',
        'document_number',
        'document_key',
        'city',
        'source',
        'consent_at',
        'consent_reference',
        'notes',
      ].forEach(function (k) {
        contact[k] = prospect[k] || '';
      });
      customer = ctx.tx.save('customers', ctx.tx.id('customer'), contact, undefined);
    }
    ctx.tx.save(
      'prospects',
      prospect.id,
      { status: 'won', customer_id: customer.id, converted_at: prospect.converted_at || ctx.now },
      undefined,
      { internal: true },
    );
  }
  if (!customer) ttFail_('CUSTOMER_DETAILS_REQUIRED', 'No se pudo resolver el titular.', 400, false);
  fields.customer_id = customer.id;
  const inventory = ttInventoryMove_(
    ctx,
    b,
    'confirm',
    b.inventory_state === 'held' ? -Number(b.seats) : 0,
    Number(b.seats),
    'Aceptación del viajero y cupos disponibles',
  );
  const row = ctx.tx.save('bookings', b.id, fields, p.expected_version);
  passengerNames.forEach(function (name) {
    ttSaveTraveler_(ctx, {booking_id: row.id, name: name});
  });
  ctx.tx.save(
    'quotes',
    quote.id,
    {
      status: 'accepted',
      accepted_at: accept.accepted_at,
      acceptance_reference: accept.acceptance_reference,
      customer_id: customer.id,
    },
    undefined,
    { internal: true },
  );
  if (b.request_id) {
    const request = ctx.tx.require('requests', b.request_id);
    ttSameParty_(b, request);
    ctx.tx.save(
      'requests',
      request.id,
      { status: 'booked', customer_id: customer.id, booking_id: row.id },
      undefined,
      { internal: true },
    );
  }
  ctx.tx
    .find('followups', 'prospect_id', b.prospect_id || '__none__')
    .filter(function (f) {
      return f.status === 'pending';
    })
    .slice(0, 5)
    .forEach(function (f) {
      ctx.tx.save(
        'followups',
        f.id,
        {
          status: 'completed',
          completed_at: ctx.now,
          result: 'Prospecto convertido a reserva ' + row.reference,
        },
        undefined,
        { internal: true },
      );
      if (f.task_id && ctx.tx.get('tasks', f.task_id))
        ctx.tx.save(
          'tasks',
          f.task_id,
          { status: 'cancelled', lease_token: '', lease_until: '' },
          undefined,
          { internal: true },
        );
    });
  return {
    booking_id: row.id,
    reference: row.reference,
    customer_id: customer.id,
    status: 'confirmed',
    version: row.version,
    total_minor: row.total_minor,
    currency: row.currency,
    confirmed_with: 'traveler_acceptance_and_inventory',
    ...(receiptEmail ? { receipt_email: receiptEmail } : {}),
    inventory: inventory,
    external_supplier_booking_created: false,
  };
}
function ttTransitionBooking_(ctx, p) {
  ttKeys_(p, ['booking_id', 'expected_version', 'status']);
  const b = ctx.tx.require('bookings', ttId_(p.booking_id, 'booking_id', true)),
    next = ttEnum_(p.status, ['in_travel', 'completed'], 'status', true),
    allowed = { confirmed: ['in_travel'], in_travel: ['completed'] };
  if (!allowed[b.status] || allowed[b.status].indexOf(next) < 0)
    ttFail_('INVALID_TRANSITION', 'Transición no permitida.', 409, false);
  const row = ctx.tx.save('bookings', b.id, { status: next }, ttVersion_(p));
  return { booking_id: row.id, status: row.status, version: row.version };
}
function ttCancelBooking_(ctx, p) {
  ttKeys_(p, ['booking_id', 'expected_version', 'reason', 'cancellation_fee_minor']);
  const b = ctx.tx.require('bookings', ttId_(p.booking_id, 'booking_id', true));
  if (['pending', 'confirmed'].indexOf(b.status) < 0)
    ttFail_('INVALID_TRANSITION', 'Esta reserva no admite cancelación por esta ruta.', 409, false);
  const fee = ttMoney_(
    p.cancellation_fee_minor === undefined ? 0 : p.cancellation_fee_minor,
    'cancellation_fee_minor',
    true,
  );
  if (fee > Number(b.total_minor))
    ttFail_('VALIDATION_ERROR', 'El cargo no puede superar el total.', 400, false);
  if (fee > 0) ttRequireAdmin_(ctx);
  const reason = ttString_(p.reason, 'reason', 1, 1000, true);
  if (b.inventory_state === 'held')
    ttInventoryMove_(ctx, b, 'release_hold', -Number(b.seats), 0, 'Cancelación: ' + reason.slice(0, 150));
  else if (b.inventory_state === 'reserved')
    ttInventoryMove_(
      ctx,
      b,
      'release_reservation',
      0,
      -Number(b.seats),
      'Cancelación: ' + reason.slice(0, 150),
    );
  const row = ctx.tx.save(
    'bookings',
    b.id,
    Object.assign(
      {
        status: 'cancelled',
        inventory_state: 'released',
        cancelled_at: ctx.now,
        cancellation_reason: reason,
        cancellation_fee_minor: fee,
        hold_expires_at: '',
        amount_due_minor: fee,
      },
      ttBalance_(fee, Number(b.paid_minor || 0)),
    ),
    ttVersion_(p),
  );
  return {
    booking_id: row.id,
    status: row.status,
    version: row.version,
    credit_minor: row.credit_minor,
    refund_executed: false,
  };
}
function ttAdminHiddenKey_(entity,id) {
  return 'admin.hidden.'+entity+'.'+ttDigest_(id).slice(0,24);
}
function ttRequireOpenRequest_(repo,id) {
  if(id&&repo.get('config',ttAdminHiddenKey_('requests',id)))
    ttFail_('REQUEST_WITHDRAWN','La agencia retiró esta solicitud.',409,false);
}
function ttHide_(ctx,p) {
  ttKeys_(p,['entity','id','booking_id']);
  const entity=ttEnum_(p.entity,['requests','bookings','customers','prospects','conversations','team'],'entity',true);
  const item=ctx.tx.require(entity,ttId_(p.id,'id',true));
  const bookingId=entity==='bookings'?item.id:entity==='requests'?item.booking_id:'';
  if(Object.prototype.hasOwnProperty.call(p,'booking_id') && p.booking_id!==(bookingId||''))
    ttFail_('VERSION_CONFLICT','La solicitud cambió. Vuelve a abrir el detalle.',409,false);
  const booking=bookingId && ctx.tx.require('bookings',bookingId);
  let cancelled=null;
  if(booking && ['pending','confirmed'].includes(booking.status))
    cancelled=ttCancelBooking_(ctx,{booking_id:booking.id,expected_version:Number(booking.version),reason:'Retirada del panel de la agencia'});
  if(cancelled && booking.request_id){
    const request=ctx.tx.require('requests',booking.request_id);
    const updated=ctx.tx.save('requests',request.id,{status:'cancelled'},undefined,{internal:true});
    cancelled.request_version=updated.version;
  }
  const hidden=[{entity:entity,id:item.id}];
  if(booking && entity==='requests')hidden.push({entity:'bookings',id:booking.id});
  if(booking && entity==='bookings' && booking.request_id)hidden.push({entity:'requests',id:booking.request_id});
  hidden.forEach(function (target) {
    const key=ttAdminHiddenKey_(target.entity,target.id);
    ctx.tx.save('config',key,{value_json:JSON.stringify(target),description:'Registro retirado del panel comercial.'},undefined,{internal:true});
  });
  return {hidden:hidden,cancelled:cancelled};
}
function ttBalance_(due, net) {
  return {
    paid_minor: net,
    balance_minor: Math.max(0, due - net),
    credit_minor: Math.max(0, net - due),
    payment_status:
      net > due
        ? 'credit_balance'
        : net === 0
          ? due === 0
            ? 'refunded'
            : 'unpaid'
          : net === due
            ? 'paid'
            : 'partial',
  };
}

// ————— Travelers, services and document REFERENCES (no file uploads). —————
function ttSaveTraveler_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'booking_id',
    'name',
    'birth_date',
    'document_type',
    'document_number',
    'nationality',
    'document_expiry',
    'email',
    'phone',
    'emergency_contact',
    'notes',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('traveler'),
    old = ctx.tx.get('travelers', id),
    bookingId = ttId_(p.booking_id || (old && old.booking_id), 'booking_id', true),
    b = ctx.tx.require('bookings', bookingId);
  if (old && old.booking_id !== bookingId)
    ttFail_(
      'INVALID_TRANSITION',
      'Un viajero no puede trasladarse a otra reserva por esta ruta.',
      409,
      false,
    );
  if (['cancelled', 'expired'].indexOf(b.status) >= 0)
    ttFail_('BOOKING_CLOSED', 'La reserva está cerrada.', 409, false);
  if (!old && ctx.tx.find('travelers', 'booking_id', bookingId).length >= Number(b.travelers))
    ttFail_('TRAVELER_LIMIT', 'La reserva no tiene más plazas para viajeros.', 409, false);
  const fields = { booking_id: bookingId };
  ['name', 'nationality', 'emergency_contact', 'notes'].forEach(function (k) {
    if (p[k] !== undefined)
      fields[k] = ttString_(p[k], k, k === 'name' ? 1 : 0, k === 'notes' ? 1800 : 200, k === 'name');
  });
  if (!old && !fields.name) ttFail_('VALIDATION_ERROR', 'Indica el nombre del viajero.', 400, false);
  if (p.birth_date !== undefined) {
    fields.birth_date = ttDate_(p.birth_date, 'birth_date', true);
    if (fields.birth_date > ttFutureDate_(0))
      ttFail_('VALIDATION_ERROR', 'Fecha de nacimiento futura.', 400, false);
    if (b.departure_date && fields.birth_date > b.departure_date)
      ttFail_('VALIDATION_ERROR', 'Fecha de nacimiento posterior a la salida.', 400, false);
  }
  if (p.document_type !== undefined)
    fields.document_type = ttEnum_(
      p.document_type,
      ['CC', 'CE', 'TI', 'RC', 'PASSPORT', 'OTHER'],
      'document_type',
      false,
    );
  if (p.document_number !== undefined)
    fields.document_number = ttString_(p.document_number, 'document_number', 0, 40, false);
  if (p.document_expiry !== undefined) {
    fields.document_expiry = ttDate_(p.document_expiry, 'document_expiry', false);
    if (fields.document_expiry && b.return_date && fields.document_expiry < b.return_date)
      ttFail_(
        'DOCUMENT_EXPIRED',
        'El documento informado vence antes del regreso. Requiere revisión.',
        400,
        false,
      );
  }
  if (p.email !== undefined) fields.email = ttEmail_(p.email);
  if (p.phone !== undefined) fields.phone = ttPhone_(p.phone);
  const row = ctx.tx.save('travelers', id, fields, ttVersion_(p));
  return { traveler_id: row.id, booking_id: bookingId, version: row.version };
}
function ttSaveService_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'booking_id',
    'supplier_id',
    'type',
    'description',
    'provider_reference',
    'starts_at',
    'ends_at',
    'currency',
    'sale_minor',
    'cost_minor',
    'status',
    'details',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('service'),
    old = ctx.tx.get('services', id),
    bookingId = ttId_(p.booking_id || (old && old.booking_id), 'booking_id', true),
    b = ctx.tx.require('bookings', bookingId),
    fields = { booking_id: bookingId };
  if (old && old.booking_id !== bookingId)
    ttFail_('INVALID_TRANSITION', 'No se puede cambiar la reserva de un servicio.', 409, false);
  if (p.supplier_id !== undefined) {
    fields.supplier_id = ttId_(p.supplier_id, 'supplier_id', false);
    if (fields.supplier_id) ctx.tx.require('suppliers', fields.supplier_id);
  }
  if (p.type !== undefined) fields.type = ttEnum_(p.type, TT_ENUMS_['services.type'], 'type', true);
  else if (!old) ttFail_('VALIDATION_ERROR', 'Falta el tipo de servicio.', 400, false);
  ['description', 'provider_reference'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttString_(p[k], k, 0, k === 'description' ? 1500 : 150, false);
  });
  ['starts_at', 'ends_at'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttTimestamp_(p[k], k, false);
  });
  fields.currency =
    p.currency === undefined
      ? old
        ? old.currency
        : b.currency
      : ttEnum_(p.currency, TT_BACKEND_.currencies, 'currency', true);
  if (fields.currency !== b.currency)
    ttFail_(
      'CURRENCY_MISMATCH',
      'El servicio debe usar la moneda de la reserva. Registra conversiones explícitas fuera de esta ruta.',
      409,
      false,
    );
  ['sale_minor', 'cost_minor'].forEach(function (k) {
    if (p[k] !== undefined) fields[k] = ttMoney_(p[k], k, true);
  });
  fields.status =
    p.status === undefined
      ? old
        ? old.status
        : 'pending'
      : ttEnum_(p.status, TT_ENUMS_['services.status'], 'status', true);
  if (p.details !== undefined) {
    ttAssertPlain_(p.details, 'details');
    fields.details_json = JSON.stringify(p.details);
    if (fields.details_json.length > 3000)
      ttFail_('VALIDATION_ERROR', 'Detalles del servicio demasiado extensos.', 400, false);
  }
  const combined = Object.assign({}, old || {}, fields);
  if (combined.starts_at && combined.ends_at && combined.ends_at < combined.starts_at)
    ttFail_('VALIDATION_ERROR', 'El servicio termina antes de comenzar.', 400, false);
  const row = ctx.tx.save('services', id, fields, ttVersion_(p));
  return { service_id: row.id, version: row.version, booking_total_changed: false };
}
function ttSaveDocument_(ctx, p) {
  ttKeys_(p, [
    'id',
    'expected_version',
    'booking_id',
    'traveler_id',
    'kind',
    'label',
    'url',
    'expires_at',
    'notes',
  ]);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('document'),
    old = ctx.tx.get('documents', id),
    bookingId = ttId_(p.booking_id || (old && old.booking_id), 'booking_id', true);
  ctx.tx.require('bookings', bookingId);
  if (old && old.booking_id !== bookingId)
    ttFail_('INVALID_TRANSITION', 'No se puede cambiar la reserva del documento.', 409, false);
  const fields = { booking_id: bookingId };
  if (p.traveler_id !== undefined) {
    fields.traveler_id = ttId_(p.traveler_id, 'traveler_id', false);
    if (fields.traveler_id && ctx.tx.require('travelers', fields.traveler_id).booking_id !== bookingId)
      ttFail_('IDENTITY_CONFLICT', 'El viajero pertenece a otra reserva.', 409, false);
  }
  if (p.kind !== undefined) fields.kind = ttEnum_(p.kind, TT_ENUMS_['documents.kind'], 'kind', true);
  else if (!old) ttFail_('VALIDATION_ERROR', 'Indica el tipo de documento.', 400, false);
  if (p.url !== undefined || !old) fields.url = ttURL_(p.url, 'url', true);
  if (p.label !== undefined || !old) fields.label = ttString_(p.label, 'label', 1, 180, true);
  if (p.expires_at !== undefined) fields.expires_at = ttTimestamp_(p.expires_at, 'expires_at', false);
  if (p.notes !== undefined) fields.notes = ttString_(p.notes, 'notes', 0, 1500, false);
  const row = ctx.tx.save('documents', id, fields, ttVersion_(p));
  return { document_id: row.id, version: row.version, file_uploaded: false };
}

// ————— Cash ledger: exact minor units, unique references, no invented charges. —————
function ttPaymentNet_(tx, bookingId) {
  const payments = tx.find('payments', 'booking_id', bookingId);
  if (payments.length > 1000)
    ttFail_('LEDGER_LIMIT', 'La reserva requiere revisión del libro de pagos.', 503, false);
  return payments
    .filter(function (p) {
      return p.status === 'posted';
    })
    .reduce(function (sum, p) {
      return sum + (p.kind === 'refund' ? -1 : 1) * Number(p.amount_minor);
    }, 0);
}
function ttRecordPayment_(ctx, p) {
  ttKeys_(p, [
    'id',
    'booking_id',
    'kind',
    'amount_minor',
    'currency',
    'method',
    'external_reference',
    'paid_at',
    'notes',
    'allow_overpayment',
    'expected_version',
  ]);
  const bookingId = ttId_(p.booking_id, 'booking_id', true),
    b = ctx.tx.require('bookings', bookingId),
    kind = ttEnum_(p.kind, TT_ENUMS_['payments.kind'], 'kind', true),
    amount = ttMoney_(p.amount_minor, 'amount_minor', true),
    currency = ttEnum_(p.currency, TT_BACKEND_.currencies, 'currency', true),
    method = ttEnum_(p.method, TT_ENUMS_['payments.method'], 'method', true),
    reference = ttString_(p.external_reference, 'external_reference', 1, 180, true);
  if (p.expected_version !== undefined && Number(b.version) !== p.expected_version)
    ttFail_('VERSION_CONFLICT', 'La reserva cambió. Revisa su estado antes de registrar el pago.', 409, false);
  if (!amount) ttFail_('VALIDATION_ERROR', 'El importe debe ser mayor que cero.', 400, false);
  if (currency !== b.currency)
    ttFail_('CURRENCY_MISMATCH', 'El pago debe usar la moneda de la reserva.', 409, false);
  if (kind === 'receipt' && ['cancelled', 'expired', 'completed'].indexOf(b.status) >= 0)
    ttFail_('BOOKING_CLOSED', 'No se reciben nuevos cobros para esta reserva.', 409, false);
  const referenceKey = method + ':' + reference.toLowerCase(),
    duplicates = ctx.tx.find('payments', 'reference_key', referenceKey);
  if (duplicates.length) {
    const old = duplicates[0];
    if (
      old.booking_id === bookingId &&
      old.kind === kind &&
      Number(old.amount_minor) === amount &&
      old.currency === currency &&
      old.status === 'posted'
    )
      return { payment_id: old.id, booking_id: bookingId, already_recorded: true, payment_executed: false };
    ttFail_(
      'PAYMENT_REFERENCE_CONFLICT',
      'Esa referencia ya fue registrada. No se duplicó el pago.',
      409,
      false,
    );
  }
  const net = ttPaymentNet_(ctx.tx, bookingId);
  if (kind === 'refund' && amount > net)
    ttFail_('REFUND_EXCEEDS_RECEIPTS', 'El reembolso supera el dinero registrado.', 409, false);
  if (kind === 'receipt' && net + amount > Number(b.amount_due_minor)) {
    if (p.allow_overpayment !== true)
      ttFail_(
        'OVERPAYMENT',
        'El cobro supera el saldo; requiere revisión explícita del administrador.',
        409,
        false,
      );
    ttRequireAdmin_(ctx);
  }
  const paidAt = ttTimestamp_(p.paid_at, 'paid_at', true);
  if (Date.parse(paidAt) > Date.now() + 300000)
    ttFail_('VALIDATION_ERROR', 'El pago no puede estar fechado en el futuro.', 400, false);
  const id = ttId_(p.id, 'id', false) || ctx.tx.id('payment');
  if (ctx.tx.get('payments', id))
    ttFail_('ID_EXISTS', 'El ID de pago ya existe; consulta su resultado.', 409, false);
  const row = ctx.tx.save(
    'payments',
    id,
    {
      booking_id: bookingId,
      customer_id: b.customer_id || '',
      kind: kind,
      amount_minor: amount,
      currency: currency,
      method: method,
      external_reference: reference,
      reference_key: referenceKey,
      paid_at: paidAt,
      status: 'posted',
      notes: ttString_(p.notes, 'notes', 0, 1500, false),
    },
    undefined,
  );
  const updated = ctx.tx.save(
    'bookings',
    bookingId,
    ttBalance_(Number(b.amount_due_minor), net + (kind === 'refund' ? -amount : amount)),
    undefined,
    { internal: true },
  );
  return {
    payment_id: row.id,
    booking_id: bookingId,
    paid_minor: updated.paid_minor,
    balance_minor: updated.balance_minor,
    credit_minor: updated.credit_minor,
    payment_status: updated.payment_status,
    payment_executed: false,
  };
}
function ttVoidPayment_(ctx, p) {
  ttKeys_(p, ['payment_id', 'expected_version', 'reason']);
  const payment = ctx.tx.require('payments', ttId_(p.payment_id, 'payment_id', true));
  if (payment.status !== 'posted') ttFail_('INVALID_TRANSITION', 'El asiento ya está anulado.', 409, false);
  const b = ctx.tx.require('bookings', payment.booking_id),
    net = ttPaymentNet_(ctx.tx, b.id) + (payment.kind === 'receipt' ? -1 : 1) * Number(payment.amount_minor);
  if (net < 0)
    ttFail_('LEDGER_CONFLICT', 'La anulación dejaría reembolsos sin un cobro que los respalde.', 409, false);
  const row = ctx.tx.save(
    'payments',
    payment.id,
    { status: 'voided', voided_at: ctx.now, void_reason: ttString_(p.reason, 'reason', 1, 1000, true) },
    ttVersion_(p),
  );
  ctx.tx.save('bookings', b.id, ttBalance_(Number(b.amount_due_minor), net), undefined, { internal: true });
  return { payment_id: row.id, status: 'voided', external_payment_reversed: false };
}

// ————— Administration of catalog/configuration; workflow key cannot change prices. —————
function ttSaveCatalog_(ctx, p) {
  ttKeys_(p, ['entity', 'record', 'expected_version']);
  const entity = ttEnum_(
    p.entity,
    ['sections', 'destinations', 'policies', 'trips', 'departures', 'fares', 'suppliers', 'team'],
    'entity',
    true,
  );
  ttAssertPlain_(p.record, 'record');
  const record = p.record,
    id = ttId_(record.id, 'record.id', false) || ctx.tx.id(entity),
    old = ctx.tx.get(entity, id),
    fields = {};
  const allowed = {
    sections: ['id', 'label', 'description', 'instructions', 'active', 'position'],
    destinations: [
      'id',
      'name',
      'country',
      'section',
      'description',
      'image_url',
      'duration',
      'currency',
      'price_minor',
      'active',
    ],
    policies: [
      'id',
      'name',
      'policy_version',
      'price_basis',
      'accommodation',
      'meals',
      'transport',
      'baggage',
      'includes',
      'excludes',
      'required_documents',
      'child_policy',
      'payment_terms',
      'changes',
      'cancellation',
      'withdrawal_and_refunds',
      'force_majeure',
      'privacy_notice',
      'assistance',
      'disclaimer',
      'demo',
      'active',
    ],
    trips: [
      'id',
      'name',
      'destination_id',
      'section',
      'country',
      'days',
      'nights',
      'description',
      'itinerary_json',
      'policy_id',
      'image_url',
      'demo',
      'active',
      'passenger_names_required',
    ],
    departures: [
      'id',
      'trip_id',
      'origin',
      'departure_date',
      'return_date',
      'capacity',
      'status',
      'currency',
      'sales_close_at',
      'hold_minutes',
      'demo',
      'departure_time',
      'meeting_point',
      'return_time',
    ],
    fares: [
      'id',
      'departure_id',
      'code',
      'category',
      'label',
      'amount_minor',
      'currency',
      'min_age',
      'max_age',
      'min_party',
      'accommodation',
      'valid_until',
      'active',
      'demo',
    ],
    suppliers: ['id', 'name', 'type', 'email', 'phone', 'external_reference', 'notes', 'active'],
    team: ['id', 'name', 'email', 'role', 'active'],
  };
  ttKeys_(record, allowed[entity]);
  Object.keys(record).forEach(function (key) {
    if (key === 'id') return;
    const value = record[key];
    if (['active', 'demo', 'passenger_names_required'].indexOf(key) >= 0) fields[key] = ttBool_(value, key);
    else if (/_minor$/.test(key)) fields[key] = ttMoney_(value, key, true);
    else if (
      ['days', 'nights', 'capacity', 'min_age', 'max_age', 'min_party', 'hold_minutes', 'position'].indexOf(
        key,
      ) >= 0
    )
      fields[key] = ttInt_(
        value,
        key,
        key === 'nights' || key === 'min_age' ? 0 : 1,
        key === 'capacity' ? 10000 : key === 'hold_minutes' ? 1440 : 1000,
        true,
      );
    else if (key === 'section') fields[key] = ttEnum_(value, TT_BACKEND_.sections, key, true);
    else if (key === 'currency') fields[key] = ttEnum_(value, TT_BACKEND_.currencies, key, true);
    else if (TT_ENUMS_[entity + '.' + key])
      fields[key] = ttEnum_(value, TT_ENUMS_[entity + '.' + key], key, true);
    else if (key === 'email') fields[key] = ttEmail_(value);
    else if (key === 'phone') fields[key] = ttPhone_(value);
    else if (key === 'image_url') {
      fields[key] = ttString_(value, key, 0, 1800, false);
      if (fields[key] && !/^assets\/[a-z0-9_.-]+$/i.test(fields[key])) ttURL_(fields[key], key, true);
    } else if (/_time$/.test(key)) {
      fields[key] = ttString_(value, key, 0, 5, false);
      if (fields[key] && !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(fields[key]))
        ttFail_('VALIDATION_ERROR', 'Usa hora de 24 horas (HH:mm).', 400, false);
    } else if (/_date$/.test(key)) fields[key] = ttDate_(value, key, true);
    else if (/(_at|_until)$/.test(key)) fields[key] = ttTimestamp_(value, key, false);
    else if (key === 'itinerary_json') {
      if (typeof value !== 'string')
        ttFail_('VALIDATION_ERROR', 'itinerary_json debe ser JSON serializado.', 400, false);
      let itinerary;
      try {
        itinerary = JSON.parse(value);
      } catch (ignore) {
        ttFail_('VALIDATION_ERROR', 'Itinerario JSON no válido.', 400, false);
      }
      if (!Array.isArray(itinerary) || value.length > 5000)
        ttFail_('VALIDATION_ERROR', 'Itinerario no válido o demasiado extenso.', 400, false);
      fields[key] = value;
    } else fields[key] = ttString_(value, key, 0, entity === 'policies' ? 2500 : 2500, false);
  });
  const combined = Object.assign({}, old || {}, fields);
  if (entity === 'sections') {
    if (TT_BACKEND_.sections.indexOf(id) < 0)
      ttFail_('VALIDATION_ERROR', 'Solo están soportadas las seis secciones definidas.', 400, false);
    if (!combined.label) ttFail_('VALIDATION_ERROR', 'La sección requiere etiqueta.', 400, false);
    if (
      fields.active === false &&
      !ctx.tx.find('sections', 'active', true).some(function (s) {
        return s.id !== id;
      })
    )
      ttFail_('VALIDATION_ERROR', 'Debe quedar una sección activa.', 400, false);
  }
  if (['destinations', 'suppliers', 'team', 'trips', 'policies'].indexOf(entity) >= 0 && !combined.name)
    ttFail_('VALIDATION_ERROR', 'Falta name.', 400, false);
  if (entity === 'team') {
    if (!combined.email || !combined.role)
      ttFail_('VALIDATION_ERROR', 'El equipo requiere correo y rol.', 400, false);
    const duplicates = ctx.tx.find('team', 'email', combined.email);
    if (
      duplicates.some(function (u) {
        return u.id !== id;
      })
    )
      ttFail_('DUPLICATE_EMAIL', 'Correo de equipo ya registrado.', 409, false);
  }
  if (entity === 'policies') {
    if (!combined.policy_version) ttFail_('VALIDATION_ERROR', 'Indica policy_version.', 400, false);
    if (
      old &&
      Object.keys(fields).some(function (k) {
        return k !== 'active' && k !== 'policy_version' && fields[k] !== old[k];
      }) &&
      combined.policy_version === old.policy_version
    )
      ttFail_('POLICY_VERSION_REQUIRED', 'Cambia policy_version al modificar condiciones.', 409, false);
  }
  if (entity === 'trips') {
    ctx.tx.require('destinations', ttId_(combined.destination_id, 'destination_id', true));
    ctx.tx.require('policies', ttId_(combined.policy_id, 'policy_id', true));
    if (!combined.days || combined.nights === undefined || !combined.section)
      ttFail_('VALIDATION_ERROR', 'El viaje requiere días, noches y sección.', 400, false);
  }
  if (entity === 'departures') {
    ctx.tx.require('trips', ttId_(combined.trip_id, 'trip_id', true));
    if (
      !combined.departure_date ||
      !combined.return_date ||
      !combined.currency ||
      !combined.origin ||
      !combined.capacity
    )
      ttFail_('VALIDATION_ERROR', 'Completa fechas, origen, moneda y capacidad.', 400, false);
    ttCheckTripDates_(combined);
    if (!old) {
      fields.seats_held = 0;
      fields.seats_reserved = 0;
      fields.status = fields.status || 'available';
      fields.hold_minutes = fields.hold_minutes || 30;
    } else {
      if (Number(combined.capacity) < Number(old.seats_held || 0) + Number(old.seats_reserved || 0))
        ttFail_('CAPACITY_CONFLICT', 'La capacidad no puede bajar de los cupos comprometidos.', 409, false);
      if (
        Number(old.seats_held || 0) + Number(old.seats_reserved || 0) > 0 &&
        ['trip_id', 'origin', 'departure_date', 'return_date', 'currency'].some(function (k) {
          return fields[k] !== undefined && fields[k] !== old[k];
        })
      )
        ttFail_(
          'INVENTORY_IN_USE',
          'No cambies el itinerario de una salida con cupos comprometidos. Gestiona una reprogramación explícita.',
          409,
          false,
        );
    }
  }
  if (entity === 'fares') {
    const d = ctx.tx.require('departures', ttId_(combined.departure_id, 'departure_id', true));
    if (
      !combined.category ||
      !combined.label ||
      !Number.isSafeInteger(combined.amount_minor) ||
      combined.currency !== d.currency ||
      combined.min_age === undefined ||
      combined.max_age === undefined ||
      combined.min_age > combined.max_age
    )
      ttFail_(
        'VALIDATION_ERROR',
        'Revisa categoría, precio, moneda y rango de edad de la tarifa.',
        400,
        false,
      );
  }
  const row = ctx.tx.save(entity, id, fields, ttVersion_(p));
  return { entity: entity, id: row.id, version: row.version };
}
function ttPatchSettings_(ctx, p) {
  ttKeys_(p, ['items']);
  if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 10)
    ttFail_('VALIDATION_ERROR', 'Envía entre 1 y 10 ajustes.', 400, false);
  const ids = [];
  p.items.forEach(function (item) {
    ttAssertPlain_(item, 'item');
    ttKeys_(item, ['id', 'value', 'expected_version']);
    const current = ctx.tx.require('config', ttId_(item.id, 'id', true));
    let value = item.value;
    if (item.id === 'booking.require_deposit') ttBool_(value, item.id);
    else if (item.id === 'booking.default_hold_minutes') ttInt_(value, item.id, 1, 1440, true);
    else if (item.id === 'tasks.max_attempts') ttInt_(value, item.id, 1, 20, true);
    else if (item.id === 'environment.mode') ttEnum_(value, ['sandbox', 'production'], item.id, true);
    else if (item.id === 'agency.currency') ttEnum_(value, TT_BACKEND_.currencies, item.id, true);
    else if (item.id === 'agency.color') {
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))
        ttFail_('VALIDATION_ERROR', 'Color hexadecimal no válido.', 400, false);
    } else if (item.id === 'agency.timezone') {
      if (value !== TT_BACKEND_.timezone)
        ttFail_('VALIDATION_ERROR', 'Esta versión opera con America/Bogota.', 400, false);
    } else if (/(_url)$/.test(item.id)) ttURL_(value, item.id, false);
    else value = ttString_(value, item.id, 0, 1500, false);
    ctx.tx.save('config', current.id, { value_json: JSON.stringify(value) }, item.expected_version);
    ids.push(current.id);
  });
  if (
    p.items.some(function (item) {
      return item.id === 'environment.mode' && item.value === 'production';
    })
  ) {
    [
      'agency.name',
      'agency.registration',
      'agency.address',
      'agency.email',
      'agency.phone',
      'privacy.policy_url',
    ].forEach(function (id) {
      const config = ctx.tx.require('config', id);
      if (!JSON.parse(config.value_json))
        ttFail_(
          'AGENCY_DETAILS_REQUIRED',
          'Completa ' + id + ' antes de activar producción. Los datos no se inventan.',
          400,
          false,
        );
    });
  }
  return { settings: ids };
}
function ttArchive_(ctx, p) {
  ttKeys_(p, ['entity', 'id', 'expected_version']);
  const entity = ttEnum_(
      p.entity,
      ['prospects', 'customers', 'requests', 'suppliers', 'destinations', 'team', 'documents'],
      'entity',
      true,
    ),
    record = ctx.tx.require(entity, ttId_(p.id, 'id', true));
  const references = {
    prospects: [
      ['requests', 'prospect_id'],
      ['quotes', 'prospect_id'],
      ['bookings', 'prospect_id'],
      ['conversations', 'prospect_id'],
    ],
    customers: [
      ['bookings', 'customer_id'],
      ['quotes', 'customer_id'],
    ],
    suppliers: [
      ['services', 'supplier_id'],
      ['bookings', 'supplier_id'],
    ],
    requests: [
      ['quotes', 'request_id'],
      ['bookings', 'request_id'],
    ],
    destinations: [['trips', 'destination_id']],
    team: [
      ['prospects', 'assigned_to'],
      ['requests', 'assigned_to'],
      ['followups', 'assigned_to'],
    ],
  };
  (references[entity] || []).forEach(function (ref) {
    if (ctx.tx.find(ref[0], ref[1], record.id).length)
      ttFail_(
        'REFERENCED_RECORD',
        'El registro tiene relaciones. Desactívalo o cierra su proceso sin eliminar la trazabilidad.',
        409,
        false,
      );
  });
  const row = ctx.tx.save(entity, record.id, { deleted: true }, ttVersion_(p));
  return { entity: entity, id: row.id, archived: true, version: row.version };
}

// ————— Leased queue, at-least-once delivery. No outbound messages from Apps Script. —————
function ttClaimTasks_(ctx, p) {
  ttKeys_(p, ['worker_id', 'limit', 'lease_seconds']);
  const worker = ttId_(p.worker_id, 'worker_id', true),
    limit = p.limit === undefined ? 5 : ttInt_(p.limit, 'limit', 1, 10, true),
    seconds = p.lease_seconds === undefined ? 120 : ttInt_(p.lease_seconds, 'lease_seconds', 30, 900, true);
  const candidates = ctx.repo
    .find('tasks', 'status', 'ready')
    .concat(ctx.repo.find('tasks', 'status', 'scheduled'), ctx.repo.find('tasks', 'status', 'leased'))
    .filter(function (t) {
      return (
        !t.deleted &&
        t.available_at <= ctx.now &&
        (t.status !== 'leased' || t.lease_until <= ctx.now) &&
        Number(t.attempts || 0) < Number(t.max_attempts || 8)
      );
    })
    .sort(function (a, b) {
      return String(a.available_at).localeCompare(String(b.available_at));
    })
    .slice(0, limit);
  const tasks = candidates.map(function (t) {
    const token = ttSecret_(),
      until = new Date(Date.now() + seconds * 1000).toISOString();
    const row = ctx.tx.save(
      'tasks',
      t.id,
      {
        status: 'leased',
        worker_id: worker,
        lease_token: token,
        lease_until: until,
        attempts: Number(t.attempts || 0) + 1,
      },
      undefined,
      { internal: true },
    );
    return {
      id: row.id,
      kind: row.kind,
      entity: row.entity,
      entity_id: row.entity_id,
      lease_token: token,
      lease_until: until,
      attempt: row.attempts,
    };
  });
  return {
    tasks: tasks,
    delivery: 'at_least_once',
    external_side_effects: 'deduplicate in the workflow with task id before sending',
  };
}
function ttFinishTask_(ctx, p, failed) {
  ttKeys_(
    p,
    failed
      ? ['task_id', 'worker_id', 'lease_token', 'error']
      : ['task_id', 'worker_id', 'lease_token', 'result'],
  );
  const task = ctx.tx.require('tasks', ttId_(p.task_id, 'task_id', true));
  if (
    task.status !== 'leased' ||
    task.worker_id !== p.worker_id ||
    task.lease_token !== p.lease_token ||
    task.lease_until <= ctx.now
  )
    ttFail_('LEASE_CONFLICT', 'La concesión venció o pertenece a otro trabajador.', 409, false);
  let fields;
  if (failed) {
    const terminal = Number(task.attempts) >= Number(task.max_attempts || 8);
    fields = {
      status: terminal ? 'failed' : 'scheduled',
      available_at: new Date(
        Date.now() + Math.min(3600, Math.pow(2, Number(task.attempts)) * 15) * 1000,
      ).toISOString(),
      last_error: ttString_(p.error, 'error', 1, 1000, true),
      lease_token: '',
      lease_until: '',
      worker_id: '',
    };
  } else {
    const result = p.result || {};
    ttAssertPlain_(result, 'result');
    const raw = JSON.stringify(result);
    if (raw.length > 2500) ttFail_('VALIDATION_ERROR', 'Resultado demasiado extenso.', 400, false);
    fields = {
      status: 'completed',
      completed_at: ctx.now,
      result_json: raw,
      lease_token: '',
      lease_until: '',
    };
    if (task.entity === 'followups') {
      const followup = ctx.tx.require('followups', task.entity_id);
      if (followup.status === 'pending')
        ctx.tx.save(
          'followups',
          followup.id,
          { status: 'completed', completed_at: ctx.now, result: 'Atendido por workflow; tarea ' + task.id },
          undefined,
          { internal: true },
        );
    }
  }
  const row = ctx.tx.save('tasks', task.id, fields, undefined, { internal: true });
  return { task_id: row.id, status: row.status };
}

/** One trigger, bounded work per invocation. Safe recovery is also run before every API call. */
function mantenimientoTurismoTropical() {
  return ttWithLock_(function () {
    ttAssertInstalled_();
    const repo = new TTRepository_(ttSpreadsheet_());
    ttRecover_(repo);
    let processed = 0;
    const process = function (action, tag, fn) {
      const requestId = 'maintenance-' + Utilities.getUuid(),
        ctx = { repo: repo, requestId: requestId, actor: 'system', action: action, now: ttNow_() };
      ctx.tx = new TTTransaction_(ctx);
      fn(ctx);
      ttCommit_(ctx, { maintenance: tag }, ttDigest_(requestId));
      processed++;
    };
    // No full-sheet scans for messages, customers or payments on a timer.
    repo
      .find('bookings', 'status', 'pending')
      .filter(function (b) {
        return (
          !b.deleted && b.inventory_state === 'held' && b.hold_expires_at && b.hold_expires_at <= ttNow_()
        );
      })
      .slice(0, 5)
      .forEach(function (b) {
        process('maintenance.expire_hold', 'expire_hold', function (ctx) {
          const current = ctx.tx.require('bookings', b.id);
          ttInventoryMove_(
            ctx,
            current,
            'release_hold',
            -Number(current.seats),
            0,
            'Bloqueo temporal vencido',
          );
          ctx.tx.save(
            'bookings',
            b.id,
            Object.assign(
              { status: 'expired', inventory_state: 'released', hold_expires_at: '', amount_due_minor: 0 },
              ttBalance_(0, Number(current.paid_minor || 0)),
            ),
            undefined,
            { internal: true },
          );
        });
      });
    repo
      .find('quotes', 'status', 'sent')
      .concat(repo.find('quotes', 'status', 'draft'))
      .filter(function (q) {
        return !q.deleted && q.valid_until && q.valid_until <= ttNow_();
      })
      .slice(0, 5)
      .forEach(function (q) {
        process('maintenance.expire_quote', 'expire_quote', function (ctx) {
          ctx.tx.save('quotes', q.id, { status: 'expired' }, undefined, { internal: true });
          ctx.tx.find('bookings', 'quote_id', q.id).filter(function (b) {
            return b.status === 'pending' && b.inventory_state === 'none';
          }).forEach(function (b) {
            ctx.tx.save('bookings', b.id, Object.assign({status:'expired', inventory_state:'released', amount_due_minor:0},
              ttBalance_(0, Number(b.paid_minor || 0))), undefined, {internal:true});
          });
        });
      });
    repo
      .find('tasks', 'status', 'leased')
      .filter(function (t) {
        return !t.deleted && t.lease_until <= ttNow_();
      })
      .slice(0, 5)
      .forEach(function (t) {
        process('maintenance.release_task', 'release_task', function (ctx) {
          ctx.tx.save(
            'tasks',
            t.id,
            {
              status: Number(t.attempts) >= Number(t.max_attempts || 8) ? 'failed' : 'ready',
              worker_id: '',
              lease_token: '',
              lease_until: '',
              last_error: 'La concesión del workflow venció; reintento seguro requerido.',
            },
            undefined,
            { internal: true },
          );
        });
      });
    return { ok: true, processed: processed, server_time: ttNow_() };
  });
}

// Run once from the Apps Script editor to grant mail permission without sending anything.
function autorizarCorreoTurismoTropical() {
  return MailApp.getRemainingDailyQuota();
}
function ttMailHtml_(value) {
  return String(value || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function ttMail_(ctx,p) {
  const recovery=ctx.action==='mail.reset';
  const pages='https://devnnex.github.io/TURISMO-TROPICAL.COM/';
  let to,subject,title,intro,details='',link,button,footer,plain='';
  if(recovery) {
    ttKeys_(p,['email','token','site']);
    to=ttEmail_(p.email);
    if(!/^[A-Za-z0-9_-]{43}$/.test(p.token) || [pages,'http://127.0.0.1:4173/','http://localhost:4173/'].indexOf(p.site)<0)
      ttFail_('INVALID_LINK','Enlace no autorizado.',400,false);
    link=p.site+'admin.html#reset='+p.token;
    subject='Restablece tu contraseña de Turismo Tropical';
    title='Recupera tu acceso';
    intro='Recibimos una solicitud para cambiar la contraseña de tu panel de agencia. El enlace funciona una sola vez y vence en 15 minutos.';
    button='Crear nueva contraseña';
    footer='Si no solicitaste este cambio, ignora el correo. Tu contraseña seguirá igual. No compartas este enlace.';
  } else {
    ttKeys_(p,['booking_id','confirmation_id']);
    const b=ctx.tx.require('bookings',ttId_(p.booking_id,'booking_id',true));
    if(b.status!=='confirmed')ttFail_('NOT_CONFIRMED','La reserva no está confirmada.',409,false);
    const customer=ctx.tx.require('customers',b.customer_id);
    if (p.confirmation_id) {
      const confirmation=ctx.repo.get('operations',ttId_(p.confirmation_id,'confirmation_id',true));
      if (!confirmation || confirmation.state!=='committed' || confirmation.action!=='bookings.confirm')
        ttFail_('INVALID_CONFIRMATION','Falta la confirmación original para enviar el comprobante.',409,false);
      const confirmed=JSON.parse(confirmation.result_json);
      if (confirmed.booking_id!==b.id || !confirmed.receipt_email)
        ttFail_('INVALID_CONFIRMATION','El comprobante no coincide con la confirmación.',409,false);
      to=ttEmail_(confirmed.receipt_email);
    } else {
      const prospect=b.prospect_id && ctx.tx.get('prospects',b.prospect_id);
      to=ttEmail_((prospect && prospect.email) || customer.email);
    }
    const name=String(customer.name || '').split(/\s+/)[0];
    title=(name?'¡Gracias, '+name+'!':'¡Gracias por elegirnos!');
    subject='Tu reserva en Turismo Tropical · '+b.reference;
    intro='Tu reserva interna quedó registrada. Conserva la referencia para consultar tu viaje o solicitar cambios.';
    const rows=[['Referencia',b.reference],['Destino',b.destination],['Salida',b.departure_date],['Regreso',b.return_date],['Origen',b.origin],['Viajeros',b.travelers]];
    details='<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:12px 18px;background:#f0f9f8;border-radius:14px">'+rows.filter(function(pair){return !!pair[1];}).map(function(pair){
      plain+=pair[0]+' · '+pair[1]+'\n';
      return '<tr><td style="padding:8px 0;color:#457071;font-size:14px">'+pair[0]+'</td><td align="right" style="color:#073d51;font-size:15px"><b>'+ttMailHtml_(pair[1])+'</b></td></tr>';
    }).join('')+'</table>';
    link=pages+'#bookings';
    button='Hablar con Tropi';
    footer='Este registro interno no acredita pago ni emisión de servicios. Si tu plan es de demostración, no corresponde a un viaje real.';
  }
  if(!to || /[,;<>\r\n]/.test(to))ttFail_('INVALID_RECIPIENT','Se requiere un correo individual válido.',400,false);
  if(MailApp.getRemainingDailyQuota()<1)ttFail_('MAIL_QUOTA','Cuota diaria de correo agotada.',503,true);
  const html='<div style="margin:0;background:#edf5f7;padding:24px 10px;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;background:white;border-radius:22px;overflow:hidden">'+
    '<div style="padding:28px;background:#064663;color:white;font-size:23px;font-weight:bold">turismo <span style="color:#7ce3ce">tropical</span><div style="font-size:11px;letter-spacing:2px;margin-top:8px;color:#bfe8ee">'+(recovery?'ACCESO A LA AGENCIA':'TU VIAJE')+'</div></div>'+
    '<div style="padding:28px"><h1 style="margin:0 0 16px;color:#083e56;font-size:26px">'+ttMailHtml_(title)+'</h1><p style="font-size:16px;line-height:1.6;color:#31586a">'+intro+'</p>'+details+
    '<p style="margin:28px 0"><a style="display:inline-block;background:#006e72;color:white;font-weight:bold;text-decoration:none;padding:15px 22px;border-radius:24px" href="'+ttMailHtml_(link)+'">'+button+'</a></p>'+
    '<p style="padding-top:18px;border-top:1px solid #dae9ef;font-size:13px;line-height:1.6;color:#4b6977">'+footer+'</p></div></div></div>';
  MailApp.sendEmail({to:to,name:'Turismo Tropical',subject:subject,body:[title,intro,plain,button,link,footer].join('\n\n'),htmlBody:html});
  return {sent:true};
}
