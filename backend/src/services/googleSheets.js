const { google } = require('googleapis');
const logger = require('../config/logger');

const SHEET_NAME = process.env.GOOGLE_SHEET_TAB || 'Outpasses';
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
];

let cachedSheetsClient = null;
let tabVerified = false;

function isGoogleSheetsConfigured() {
  if (process.env.NODE_ENV === 'test') return false;
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REFRESH_TOKEN &&
      process.env.GOOGLE_SHEET_ID
  );
}

function getSheetsClient() {
  if (!isGoogleSheetsConfigured()) return null;
  if (!cachedSheetsClient) {
    const oauth2Client = new google.auth.OAuth2(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET,
      process.env.GOOGLE_REDIRECT_URI || 'http://localhost'
    );
    oauth2Client.setCredentials({
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
    });
    cachedSheetsClient = google.sheets({
      version: 'v4',
      auth: oauth2Client,
    });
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
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${SHEET_NAME}!A2:A`,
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
  ];
}

// Column map matching Row 1 headers A..M on the "Outpasses" tab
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
};

const DATE_FIELDS = new Set(['fromDate', 'toDate', 'appliedAt', 'outTime', 'inTime']);

async function ensureSheetTab(sheets, spreadsheetId) {
  if (tabVerified) return;
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties.title',
  });
  const titles = (meta.data.sheets || []).map((s) => s.properties?.title).filter(Boolean);

  if (!titles.includes(SHEET_NAME)) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: SHEET_NAME } } }],
      },
    });
  }

  // Write Row 1 headers if A1:M1 is empty
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${SHEET_NAME}!A1:M1`,
  });
  const firstRow = existing.data.values?.[0] || [];
  if (firstRow.length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${SHEET_NAME}!A1:M1`,
      valueInputOption: 'RAW',
      requestBody: { values: [HEADER_ROW] },
    });
  }

  tabVerified = true;
}

async function addOutpassToSheet(data) {
  const sheets = getSheetsClient();
  if (!sheets) return { skipped: true };
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  await ensureSheetTab(sheets, spreadsheetId);

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${SHEET_NAME}!A:M`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: [buildRow(data)] },
  });
  return { synced: true };
}

async function updateOutpassInSheet(outpassCode, updates, fallbackData = null) {
  const sheets = getSheetsClient();
  if (!sheets) return { skipped: true };
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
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
      range: `${SHEET_NAME}!${UPDATE_COLUMNS[key]}${row}`,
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

function withTimeout(promise, ms = 10000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Google Sheets request timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Awaited safe helpers (with 10s timeout + try/catch) so Google Sheets updates
 * reliably complete before the HTTP response finishes, while still ensuring
 * any Sheets error NEVER breaks outpass creation, approval, or gate scanning.
 */
async function syncOutpassCreatedAsync(data) {
  if (!isGoogleSheetsConfigured()) return { skipped: true };
  try {
    return await withTimeout(addOutpassToSheet(data), 10000);
  } catch (err) {
    logger.error('Google Sheets append failed (non-fatal)', {
      outpassId: data.outpassId || data.requestCode,
      error: err?.message,
      details: err?.response?.data || null,
    });
    return { failed: true, error: err?.message };
  }
}

async function syncOutpassUpdatedAsync(outpassCode, updates, fallbackData = null) {
  if (!isGoogleSheetsConfigured()) return { skipped: true };
  try {
    return await withTimeout(updateOutpassInSheet(outpassCode, updates, fallbackData), 10000);
  } catch (err) {
    logger.error('Google Sheets update failed (non-fatal)', {
      outpassId: outpassCode,
      error: err?.message,
      details: err?.response?.data || null,
    });
    return { failed: true, error: err?.message };
  }
}

async function verifyGoogleSheetsConnection() {
  const sheets = getSheetsClient();
  if (!sheets) throw new Error('Google Sheets environment variables are not configured');
  const response = await sheets.spreadsheets.get({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
  });
  return response.data.properties.title;
}

module.exports = {
  SHEET_NAME,
  isGoogleSheetsConfigured,
  addOutpassToSheet,
  updateOutpassInSheet,
  syncOutpassCreatedAsync,
  syncOutpassUpdatedAsync,
  verifyGoogleSheetsConnection,
  buildRow,
  formatIST,
};
