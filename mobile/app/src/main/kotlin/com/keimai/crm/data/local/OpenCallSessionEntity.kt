package com.keimai.crm.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * 已签发令牌、但通话结果尚未采集的「在途会话」。
 *
 * 进程被杀（用户在通话中切走、厂商省电策略）后，重启 App 时靠这张表回补：
 * 令牌与阈值快照都在，采集只需再读一次 CallLog。
 *
 * 隐私：**不落明文号码**，只留后四位用于与 CallLog 行匹配。
 */
@Entity(tableName = "open_call_session")
data class OpenCallSessionEntity(
    @PrimaryKey
    @ColumnInfo(name = "client_request_id") val clientRequestId: String,
    /** CH-49：手动拨号未命中已有客户时为 null。 */
    @ColumnInfo(name = "customer_id") val customerId: Long?,
    @ColumnInfo(name = "customer_name") val customerName: String,
    @ColumnInfo(name = "call_token") val callToken: String,
    @ColumnInfo(name = "phone_hash") val phoneHash: String,
    @ColumnInfo(name = "phone_tail") val phoneTail: String,
    @ColumnInfo(name = "sales_id") val salesId: Long,
    @ColumnInfo(name = "device_id") val deviceId: String,
    @ColumnInfo(name = "dial_at_ms") val dialAtMs: Long,
    @ColumnInfo(name = "threshold_snapshot_sec") val thresholdSnapshotSec: Int,
    @ColumnInfo(name = "threshold_level") val thresholdLevel: String,
    @ColumnInfo(name = "threshold_issued_at") val thresholdIssuedAt: String,
    @ColumnInfo(name = "created_at_ms") val createdAtMs: Long,
)
