package com.keimai.crm.core.net

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// ---------------------------------------------------------------- 认证

@Serializable
data class LoginRequest(val account: String, val password: String)

@Serializable
data class RefreshRequest(val refreshToken: String)

@Serializable
data class UserDto(
    val id: Long,
    val account: String,
    val role: String,
)

@Serializable
data class LoginResponse(
    val accessToken: String,
    val refreshToken: String,
    val expiresIn: Long,
    val user: UserDto,
)

/** CH-50：GET /me 个人信息，simPhones 为「主卡;副卡1;副卡2」分号分隔串。 */
@Serializable
data class ProfileDto(
    val id: Long,
    val name: String,
    val account: String,
    val role: String,
    val phone: String? = null,
    val simPhones: String? = null,
    val status: String = "",
    val supervisorId: Long? = null,
    val supervisorName: String? = null,
    val createdAt: String = "",
)

/**
 * 报文签名 nonce。
 * sessionSalt 服务端当前未下发（issues/007）；端侧按约定派生，字段保留以便服务端补齐后零改动接入。
 */
@Serializable
data class NonceResponse(
    val nonce: String,
    val info: String,
    val issuedAt: String,
    val sessionSalt: String? = null,
)

// ---------------------------------------------------------------- 客户

@Serializable
data class CustomerListItemDto(
    val id: Long,
    val name: String,
    val phoneMask: String,
    /** V2.2 企业名称 / 公司地址 / 所属行业，列表展示用。 */
    val company: String? = null,
    val registeredAddress: String? = null,
    val industry: String? = null,
    /** V2.2 脱敏手机号逐号拆分（服务端按「;」拆好）。 */
    val phones: List<String> = emptyList(),
    val ownerId: Long? = null,
    val ownerName: String? = null,
    val poolStatus: String = "",
    val status: String = "",
    val version: Int = 0,
)

/**
 * GET /customers 与 /customers/pool 的分页响应。
 *
 * 服务端 CH-27 起：只要带了 page/pageSize，data 就是 {items,total,page,pageSize} 对象，
 * 不再是不带分页参数时的裸数组。APP 恒带 page=1&pageSize=50，必须按对象解析，
 * 否则 kotlinx.serialization 抛 SerializationException，被 callApi 误判为 NetworkError。
 */
@Serializable
data class CustomerPageDto(
    val items: List<CustomerListItemDto> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val pageSize: Int = 50,
)

/** CH-51：GET /customers/industries 返回的去重所属行业列表。 */
@Serializable
data class IndustryListDto(val items: List<String> = emptyList())

@Serializable
data class CustomerDetailDto(
    val id: Long,
    val name: String,
    val phoneMask: String,
    val ownerId: Long? = null,
    val ownerName: String? = null,
    val poolStatus: String = "",
    val status: String = "",
    val version: Int = 0,
    val wechatId: String? = null,
    val remark: String = "",
    val company: String? = null,
    val title: String? = null,
    val source: String? = null,
    /** 仅 ADMIN 为明文；SALES 恒 null —— 拨号号码走 /calls/token 一次性下发。 */
    val phonePlain: String? = null,
    val establishDate: String? = null,
    val registeredAddress: String? = null,
    val registeredZip: String? = null,
    /** V2.2 所属行业（新模板第 5 列，取代邮编展示）。 */
    val industry: String? = null,
    /** V2.2 多号拆分：手机号1/2/3 与更多电话1/2/3。 */
    val phones: List<String> = emptyList(),
    val phonePlainList: List<String> = emptyList(),
    val morePhoneList: List<String> = emptyList(),
    val morePhones: String? = null,
)

@Serializable
data class TrajectoryDto(
    val at: String,
    val action: String,
    val actorId: Long? = null,
    val detail: JsonObject? = null,
)

@Serializable
data class CustomerClaimRequest(val version: Int)

@Serializable
data class CustomerActionDto(
    val customerId: Long,
    val ownerId: Long? = null,
    val version: Int,
    val poolStatus: String = "",
    val action: String = "",
)

// ---------------------------------------------------------------- 通话

/**
 * 签发令牌请求体由 CallRepository.issueToken 用 JsonObject 直接构造，
 * 只发非空字段（后端 zod .optional() 不接受显式 null；全局 Json 需保留 explicitNulls 供上报 customerId=null）。
 */

@Serializable
data class CallTokenResponse(
    val callToken: String,
    /** CH-49：令牌关联的权威客户 ID；手动拨号未命中客户时为 null。 */
    val customerId: Long? = null,
    /** 拨号用明文号码，仅内存使用，禁止落盘。 */
    val phone: String,
    /** 权威盲索引，上报必须原样回带。 */
    val phoneHash: String,
    val thresholdSnapshotSec: Int,
    val thresholdLevel: String,
    val issuedAt: String,
    val activeExpiresAt: String,
    val snapshotRetainUntil: String,
    val salesNameSnapshot: String,
)

