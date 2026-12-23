require('dotenv').config();
const {
  verifyGoogleSheetsConnection,
  addOutpassToSheet,
  updateOutpassInSheet,
  SHEET_NAME,
} = require('./src/services/googleSheets');

(async () => {
  const title = await verifyGoogleSheetsConnection();
  console.log(`Connected to Google Sheet: "${title}" (tab: "${SHEET_NAME}")`);

  const testId = `TEST-${Date.now()}`;
  const now = new Date();
  const later = new Date(now.getTime() + 6 * 60 * 60 * 1000);

  await addOutpassToSheet({
    outpassId: testId,
    studentId: 'STU-TEST-001',
    studentName: 'Test Student',
    registerNumber: 'O220001',
    department: 'CSE',
    reason: 'Google Sheets live sync test',
    fromDate: now,
    toDate: later,
    status: 'WARDEN_PENDING',
    appliedAt: now,
  });
  console.log(`Row inserted for ${testId}`);

  await updateOutpassInSheet(testId, {
    status: 'COMPLETED',
    approvedBy: 'Test Warden',
    outTime: now,
    inTime: later,
  });
  console.log(`Row updated for ${testId} (Status, Approved By, OUT Time, IN Time)`);
})().catch((err) => {
  console.error('Google Sheets test failed:', err.message);
  process.exit(1);
});
