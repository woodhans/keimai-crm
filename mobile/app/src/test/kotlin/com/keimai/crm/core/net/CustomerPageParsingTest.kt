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
    fun `V22 新字段与多号数组按服务端契约解析`() {
        val payload = """
            {"code":0,"message":"ok","data":{"items":[
              {"id":12,"name":"王世青","company":"湖南德弘电热材料科技有限公司",
               "phoneMask":"135****9955;159****1909",
               "phones":["135****9955","159****1909"],
               "registeredAddress":"湖南省衡阳市珠晖区东阳渡街道",
               "industry":"包装家具","ownerId":null,"poolStatus":"PENDING",
               "status":"PENDING","version":0}
            ],"total":1,"page":1,"pageSize":50}}
        """.trimIndent().replace("\n", "")

        val item = requireNotNull(
            json.decodeFromString<ApiEnvelope<CustomerPageDto>>(payload).data,
        ).items[0]
        assertEquals("包装家具", item.industry)
        assertEquals("湖南省衡阳市珠晖区东阳渡街道", item.registeredAddress)
        assertEquals(listOf("135****9955", "159****1909"), item.phones)
    }

    @Test
    fun `客户详情新字段与多号明文数组解析`() {
        val payload = """
            {"code":0,"message":"ok","data":{
              "id":12,"name":"王世青","phoneMask":"135****9955;159****1909",
              "phones":["135****9955","159****1909"],
              "phonePlainList":["13501829955","15918721909"],
              "morePhoneList":["0734-8213379","13501973755"],
              "morePhones":"0734-8213379;13501973755",
              "industry":"包装家具","registeredAddress":"湖南省衡阳市珠晖区东阳渡街道",
              "status":"PENDING","version":0
            }}
        """.trimIndent().replace("\n", "")

        val detail = requireNotNull(
            json.decodeFromString<ApiEnvelope<CustomerDetailDto>>(payload).data,
        )
        assertEquals("包装家具", detail.industry)
        assertEquals(listOf("13501829955", "15918721909"), detail.phonePlainList)
        assertEquals(listOf("0734-8213379", "13501973755"), detail.morePhoneList)
    }

    @Test
    fun `公共池空结果解析为空分页而不是异常`() {
        val payload = """{"code":0,"message":"ok","data":{"items":[],"total":0,"page":1,"pageSize":50}}"""
        val page = requireNotNull(json.decodeFromString<ApiEnvelope<CustomerPageDto>>(payload).data)
        assertEquals(0, page.total)
        assertEquals(emptyList<CustomerListItemDto>(), page.items)
    }
}
