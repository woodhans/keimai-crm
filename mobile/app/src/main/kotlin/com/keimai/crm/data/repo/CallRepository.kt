package com.keimai.crm.data.repo

import com.keimai.crm.core.config.AppConfig
import com.keimai.crm.core.net.ApiResult
import com.keimai.crm.core.net.ApiService
import com.keimai.crm.core.net.CallReportRequest
import com.keimai.crm.core.net.CallNoteResponse
import com.keimai.crm.core.net.CallNoteUpdateRequest
import com.keimai.crm.core.net.CallRedialRequest
import com.keimai.crm.core.net.CallReportResponse
import com.keimai.crm.core.net.CallPhoneHistoryDto
import com.keimai.crm.core.net.CallSessionDto
import com.keimai.crm.core.net.CallTokenResponse
import com.keimai.crm.core.net.RecordingUploadResponse
import com.keimai.crm.core.net.TokenStore
import com.keimai.crm.core.net.callApi
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class CallRepository @Inject constructor(
    private val api: ApiService,
    private val store: TokenStore,
) {

    /**
     * 拨打前签发令牌：服务端返回明文号码与权威 phoneHash、阈值快照。
     * CH-47：后端 zod 对 phone/phoneIndex 是 .optional()（不接受 null），
     * 而全局 Json 显式编码 null（上报 customerId=null 需要），故这里手工构造只含非空字段的请求体。
     */
    suspend fun issueToken(
        customerId: Long?,
        phone: String? = null,
        phoneIndex: Int? = null,
        sourceSim: String? = null,
    ): ApiResult<CallTokenResponse> = callApi {
        api.callToken(
            buildJsonObject {
                // CH-49：手动拨号显式 customerId=null，后端走 manualCallTokenRequestSchema。
                put("customerId", customerId)
                phone?.let { put("phone", it) }
                phoneIndex?.let { put("phoneIndex", it) }
                // CH-50：主卡/副卡来源留痕，只有一个卡时也可下发。
                sourceSim?.let { put("sourceSim", it) }
                put("appVersion", AppConfig.appVersion)
                put("deviceId", store.deviceId)
                put("clientRequestId", UUID.randomUUID().toString())
            },
        )
    }

    suspend fun report(request: CallReportRequest): ApiResult<CallReportResponse> =
        callApi { api.callReport(request) }

    /** CH-56：上传通话录音二进制，入库后可在沟通记录中播放。 */
    suspend fun uploadRecording(
        callSessionId: Long,
        file: File,
        mime: String,
        durationSec: Int,
    ): ApiResult<RecordingUploadResponse> = callApi {
        api.uploadRecording(
            callSessionId,
            mime,
            durationSec,
            file.asRequestBody(mime.toMediaType()),
        )
    }

    /** V2.3：通话备注；空串表示清空。 */
    suspend fun updateNote(callSessionId: Long, note: String): ApiResult<CallNoteResponse> = callApi {
        api.updateCallNote(callSessionId, CallNoteUpdateRequest(note))
    }

    /** V2.3：历史通话续拨，服务端重新签发一次性号码。 */
    suspend fun redial(
        callSessionId: Long,
        sourceSim: String? = null,
    ): ApiResult<CallTokenResponse> = callApi {
        api.redialCall(
            callSessionId,
            CallRedialRequest(
                sourceSim = sourceSim,
                appVersion = AppConfig.appVersion,
                deviceId = store.deviceId,
                clientRequestId = UUID.randomUUID().toString(),
            ),
        )
    }

    /** 通话记录列表：SALES 由服务端强制收窄为本人。 */
    suspend fun list(belongMonth: String? = null, limit: Int? = 100): ApiResult<List<CallSessionDto>> =
        callApi { api.calls(belongMonth = belongMonth, limit = limit) }

    /** CH-74：拨号键盘输入 11 位手机号后查询该客户历史通话。 */
    suspend fun historyByPhone(phone: String): ApiResult<List<CallPhoneHistoryDto>> =
        callApi { api.callHistoryByPhone(phone) }
}
