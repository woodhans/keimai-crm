-- CH-59：客户备注不设字数上限（varchar(128) → LONGTEXT），独立手工 DDL，不进冻结迁移链。

ALTER TABLE customer MODIFY COLUMN remark LONGTEXT NOT NULL;
