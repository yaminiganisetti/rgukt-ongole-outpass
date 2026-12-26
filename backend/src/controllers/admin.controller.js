const { sendSuccess } = require('../utils/errors');

function createAdminController(adminService) {
  return {
    createUser: async (req, res, next) => {
      try {
        return sendSuccess(res, await adminService.createUser({ payload: req.body, actor: req.auth, req }), 'User account created', 201);
      } catch (err) { return next(err); }
    },
    updateUser: async (req, res, next) => {
      try {
        return sendSuccess(res, await adminService.updateUser({ userId: req.params.id, payload: req.body, actor: req.auth, req }), 'User account updated');
      } catch (err) { return next(err); }
    },
    deleteUser: async (req, res, next) => {
      try {
        const result = await adminService.deleteUser({ userId: req.params.id, actor: req.auth, req });
        return sendSuccess(res, result, result.message);
      } catch (err) { return next(err); }
    },
    resetPassword: async (req, res, next) => {
      try {
        return sendSuccess(res, await adminService.adminResetPassword({ userId: req.params.id, newPassword: req.body.newPassword, actor: req.auth, req }), 'Password reset completed');
      } catch (err) { return next(err); }
    },
    importStudents: async (req, res, next) => {
      try {
        return sendSuccess(res, await adminService.bulkImportStudents({ csv: req.body.csv, defaultPassword: req.body.defaultPassword, actor: req.auth, req }), 'Bulk student import processed');
      } catch (err) { return next(err); }
    },
    listHostels: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.listHostels(), 'Hostel blocks loaded'); } catch (err) { return next(err); }
    },
    createHostel: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.createHostel({ payload: req.body, actor: req.auth, req }), 'Hostel block created', 201); } catch (err) { return next(err); }
    },
    updateHostel: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.updateHostel({ id: req.params.id, payload: req.body, actor: req.auth, req }), 'Hostel block updated'); } catch (err) { return next(err); }
    },
    createRoom: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.createRoom({ hostelBlockId: req.params.id, payload: req.body, actor: req.auth, req }), 'Room added', 201); } catch (err) { return next(err); }
    },
    listGates: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.listGates(), 'Gates loaded'); } catch (err) { return next(err); }
    },
    createGate: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.createGate({ payload: req.body, actor: req.auth, req }), 'Gate created', 201); } catch (err) { return next(err); }
    },
    updateGate: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.updateGate({ id: req.params.id, payload: req.body, actor: req.auth, req }), 'Gate updated'); } catch (err) { return next(err); }
    },
    listDepartments: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.listDepartments(), 'Departments loaded'); } catch (err) { return next(err); }
    },
    createDepartment: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.createDepartment({ payload: req.body }), 'Department created', 201); } catch (err) { return next(err); }
    },
    listStaff: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.listStaff(), 'Staff loaded'); } catch (err) { return next(err); }
    },
    createAssignment: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.createStaffAssignment({ payload: req.body, actor: req.auth, req }), 'Staff assigned', 201); } catch (err) { return next(err); }
    },
    revokeAssignment: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.revokeStaffAssignment({ id: req.params.id, actor: req.auth, req }), 'Assignment revoked'); } catch (err) { return next(err); }
    },
    getWardenDutyRoster: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.getWardenDutyRoster(), 'Warden duty roster loaded'); } catch (err) { return next(err); }
    },
    overrideWardenDuty: async (req, res, next) => {
      try {
        return sendSuccess(
          res,
          await adminService.overrideWardenDuty({
            staffId: req.params.id,
            isOnDuty: req.body.isOnDuty,
            note: req.body.note,
            actor: req.auth,
            req,
          }),
          `Warden marked ${req.body.isOnDuty ? 'ON DUTY' : 'OFF DUTY'}`
        );
      } catch (err) { return next(err); }
    },
    getWorkflowPolicy: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.getWorkflowPolicy(), 'Workflow policy loaded'); } catch (err) { return next(err); }
    },
    updateWorkflowPolicy: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.updateWorkflowPolicy({ payload: req.body, actor: req.auth, req }), 'Workflow policy saved'); } catch (err) { return next(err); }
    },
    getResponsibleAuthorities: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.getResponsibleAuthorities(), 'Responsible authorities loaded'); } catch (err) { return next(err); }
    },
    updateResponsibleAuthorities: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.updateResponsibleAuthorities({ payload: req.body, actor: req.auth, req }), 'Responsible authorities saved'); } catch (err) { return next(err); }
    },
    listSettings: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.listSettings(), 'Settings loaded'); } catch (err) { return next(err); }
    },
    upsertSetting: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.upsertSetting({ key: req.params.key, payload: req.body, actor: req.auth, req }), 'Setting saved'); } catch (err) { return next(err); }
    },
    listHolidays: async (_req, res, next) => {
      try { return sendSuccess(res, await adminService.listHolidays(), 'Holidays loaded'); } catch (err) { return next(err); }
    },
    createHoliday: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.createHoliday({ payload: req.body, actor: req.auth, req }), 'Holiday created', 201); } catch (err) { return next(err); }
    },
    deleteHoliday: async (req, res, next) => {
      try { return sendSuccess(res, await adminService.deleteHoliday({ id: req.params.id }), 'Holiday removed'); } catch (err) { return next(err); }
    },
  };
}

function createReportsController(reportsService) {
  return {
    occupancy: async (req, res, next) => {
      try { return sendSuccess(res, await reportsService.getLiveOccupancy(req.query), 'Live occupancy loaded'); } catch (err) { return next(err); }
    },
    movements: async (req, res, next) => {
      try {
        const result = await reportsService.listMovementsReport(req.query);
        return sendSuccess(res, result.items, 'Movement report loaded', 200, result.pagination);
      } catch (err) { return next(err); }
    },
    outpasses: async (req, res, next) => {
      try {
        const result = await reportsService.listOutpassesReport(req.query);
        return sendSuccess(res, result.items, 'Outpass report loaded', 200, result.pagination);
      } catch (err) { return next(err); }
    },
    overdue: async (req, res, next) => {
      try {
        const result = await reportsService.listOverdueReport(req.query);
        return sendSuccess(res, result.items, 'Overdue report loaded', 200, result.pagination);
      } catch (err) { return next(err); }
    },
  };
}

module.exports = { createAdminController, createReportsController };
