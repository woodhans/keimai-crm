-- 本地联调测试账号（仅用于本机容器数据库，非种子数据）
SET NAMES utf8mb4;
INSERT INTO sys_user
  (id, name, account, pwd_hash, role, dept, status, supervisor_id, dept_id, min_app_version, created_at, updated_at)
VALUES
  (100, '测试管理员', 'admin_test', '$argon2id$v=19$m=65536,t=3,p=4$Ye2zD9HoDScJbT6tCURokQ$LK4DiFBT+vpgOK4jwT5bnJlKGxTJXMlxMJn4aFDKzC4', 'ADMIN',      '管理部',   1, NULL, 1, NULL, NOW(3), NOW(3)),
  (101, '测试主管',   'sup_test',   '$argon2id$v=19$m=65536,t=3,p=4$Ye2zD9HoDScJbT6tCURokQ$LK4DiFBT+vpgOK4jwT5bnJlKGxTJXMlxMJn4aFDKzC4', 'SUPERVISOR', '销售一部', 1, NULL, 2, NULL, NOW(3), NOW(3)),
  (102, '业务员甲',   'sales1',     '$argon2id$v=19$m=65536,t=3,p=4$Ye2zD9HoDScJbT6tCURokQ$LK4DiFBT+vpgOK4jwT5bnJlKGxTJXMlxMJn4aFDKzC4', 'SALES',      '销售一部', 1, 101,  2, NULL, NOW(3), NOW(3)),
  (103, '业务员乙',   'sales2',     '$argon2id$v=19$m=65536,t=3,p=4$Ye2zD9HoDScJbT6tCURokQ$LK4DiFBT+vpgOK4jwT5bnJlKGxTJXMlxMJn4aFDKzC4', 'SALES',      '销售一部', 1, 101,  2, NULL, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE pwd_hash = VALUES(pwd_hash), status = 1, role = VALUES(role),
  supervisor_id = VALUES(supervisor_id), dept = VALUES(dept), dept_id = VALUES(dept_id);
SELECT id, account, role, status, supervisor_id FROM sys_user ORDER BY id;
