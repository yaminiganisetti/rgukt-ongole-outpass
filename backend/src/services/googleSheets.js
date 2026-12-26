const { google } = require('googleapis');
const logger = require('../config/logger');

const TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

const HEADER_ROW = [
  'Outpass ID',
  'Student ID',
  'Student Name',
  'Register Number',
  'Department',
  'Reason',
  'From Date',
  'To Date',
  'Status',
  'Applied At',
  'Approved By',
  'OUT Time',
  'IN Time',
  'Caretaker Decision',
  'Warden Decision',
  'Associate DSW Decision',
  'DSW Decision',
  'Escalation Details',
  'Final Approval Status',
];

let cachedSheetsClient = null;
let cachedCredKey = '';
let tabVerified = false;
let lastSyncState = { at: null, status: null, error: null, outpassId: null };

function getSheetTabName() {
  return String(process.env.GOOGLE_SHEET_TAB || 'Outpasses').trim() || 'Outpasses';
}

function getSpreadsheetId() {
  const raw = String(process.env.GOOGLE_SHEET_ID || '').trim();
  const match = raw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : raw;
}

function getEnvCreds() {
  return {
    clientId: String(process.env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: String(process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    refreshToken: String(process.env.GOOGLE_REFRESH_TOKEN || '').trim(),
    redirectUri: String(process.env.GOOGLE_REDIRECT_URI || 'http://localhost').trim(),
    spreadsheetId: getSpreadsheetId(),
  };
}

function isGoogleSheetsConfigured() {
  if (process.env.NODE_ENV === 'test') return false;
  const c = getEnvCreds();
  return Boolean(c.clientId && c.clientSecret && c.refreshToken && c.spreadsheetId);
}

function getSheetsClient() {
  if (!isGoogleSheetsConfigured()) return null;
  const c = getEnvCreds();
  const credKey = `${c.clientId}:${c.refreshToken.slice(-8)}:${c.spreadsheetId}`;
  if (!cachedSheetsClient || cachedCredKey !== credKey) {
    const oauth2Client = new google.auth.OAuth2(
      c.clientId,
      c.clientSecret,
      c.redirectUri
    );
    oauth2Client.setCredentials({
      refresh_token: c.refreshToken,
    });
    cachedSheetsClient = google.sheets({
      version: 'v4',
      auth: oauth2Client,
    });
    cachedCredKey = credKey;
    tabVerified = false;
  }
  return cachedSheetsClient;
}

function formatIST(dateValue) {
  if (!dateValue) return '';
  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

function safeCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // Neutralize formula injection in spreadsheet cells
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

async function findOutpassRow(sheets, spreadsheetId, outpassCode) {
  const sheetName = getSheetTabName();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!A2:A`,
  });
  const rows = response.data.values || [];
  const index = rows.findIndex((row) => String(row[0] || '') === String(outpassCode));
  return index === -1 ? null : index + 2;
}

function buildRow(data) {
  return [
    safeCell(data.outpassId || data.requestCode), // A: Outpass ID
    safeCell(data.studentId), // B: Student ID
    safeCell(data.studentName), // C: Student Name
    safeCell(data.registerNumber || data.rollNumber), // D: Register Number
    safeCell(data.department), // E: Department
    safeCell(data.reason), // F: Reason
    safeCell(formatIST(data.fromDate || data.departureAt)), // G: From Date
    safeCell(formatIST(data.toDate || data.expectedReturnAt)), // H: To Date
    safeCell(data.status || 'WARDEN_PENDING'), // I: Status
    safeCell(formatIST(data.appliedAt || data.submittedAt)), // J: Applied At
    safeCell(data.approvedBy || ''), // K: Approved By
    safeCell(formatIST(data.outTime)), // L: OUT Time
    safeCell(formatIST(data.inTime)), // M: IN Time
    safeCell(data.caretakerDecision || ''), // N: Caretaker Decision
    safeCell(data.wardenDecision || ''), // O: Warden Decision
    safeCell(data.associateDswDecision || ''), // P: Associate DSW Decision
    safeCell(data.dswDecision || ''), // Q: DSW Decision
    safeCell(data.escalationDetails || ''), // R: Escalation Details
    safeCell(data.finalApprovalStatus || ''), // S: Final Approval Status
  ];
}

// Column map matching Row 1 headers A..S on the "Outpasses" tab
const UPDATE_COLUMNS = {
  studentId: 'B',
  studentName: 'C',
  registerNumber: 'D',
  department: 'E',
  reason: 'F',
  fromDate: 'G',
  toDate: 'H',
  status: 'I',
  appliedAt: 'J',
  approvedBy: 'K',
  outTime: 'L',
  inTime: 'M',
  caretakerDecision: 'N',
  wardenDecision: 'O',
  associateDswDecision: 'P',
  dswDecision: 'Q',
  escalationDetails: 'R',
  finalApprovalStatus: 'S',
};

const DATE_FIELDS = new Set(['fromDate', 'toDate', 'appliedAt', 'outTime', 'inTime']);

async function ensureSheetTab(sheets, spreadsheetId) {
  if (tabVerified) return;
  const sheetName = getSheetTabName();
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties.title',
  });
  const titles = (meta.data.sheets || []).map((s) => s.properties?.title).filter(Boolean);

  if (!titles.includes(sheetName)) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: sheetName } } }],
      },
    });
  }

  // Write Row 1 headers if A1:S1 is empty
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetName}!A1:S1`,
  });
  const firstRow = existing.data.values?.[0] || [];
  if (firstRow.length < HEADER_ROW.length) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${sheetName}!A1:S1`,
      valueInputOption: 'RAW',
      requestBody: { values: [HEADER_ROW] },
    });
  }

  tabVerified = true;
}

async function addOutpassToSheet(data) {
  const sheets = getSheetsClient();
  if (!sheets) return { skipped: true };
  const spreadsheetId = getSpreadsheetId();
  const sheetName = getSheetTabName();
  await ensureSheetTab(sheets, spreadsheetId);

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${sheetName}!A:S`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [buildRow(data)] },
  });
  return { synced: true };
}