/** 上报请求：24 字段，字段名与顺序同服务端 callReportSchema。 */
@Serializable
data class CallReportRequest(
    val callToken: String,
    val salesId: Long,
    val customerId: Long?,
    val phoneHash: String,
    val callDateMs: Long,
    val durationSec: Int,
    val direction: String,
    val dataSource: String,
    val deviceId: String,
    val offline: Boolean,
    val dialAt: String,
    val belongMonth: String,
    val thresholdSnapshotSec: Int,
    val thresholdLevel: String,
    val thresholdIssuedAt: String,
    val confidence: String,
    val reviewStatus: String,
    val queueType: String,
    val reasonCode: String?,
    val isCountedPerformance: Boolean,
    val dedupKey: String,
    val checksum: String,
    /** V2.3：实际拨打号码，服务端加密留存供通话记录续拨。 */
    val dialedPhone: String? = null,
    val reportedAt: String,
    val appVersion: String,
    val clientRequestId: String,
)

@Serializable
data class CallNoteUpdateRequest(val note: String)

@Serializable
data class CallNoteResponse(val updated: Boolean = true)

@Serializable
data class CallRedialRequest(
    val sourceSim: String? = null,
    val appVersion: String,
    val deviceId: String,
    val clientRequestId: String,
)

/** CH-74：拨号键盘按手机号查询的客户历史通话明细。 */
@Serializable
data class CallPhoneHistoryDto(
    val id: Long,
    val salesName: String,
    val customerName: String,
    val phonePlain: String,
    val callDateMs: Long,
    val durationSec: Int = 0,
    val note: String? = null,
)

@Serializable
data class RecordingUploadResponse(
    val uploaded: Boolean = true,
    val size: Long = 0,
)

@Serializable
data class CallReportResponse(
    val callSessionId: Long,
    val isValid: Boolean,
    val thresholdSnapshotSec: Int,
    val thresholdLevel: String,
    val belongMonth: String,
    val isDuplicate: Boolean,
)

/** GET /calls 返回 call_session 实体行；isValid / isCountedPerformance / ownershipValid 是 tinyint(0/1)。 */
@Serializable
data class CallSessionDto(
    val id: Long,
    val callToken: String = "",
    val customerId: Long? = null,
    val salesId: Long = 0,
    /** CH-50：本次呼叫使用的主卡/副卡号码。 */
    val sourceSim: String? = null,
    val phoneHash: String = "",
    val direction: String = "",
    val dialAt: String = "",
    val callDateMs: Long = 0,
    val durationSec: Int = 0,
    val isValid: Int = 0,
    val thresholdSnapshotSec: Int = 0,
    val thresholdLevel: String = "",
    val belongMonth: String = "",
    val reasonCode: String? = null,
    val queueType: String = "",
    val dataSource: String = "",
    val confidence: String = "",
    val reviewStatus: String = "",
    val isCountedPerformance: Int = 0,
    val ownershipValid: Int = 0,
    /** V2.3：实际拨打号码脱敏串；老记录为 null。 */
    val dialedPhoneMask: String? = null,
    /** CH-75：实际拨打号码明文、客户姓名/行业/客户归属业务员姓名（null 表示公共池）。 */
    val dialedPhonePlain: String? = null,
    val customerName: String? = null,
    val customerIndustry: String? = null,
    val customerOwnerName: String? = null,
    val note: String? = null,
    val noteUpdatedAt: String? = null,
    val noteUpdatedBy: Long? = null,
    val dedupKey: String = "",
    val reportedAt: String = "",
    val appVersion: String? = null,
    val deviceId: String? = null,
)

// ---------------------------------------------------------------- 标签 / 跟进

/** 标签字典。valueType=NONE 为普通标签；TEXT+valueRequired=1 时打标必须填 value。 */
@Serializable
data class TagDictionaryItem(
    val id: Long,
    val tagName: String,
    val category: String? = null,
    val valueType: String = "NONE",
    val valueRequired: Int = 0,
    val enabled: Int = 1,
    val useCount: Int = 0,
)

/** 有效沟通登记：一通通话仅一条跟进，重复提交后端返回 40916。 */
@Serializable
data class FollowUpCreateRequest(
    val customerId: Long,
    val callSessionId: Long,
    val summary: String,
    val intention: String,
    val tags: List<FollowUpTagInput>,
)

@Serializable
data class FollowUpTagInput(
    val tagId: Long,
    val value: String? = null,
)

@Serializable
data class FollowUpItem(
    val id: Long,
    val customerId: Long,
    val callSessionId: Long,
    val salesId: Long,
    val summary: String,
    val intention: String,
    val bizTagCount: Int,
    val createdAt: String,
)

// ---------------------------------------------------------------- 绩效 / 阈值

/** GET /performance/my；decimal 列在 JSON 里是字符串。 */
@Serializable
data class PerformanceResultDto(
    val id: Long = 0,
    val month: String = "",
    val salesId: Long = 0,
    val version: Int = 1,
    val isCurrent: Int = 1,
    val validCalls: Int = 0,
    val monthlyTarget: Int = 0,
    val completionRate: String = "0",
    val payableAmount: String = "0",
    val salaryAmount: String = "0",
    val status: String = "",
    val monthlyTargetUsed: Int = 0,
    val dailyTargetSnapshot: Int = 0,
)

@Serializable
data class EffectiveThresholdDto(
    val sec: Int,
    val level: String,
    val configId: Long? = null,
    val effectiveFrom: String = "",
    val readOnlyCache: Boolean = true,
)
