// Official shared RGUKT Ongole Warden & Student Welfare accounts.
// Boys Warden, Girls Warden, and Dean/DSW use these 3 official emails.
// Caretakers do not have official emails: they self-register (employeeCode CT-*)
// with their own email and phone number, and sign in with either.

const AUTHORIZED_WARDENS = Object.freeze([
  {
    employeeCode: 'WRD-BOYS',
    fullName: 'Boys Hostel Warden',
    email: 'boyswarden@rguktong.ac.in',
    department: 'Hostel Administration',
    studentGender: 'MALE',
    designation: 'Boys Hostel Wardens (E2, E3, E4)',
  },
  {
    employeeCode: 'WRD-GIRLS',
    fullName: 'Girls Hostel Warden',
    email: 'girlswarden@rguktong.ac.in',
    department: 'Hostel Administration',
    studentGender: 'FEMALE',
    designation: 'Girls Hostel Wardens (E2, E3, E4)',
  },
  {
    employeeCode: 'ADSW-01',
    fullName: 'Associate Dean Student Welfare',
    email: 'associatedsw@rguktong.ac.in',
    department: 'Student Welfare',
    studentGender: 'ALL',
    designation: 'Associate Dean Student Welfare (i/c)',
  },
  {
    employeeCode: 'DSW-01',
    fullName: 'Dean & Associate Dean Student Welfare',
    email: 'dsw@rguktong.ac.in',
    department: 'Student Welfare',
    studentGender: 'ALL',
    designation: 'Dean Student Welfare (i/c)',
  },
]);

// Reference roster of the 14 officially allotted faculty members represented by the 3 accounts above.
const OFFICIAL_WARDEN_ROSTER = Object.freeze([
  // Boys Wardens
  { fullName: 'Dr. Rohit Kiran', department: 'CIVIL', allottedYear: 'E4', group: 'BOYS', phone: '9956362780' },
  { fullName: 'M Vijaya Bhaskar', department: 'ECE', allottedYear: 'E4', group: 'BOYS', phone: '6303574558' },
  { fullName: 'Dr. M. Sriramulu Naik', department: 'EEE', allottedYear: 'E3', group: 'BOYS', phone: '9550400609' },
  { fullName: 'Dr. C. ChinnaBalu', department: 'Library', allottedYear: 'E3', group: 'BOYS', phone: '9949076015' },
  { fullName: 'Dr. P V Bhaskar', department: 'PED', allottedYear: 'E2', group: 'BOYS', phone: '8688856281' },
  { fullName: 'Mr. G. Malakondaiah', department: 'ECE', allottedYear: 'E2', group: 'BOYS', phone: '9666472856' },
  { fullName: 'Mr. A Ramesh', department: 'ECE', allottedYear: 'E2', group: 'BOYS', phone: '9177879590' },
  // Girls Wardens
  { fullName: 'Mrs. S Suneetha', department: 'ECE', allottedYear: 'E3', group: 'GIRLS', phone: '9848559352' },
  { fullName: 'Mrs. P. Lavanya', department: 'PED', allottedYear: 'E4', group: 'GIRLS', phone: '9949341386' },
  { fullName: 'Mrs. G Vijaya Kumari', department: 'ECE', allottedYear: 'E3', group: 'GIRLS', phone: '9949401240' },
  { fullName: 'Ms. D. Havilah', department: 'ECE', allottedYear: 'E2', group: 'GIRLS', phone: '9963598871' },
  { fullName: 'Mrs. K Gracemary', department: 'EEE', allottedYear: 'E2', group: 'GIRLS', phone: '9603288591' },
  // Student Welfare Leadership
  { fullName: 'Mr. K Samuel', department: 'ENGLISH', allottedYear: null, group: 'DSW', phone: '8142769252' },
  { fullName: 'Mr. R Dilip', department: 'CIVIL', allottedYear: null, group: 'DSW', phone: '7386664817' },
]);

const HONORIFIC_REGEX = /\b(dr|mr|mrs|ms|miss|prof|smt|sri|kumari)\b/g;

function normalizeWardenName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(/&/g, ' and ')
    .replace(HONORIFIC_REGEX, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

const EMAIL_INDEX = new Map(AUTHORIZED_WARDENS.map((w) => [normalizeEmail(w.email), w]));
const NAME_INDEX = new Map(AUTHORIZED_WARDENS.map((w) => [normalizeWardenName(w.fullName), w]));
const ROSTER_NAME_INDEX = new Map(
  OFFICIAL_WARDEN_ROSTER.map((w) => [normalizeWardenName(w.fullName), w])
);

function findAuthorizedWardenByEmail(email) {
  const key = normalizeEmail(email);
  if (!key) return null;
  return EMAIL_INDEX.get(key) || null;
}

function findAuthorizedWardenByName(fullName) {
  const key = normalizeWardenName(fullName);
  if (!key) return null;
  return NAME_INDEX.get(key) || null;
}

function isOnOfficialWardenRoster(fullName) {
  const key = normalizeWardenName(fullName);
  if (!key) return false;
  return ROSTER_NAME_INDEX.has(key);
}

function isCaretakerStaff(staff) {
  return String(staff?.employeeCode || '').toUpperCase().startsWith('CT-');
}

function getStaffAuthorityRole(staff) {
  const code = String(staff?.employeeCode || '').toUpperCase();
  if (code.startsWith('CT-')) return 'CARETAKER';
  if (code.startsWith('ADSW')) return 'ASSOCIATE_DSW';
  if (code.startsWith('DSW')) return 'DSW';
  return 'WARDEN';
}

function isOfficialWardenEmail(email) {
  return Boolean(findAuthorizedWardenByEmail(email));
}

function isAuthorizedWardenUser(user) {
  if (!user) return false;
  return Boolean(
    findAuthorizedWardenByEmail(user.email) || findAuthorizedWardenByName(user.fullName)
  );
}

module.exports = {
  AUTHORIZED_WARDENS,
  OFFICIAL_WARDEN_ROSTER,
  normalizeWardenName,
  findAuthorizedWardenByEmail,
  findAuthorizedWardenByName,
  isOnOfficialWardenRoster,
  isCaretakerStaff,
  getStaffAuthorityRole,
  isOfficialWardenEmail,
  isAuthorizedWardenUser,
};
