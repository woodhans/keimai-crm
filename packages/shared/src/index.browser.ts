/**
 * Browser-safe entry for @keimai/shared.
 *
 * The Node-only signing helpers (dedup.util / canonical.util) import
 * `node:crypto` and cannot be bundled into a browser target. The admin SPA
 * consumes only constants, enums, DTOs, error codes, events and pure
 * utilities, so `apps/admin/vite.config.ts` resolves the package to this
 * entry. The Node/API entry remains `src/index.ts` and is unchanged.
 */

export * from './enums/role.enum';
export * from './enums/threshold.enum';
export * from './enums/call.enum';
export * from './enums/return-reason.enum';
export * from './enums/tag.enum';
export * from './enums/performance.enum';
export * from './enums/export.enum';
export * from './enums/template.enum';
export * from './enums/pool-status.enum';

export * from './constants/defaults.constant';
export * from './constants/variables.constant';
export * from './constants/permission.constant';

export * from './errors/error-codes';
export * from './events/event-catalog';

export * from './utils/money.util';
export * from './utils/time.util';

export * from './dto/threshold.dto';
export * from './dto/performance-rule.dto';
export * from './dto/call-report.dto';
export * from './dto/template.dto';
export * from './dto/customer-import.dto';
export * from './dto/customer-action.dto';
export * from './dto/pagination.dto';
