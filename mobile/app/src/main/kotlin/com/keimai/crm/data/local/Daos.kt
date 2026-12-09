package com.keimai.crm.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface PendingReportDao {

    /** 同一 dedupKey 重复入队直接忽略：端侧与服务端双重幂等。 */
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(row: PendingReportEntity)

    @Query("SELECT * FROM pending_call_report ORDER BY created_at_ms ASC")
    suspend fun all(): List<PendingReportEntity>

    @Query("DELETE FROM pending_call_report WHERE dedup_key = :dedupKey")
    suspend fun delete(dedupKey: String)

    @Query(
        "UPDATE pending_call_report SET attempt_count = attempt_count + 1, last_error = :error " +
            "WHERE dedup_key = :dedupKey",
    )
    suspend fun markAttempt(dedupKey: String, error: String?)

    @Query("SELECT COUNT(*) FROM pending_call_report")
    suspend fun count(): Int

    @Query("SELECT COUNT(*) FROM pending_call_report")
    fun observeCount(): Flow<Int>
}

@Dao
interface OpenCallSessionDao {

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(row: OpenCallSessionEntity)

    @Query("SELECT * FROM open_call_session ORDER BY created_at_ms ASC")
    suspend fun all(): List<OpenCallSessionEntity>

    @Query("DELETE FROM open_call_session WHERE client_request_id = :clientRequestId")
    suspend fun delete(clientRequestId: String)
}
