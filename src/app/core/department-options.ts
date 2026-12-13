import { IDepartment, IDepartmentOption } from './models/admin.model';

/**
 * A department's options that are still offered (2026-12-12). A switched-off
 * option keeps its id for the students and fees that point at it, but no new
 * curriculum row may name it.
 */
export function activeOptions(department: IDepartment | undefined): IDepartmentOption[] {
  return (department?.options ?? []).filter((option) => option.isActive !== false);
}