async function updateOutpassInSheet(outpassCode, updates, fallbackData = null) {
  const sheets = getSheetsClient();
  if (!sheets) return { skipped: true };
  const spreadsheetId = getSpreadsheetId();
  const sheetName = getSheetTabName();
  await ensureSheetTab(sheets, spreadsheetId);

  const row = await findOutpassRow(sheets, spreadsheetId, outpassCode);
  if (!row) {
    if (fallbackData) {
      return addOutpassToSheet({ ...fallbackData, ...updates, outpassId: outpassCode });
    }
    return { notFound: true };
  }

  const data = Object.entries(updates)
    .filter(([key]) => Boolean(UPDATE_COLUMNS[key]))
    .map(([key, value]) => ({
      range: `${sheetName}!${UPDATE_COLUMNS[key]}${row}`,
      values: [[safeCell(DATE_FIELDS.has(key) ? formatIST(value) : value)]],
    }));

  if (data.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data,
      },
    });
  }
  return { updated: true, row };
}

function withTimeout(promise, ms = 25000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Google Sheets request timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function formatSheetsError(err) {
  const apiMsg =
    err?.response?.data?.error_description ||
    err?.response?.data?.error?.message ||
    err?.message ||
    'Unknown Google Sheets error';
  return String(apiMsg).slice(0, 220);
}

/**
 * Awaited safe helpers (with 25s timeout + try/catch) so Google Sheets updates
 * reliably complete before the HTTP response finishes, while still ensuring
 * any Sheets error NEVER breaks outpass creation, approval, or gate scanning.
 */
async function syncOutpassCreatedAsync(data) {
  if (!isGoogleSheetsConfigured()) return { skipped: true };
  const outpassId = data.outpassId || data.requestCode;
  try {
    const res = await withTimeout(addOutpassToSheet(data), 25000);
    lastSyncState = { at: new Date().toISOString(), status: 'OK', error: null, outpassId };
    return res;
  } catch (err) {
    const errorText = formatSheetsError(err);
    lastSyncState = { at: new Date().toISOString(), status: 'FAILED', error: errorText, outpassId };
    logger.error('Google Sheets append failed (non-fatal)', {
      outpassId,
      error: errorText,
    });
    return { failed: true, error: errorText };
  }
}

async function syncOutpassUpdatedAsync(outpassCode, updates, fallbackData = null) {
  if (!isGoogleSheetsConfigured()) return { skipped: true };
  try {
    const res = await withTimeout(updateOutpassInSheet(outpassCode, updates, fallbackData), 25000);
    lastSyncState = { at: new Date().toISOString(), status: 'OK', error: null, outpassId: outpassCode };
    return res;
  } catch (err) {
    const errorText = formatSheetsError(err);
    lastSyncState = { at: new Date().toISOString(), status: 'FAILED', error: errorText, outpassId: outpassCode };
    logger.error('Google Sheets update failed (non-fatal)', {
      outpassId: outpassCode,
      error: errorText,
    });
    return { failed: true, error: errorText };
  }
}

async function verifyGoogleSheetsConnection() {
  const sheets = getSheetsClient();
  if (!sheets) throw new Error('Google Sheets environment variables are not configured');
  const spreadsheetId = getSpreadsheetId();
  const response = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'properties.title,sheets.properties.title',
  });
  return response.data.properties.title;
}

async function getGoogleSheetsDiagnostics() {
  const configured = isGoogleSheetsConfigured();
  const tab = getSheetTabName();
  if (!configured) {
    return {
      configured: false,
      connected: false,
      tab,
      error: 'Missing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, or GOOGLE_SHEET_ID',
      lastSync: lastSyncState,
    };
  }
  try {
    const sheets = getSheetsClient();
    const spreadsheetId = getSpreadsheetId();
    const meta = await withTimeout(
      sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'properties.title,sheets.properties.title',
      }),
      15000
    );
    const tabs = (meta.data.sheets || []).map((s) => s.properties?.title).filter(Boolean);
    let rowCount = 0;
    if (tabs.includes(tab)) {
      const vals = await withTimeout(
        sheets.spreadsheets.values.get({
          spreadsheetId,
          range: `${tab}!A:A`,
        }),
        15000
      );
      rowCount = (vals.data.values || []).length;
    }
    return {
      configured: true,
      connected: true,
      title: meta.data.properties?.title || '',
      tab,
      tabExists: tabs.includes(tab),
      rowCount,
      lastSync: lastSyncState,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      tab,
      error: formatSheetsError(err),
      lastSync: lastSyncState,
    };
  }
}

module.exports = {
  get SHEET_NAME() {
    return getSheetTabName();
  },
  isGoogleSheetsConfigured,
  addOutpassToSheet,
  updateOutpassInSheet,
  syncOutpassCreatedAsync,
  syncOutpassUpdatedAsync,
  verifyGoogleSheetsConnection,
  getGoogleSheetsDiagnostics,
  buildRow,
  formatIST,
};
