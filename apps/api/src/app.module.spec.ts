/**
 * 应用装配自检（启动前门禁）—— 静态依赖图分析。
 *
 * 为什么需要：单元测试只覆盖单个 service 的逻辑，**不解析 Nest 依赖注入图**，
 * 因此「模块 A 的 service 注入了模块 B 的 repository/service，但 A 没 import B」
 * 或「构造器参数是 interface（编译后为 Object），Nest 无法按类型解析」
 * 这两类装配缺陷在单测里全绿，只有真实启动 AppModule 才暴露——
 * 表现为容器反复重启 `Nest can't resolve dependencies of the X (...)`。
 *
 * 运行时实例化整个 AppModule 需要真实 MySQL/Redis，不适合放进单测；
 * 因此这里做**静态图分析**：扫描全部 module 的 providers 与全部 service 的
 * 构造器注入，验证每个注入点在容器中可解析。
 *
 * 覆盖两类真实缺陷（均已在服务器真实启动中暴露过）：
 *   ① service 注入了 XxxEntity 但所属 module 的 forFeature 未声明 → 缺 repository token
 *   ② 构造器参数是 interface/type alias（编译后为 Object）且无 @Inject → 无法按类型解析
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC_DIR = join(__dirname);
const MODULES_DIR = join(SRC_DIR, 'modules');
const COMMON_DIR = join(SRC_DIR, 'common');

function readTs(dir: string, file: string): string {
  return readFileSync(join(dir, file), 'utf8');
}

function listTs(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
  } catch {
    return [];
  }
}

/** 收集模块内所有 provider / 实体 / 导入模块声明。 */
function collectModuleFacts(moduleFile: string): {
  providers: string[];
  entities: string[];
  imports: string[];
} {
  const src = readTs(MODULES_DIR, moduleFile);
  const providers = new Set<string>();
  const entities = new Set<string>();
  const imports = new Set<string>();

  for (const m of src.matchAll(/providers:\s*\[([^\]]*)\]/g)) {
    for (const name of m[1]!.matchAll(/([A-Z][A-Za-z0-9]*)/g)) providers.add(name[1]!);
  }
  for (const m of src.matchAll(/forFeature\(\[([^\]]*)\]/g)) {
    for (const e of m[1]!.matchAll(/([A-Z][A-Za-z0-9]*Entity)/g)) entities.add(e[1]!);
  }
  for (const m of src.matchAll(/imports:\s*\[([^\]]*)\]/g)) {
    for (const i of m[1]!.matchAll(/([A-Z][A-Za-z0-9]*Module)/g)) imports.add(i[1]!);
  }
  return { providers: [...providers], entities: [...entities], imports: [...imports] };
}

/** 提取 service 构造器里 @InjectRepository(XxxEntity) 注入。 */
function injectedRepositories(src: string): string[] {
  return [...src.matchAll(/@InjectRepository\(([A-Z][A-Za-z0-9]*Entity)\)/g)].map((m) => m[1]!);
}

/** 按顶层逗号切分构造器参数（忽略括号/尖括号内的逗号）。 */
function splitCtorParams(params: string): string[] {
  let depth = 0;
  let buf = '';
  const items: string[] = [];
  for (const ch of params) {
    if (ch === '<' || ch === '(' || ch === '[') depth += 1;
    else if (ch === '>' || ch === ')' || ch === ']') depth -= 1;
    if (ch === ',' && depth === 0) {
      items.push(buf);
      buf = '';
    } else buf += ch;
  }
  items.push(buf);
  return items;
}

/**
 * 全仓 interface / type alias 索引。
 * 必须全仓扫描：interface 常声明在另一个文件（如 IdempotentStore 在
 * idempotency.interceptor.ts，注入方在 common.module.ts 的 provider 注册里），
 * 只看本文件会漏判——这正是服务器真实启动时暴露过的一类缺陷。
 */
function buildGlobalInterfaceIndex(): Map<string, string> {
  const index = new Map<string, string>();
  const walk = (dir: string): void => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(dir, e);
      let isDir = false;
      try {
        isDir = statSync(p).isDirectory();
      } catch {
        isDir = false;
      }
      if (isDir) {
        walk(p);
      } else if (e.endsWith('.ts') && !e.endsWith('.spec.ts')) {
        const src = readFileSync(p, 'utf8');
        for (const m of src.matchAll(/(?:export\s+)?(?:interface|type)\s+([A-Z][A-Za-z0-9]*)\b/g)) {
          if (!index.has(m[1]!)) index.set(m[1]!, p);
        }
      }
    }
  };
  walk(COMMON_DIR);
  walk(MODULES_DIR);
  return index;
}

