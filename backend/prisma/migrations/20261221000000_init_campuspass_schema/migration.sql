-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('STUDENT', 'PARENT', 'WARDEN', 'SECURITY', 'ADMIN');

-- CreateEnum
CREATE TYPE "OutpassCategory" AS ENUM ('DAY_PASS', 'OVERNIGHT_PASS', 'WEEKEND_PASS', 'EMERGENCY_PASS', 'MEDICAL_PASS', 'OFFICIAL_COLLEGE_DUTY');

-- CreateEnum
CREATE TYPE "OutpassStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PARENT_PENDING', 'PARENT_TIMEOUT', 'WARDEN_PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'OUTSIDE_CAMPUS', 'OVERDUE', 'RETURNED', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ApprovalStage" AS ENUM ('PARENT', 'WARDEN', 'EMERGENCY_OVERRIDE');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('EXIT', 'ENTRY');

-- CreateEnum
CREATE TYPE "PassStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED', 'USED');

-- CreateEnum
CREATE TYPE "ExtensionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'PUSH', 'EMAIL', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'FAILED');

-- CreateEnum
CREATE TYPE "GuardianRelation" AS ENUM ('FATHER', 'MOTHER', 'LEGAL_GUARDIAN', 'LOCAL_GUARDIAN');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(20),
    "password_hash" TEXT NOT NULL,
    "full_name" VARCHAR(150) NOT NULL,
    "role" "UserRole" NOT NULL,
    "avatar_url" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "email_verified_at" TIMESTAMPTZ(3),
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "password_changed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "token_family" UUID NOT NULL,
    "user_agent" VARCHAR(500),
    "ip_address" VARCHAR(64),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" VARCHAR(100),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hostel_blocks" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "gender_category" VARCHAR(30),
    "total_floors" INTEGER NOT NULL DEFAULT 1,
    "curfew_time" VARCHAR(5) NOT NULL DEFAULT '21:00',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "hostel_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hostel_rooms" (
    "id" UUID NOT NULL,
    "hostel_block_id" UUID NOT NULL,
    "room_number" VARCHAR(20) NOT NULL,
    "floor_number" INTEGER NOT NULL DEFAULT 1,
    "capacity" INTEGER NOT NULL DEFAULT 3,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "hostel_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gates" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "location" VARCHAR(255),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "gates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "roll_number" VARCHAR(40) NOT NULL,
    "department_id" UUID,
    "department_name" VARCHAR(120) NOT NULL,
    "academic_year" VARCHAR(20) NOT NULL,
    "batch" VARCHAR(20),
    "hostel_block_id" UUID,
    "hostel_room_id" UUID,
    "emergency_contact" VARCHAR(20),
    "home_address" TEXT,
    "photo_url" TEXT,
    "is_outside_campus" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "occupation" VARCHAR(120),
    "alternate_phone" VARCHAR(20),
    "address" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "parents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_links" (
    "id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "parent_id" UUID NOT NULL,
    "relation" "GuardianRelation" NOT NULL DEFAULT 'LEGAL_GUARDIAN',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guardian_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "employee_code" VARCHAR(40) NOT NULL,
    "designation" VARCHAR(120) NOT NULL,
    "department" VARCHAR(120),
    "shift_info" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_assignments" (
    "id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "hostel_block_id" UUID,
    "gate_id" UUID,
    "role_label" VARCHAR(60),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outpass_requests" (
    "id" UUID NOT NULL,
    "request_code" VARCHAR(32) NOT NULL,
    "student_id" UUID NOT NULL,
    "hostel_block_id" UUID,
    "category" "OutpassCategory" NOT NULL,
    "reason" TEXT NOT NULL,
    "destination" VARCHAR(255) NOT NULL,
    "departure_at" TIMESTAMPTZ(3) NOT NULL,
    "expected_return_at" TIMESTAMPTZ(3) NOT NULL,
    "emergency_contact" VARCHAR(20) NOT NULL,
    "remarks" TEXT,
    "status" "OutpassStatus" NOT NULL DEFAULT 'DRAFT',
    "is_emergency" BOOLEAN NOT NULL DEFAULT false,
    "emergency_override" BOOLEAN NOT NULL DEFAULT false,
    "parent_deadline_at" TIMESTAMPTZ(3),
    "parent_responded_at" TIMESTAMPTZ(3),
    "warden_responded_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancellation_reason" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "overdue_detected_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "outpass_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "stage" "ApprovalStage" NOT NULL,
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "actor_user_id" UUID NOT NULL,
    "remarks" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "digital_passes" (
    "id" UUID NOT NULL,
    "pass_code" VARCHAR(32) NOT NULL,
    "request_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "qr_token_hash" VARCHAR(128) NOT NULL,
    "status" "PassStatus" NOT NULL DEFAULT 'ACTIVE',
    "valid_from" TIMESTAMPTZ(3) NOT NULL,
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "exited_at" TIMESTAMPTZ(3),
    "entered_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "digital_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movement_logs" (
    "id" UUID NOT NULL,
    "request_id" UUID,
    "digital_pass_id" UUID,
    "student_id" UUID,
    "gate_id" UUID NOT NULL,
    "scanned_by_staff_id" UUID NOT NULL,
    "movement_type" "MovementType" NOT NULL,
    "is_success" BOOLEAN NOT NULL,
    "rejection_code" VARCHAR(60),
    "remarks" TEXT,
    "is_manual_override" BOOLEAN NOT NULL DEFAULT false,
    "scanned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movement_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "message" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'IN_APP',
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(3),
    "provider_message_id" VARCHAR(255),
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "metadata" JSONB,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID,
    "actor_role" "UserRole",
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(64),
    "old_values" JSONB,
    "new_values" JSONB,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outpass_extensions" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "previous_expected_return" TIMESTAMPTZ(3) NOT NULL,
    "requested_return_at" TIMESTAMPTZ(3) NOT NULL,
    "approved_return_at" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "status" "ExtensionStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by_user_id" UUID,
    "decision_remarks" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "outpass_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "institution_settings" (
    "id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "category" VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
    "description" TEXT,
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "institution_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_role_is_active_idx" ON "users"("role", "is_active");

-- CreateIndex
CREATE INDEX "users_deleted_at_idx" ON "users"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refresh_token_hash_key" ON "sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "sessions_token_family_idx" ON "sessions"("token_family");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_used_at_idx" ON "password_reset_tokens"("user_id", "used_at");

-- CreateIndex
CREATE INDEX "password_reset_tokens_expires_at_idx" ON "password_reset_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "hostel_blocks_code_key" ON "hostel_blocks"("code");

-- CreateIndex
CREATE INDEX "hostel_blocks_is_active_deleted_at_idx" ON "hostel_blocks"("is_active", "deleted_at");

-- CreateIndex
CREATE INDEX "hostel_rooms_hostel_block_id_is_active_idx" ON "hostel_rooms"("hostel_block_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "hostel_rooms_hostel_block_id_room_number_key" ON "hostel_rooms"("hostel_block_id", "room_number");

-- CreateIndex
CREATE UNIQUE INDEX "gates_code_key" ON "gates"("code");

-- CreateIndex
CREATE INDEX "gates_is_active_deleted_at_idx" ON "gates"("is_active", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "students_user_id_key" ON "students"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "students_roll_number_key" ON "students"("roll_number");

-- CreateIndex
CREATE INDEX "students_hostel_block_id_is_outside_campus_idx" ON "students"("hostel_block_id", "is_outside_campus");

-- CreateIndex
CREATE INDEX "students_department_id_academic_year_idx" ON "students"("department_id", "academic_year");

-- CreateIndex
CREATE INDEX "students_deleted_at_idx" ON "students"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "parents_user_id_key" ON "parents"("user_id");

-- CreateIndex
CREATE INDEX "parents_deleted_at_idx" ON "parents"("deleted_at");

-- CreateIndex
CREATE INDEX "guardian_links_parent_id_is_verified_is_active_idx" ON "guardian_links"("parent_id", "is_verified", "is_active");

-- CreateIndex
CREATE INDEX "guardian_links_student_id_is_primary_idx" ON "guardian_links"("student_id", "is_primary");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_links_student_id_parent_id_key" ON "guardian_links"("student_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_id_key" ON "staff"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_employee_code_key" ON "staff"("employee_code");

-- CreateIndex
CREATE INDEX "staff_deleted_at_idx" ON "staff"("deleted_at");

-- CreateIndex
CREATE INDEX "staff_assignments_staff_id_is_active_idx" ON "staff_assignments"("staff_id", "is_active");

-- CreateIndex
CREATE INDEX "staff_assignments_hostel_block_id_is_active_idx" ON "staff_assignments"("hostel_block_id", "is_active");

-- CreateIndex
CREATE INDEX "staff_assignments_gate_id_is_active_idx" ON "staff_assignments"("gate_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "outpass_requests_request_code_key" ON "outpass_requests"("request_code");

-- CreateIndex
CREATE INDEX "outpass_requests_student_id_status_idx" ON "outpass_requests"("student_id", "status");

-- CreateIndex
CREATE INDEX "outpass_requests_hostel_block_id_status_idx" ON "outpass_requests"("hostel_block_id", "status");

-- CreateIndex
CREATE INDEX "outpass_requests_status_expected_return_at_idx" ON "outpass_requests"("status", "expected_return_at");

-- CreateIndex
CREATE INDEX "outpass_requests_status_parent_deadline_at_idx" ON "outpass_requests"("status", "parent_deadline_at");

-- CreateIndex
CREATE INDEX "outpass_requests_is_emergency_status_idx" ON "outpass_requests"("is_emergency", "status");

-- CreateIndex
CREATE INDEX "outpass_requests_deleted_at_idx" ON "outpass_requests"("deleted_at");

-- CreateIndex
CREATE INDEX "approvals_request_id_stage_idx" ON "approvals"("request_id", "stage");

-- CreateIndex
CREATE INDEX "approvals_actor_user_id_decision_idx" ON "approvals"("actor_user_id", "decision");

-- CreateIndex
CREATE UNIQUE INDEX "digital_passes_pass_code_key" ON "digital_passes"("pass_code");

-- CreateIndex
CREATE UNIQUE INDEX "digital_passes_request_id_key" ON "digital_passes"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "digital_passes_qr_token_hash_key" ON "digital_passes"("qr_token_hash");

-- CreateIndex
CREATE INDEX "digital_passes_student_id_status_idx" ON "digital_passes"("student_id", "status");

-- CreateIndex
CREATE INDEX "digital_passes_status_valid_until_idx" ON "digital_passes"("status", "valid_until");

-- CreateIndex
CREATE INDEX "movement_logs_student_id_scanned_at_idx" ON "movement_logs"("student_id", "scanned_at");

-- CreateIndex
CREATE INDEX "movement_logs_digital_pass_id_movement_type_is_success_idx" ON "movement_logs"("digital_pass_id", "movement_type", "is_success");

-- CreateIndex
CREATE INDEX "movement_logs_gate_id_scanned_at_idx" ON "movement_logs"("gate_id", "scanned_at");

-- CreateIndex
CREATE INDEX "movement_logs_scanned_by_staff_id_scanned_at_idx" ON "movement_logs"("scanned_by_staff_id", "scanned_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_created_at_idx" ON "notifications"("user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "notifications_status_retry_count_idx" ON "notifications"("status", "retry_count");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_created_at_idx" ON "audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- CreateIndex
CREATE INDEX "outpass_extensions_request_id_status_idx" ON "outpass_extensions"("request_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "institution_settings_key_key" ON "institution_settings"("key");

-- CreateIndex
CREATE INDEX "institution_settings_category_idx" ON "institution_settings"("category");

-- CreateIndex
CREATE INDEX "holidays_start_date_end_date_is_active_idx" ON "holidays"("start_date", "end_date", "is_active");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hostel_rooms" ADD CONSTRAINT "hostel_rooms_hostel_block_id_fkey" FOREIGN KEY ("hostel_block_id") REFERENCES "hostel_blocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_hostel_block_id_fkey" FOREIGN KEY ("hostel_block_id") REFERENCES "hostel_blocks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_hostel_room_id_fkey" FOREIGN KEY ("hostel_room_id") REFERENCES "hostel_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parents" ADD CONSTRAINT "parents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "parents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_links" ADD CONSTRAINT "guardian_links_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_hostel_block_id_fkey" FOREIGN KEY ("hostel_block_id") REFERENCES "hostel_blocks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_gate_id_fkey" FOREIGN KEY ("gate_id") REFERENCES "gates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outpass_requests" ADD CONSTRAINT "outpass_requests_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outpass_requests" ADD CONSTRAINT "outpass_requests_hostel_block_id_fkey" FOREIGN KEY ("hostel_block_id") REFERENCES "hostel_blocks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "outpass_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "digital_passes" ADD CONSTRAINT "digital_passes_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "outpass_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "digital_passes" ADD CONSTRAINT "digital_passes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_logs" ADD CONSTRAINT "movement_logs_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "outpass_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_logs" ADD CONSTRAINT "movement_logs_digital_pass_id_fkey" FOREIGN KEY ("digital_pass_id") REFERENCES "digital_passes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_logs" ADD CONSTRAINT "movement_logs_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_logs" ADD CONSTRAINT "movement_logs_gate_id_fkey" FOREIGN KEY ("gate_id") REFERENCES "gates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_logs" ADD CONSTRAINT "movement_logs_scanned_by_staff_id_fkey" FOREIGN KEY ("scanned_by_staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outpass_extensions" ADD CONSTRAINT "outpass_extensions_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "outpass_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outpass_extensions" ADD CONSTRAINT "outpass_extensions_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institution_settings" ADD CONSTRAINT "institution_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

