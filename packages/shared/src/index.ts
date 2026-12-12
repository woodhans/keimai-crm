/**
 * packages/shared 公共出口。三端只从此处导入共享契约，禁止各自硬编码枚举、
 * 错误码、事件名、CFG_* 键或重复实现金额精度与签名算法。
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
export * from './utils/dedup.util';
export * from './utils/time.util';
export * from './utils/canonical.util';

export * from './dto/threshold.dto';
export * from './dto/performance-rule.dto';
export * from './dto/call-report.dto';
export * from './dto/template.dto';
export * from './dto/customer-import.dto';
export * from './dto/customer-action.dto';
export * from './dto/pagination.dto';
