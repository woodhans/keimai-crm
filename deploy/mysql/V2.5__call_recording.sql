-- CH-56：通话录音入库（音频二进制存 call_recording，call_session 保留是否有录音标记）
-- 兼容既有 call_session 数据，幂等执行（MySQL 8 不支持 ADD COLUMN IF NOT EXISTS，按迁移台账单次执行）。

ALTER TABLE call_session
  ADD COLUMN has_recording TINYINT NOT NULL DEFAULT 0 COMMENT '是否已有通话录音（0/1）' AFTER note_updated_by;

CREATE TABLE IF NOT EXISTS call_recording (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  call_session_id BIGINT NOT NULL COMMENT '关联 call_session.id',
  mime VARCHAR(64) NOT NULL DEFAULT 'audio/mp4' COMMENT '录音 MIME 类型',
  file_size BIGINT NOT NULL COMMENT '录音文件字节数',
  duration_sec INT NOT NULL DEFAULT 0 COMMENT '录音时长（秒）',
  audio_blob LONGBLOB NOT NULL COMMENT '录音音频二进制内容',
  uploaded_by BIGINT NULL COMMENT '上传人（sales_id）',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_call_session (call_session_id),
  KEY idx_uploaded_by (uploaded_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='通话录音文件存储';
