const express = require('express');
const { validate } = require('../middleware/validate');
const { adminUsersQuerySchema, uuidParamSchema, updateUserStatusSchema } = require('../validators/auth.validators');
const { createUserSchema, updateUserSchema, adminResetPasswordSchema, bulkImportStudentsSchema, createHostelSchema, updateHostelSchema, createRoomSchema, createGateSchema, updateGateSchema, createDepartmentSchema, createStaffAssignmentSchema, upsertSettingSchema, createHolidaySchema, workflowPolicySchema, responsibleAuthoritiesSchema } = require('../validators/admin.validators');
const { wardenDutyUpdateSchema } = require('../validators/warden.validators');

function createAdminRouter({ controller, adminController, schedulerController, authenticate, requireRoles }) {
  const router = express.Router();
  router.use(authenticate, requireRoles('ADMIN'));
  router.get('/dashboard', controller.adminDashboard);
  router.get('/users', validate(adminUsersQuerySchema, 'query'), controller.adminListUsers);
  router.patch('/users/:id/status', validate(uuidParamSchema, 'params'), validate(updateUserStatusSchema), controller.adminUpdateUserStatus);

  if (adminController) {
    router.post('/users', validate(createUserSchema), adminController.createUser);
    router.put('/users/:id', validate(uuidParamSchema, 'params'), validate(updateUserSchema), adminController.updateUser);
    router.delete('/users/:id', validate(uuidParamSchema, 'params'), adminController.deleteUser);
    router.post('/users/:id/reset-password', validate(uuidParamSchema, 'params'), validate(adminResetPasswordSchema), adminController.resetPassword);
    router.post('/students/import', validate(bulkImportStudentsSchema), adminController.importStudents);

    router.get('/hostels', adminController.listHostels);
    router.post('/hostels', validate(createHostelSchema), adminController.createHostel);
    router.put('/hostels/:id', validate(uuidParamSchema, 'params'), validate(updateHostelSchema), adminController.updateHostel);
    router.post('/hostels/:id/rooms', validate(uuidParamSchema, 'params'), validate(createRoomSchema), adminController.createRoom);

    router.get('/gates', adminController.listGates);
    router.post('/gates', validate(createGateSchema), adminController.createGate);
    router.put('/gates/:id', validate(uuidParamSchema, 'params'), validate(updateGateSchema), adminController.updateGate);

    router.get('/departments', adminController.listDepartments);
    router.post('/departments', validate(createDepartmentSchema), adminController.createDepartment);

    router.get('/staff', adminController.listStaff);
    router.post('/staff-assignments', validate(createStaffAssignmentSchema), adminController.createAssignment);
    router.patch('/staff-assignments/:id/revoke', validate(uuidParamSchema, 'params'), adminController.revokeAssignment);
    router.get('/wardens/duty', adminController.getWardenDutyRoster);
    router.patch('/wardens/:id/duty', validate(uuidParamSchema, 'params'), validate(wardenDutyUpdateSchema), adminController.overrideWardenDuty);

    router.get('/workflow-policy', adminController.getWorkflowPolicy);
    router.put('/workflow-policy', validate(workflowPolicySchema), adminController.updateWorkflowPolicy);
    router.get('/responsible-authorities', adminController.getResponsibleAuthorities);
    router.put('/responsible-authorities', validate(responsibleAuthoritiesSchema), adminController.updateResponsibleAuthorities);

    router.get('/settings', adminController.listSettings);
    router.put('/settings/:key', validate(upsertSettingSchema), adminController.upsertSetting);

    router.get('/holidays', adminController.listHolidays);
    router.post('/holidays', validate(createHolidaySchema), adminController.createHoliday);
    router.delete('/holidays/:id', validate(uuidParamSchema, 'params'), adminController.deleteHoliday);
  }

  if (schedulerController) {
    router.post('/jobs/overdue-scan', schedulerController.runOverdueScan);
  }

  return router;
}
module.exports = { createAdminRouter };