describe('应用装配静态自检', () => {
  const moduleFiles = listTs(MODULES_DIR).filter((f) => f.endsWith('.module.ts'));

  it('每个 module 的 forFeature 覆盖其 service 注入的 Entity', () => {
    const problems: string[] = [];
    for (const mf of moduleFiles) {
      const dir = mf.replace(/\.module\.ts$/, '');
      const subDir = join(MODULES_DIR, dir);
      const facts = collectModuleFacts(mf);
      for (const sf of listTs(subDir)) {
        const src = readTs(subDir, sf);
        for (const entity of injectedRepositories(src)) {
          if (!facts.entities.includes(entity)) {
            problems.push(`${dir}/${sf} 注入 ${entity}，但 ${mf} 的 forFeature 未声明`);
          }
        }
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('不存在「interface 类型构造器注入且未 @Inject」的隐患（全仓跨文件扫描）', () => {
    const problems: string[] = [];
    const globalInterfaces = buildGlobalInterfaceIndex();

    const scanDir = (dir: string, rel: string): void => {
      for (const f of listTs(dir)) {
        const src = readTs(dir, f);
        const ctor = src.match(/constructor\s*\(([\s\S]*?)\)\s*\{/);
        if (!ctor) continue;
        for (const raw of splitCtorParams(ctor[1]!)) {
          const l = raw.trim();
          if (l.length === 0) continue;
          if (l.includes('@Inject(')) continue;
          if (l.includes('Repository<') || l.includes('@InjectRepository')) continue;
          const m = l.match(/(\w+)\s*:\s*([A-Z][A-Za-z0-9]*)/);
          if (!m) continue;
          const pname = m[1]!;
          const ptype = m[2]!;
          if (globalInterfaces.has(ptype)) {
            problems.push(
              `${rel}/${f} 构造器参数 ${pname}: ${ptype} 是 interface（声明于 ${globalInterfaces.get(ptype) ?? 'unknown'}）且无 @Inject 标注`,
            );
          }
        }
      }
    };

    scanDir(COMMON_DIR, 'common');
    for (const mf of moduleFiles) {
      const dir = mf.replace(/\.module\.ts$/, '');
      scanDir(join(MODULES_DIR, dir), `modules/${dir}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('common 下的公共 service 均在 CommonModule 导出（业务模块可直接注入）', () => {
    const commonModule = readTs(COMMON_DIR, 'common.module.ts');
    const exported = new Set(
      [...commonModule.matchAll(/exports:\s*\[([^\]]*)\]/g)].flatMap((m) =>
        [...m[1]!.matchAll(/([A-Z][A-Za-z0-9]*)/g)].map((x) => x[1]),
      ),
    );
    for (const required of [
      'EventBusService',
      'RedisLockService',
      'MinioService',
      'AesGcmService',
      'HmacBlindIndexService',
      'KeyMaterialService',
      'InMemoryIdempotentStore',
    ]) {
      expect(exported.has(required), `CommonModule 未导出 ${required}`).toBe(true);
    }
  });

  /**
   * 实体列名映射：TypeORM 默认把**属性名**（驼峰）当列名，而建表脚本用的是
   * 下划线列名。驼峰属性未显式 `name:` 映射 → 运行期报
   * `Unknown column 's.xxxType' in 'field list'`（服务器真实启动时暴露）。
   */
  it('驼峰属性名的 @Column 均显式映射了 name（TypeORM 列名映射）', () => {
    const problems: string[] = [];
    const walk = (dir: string, rel: string): void => {
      for (const f of listTs(dir)) {
        if (!f.endsWith('.entity.ts')) continue;
        const src = readTs(dir, f);
        // ★ 允许 @Column 与属性之间夹着其它装饰器（如 @Index / @CreateDateColumn），
        //   旧正则要求两者紧邻，恰好漏掉了 performance_rule.scopeType 这类「先 @Column
        //   再 @Index 再属性」的写法，导致该 Bug 逃过单测、只能在真实启动时暴露。
        for (const m of src.matchAll(/@Column\(\{([^}]*)\}\)(?:\s*@[A-Za-z]+\([^)]*\))*\s*(\w+)!/g)) {
          const opts = m[1]!;
          const prop = m[2]!;
          if (opts.includes('name:')) continue;
          if (!/[A-Z]/.test(prop)) continue; // 全小写属性名与列名一致，无需映射
          problems.push(
            `${rel}/${f} 的 @Column(${prop}) 未指定 name，TypeORM 会用驼峰属性名当列名`,
          );
        }
      }
    };
    walk(MODULES_DIR, 'modules');
    expect(problems, problems.join('\n')).toEqual([]);
  });

  /**
   * 全局拦截器对 @Public 端点的处理：拦截器不像 Guard 那样自动识别 @Public()。
   * DataScopeInterceptor 若不显式放行，登录/刷新/nonce/health 会因
   * "未认证用户" 抛 401，登录接口恒返回 40101（服务器真实启动时暴露）。
   */
  it('DataScopeInterceptor 对 @Public 端点放行', () => {
    const src = readTs(COMMON_DIR, 'interceptors/data-scope.interceptor.ts');
    expect(src.includes('IS_PUBLIC_KEY'), 'DataScopeInterceptor 未引用 IS_PUBLIC_KEY').toBe(true);
    expect(src.includes('isPublic'), 'DataScopeInterceptor 未按 @Public 放行').toBe(true);
  });
});
