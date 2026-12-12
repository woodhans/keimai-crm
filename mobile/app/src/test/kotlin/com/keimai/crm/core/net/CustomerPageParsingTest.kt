package com.keimai.crm.core.net

import kotlinx.serialization.json.Json
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/**
 * 回归：服务端 CH-27 起，GET /customers 与 /customers/pool 只要带 page/pageSize，
 * data 就是分页对象 {items,total,page,pageSize}，不是裸数组。
 *
 * 此前 APP 把 data 声明成 List<CustomerListItemDto>，反序列化抛异常后被 callApi
 * 统一收敛成 NetworkError，用户看到「网络异常，请稍后重试」且列表为空。
 */
class CustomerPageParsingTest {

    private val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        encodeDefaults = true
    }

    @Test
    fun `客户列表按分页对象解析`() {
        val payload = """
            {"code":0,"message":"ok","data":{"items":[
              {"id":12,"name":"张三","company":"示例科技","phoneMask":"138****2337",
               "ownerId":3,"ownerName":"李四","poolStatus":"ASSIGNED","status":"ASSIGNED","version":2}
            ],"total":137,"page":1,"pageSize":50}}
        """.trimIndent().replace("\n", "")

        val envelope = json.decodeFromString<ApiEnvelope<CustomerPageDto>>(payload)
        assertEquals(0, envelope.code)
        val page = requireNotNull(envelope.data)
        assertEquals(137, page.total)
        assertEquals(1, page.items.size)
        assertEquals(12L, page.items[0].id)
        assertEquals("张三", page.items[0].name)
        assertEquals(2, page.items[0].version)
    }

    @Test
    fun `公共池空结果解析为空分页而不是异常`() {
        val payload = """{"code":0,"message":"ok","data":{"items":[],"total":0,"page":1,"pageSize":50}}"""
        val page = requireNotNull(json.decodeFromString<ApiEnvelope<CustomerPageDto>>(payload).data)
        assertEquals(0, page.total)
        assertEquals(emptyList<CustomerListItemDto>(), page.items)
    }
}
