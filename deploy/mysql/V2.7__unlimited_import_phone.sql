-- CH-61：有效手机号不设字数上限（企查查多号码行可达 255+ 字符）。
-- AES-GCM 密文 = 61 字节固定开销 + 2×明文长度，varbinary(2048) 可容纳约 990 字符明文；
-- phone_mask 改 TEXT 与明文等长，不再受 255 字符限制。独立手工 DDL，不进冻结迁移链。

ALTER TABLE customer MODIFY COLUMN phone_enc VARBINARY(2048) NOT NULL;
ALTER TABLE customer MODIFY COLUMN phone_mask TEXT NOT NULL;
