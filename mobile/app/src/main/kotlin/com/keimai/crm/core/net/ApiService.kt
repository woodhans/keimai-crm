package com.keimai.crm.core.net

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import okhttp3.RequestBody
import retrofit2.http.Body
import retrofit2.http.Header
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * 后端契约（apps/api，代码为准）。
 * 所有业务错误都是 HTTP 200 + body.code != 0，统一由 ApiEnvelope 承载。
 */
interface ApiService {

    // ---------------------------------------------------------------- 认证

    @POST("auth/login")
    suspend fun login(@Body body: LoginRequest): ApiEnvelope<LoginResponse>

    @POST("auth/refresh")
    suspend fun refresh(@Body body: RefreshRequest): ApiEnvelope<LoginResponse>

    @POST("auth/logout")
    suspend fun logout(): ApiEnvelope<JsonElement?>

    @GET("auth/nonce")
    suspend fun nonce(): ApiEnvelope<NonceResponse>

    /** CH-50：个人信息（含主卡/副卡 simPhones）。 */
    @GET("me")
    suspend fun me(): ApiEnvelope<ProfileDto>

    // ---------------------------------------------------------------- 客户

    @GET("customers")
    suspend fun customers(
        @Query("page") page: Int? = null,
        @Query("pageSize") pageSize: Int? = null,
        @Query("status") status: String? = null,
        @Query("poolStatus") poolStatus: String? = null,
        @Query("keyword") keyword: String? = null,
        @Query("registeredAddress") registeredAddress: String? = null,
        @Query("industry") industry: String? = null,
    ): ApiEnvelope<CustomerPageDto>

    /** CH-51：所属行业去重下拉列表。 */
    @GET("customers/industries")
    suspend fun industries(): ApiEnvelope<IndustryListDto>

    @GET("customers/pool")
    suspend fun pool(
        @Query("page") page: Int? = null,
        @Query("pageSize") pageSize: Int? = null,
        @Query("keyword") keyword: String? = null,
        @Query("registeredAddress") registeredAddress: String? = null,
        @Query("industry") industry: String? = null,
    ): ApiEnvelope<CustomerPageDto>

    @GET("customers/{id}")
    suspend fun customerDetail(@Path("id") id: Long): ApiEnvelope<CustomerDetailDto>

    @GET("customers/{id}/trajectory")
    suspend fun trajectory(@Path("id") id: Long): ApiEnvelope<List<TrajectoryDto>>

    @POST("customers/{id}/claim")
    suspend fun claim(
        @Path("id") id: Long,
        @Body body: CustomerClaimRequest,
    ): ApiEnvelope<CustomerActionDto>

    // ---------------------------------------------------------------- 通话

    /** CH-47：使用 JsonObject 只发非空字段，避免显式 phone=null 触发后端 zod 42201。 */
    @POST("calls/token")
    suspend fun callToken(@Body body: JsonObject): ApiEnvelope<CallTokenResponse>

    @POST("calls/report")
    suspend fun callReport(@Body body: CallReportRequest): ApiEnvelope<CallReportResponse>

    /** CH-56：通话录音以原始音频二进制上传（Content-Type: audio mime）。 */
    @POST("calls/{id}/recording")
    suspend fun uploadRecording(
        @Path("id") id: Long,
        @Header("Content-Type") contentType: String,
        @Header("X-Recording-Duration-Sec") durationSec: Int,
        @Body body: RequestBody,
    ): ApiEnvelope<RecordingUploadResponse>

    @POST("calls/{id}/note")
    suspend fun updateCallNote(
        @Path("id") id: Long,
        @Body body: CallNoteUpdateRequest,
    ): ApiEnvelope<CallNoteResponse>

    @POST("calls/{id}/redial")
    suspend fun redialCall(
        @Path("id") id: Long,
        @Body body: CallRedialRequest,
    ): ApiEnvelope<CallTokenResponse>

    /** CH-74：按手机号查该客户历史通话（拨号键盘输入满 11 位时展示）。 */
    @GET("calls/by-phone")
    suspend fun callHistoryByPhone(@Query("phone") phone: String): ApiEnvelope<List<CallPhoneHistoryDto>>

    @GET("calls")
    suspend fun calls(
        @Query("customerId") customerId: Long? = null,
        @Query("belongMonth") belongMonth: String? = null,
        @Query("isValid") isValid: Int? = null,
        @Query("limit") limit: Int? = null,
    ): ApiEnvelope<List<CallSessionDto>>

    // ---------------------------------------------------------------- 标签 / 跟进

    /** 不带 page/pageSize → 后端返回裸数组（兼容式分页）。 */
    @GET("tags/dictionary")
    suspend fun tagDictionary(): ApiEnvelope<List<TagDictionaryItem>>

    @POST("follow-ups")
    suspend fun createFollowUp(@Body body: FollowUpCreateRequest): ApiEnvelope<FollowUpItem>

    @GET("follow-ups")
    suspend fun followUps(
        @Query("customerId") customerId: Long? = null,
    ): ApiEnvelope<List<FollowUpItem>>

    // ---------------------------------------------------------------- 绩效 / 阈值

    @GET("performance/my")
    suspend fun myPerformance(@Query("month") month: String? = null): ApiEnvelope<PerformanceResultDto?>

    @GET("thresholds/effective")
    suspend fun effectiveThreshold(
        @Query("customerId") customerId: Long? = null,
    ): ApiEnvelope<EffectiveThresholdDto>
}
